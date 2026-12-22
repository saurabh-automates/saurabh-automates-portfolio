// SAURABH JARVIS — Module 1: 1-Tap Quick Action Bar + Chat Mic (v6.2)
// Self-contained plug-in: auto-injects sleek command chips + voice-to-text mic button

(() => {
  function initQuickActions() {
    const header = document.querySelector("header");
    const chatForm = document.getElementById("chatForm");
    const userInput = document.getElementById("userInput");
    const sendBtn = document.getElementById("sendBtn");
    if (!header || !chatForm || !userInput || !sendBtn) return;

    // Inject compact styles for Quick Bar + Mic Button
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
      #chatMicBtn {
        background: #1e293b; color: #38bdf8; border: 1px solid #334155;
        border-radius: 12px; padding: 0 13px; font-size: 17px; flex-shrink: 0;
      }
      #chatMicBtn.listening { background: #ef4444; color: #fff; border-color: #f87171; }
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

    let torchOn = false;
    const actions = [
      {
        label: "🔦 Torch",
        run: (btn) => {
          torchOn = !torchOn;
          btn.classList.toggle("active", torchOn);
          btn.textContent = torchOn ? "🔦 Torch ON" : "🔦 Torch";
          if (window.AndroidJarvis?.toggleTorch) {
            window.AndroidJarvis.toggleTorch(torchOn);
            showLocalNote(torchOn ? "Torch ON kar di hai Boss!" : "Torch OFF kar di hai Boss!");
          } else {
            showLocalNote("Torch command phone APK par kaam karti hai Boss!");
          }
        }
      },
      {
        label: "🕉️ Bhajan",
        run: () => {
          if (window.AndroidJarvis?.playYouTube) {
            window.AndroidJarvis.playYouTube("Hanuman Chalisa Gulshan Kumar");
            showLocalNote("YouTube par Hanuman Chalisa chala raha hoon Boss!");
          } else {
            window.open("https://www.youtube.com/results?search_query=Hanuman+Chalisa", "_blank");
          }
        }
      },
      {
        label: "📋 Leads",
        run: () => {
          if (window.JarvisCloud?.showLeads) window.JarvisCloud.showLeads();
          else showLocalNote("Leads module (Module 2) abhi agle step mein connect kar rahe hain Boss!");
        }
      },
      {
        label: "⏰ Reminders",
        run: () => {
          if (window.JarvisCloud?.showReminders) window.JarvisCloud.showReminders();
          else showLocalNote("Reminders module (Module 2) abhi agle step mein connect kar rahe hain Boss!");
        }
      },
      {
        label: "📊 Business Brief",
        run: () => triggerChat("Sarban Agro Vision aur Saurabh Automates ke liye aaj ka 3-point smart action plan batao.")
      },
      {
        label: "🔊 Vol +",
        run: () => window.AndroidJarvis?.adjustVolume ? window.AndroidJarvis.adjustVolume("up") : showLocalNote("Volume control phone APK par chalega.")
      },
      {
        label: "🔉 Vol -",
        run: () => window.AndroidJarvis?.adjustVolume ? window.AndroidJarvis.adjustVolume("down") : showLocalNote("Volume control phone APK par chalega.")
      },
      {
        label: "🧹 Clear",
        run: () => {
          const chat = document.getElementById("chat");
          if (chat) chat.innerHTML = '<div class="msg ai">Chat saaf ho gayi Boss! Batao kya kaam hai?</div>';
          if (window.JarvisChat?.clearHistory) window.JarvisChat.clearHistory();
        }
      }
    ];

    // Build and insert Quick Action Bar right under header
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

    // Add Voice-to-Text Mic button to chat bar
    const micBtn = document.createElement("button");
    micBtn.type = "button";
    micBtn.id = "chatMicBtn";
    micBtn.title = "Bol kar likho";
    micBtn.textContent = "🎙️";
    chatForm.insertBefore(micBtn, sendBtn);

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      const rec = new SR();
      rec.lang = "hi-IN";
      rec.interimResults = false;
      rec.onstart = () => micBtn.classList.add("listening");
      rec.onend = () => micBtn.classList.remove("listening");
      rec.onresult = (e) => {
        const text = e.results?.[0]?.[0]?.transcript;
        if (text) triggerChat(text);
      };
      micBtn.onclick = () => { try { rec.start(); } catch (_) {} };
    } else {
      micBtn.onclick = () => document.getElementById("openLiveBtn")?.click();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initQuickActions);
  else initQuickActions();
})();
