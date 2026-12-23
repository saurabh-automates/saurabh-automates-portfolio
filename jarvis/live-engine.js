/* =====================================================================
 * SAURABH JARVIS — Modular Live Voice & Vision Engine (v6.6)
 * 100% matched to jarvis.html signature:
 *   JarvisLive.start(apiKey, { onStatus, onLog, onMicLevel, onUserText, onAiText })
 * Features:
 *  - Model Auto-Fallback: gemini-live-1 -> gemini-4-live -> gemini-3.8-live
 *  - Silent 1006 Auto-Reconnect (up to 3x) with exponential backoff
 *  - 48kHz -> 16kHz PCM mic + live Mic Level meter + 24kHz gapless playback
 *  - Permanent Local Memory & Reminders auto-loaded into systemInstruction
 *  - Native Android ScreenShare pipe: JarvisLive.sendFrame(b64)
 *  - Front <-> Back Camera Flip: JarvisLive.flipCamera(videoEl)
 *  - Function Calling Hook (JarvisLiveTools) + Barge-in Interrupt
 * ===================================================================== */

(function () {
  "use strict";

  const LIVE_MODELS = [
    "models/gemini-live-1",
    "models/gemini-4-live",
    "models/gemini-3.8-live"
  ];

  const WS_BASE =
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

  // Persistent module-level audio graph refs (prevents Chrome/WebView GC killing mic)
  let ws = null;
  let audioCtx = null;
  let outCtx = null;
  let micStream = null;
  let micSource = null;
  let processor = null;
  let silentGain = null;

  // Playback queue state
  let nextPlayTime = 0;
  let activeSources = [];

  // Vision / Camera / Screen state
  let visionMode = null; // null | "cam" | "screen"
  let camFacing = "environment"; // "environment" (back) | "user" (front)
  let visionStream = null;
  let visionTimer = null;
  let visionCanvas = null;
  let activeVideoEl = null;
  let nativeScreenActive = false;

  // Session state
  let activeApiKey = "";
  let running = false;
  let manualStop = false;
  let modelIdx = 0;
  let reconnectCount = 0;
  const MAX_RECONNECTS = 3;

  // UI callbacks matching jarvis.html
  let cbs = {
    onStatus: null,    // (state, txt) => void
    onLog: null,       // (msg) => void
    onMicLevel: null,  // (0..100) => void
    onUserText: null,  // (text) => void
    onAiText: null     // (text) => void
  };

  function setStatus(state, txt) {
    try {
      if (typeof cbs.onStatus === "function") cbs.onStatus(state, txt);
    } catch (_) {}
  }

  function setLog(msg) {
    try {
      if (typeof cbs.onLog === "function") cbs.onLog(msg);
    } catch (_) {}
  }

  function setMicLevel(lvl) {
    try {
      if (typeof cbs.onMicLevel === "function") cbs.onMicLevel(lvl);
    } catch (_) {}
  }

  function getApiKey() {
    if (activeApiKey) return activeApiKey.trim();
    return (
      localStorage.getItem("jarvis_api_key") ||
      localStorage.getItem("jarvis_gemini_key") ||
      localStorage.getItem("gemini_api_key") ||
      ""
    ).trim();
  }

  function hasNativeScreenShare() {
    return (
      window.AndroidJarvis &&
      typeof window.AndroidJarvis.startScreenShare === "function" &&
      typeof window.AndroidJarvis.stopScreenShare === "function"
    );
  }

  function buildMemoryBlock() {
    const lines = [];
    try {
      const mem = JSON.parse(localStorage.getItem("jarvis_local_memory") || "[]");
      if (Array.isArray(mem) && mem.length) {
        lines.push("SAVED USER MEMORY:");
        mem.slice(-25).forEach((m) => {
          const txt = typeof m === "string" ? m : m.value || m.text || JSON.stringify(m);
          lines.push("- " + txt);
        });
      }
    } catch (_) {}

    try {
      const rem = JSON.parse(localStorage.getItem("jarvis_local_reminders") || "[]");
      if (Array.isArray(rem) && rem.length) {
        lines.push("SAVED REMINDERS:");
        rem.slice(-15).forEach((r) => {
          const txt = typeof r === "string" ? r : r.text || r.title || JSON.stringify(r);
          lines.push("- " + txt);
        });
      }
    } catch (_) {}

    return lines.length ? "\n\n" + lines.join("\n") : "";
  }

  function buildSystemInstruction() {
    const base =
      "You are SAURABH JARVIS, the ultra-fast personal AI assistant of Saurabh Choudhary " +
      "(Sarban Agro Vision, Sangaria, Rajasthan, and Saurabh Automates). " +
      "Speak natural, concise Hinglish/Hindi like a smart trusted brother. " +
      "Use tools whenever asked for torch, volume, YouTube, WhatsApp, calls, memory, reminders, or leads. " +
      "When camera or screen frames arrive, describe and help with what you see clearly and concisely.";
    return base + buildMemoryBlock();
  }

  function getToolDeclarations() {
    if (window.JarvisLiveTools && typeof window.JarvisLiveTools.getDeclarations === "function") {
      return window.JarvisLiveTools.getDeclarations();
    }
    return [];
  }

  // Synchronous click-gesture AudioContext unlock (fixes silent mic on mobile WebView)
  function ensureAudioContexts() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!audioCtx || audioCtx.state === "closed") audioCtx = new AC();
    if (!outCtx || outCtx.state === "closed") outCtx = new AC({ sampleRate: 24000 });
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    if (outCtx.state === "suspended") outCtx.resume().catch(() => {});
  }

  function floatTo16BitPCM(float32) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  function downsampleTo16k(buffer, inputRate) {
    if (inputRate === 16000) return buffer;
    const ratio = inputRate / 16000;
    const newLen = Math.round(buffer.length / ratio);
    const result = new Float32Array(newLen);
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < result.length) {
      const nextOffset = Math.round((offsetResult + 1) * ratio);
      let accum = 0;
      let count = 0;
      for (let i = offsetBuffer; i < nextOffset && i < buffer.length; i++) {
        accum += buffer[i];
        count++;
      }
      result[offsetResult] = count ? accum / count : 0;
      offsetResult++;
      offsetBuffer = nextOffset;
    }
    return result;
  }

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function stopPlayback() {
    activeSources.forEach((src) => {
      try { src.stop(); } catch (_) {}
    });
    activeSources = [];
    if (outCtx) nextPlayTime = outCtx.currentTime;
    if (running) setStatus("live", LIVE_MODELS[modelIdx].replace("models/", ""));
  }

  function playPcm24k(base64) {
    if (!outCtx || !base64) return;
    if (outCtx.state === "suspended") outCtx.resume().catch(() => {});

    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const pcm16 = new Int16Array(bytes.buffer);
    if (!pcm16.length) return;

    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) float32[i] = pcm16[i] / 32768;

    const audioBuf = outCtx.createBuffer(1, float32.length, 24000);
    audioBuf.getChannelData(0).set(float32);

    const src = outCtx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(outCtx.destination);

    const now = outCtx.currentTime;
    if (nextPlayTime < now + 0.02) nextPlayTime = now + 0.04;
    src.start(nextPlayTime);
    nextPlayTime += audioBuf.duration;

    activeSources.push(src);
    setStatus("speaking", "JARVIS Speaking...");
    src.onended = () => {
      activeSources = activeSources.filter((s) => s !== src);
      if (!activeSources.length && running) {
        setStatus("live", LIVE_MODELS[modelIdx].replace("models/", ""));
      }
    };
  }

  async function startMic() {
    if (micStream) return;
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
    micSource = audioCtx.createMediaStreamSource(micStream);
    processor = audioCtx.createScriptProcessor(4096, 1, 1);
    silentGain = audioCtx.createGain();
    silentGain.gain.value = 0;

    processor.onaudioprocess = (e) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const input = e.inputBuffer.getChannelData(0);

      // Live RMS mic level for green bar
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const rms = Math.sqrt(sum / input.length);
      setMicLevel(Math.min(100, Math.round(rms * 420)));

      const down = downsampleTo16k(input, audioCtx.sampleRate);
      const pcm = floatTo16BitPCM(down);
      const b64 = arrayBufferToBase64(pcm.buffer);
      ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: "audio/pcm;rate=16000",
              data: b64
            }
          }
        })
      );
    };

    micSource.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(audioCtx.destination);
    setLog("Mic Live — Bolo Boss!");
  }

  function stopMic() {
    try {
      if (processor) processor.disconnect();
      if (micSource) micSource.disconnect();
      if (silentGain) silentGain.disconnect();
      if (micStream) micStream.getTracks().forEach((t) => t.stop());
    } catch (_) {}
    processor = null;
    micSource = null;
    silentGain = null;
    micStream = null;
    setMicLevel(0);
  }

  // Direct JPEG frame sender — used by Camera Canvas AND Native Android ScreenShareService
  function sendFrame(rawB64) {
    if (!ws || ws.readyState !== WebSocket.OPEN || !rawB64) return false;
    const clean = String(rawB64).replace(/^data:image\/[a-zA-Z]+;base64,/, "").trim();
    if (!clean) return false;
    try {
      ws.send(
        JSON.stringify({
          realtimeInput: {
            video: {
              mimeType: "image/jpeg",
              data: clean
            }
          }
        })
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  function startFrameLoop(videoEl) {
    if (visionTimer) clearInterval(visionTimer);
    if (!visionCanvas) visionCanvas = document.createElement("canvas");
    const ctx = visionCanvas.getContext("2d");

    visionTimer = setInterval(() => {
      if (!videoEl || videoEl.readyState < 2 || !ws || ws.readyState !== WebSocket.OPEN) return;
      const vw = videoEl.videoWidth || 640;
      const vh = videoEl.videoHeight || 480;
      const maxW = 768;
      const scale = vw > maxW ? maxW / vw : 1;
      visionCanvas.width = Math.round(vw * scale);
      visionCanvas.height = Math.round(vh * scale);
      ctx.drawImage(videoEl, 0, 0, visionCanvas.width, visionCanvas.height);
      sendFrame(visionCanvas.toDataURL("image/jpeg", 0.65));
    }, 1000);
  }

  function stopVision() {
    if (visionTimer) { clearInterval(visionTimer); visionTimer = null; }
    if (visionStream) {
      try { visionStream.getTracks().forEach((t) => t.stop()); } catch (_) {}
      visionStream = null;
    }
    if (activeVideoEl) {
      try {
        activeVideoEl.srcObject = null;
        activeVideoEl.style.display = "none";
      } catch (_) {}
    }
    if (nativeScreenActive && hasNativeScreenShare()) {
      try { window.AndroidJarvis.stopScreenShare(); } catch (_) {}
    }
    nativeScreenActive = false;
    visionMode = null;
  }

  async function startCamera(videoEl, facing) {
    if (facing) camFacing = facing;
    if (visionStream) {
      try { visionStream.getTracks().forEach((t) => t.stop()); } catch (_) {}
      visionStream = null;
    }
    if (nativeScreenActive && hasNativeScreenShare()) {
      try { window.AndroidJarvis.stopScreenShare(); } catch (_) {}
      nativeScreenActive = false;
    }

    visionStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: camFacing } },
      audio: false
    });
    activeVideoEl = videoEl || activeVideoEl;
    if (activeVideoEl) {
      activeVideoEl.srcObject = visionStream;
      activeVideoEl.style.display = "block";
      activeVideoEl.style.transform = camFacing === "user" ? "scaleX(-1)" : "none";
      await activeVideoEl.play().catch(() => {});
      startFrameLoop(activeVideoEl);
    }
    visionMode = "cam";
    setLog(camFacing === "user" ? "Front Camera Live" : "Back Camera Live");
  }

  async function toggleVision(mode, videoEl) {
    if (videoEl) activeVideoEl = videoEl;

    if (!mode) {
      stopVision();
      setLog("Vision OFF");
      return null;
    }

    if (mode === "cam") {
      try {
        await startCamera(activeVideoEl, camFacing);
        return "cam";
      } catch (err) {
        setLog("Camera error: " + (err && err.message ? err.message : err));
        return null;
      }
    }

    if (mode === "screen") {
      if (visionStream) {
        visionStream.getTracks().forEach((t) => t.stop());
        visionStream = null;
      }
      if (visionTimer) { clearInterval(visionTimer); visionTimer = null; }
      if (activeVideoEl) activeVideoEl.style.display = "none";

      // Inside Android APK -> Native MediaProjection ScreenShareService
      if (hasNativeScreenShare()) {
        try {
          nativeScreenActive = true;
          visionMode = "screen";
          window.AndroidJarvis.startScreenShare();
          setLog("Native Screen Share ON — Allow permission");
          return "screen";
        } catch (err) {
          nativeScreenActive = false;
          visionMode = null;
          setLog("Screen Share error: " + (err && err.message ? err.message : err));
          return null;
        }
      }

      // Fallback on PC Chrome -> getDisplayMedia
      try {
        visionStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        if (activeVideoEl) {
          activeVideoEl.srcObject = visionStream;
          activeVideoEl.style.display = "block";
          activeVideoEl.style.transform = "none";
          await activeVideoEl.play().catch(() => {});
          startFrameLoop(activeVideoEl);
        }
        visionStream.getVideoTracks()[0].onended = () => stopVision();
        visionMode = "screen";
        setLog("Screen Share Live");
        return "screen";
      } catch (_) {
        setLog("Screen Share cancelled");
        return null;
      }
    }

    return null;
  }

  async function flipCamera(videoEl) {
    camFacing = camFacing === "environment" ? "user" : "environment";
    if (videoEl) activeVideoEl = videoEl;
    if (visionMode === "cam") {
      try {
        await startCamera(activeVideoEl, camFacing);
      } catch (err) {
        setLog("Flip error: " + (err && err.message ? err.message : err));
      }
    } else {
      setLog("Camera set: " + (camFacing === "user" ? "Front" : "Back"));
    }
    return camFacing;
  }

  async function handleToolCall(toolCall) {
    const calls = (toolCall && toolCall.functionCalls) || [];
    const responses = [];
    for (const c of calls) {
      let result = { ok: false, error: "Tool handler unavailable" };
      try {
        if (window.JarvisLiveTools) {
          if (typeof window.JarvisLiveTools.execute === "function") {
            result = await window.JarvisLiveTools.execute(c.name, c.args || {});
          } else if (typeof window.JarvisLiveTools.executeTool === "function") {
            result = await window.JarvisLiveTools.executeTool(c.name, c.args || {});
          }
        }
      } catch (e) {
        result = { ok: false, error: String(e && e.message ? e.message : e) };
      }
      responses.push({ id: c.id, name: c.name, response: { result } });
    }
    if (ws && ws.readyState === WebSocket.OPEN && responses.length) {
      ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
    }
  }

  function sendSetup() {
    const tools = getToolDeclarations();
    const setupMsg = {
      setup: {
        model: LIVE_MODELS[modelIdx] || LIVE_MODELS[0],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Aoede" } }
          }
        },
        systemInstruction: {
          parts: [{ text: buildSystemInstruction() }]
        },
        realtimeInputConfig: {
          automaticActivityDetection: {
            disabled: false,
            startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
            endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
            prefixPaddingMs: 80,
            silenceDurationMs: 450
          }
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {}
      }
    };
    if (tools && tools.length) {
      setupMsg.setup.tools = [{ functionDeclarations: tools }];
    }
    ws.send(JSON.stringify(setupMsg));
  }

  function connectSocket() {
    const key = getApiKey();
    if (!key) {
      setStatus("error", "No API Key");
      setLog("Settings mein Gemini API key daalo!");
      running = false;
      return;
    }

    const shortModel = LIVE_MODELS[modelIdx].replace("models/", "");
    setStatus("", "Connecting...");
    setLog("Connecting to " + shortModel + "...");
    ws = new WebSocket(`${WS_BASE}?key=${encodeURIComponent(key)}`);

    ws.onopen = () => {
      setLog("Socket open, sending setup...");
      sendSetup();
    };

    ws.onmessage = async (event) => {
      try {
        const raw = typeof event.data === "string" ? event.data : await event.data.text();
        const msg = JSON.parse(raw);

        if (msg.setupComplete) {
          reconnectCount = 0;
          setStatus("live", shortModel);
          if (typeof cbs.onAiText === "function") cbs.onAiText("JARVIS Live ON — Bolo Boss!");
          await startMic();
          return;
        }

        if (msg.toolCall) {
          handleToolCall(msg.toolCall);
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) stopPlayback();

        if (sc.inputTranscription && sc.inputTranscription.text) {
          if (typeof cbs.onUserText === "function") cbs.onUserText(sc.inputTranscription.text);
        }
        if (sc.outputTranscription && sc.outputTranscription.text) {
          if (typeof cbs.onAiText === "function") cbs.onAiText(sc.outputTranscription.text);
        }

        const parts = (sc.modelTurn && sc.modelTurn.parts) || [];
        for (const p of parts) {
          if (p.inlineData && p.inlineData.data && String(p.inlineData.mimeType || "").startsWith("audio/")) {
            playPcm24k(p.inlineData.data);
          } else if (p.text && typeof cbs.onAiText === "function") {
            cbs.onAiText(p.text);
          }
        }
      } catch (_) {}
    };

    ws.onerror = () => {
      setLog("WebSocket error — retrying...");
    };

    ws.onclose = (ev) => {
      ws = null;
      if (manualStop || !running) {
        setStatus("", "Closed");
        return;
      }

      if (reconnectCount < MAX_RECONNECTS) {
        reconnectCount++;
        if (ev && ev.code !== 1006 && modelIdx < LIVE_MODELS.length - 1) {
          modelIdx++;
        }
        const delay = 800 * Math.pow(2, reconnectCount - 1);
        setStatus("", `Reconnecting (${reconnectCount}/${MAX_RECONNECTS})...`);
        setLog(`WS closed (${ev ? ev.code : 0}) — Auto-reconnecting...`);
        setTimeout(() => {
          if (running && !manualStop) connectSocket();
        }, delay);
        return;
      }

      running = false;
      stopMic();
      stopVision();
      setStatus("error", `Closed (${ev ? ev.code : 0})`);
      setLog("Connection closed — Tap Close & Live again");
    };
  }

  function start(keyOrCallbacks, maybeCallbacks) {
    if (typeof keyOrCallbacks === "string") {
      activeApiKey = keyOrCallbacks.trim();
      if (maybeCallbacks && typeof maybeCallbacks === "object") Object.assign(cbs, maybeCallbacks);
    } else if (keyOrCallbacks && typeof keyOrCallbacks === "object") {
      if (keyOrCallbacks.apiKey) activeApiKey = String(keyOrCallbacks.apiKey).trim();
      Object.assign(cbs, keyOrCallbacks);
    }

    ensureAudioContexts(); // MUST run synchronously inside click gesture
    manualStop = false;
    running = true;
    modelIdx = 0;
    reconnectCount = 0;
    connectSocket();
  }

  function stop() {
    manualStop = true;
    running = false;
    stopPlayback();
    stopMic();
    stopVision();
    if (ws) {
      try { ws.close(); } catch (_) {}
      ws = null;
    }
    setStatus("", "Closed");
    setLog("Ready");
  }

  function sendText(text) {
    if (!ws || ws.readyState !== WebSocket.OPEN || !text) return false;
    ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: String(text) }] }],
          turnComplete: true
        }
      })
    );
    return true;
  }

  window.JarvisLive = {
    start,
    stop,
    isActive: () => running,
    isLive: () => running,
    toggleVision,
    stopVision,
    flipCamera,
    getCameraFacing: () => camFacing,
    sendFrame,
    sendText
  };
})();
