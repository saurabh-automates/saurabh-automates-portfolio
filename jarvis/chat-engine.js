// SAURABH JARVIS — Modular Smart Chat & Auto-Model Router (v6.1)
// Dedicated module: Auto-Model Routing + 4x Exponential Backoff Retry + Android Hardware Bridge

window.JarvisChat = (() => {
  const SYSTEM_PROMPT =
    "Tum SAURABH JARVIS ho — Saurabh Choudhary (Sarban Agro Vision, Sangaria, Rajasthan) ke personal & business AI assistant. " +
    "Hamesha short, crisp, natural Hinglish/Hindi mein jawab do. Saurabh ko Boss ya Bhai bulao. " +
    "Agar user koi phone command bole (torch on/off, bhajan chalao, volume badhao/kam karo), toh short confirmation do.";

  const history = [];

  // Smart Router: chhote sawal ke liye fast model, bade/technical sawal ke liye heavy model
  function pickModels(text) {
    const heavy = /(code|script|plan|report|excel|gst|calculate|quotation|strategy|analyze|debug|kyun|kaise)/i.test(text) || text.length > 90;
    return heavy
      ? ["gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.5-flash-lite"]
      : ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-3.8-flash"];
  }

  // Instant Android Native Hardware Commands (Zero API wait)
  function tryLocalCommand(text) {
    const q = text.toLowerCase();
    const bridge = window.AndroidJarvis;
    if (!bridge) return null;
    if (/(torch|flash|light).*(on|chalu|jala)/i.test(q) && bridge.toggleTorch) {
      bridge.toggleTorch(true); return "Torch on kar di hai Boss!";
    }
    if (/(torch|flash|light).*(off|band)/i.test(q) && bridge.toggleTorch) {
      bridge.toggleTorch(false); return "Torch band kar di hai Boss!";
    }
    if (/(bhajan|aarti|hanuman chalisa|song|gaana)/i.test(q) && bridge.playYouTube) {
      bridge.playYouTube(text); return "YouTube par chala raha hoon Boss!";
    }
    if (/(volume|awaaz).*(badha|up|zyada|full)/i.test(q) && bridge.adjustVolume) {
      bridge.adjustVolume("up"); return "Volume badha diya hai Boss!";
    }
    if (/(volume|awaaz).*(kam|down|slow)/i.test(q) && bridge.adjustVolume) {
      bridge.adjustVolume("down"); return "Volume kam kar diya hai Boss!";
    }
    return null;
  }

  async function callWithRetry(apiKey, model, contents) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents
    });
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
      if (res.ok) {
        const data = await res.json();
        const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (reply) return { reply, model };
      }
      if ((res.status === 429 || res.status === 503) && attempt < 3) {
        await new Promise(r => setTimeout(r, 800 * Math.pow(2, attempt)));
        continue;
      }
      const errText = await res.text().catch(() => "");
      throw new Error(`${model} HTTP ${res.status}: ${errText.slice(0, 120)}`);
    }
  }

  async function ask(apiKey, userText) {
    const localReply = tryLocalCommand(userText);
    if (localReply) {
      if (window.AndroidJarvis?.speak) window.AndroidJarvis.speak(localReply);
      return { reply: localReply, model: "local-android" };
    }
    if (!apiKey) throw new Error("Settings mein Gemini API Key save karo!");

    history.push({ role: "user", parts: [{ text: userText }] });
    if (history.length > 16) history.splice(0, 2);

    const models = pickModels(userText);
    let lastErr = null;
    for (const model of models) {
      try {
        const res = await callWithRetry(apiKey, model, history);
        history.push({ role: "model", parts: [{ text: res.reply }] });
        if (window.AndroidJarvis?.speak) window.AndroidJarvis.speak(res.reply);
        return res;
      } catch (e) {
        lastErr = e;
        console.warn("[JARVIS-CHAT] Fallback from", model, e.message);
      }
    }
    throw lastErr || new Error("Sabhi models busy hain, 10 sec baad try karo.");
  }

  function clearHistory() { history.length = 0; }
  return { ask, clearHistory };
})();
