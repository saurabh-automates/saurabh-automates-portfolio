// SAURABH JARVIS — Modular Gemini Live Voice & Vision Engine (v6.4 Memory + Auto-Reconnect)
// Fixes: Permanent Memory/Reminder auto-load + Silent 1006 Auto-Reconnect + High VAD + Live Tools

window.JarvisLive = (() => {
  const LIVE_MODELS = ["gemini-live-1", "gemini-4-live", "gemini-3.8-live"];
  let ws = null, modelIdx = 0, isLive = false, setupDone = false;
  let micCtx = null, playCtx = null, micStream = null;
  let micSource = null, processor = null, silentGain = null;
  let videoStream = null, videoTimer = null, nextPlayTime = 0, activeSources = [];
  let txCount = 0, peakVol = 0, lastLogTs = 0, hwRate = 16000;
  let reconnectTries = 0, activeApiKey = "";
  let callbacks = {};

  function log(msg) {
    console.log("[JARVIS-LIVE]", msg);
    if (callbacks.onLog) callbacks.onLog(msg);
  }
  function setStatus(state, text) {
    if (callbacks.onStatus) callbacks.onStatus(state, text);
  }

  function buildMemoryBlock() {
    try {
      const mem = JSON.parse(localStorage.getItem("jarvis_local_memory") || "[]")
        .slice(0, 15).map(m => "- " + m.fact).join("\n");
      const rem = JSON.parse(localStorage.getItem("jarvis_local_reminders") || "[]")
        .slice(0, 10).map(r => "- " + r.text).join("\n");
      return (mem ? `\nSaved Memories:\n${mem}` : "") + (rem ? `\nSaved Reminders:\n${rem}` : "");
    } catch (_) { return ""; }
  }

  function downsampleTo16k(input, inRate) {
    if (inRate === 16000) {
      const out = new Int16Array(input.length);
      for (let i = 0; i < input.length; i++) {
        const s = Math.max(-1, Math.min(1, input[i]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }
      return out;
    }
    const ratio = inRate / 16000;
    const newLen = Math.round(input.length / ratio);
    const out = new Int16Array(newLen);
    let offsetResult = 0, offsetBuffer = 0;
    while (offsetResult < newLen) {
      const nextOffset = Math.round((offsetResult + 1) * ratio);
      let sum = 0, count = 0;
      for (let i = offsetBuffer; i < nextOffset && i < input.length; i++) {
        sum += input[i]; count++;
      }
      const s = Math.max(-1, Math.min(1, count ? sum / count : 0));
      out[offsetResult] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      offsetResult++; offsetBuffer = nextOffset;
    }
    return out;
  }

  function bufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function stopPlayback() {
    activeSources.forEach(src => { try { src.stop(); } catch (e) {} });
    activeSources = [];
    if (playCtx) nextPlayTime = playCtx.currentTime;
  }

  function playPcm24k(base64Data) {
    if (!playCtx) return;
    if (playCtx.state === "suspended") playCtx.resume();
    const bin = atob(base64Data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;

    const audioBuf = playCtx.createBuffer(1, float32.length, 24000);
    audioBuf.copyToChannel(float32, 0);
    const src = playCtx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(playCtx.destination);
    const now = playCtx.currentTime;
    if (nextPlayTime < now) nextPlayTime = now + 0.04;
    src.start(nextPlayTime);
    nextPlayTime += audioBuf.duration;
    activeSources.push(src);
    src.onended = () => { activeSources = activeSources.filter(x => x !== src); };
  }

  async function initMicImmediately() {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
      await micCtx.resume();
      hwRate = micCtx.sampleRate;
      micSource = micCtx.createMediaStreamSource(micStream);
      processor = micCtx.createScriptProcessor(4096, 1, 1);
      silentGain = micCtx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (e) => {
        if (!isLive) return;
        const input = e.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
        const level = Math.min(100, Math.round(Math.sqrt(sumSq / input.length) * 500));
        if (level > peakVol) peakVol = level;
        if (callbacks.onMicLevel) callbacks.onMicLevel(level);

        if (ws && ws.readyState === WebSocket.OPEN && setupDone) {
          const pcm16 = downsampleTo16k(input, hwRate);
          ws.send(JSON.stringify({
            realtimeInput: {
              audio: { data: bufferToBase64(pcm16.buffer), mimeType: "audio/pcm;rate=16000" }
            }
          }));
          txCount++;
          const now = Date.now();
          if (now - lastLogTs > 800) {
            log(`Mic ${hwRate}Hz->16k | TX: ${txCount} | Vol: ${peakVol}%`);
            peakVol = 0; lastLogTs = now;
          }
        }
      };

      micSource.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(micCtx.destination);
      log(`Mic Ready (${hwRate}Hz -> 16kHz)`);
    } catch (err) {
      log("Mic blocked: " + err.message);
    }
  }

  function connectSocket(apiKey, isReconnect = false) {
    const model = LIVE_MODELS[modelIdx];
    setupDone = false;
    setStatus("connecting", isReconnect ? `Reconnecting ${model}...` : `Connecting ${model}...`);
    log(isReconnect ? `Auto-reconnecting: ${model}` : `WS opening: ${model}`);

    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      log("WS open, sending setup...");
      const memBlock = buildMemoryBlock();
      const setupPayload = {
        model: `models/${model}`,
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } } }
        },
        realtimeInputConfig: {
          automaticActivityDetection: {
            startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
            endOfSpeechSensitivity: "END_SENSITIVITY_HIGH"
          }
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        systemInstruction: {
          parts: [{
            text: "Tum SAURABH JARVIS ho — Saurabh Choudhary (Sarban Agro Vision, Sangaria, Rajasthan) ke smart personal & business AI assistant. Hamesha short, crisp, natural Hinglish/Hindi mein jawab do. Saurabh ko Boss ya Bhai bulao. Jab user torch, bhajan/YouTube, volume, whatsapp, call, memory, reminder ya leads bole, toh turant apna tool call karo." + memBlock
          }]
        }
      };
      if (window.JarvisLiveTools?.declarations?.length) {
        setupPayload.tools = [{ functionDeclarations: window.JarvisLiveTools.declarations }];
      }
      ws.send(JSON.stringify({ setup: setupPayload }));
    };

    ws.onmessage = async (event) => {
      try {
        const raw = event.data instanceof Blob ? await event.data.text() : event.data;
        const msg = JSON.parse(raw);

        if (msg.setupComplete) {
          setupDone = true;
          reconnectTries = 0;
          setStatus("live", model);
          log(`LIVE (${model}) — Boliye Boss!`);
          if (micCtx && micCtx.state === "suspended") micCtx.resume();
          if (!isReconnect) {
            sendText("Haan Boss, main sun raha hoon, boliye! Sirf yahi ek chhoti line bolo.");
          }
          return;
        }

        if (msg.toolCall?.functionCalls && window.JarvisLiveTools?.execute) {
          const functionResponses = [];
          for (const fc of msg.toolCall.functionCalls) {
            log(`Action: ${fc.name}...`);
            const result = await window.JarvisLiveTools.execute(fc.name, fc.args || {});
            functionResponses.push({ id: fc.id, name: fc.name, response: result });
          }
          ws.send(JSON.stringify({ toolResponse: { functionResponses } }));
          log("Action done!");
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;
        if (sc.interrupted) { stopPlayback(); log("Barge-in detected"); }
        if (sc.inputTranscription?.text && callbacks.onUserText) callbacks.onUserText(sc.inputTranscription.text);
        if (sc.outputTranscription?.text && callbacks.onAiText) callbacks.onAiText(sc.outputTranscription.text);
        if (sc.modelTurn?.parts) {
          for (const part of sc.modelTurn.parts) {
            if (part.inlineData?.data && part.inlineData.mimeType?.startsWith("audio/pcm")) {
              setStatus("speaking", model);
              playPcm24k(part.inlineData.data);
            }
          }
        }
        if (sc.turnComplete) setStatus("live", model);
      } catch (e) {
        log("Parse err: " + e.message);
      }
    };

    ws.onerror = () => log("WS error on " + model);

    ws.onclose = (ev) => {
      log(`WS closed (${ev.code}) ${ev.reason || ""}`);
      if (!isLive) return;
      if (!setupDone && modelIdx < LIVE_MODELS.length - 1) {
        modelIdx++;
        log("Fallback -> " + LIVE_MODELS[modelIdx]);
        connectSocket(activeApiKey, false);
        return;
      }
      if (reconnectTries < 3) {
        reconnectTries++;
        log(`Network blink — reconnecting (${reconnectTries}/3)...`);
        setTimeout(() => { if (isLive) connectSocket(activeApiKey, true); }, 1000);
        return;
      }
      setStatus("error", `Closed (${ev.code}): ${ev.reason || "Network drop, tap Close & Live again"}`);
    };
  }

  async function start(apiKey, cbs = {}) {
    if (!apiKey) return alert("Pehle Settings mein Gemini API Key save karo!");
    stop();
    callbacks = cbs;
    activeApiKey = apiKey;
    isLive = true;
    modelIdx = 0;
    reconnectTries = 0;
    txCount = 0;

    const AC = window.AudioContext || window.webkitAudioContext;
    micCtx = new AC();
    playCtx = new AC({ sampleRate: 24000 });
    micCtx.resume();
    playCtx.resume();
    nextPlayTime = playCtx.currentTime;

    await initMicImmediately();
    if (isLive) connectSocket(activeApiKey, false);
  }

  function sendText(text) {
    if (ws && ws.readyState === WebSocket.OPEN && setupDone) {
      ws.send(JSON.stringify({ realtimeInput: { text } }));
    }
  }

  async function toggleVision(mode, videoEl) {
    stopVision();
    if (!mode) return;
    try {
      videoStream = mode === "screen"
        ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 2 } })
        : await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      videoEl.srcObject = videoStream;
      videoEl.style.display = "block";
      const canvas = document.createElement("canvas");
      canvas.width = 640; canvas.height = 360;
      const ctx = canvas.getContext("2d");
      videoTimer = setInterval(() => {
        if (!ws || ws.readyState !== WebSocket.OPEN || !setupDone) return;
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        const b64 = canvas.toDataURL("image/jpeg", 0.65).split(",")[1];
        ws.send(JSON.stringify({ realtimeInput: { video: { data: b64, mimeType: "image/jpeg" } } }));
      }, 1000);
      log("Vision ON: " + mode);
    } catch (e) {
      log("Vision err: " + e.message);
    }
  }

  function stopVision() {
    if (videoTimer) { clearInterval(videoTimer); videoTimer = null; }
    if (videoStream) { videoStream.getTracks().forEach(t => t.stop()); videoStream = null; }
  }

  function stop() {
    isLive = false; setupDone = false;
    stopPlayback(); stopVision();
    if (processor) { try { processor.disconnect(); } catch (e) {} processor = null; }
    if (micSource) { try { micSource.disconnect(); } catch (e) {} micSource = null; }
    if (silentGain) { try { silentGain.disconnect(); } catch (e) {} silentGain = null; }
    if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
    if (ws) { try { ws.close(); } catch (e) {} ws = null; }
    if (micCtx) { try { micCtx.close(); } catch (e) {} micCtx = null; }
    if (playCtx) { try { playCtx.close(); } catch (e) {} playCtx = null; }
  }

  return { start, stop, sendText, toggleVision, stopVision };
})();
