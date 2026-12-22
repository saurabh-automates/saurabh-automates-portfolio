// SAURABH JARVIS — Modular Gemini Live Voice & Vision Engine (v6.1)
// Dedicated module: 48kHz->16kHz PCM resampler + 24kHz gapless playback + auto-fallback

window.JarvisLive = (() => {
  const LIVE_MODELS = ["gemini-live-1", "gemini-3.8-live"];
  let ws = null, modelIdx = 0, isLive = false, setupDone = false;
  let micCtx = null, playCtx = null, micStream = null, processor = null;
  let videoStream = null, videoTimer = null, nextPlayTime = 0, activeSources = [];
  let callbacks = {};

  function log(msg) {
    console.log("[JARVIS-LIVE]", msg);
    if (callbacks.onLog) callbacks.onLog(msg);
  }
  function setStatus(state, text) {
    if (callbacks.onStatus) callbacks.onStatus(state, text);
  }

  // Convert any hardware sample rate (48kHz / 44.1kHz) cleanly to 16kHz Int16 PCM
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

  async function startMic() {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      const source = micCtx.createMediaStreamSource(micStream);
      processor = micCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = micCtx.createGain();
      silentGain.gain.value = 0;

      const hwRate = micCtx.sampleRate;
      log(`Mic ON (${hwRate}Hz -> 16kHz)`);

      processor.onaudioprocess = (e) => {
        if (!ws || ws.readyState !== WebSocket.OPEN || !setupDone) return;
        const input = e.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
        const level = Math.min(100, Math.round(Math.sqrt(sumSq / input.length) * 400));
        if (callbacks.onMicLevel) callbacks.onMicLevel(level);

        const pcm16 = downsampleTo16k(input, hwRate);
        ws.send(JSON.stringify({
          realtimeInput: {
            audio: { data: bufferToBase64(pcm16.buffer), mimeType: "audio/pcm;rate=16000" }
          }
        }));
      };
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(micCtx.destination);
    } catch (err) {
      log("Mic error: " + err.message + " (Test Voice button use karo)");
    }
  }

  function connectSocket(apiKey) {
    const model = LIVE_MODELS[modelIdx];
    setupDone = false;
    setStatus("connecting", `Connecting ${model}...`);
    log(`WS opening: ${model}`);

    const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      log("WS open, sending setup...");
      ws.send(JSON.stringify({
        setup: {
          model: `models/${model}`,
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } } }
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: {
            parts: [{
              text: "Tum SAURABH JARVIS ho — Saurabh Choudhary (Sarban Agro Vision, Sangaria, Rajasthan) ke smart personal & business AI assistant. Hamesha short, crisp, natural Hinglish/Hindi mein jawab do. Saurabh ko Boss ya Bhai bulao."
            }]
          }
        }
      }));
    };

    ws.onmessage = async (event) => {
      try {
        const raw = event.data instanceof Blob ? await event.data.text() : event.data;
        const msg = JSON.parse(raw);

        if (msg.setupComplete) {
          setupDone = true;
          setStatus("live", model);
          log(`Setup OK (${model}) — Greeting...`);
          await startMic();
          sendText("Haan Boss, main live hoon, batao kya kaam hai? Sirf yahi ek chhoti line bolo.");
          return;
        }
        const sc = msg.serverContent;
        if (!sc) return;
        if (sc.interrupted) {
          stopPlayback();
          log("Interrupted (Barge-in)");
        }
        if (sc.inputTranscription?.text && callbacks.onUserText) {
          callbacks.onUserText(sc.inputTranscription.text);
        }
        if (sc.outputTranscription?.text && callbacks.onAiText) {
          callbacks.onAiText(sc.outputTranscription.text);
        }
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
      if (isLive && !setupDone && modelIdx < LIVE_MODELS.length - 1) {
        modelIdx++;
        log("Auto-fallback -> " + LIVE_MODELS[modelIdx]);
        connectSocket(apiKey);
      } else if (isLive) {
        setStatus("error", `Closed (${ev.code}): ${ev.reason || "Check API key"}`);
      }
    };
  }

  function start(apiKey, cbs = {}) {
    if (!apiKey) return alert("Pehle Settings mein Gemini API Key save karo!");
    stop();
    callbacks = cbs;
    isLive = true;
    modelIdx = 0;

    // Unlock BOTH AudioContexts synchronously inside click event (Chrome mobile fix)
    const AC = window.AudioContext || window.webkitAudioContext;
    micCtx = new AC();
    playCtx = new AC({ sampleRate: 24000 });
    micCtx.resume();
    playCtx.resume();
    nextPlayTime = playCtx.currentTime;

    connectSocket(apiKey);
  }

  function sendText(text) {
    if (ws && ws.readyState === WebSocket.OPEN && setupDone) {
      ws.send(JSON.stringify({ realtimeInput: { text } }));
      log("Sent text ping");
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
    if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
    if (ws) { try { ws.close(); } catch (e) {} ws = null; }
    if (micCtx) { try { micCtx.close(); } catch (e) {} micCtx = null; }
    if (playCtx) { try { playCtx.close(); } catch (e) {} playCtx = null; }
  }

  return { start, stop, sendText, toggleVision, stopVision };
})();
