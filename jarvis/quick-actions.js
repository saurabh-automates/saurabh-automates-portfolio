// SAURABH JARVIS — Module 1: Quick Action Bar + 24/7 Wake-Word + Permissions Hub (v6.6)

(() => {
  function initQuickActions() {
    const header = document.querySelector("header");
    const chatForm = document.getElementById("chatForm");
    const userInput = document.getElementById("userInput");
    const sendBtn = document.getElementById("sendBtn");
    if (!header || !chatForm || !userInput || !sendBtn) return;

    const style = document.createElement("style");
    style.textContent = `
      #quickBar {
        display: flex; gap: 8px; padding: 8px 12px; overflow-x: auto;
        background: #0b1220; border-bottom: 1px solid #1e293b;
        scrollbar-width: none; -webkit-overflow-scrolling: touch;
      }
      #quickBar::-webkit-scrollbar { display: none; }
      .q-chip {
        flex-shrink: 0; background: #1e293b; color: #e2e8f0;
        border: 1px solid #334155; border-radius: 99px;
        padding: 6px 12px; font-size: 12px; font-weight: 600;
        cursor: pointer; white-space: nowrap; transition: 0.15s;
      }
      .q-chip:active, .q-chip.active { background: #0284c7; border-color: #38bdf8; color: #fff; }
      .q-chip.wake-on { background: #16a34a; border-color: #4ade80; color: #fff; }
      #chatMicBtn {
        background: #1e293b; color: #38bdf8; border: 1px solid #334155;
        border-radius: 12px; padding: 0 13px; font-size: 17px; flex-shrink: 0;
      }
      #chatMicBtn.listening { background: #ef4444; color: #fff; border-color: #f87171; }
      #permModal {
        position: fixed; inset: 0; background: rgba(0,0,0,0.8);
        display: none; align-items: center; justify-content: center; z-index: 70; padding: 16px;
      }
      .perm-box {
        background: #0f172a; border: 1px solid #334155; border-radius: 16px;
        padding: 18px; width: 100%; max-width: 380px; display: flex; flex-direction: column; gap: 8px;
      }
      .perm-btn {
        background: #1e293b; color: #e2e8f0; border: 1px solid #334155;
        border-radius: 10px; padding: 10px 12px; font-size: 13px; text-align: left; cursor: pointer;
      }
    `;
    document.head.appendChild(style);

    function triggerChat(promptText) {
      userInput.value = promptText;
      chatForm.dispatchEvent(new Event("submit", { cancelable: true }));
    }

    function showLocalNote(text) {
      const chat = document.getElementById("chat");
      if (!chat) return;
      const d = document.createElement("div");
      d.className = "msg ai";
      d.textContent = text;
      chat.appendChild(d);
      chat.scrollTop = chat.scrollHeight;
    }

    const permModal = document.createElement("div");
    permModal.id = "permModal";
    permModal.innerHTML = `
      <div class="perm-box">
        <h3 style="color:#38bdf8;margin-bottom:4px;">🔐 JARVIS Permissions Hub</h3>
        <button class="perm-btn" data-p="overlay">🫧 Draw Over Other Apps (Floating Bubble)</button>
        <button class="perm-btn" data-p="battery">🔋 Battery Unrestricted (24-Hr Live)</button>
        <button class="perm-btn" data-p="assistant">⚡ Power Button Default Assistant</button>
        <button class="perm-btn" data-p="accessibility">👁️ Accessibility (Screen Reading)</button>
        <button class="perm-btn" data-p="notifications">🔔 Notification Access (WhatsApp/SMS)</button>
        <button class="perm-btn" data-p="write_settings">⚙️ Modify System Settings</button>
        <button class="perm-btn" data-p="usage_stats">📊 App Usage Stats Access</button>
        <button class="perm-btn" data-p="device_admin">🛡️ Device Admin / Security Settings</button>
        <button class="perm-btn" id="closePermModal" style="background:#ef4444;color:#fff;text-align:center;">Close</button>
      </div>
    `;
    document.body.appendChild(permModal);
    permModal.querySelectorAll("[data-p]").forEach(btn => {
      btn.onclick = () => {
        if (window.AndroidJarvis?.openPermissionSettings) window.AndroidJarvis.openPermissionSettings(btn.dataset.p);
        else showLocalNote("Permissions Hub phone ke v4.2-PRO APK mein khulta hai Boss!");
      };
    });
    document.getElementById("closePermModal").onclick = () => { permModal.style.display = "none"; };

    let wakeOn = false;
    let bubbleOn = false;
    let torchOn = false;
    const actions = [
      {
        label: "🎤 24/7 Hey Jarvis",
        run: (btn) => {
          if (!window.AndroidJarvis?.startWakeWord) return showLocalNote("24/7 Wake-Word sirf v4.2-PRO APK mein chalta hai Boss!");
          if (!wakeOn) {
            const ok = window.AndroidJarvis.startWakeWord();
            if (ok) {
              wakeOn = true;
              btn.classList.add("wake-on");
              btn.textContent = "🟢 Hey Jarvis ON";
              showLocalNote("24/7 Offline 'Hey Jarvis' ON! Pehli baar model load hone mein 5 sec lagenge. Phir screen off ho ya dusra app, 'Hey Jarvis' bolte hi khul jayega!");
            } else {
              showLocalNote("Pehle Mic permission Allow karo Boss!");
            }
          } else {
            window.AndroidJarvis.stopWakeWord();
            wakeOn = false;
            btn.classList.remove("wake-on");
            btn.textContent = "🎤 24/7 Hey Jarvis";
            showLocalNote("24/7 'Hey Jarvis' OFF kar diya hai Boss!");
          }
        }
      },
      {
        label: "🫧 Bubble",
        run: (btn) => {
          if (!window.AndroidJarvis?.startBubble) return showLocalNote("Bubble sirf APK mein chalta hai Boss!");
          if (!bubbleOn) {
            const ok = window.AndroidJarvis.startBubble();
            if (ok) { bubbleOn = true; btn.classList.add("active"); btn.textContent = "🫧 Bubble ON"; showLocalNote("Floating Bubble ON!"); }
            else showLocalNote("Pehle 'Draw over other apps' allow karo Boss!");
          } else {
            window.AndroidJarvis.stopBubble();
            bubbleOn = false; btn.classList.remove("active"); btn.textContent = "🫧 Bubble";
            showLocalNote("Floating Bubble OFF!");
          }
        }
      },
      {
        label: "🔄 Refresh",
        run: () => window.AndroidJarvis?.refreshApp ? window.AndroidJarvis.refreshApp() : location.reload(true)
      },
      {
        label: "📱 Open App",
        run: () => {
          const name = prompt("Kaunsa app kholna hai? (e.g. WhatsApp, Vyapar, YouTube, Instagram)");
          if (!name) return;
          if (window.AndroidJarvis?.openApp) {
            const r = window.AndroidJarvis.openApp(name);
            showLocalNote(r.startsWith("OK:") ? `Opening ${r.slice(3)} Boss!` : `App "${name}" nahi mila Boss.`);
          } else showLocalNote("Open App phone APK par kaam karta hai Boss!");
        }
      },
      { label: "🔐 Permissions", run: () => { permModal.style.display = "flex"; } },
      {
        label: "🔦 Torch",
        run: (btn) => {
          torchOn = !torchOn;
          btn.classList.toggle("active", torchOn);
          btn.textContent = torchOn ? "🔦 Torch ON" : "🔦 Torch";
          if (window.AndroidJarvis?.toggleTorch) {
            window.AndroidJarvis.toggleTorch(torchOn);
            showLocalNote(torchOn ? "Torch ON kar di hai Boss!" : "Torch OFF kar di hai Boss!");
          }
        }
      },
      {
        label: "🕉️ Bhajan",
        run: () => {
          if (window.AndroidJarvis?.playYouTube) window.AndroidJarvis.playYouTube("Hanuman Chalisa Gulshan Kumar");
          else window.open("https://www.youtube.com/results?search_query=Hanuman+Chalisa", "_blank");
        }
      },
      { label: "📋 Leads", run: () => window.JarvisCloud?.showLeads?.() },
      { label: "⏰ Reminders", run: () => window.JarvisCloud?.showReminders?.() },
      {
        label: "🧹 Clear",
        run: () => {
          const chat = document.getElementById("chat");
          if (chat) chat.innerHTML = '<div class="msg ai">Chat saaf ho gayi Boss! Batao kya kaam hai?</div>';
          if (window.JarvisChat?.clearHistory) window.JarvisChat.clearHistory();
        }
      }
    ];

    const bar = document.createElement("div");
    bar.id = "quickBar";
    actions.forEach(a => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "q-chip";
      btn.textContent = a.label;
      btn.onclick = () => a.run(btn);
      bar.appendChild(btn);
    });
    header.insertAdjacentElement("afterend", bar);

    const micBtn = document.createElement("button");
    micBtn.type = "button";
    micBtn.id = "chatMicBtn";
    micBtn.textContent = "🎙️";
    chatForm.insertBefore(micBtn, sendBtn);

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      const rec = new SR();
      rec.lang = "hi-IN";
      rec.interimResults = false;
      rec.onstart = () => micBtn.classList.add("listening");
      rec.onend = () => micBtn.classList.remove("listening");
      rec.onresult = (e) => { const t = e.results?.[0]?.[0]?.transcript; if (t) triggerChat(t); };
      micBtn.onclick = () => { try { rec.start(); } catch (_) {} };
    } else {
      micBtn.onclick = () => document.getElementById("openLiveBtn")?.click();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initQuickActions);
  else initQuickActions();
})();
