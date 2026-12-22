// SAURABH JARVIS — Module 3: Gemini Live Function Calling Tools (v6.4)
// Powers: Torch, YouTube Bhajan, Volume, Reminders, Supabase Leads, WhatsApp, Call, AI Memory

window.JarvisLiveTools = (() => {
  const SB_URL = "https://vhcbryavlfkdatywwltk.supabase.co";
  const SB_KEY = "sb_publishable_aoWqtArIolTQdfNgR-KfLw_Pxq01Hx_";

  const QUICK_CONTACTS = {
    navneet: "919930100008",
    "navneet sir": "919930100008",
    guruji: "919930100008",
    saurabh: "918005613533",
    me: "918005613533",
    self: "918005613533"
  };

  function resolvePhone(raw = "") {
    const clean = String(raw).trim().toLowerCase();
    if (QUICK_CONTACTS[clean]) return QUICK_CONTACTS[clean];
    const digits = clean.replace(/\D/g, "");
    if (digits.length === 10) return "91" + digits;
    return digits;
  }

  const declarations = [
    {
      name: "toggle_torch",
      description: "Turn the Android phone flashlight/torch ON or OFF.",
      parameters: {
        type: "OBJECT",
        properties: { on: { type: "BOOLEAN", description: "true for ON, false for OFF" } },
        required: ["on"]
      }
    },
    {
      name: "play_youtube",
      description: "Play a bhajan, Hanuman Chalisa, song, or video on YouTube.",
      parameters: {
        type: "OBJECT",
        properties: { query: { type: "STRING", description: "Search query like Hanuman Chalisa" } },
        required: ["query"]
      }
    },
    {
      name: "adjust_volume",
      description: "Increase or decrease phone media volume.",
      parameters: {
        type: "OBJECT",
        properties: { direction: { type: "STRING", description: "up or down" } },
        required: ["direction"]
      }
    },
    {
      name: "open_whatsapp",
      description: "Open WhatsApp with a pre-filled message for a contact name (e.g. Navneet Sir) or phone number.",
      parameters: {
        type: "OBJECT",
        properties: {
          to: { type: "STRING", description: "Contact name or phone number" },
          message: { type: "STRING", description: "Message text to pre-fill" }
        },
        required: ["to", "message"]
      }
    },
    {
      name: "make_call",
      description: "Open the phone dialer for a contact name (e.g. Navneet Sir) or phone number.",
      parameters: {
        type: "OBJECT",
        properties: { to: { type: "STRING", description: "Contact name or phone number" } },
        required: ["to"]
      }
    },
    {
      name: "save_memory",
      description: "Remember an important personal or business fact permanently for Saurabh.",
      parameters: {
        type: "OBJECT",
        properties: { fact: { type: "STRING", description: "Fact or note to remember" } },
        required: ["fact"]
      }
    },
    {
      name: "get_memory",
      description: "Recall saved facts/notes from Saurabh's AI memory.",
      parameters: { type: "OBJECT", properties: {} }
    },
    {
      name: "save_reminder",
      description: "Save a personal or business reminder for Saurabh.",
      parameters: {
        type: "OBJECT",
        properties: { title: { type: "STRING", description: "Reminder text with time/details" } },
        required: ["title"]
      }
    },
    {
      name: "get_latest_leads",
      description: "Fetch Saurabh Automates latest agency inquiries/leads from Supabase.",
      parameters: { type: "OBJECT", properties: {} }
    }
  ];

  async function execute(name, args = {}) {
    try {
      const token = localStorage.getItem("jarvis_sb_token");

      if (name === "toggle_torch") {
        const on = Boolean(args.on);
        if (window.AndroidJarvis?.toggleTorch) {
          window.AndroidJarvis.toggleTorch(on);
          return { status: "ok", message: on ? "Torch ON kar di hai" : "Torch OFF kar di hai" };
        }
        return { status: "unavailable", message: "Torch sirf phone APK par chalti hai" };
      }

      if (name === "play_youtube") {
        const q = args.query || "Hanuman Chalisa";
        if (window.AndroidJarvis?.playYouTube) window.AndroidJarvis.playYouTube(q);
        else window.open("https://www.youtube.com/results?search_query=" + encodeURIComponent(q), "_blank");
        return { status: "ok", message: `YouTube par ${q} chala diya hai` };
      }

      if (name === "adjust_volume") {
        const dir = args.direction === "down" ? "down" : "up";
        if (window.AndroidJarvis?.adjustVolume) window.AndroidJarvis.adjustVolume(dir);
        return { status: "ok", message: `Volume ${dir} kar diya hai` };
      }

      if (name === "open_whatsapp") {
        const phone = resolvePhone(args.to);
        if (!phone) return { status: "error", message: "Phone number nahi mila, please number batao" };
        const msg = encodeURIComponent(args.message || "");
        window.open(`https://wa.me/${phone}?text=${msg}`, "_blank");
        return { status: "ok", message: `WhatsApp chat khol di hai (${phone}), bas Send daba do` };
      }

      if (name === "make_call") {
        const phone = resolvePhone(args.to);
        if (!phone) return { status: "error", message: "Call ke liye number nahi mila" };
        window.location.href = `tel:+${phone}`;
        return { status: "ok", message: `Dialer khol diya hai (+${phone})` };
      }

      if (name === "save_memory") {
        const fact = (args.fact || "").trim();
        const mem = JSON.parse(localStorage.getItem("jarvis_local_memory") || "[]");
        mem.unshift({ fact, date: new Date().toLocaleDateString("en-IN") });
        localStorage.setItem("jarvis_local_memory", JSON.stringify(mem.slice(0, 50)));
        if (token) {
          fetch(`${SB_URL}/rest/v1/jarvis_memory`, {
            method: "POST",
            headers: { apikey: SB_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ content: fact, category: "voice_note" })
          }).catch(() => {});
        }
        return { status: "ok", message: `Yaad rakh liya Boss: ${fact}` };
      }

      if (name === "get_memory") {
        const mem = JSON.parse(localStorage.getItem("jarvis_local_memory") || "[]");
        return { status: "ok", count: mem.length, memories: mem.slice(0, 10) };
      }

      if (name === "save_reminder") {
        const title = (args.title || "").trim();
        const list = JSON.parse(localStorage.getItem("jarvis_local_reminders") || "[]");
        list.unshift({ text: title, time: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) });
        localStorage.setItem("jarvis_local_reminders", JSON.stringify(list.slice(0, 20)));
        if (token) {
          fetch(`${SB_URL}/rest/v1/jarvis_reminders`, {
            method: "POST",
            headers: { apikey: SB_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ title, status: "pending" })
          }).catch(() => {});
        }
        return { status: "ok", message: `Reminder save ho gaya: ${title}` };
      }

      if (name === "get_latest_leads") {
        if (!token) return { status: "auth_required", message: "Settings mein Supabase Business Cloud login karein" };
        const res = await fetch(`${SB_URL}/rest/v1/agency_inquiries?select=*&order=created_at.desc&limit=5`, {
          headers: { apikey: SB_KEY, Authorization: `Bearer ${token}` }
        });
        const rows = await res.json();
        return { status: "ok", count: Array.isArray(rows) ? rows.length : 0, leads: rows };
      }

      return { status: "error", message: "Unknown tool: " + name };
    } catch (e) {
      return { status: "error", message: e.message };
    }
  }

  return { declarations, execute };
})();
