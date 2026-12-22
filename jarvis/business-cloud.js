// SAURABH JARVIS — Module 2: Live Supabase Business Cloud (v6.2)
// Self-contained plug-in: Live Agency Leads + Reminders + Owner Supabase Auth

window.JarvisCloud = (() => {
  const SB_URL = "https://vhcbryavlfkdatywwltk.supabase.co";
  const SB_KEY = "sb_publishable_aoWqtArIolTQdfNgR-KfLw_Pxq01Hx_";

  const getToken = () => localStorage.getItem("jarvis_sb_token") || "";

  function addCard(text) {
    const chat = document.getElementById("chat");
    if (!chat) return;
    const div = document.createElement("div");
    div.className = "msg ai";
    div.textContent = text;
    chat.appendChild(div);
    chat.scrollTop = chat.scrollHeight;
  }

  async function sbFetch(path, opts = {}) {
    const token = getToken();
    const headers = {
      apikey: SB_KEY,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {})
    };
    const res = await fetch(`${SB_URL}${path}`, { ...opts, headers });
    if (!res.ok) {
      const err = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status}: ${err.slice(0, 100)}`);
    }
    return res.status === 204 ? null : res.json();
  }

  async function login(email, password) {
    const res = await fetch(`${SB_URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: SB_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.msg || "Login failed");
    }
    localStorage.setItem("jarvis_sb_token", data.access_token);
    localStorage.setItem("jarvis_sb_email", email);
    return data;
  }

  async function showLeads() {
    if (!getToken()) {
      addCard("🔒 Live Leads dekhne ke liye upar ⚙️ Settings mein apna Supabase Owner Login karo Boss!");
      document.getElementById("openSettingsBtn")?.click();
      return;
    }
    addCard("📋 Live Supabase Leads fetch kar raha hoon...");
    try {
      const rows = await sbFetch("/rest/v1/agency_inquiries?select=*&order=created_at.desc&limit=5");
      if (!rows || !rows.length) {
        addCard("📋 Abhi koi nayi Agency Inquiry nahi hai Boss.");
        return;
      }
      const lines = rows.map((r, i) =>
        `${i + 1}. ${r.name || r.client_name || "Lead"} — ${r.phone || r.whatsapp || ""} (${r.business_name || r.service || r.status || "New"})`
      );
      addCard("📋 Latest Agency Leads:\n" + lines.join("\n"));
    } catch (e) {
      addCard("⚠️ Leads error: " + e.message + " (⚙️ Settings mein dobara login try karo)");
    }
  }

  async function showReminders() {
    const localList = JSON.parse(localStorage.getItem("jarvis_local_reminders") || "[]");
    const newItem = prompt("Naya reminder add karna hai toh likho (ya khaali chhod kar OK dabao list dekhne ke liye):");
    if (newItem && newItem.trim()) {
      localList.unshift({ text: newItem.trim(), time: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) });
      localStorage.setItem("jarvis_local_reminders", JSON.stringify(localList.slice(0, 20)));
      if (getToken()) {
        sbFetch("/rest/v1/jarvis_reminders", {
          method: "POST",
          body: JSON.stringify({ title: newItem.trim(), status: "pending" })
        }).catch(() => {});
      }
      addCard(`⏰ Reminder save ho gaya Boss: "${newItem.trim()}"`);
      return;
    }
    if (!localList.length) {
      addCard("⏰ Abhi koi pending reminder nahi hai Boss. ⏰ Reminders dabakar naya add kar sakte ho!");
      return;
    }
    addCard("⏰ Tumhare Reminders:\n" + localList.map((r, i) => `${i + 1}. ${r.text} (${r.time})`).join("\n"));
  }

  // Auto-inject Business Cloud Login inside existing Settings modal
  function injectSettingsUi() {
    const box = document.querySelector("#settingsModal .modal-box");
    if (!box || document.getElementById("sbLoginBlock")) return;
    const block = document.createElement("div");
    block.id = "sbLoginBlock";
    block.style.cssText = "border-top:1px solid #334155;padding-top:12px;margin-top:4px;display:flex;flex-direction:column;gap:8px;";
    block.innerHTML = `
      <label style="font-size:12px;color:#38bdf8;font-weight:700;">☁️ Business Cloud (Supabase Owner Login)</label>
      <input id="sbEmailInput" type="email" placeholder="saurabh10306@gmail.com" value="${localStorage.getItem("jarvis_sb_email") || "saurabh10306@gmail.com"}" />
      <input id="sbPassInput" type="password" placeholder="Supabase Password" />
      <button type="button" id="sbLoginBtn" class="btn-icon" style="background:#0f766e;color:#fff;font-size:13px;">Connect Business Cloud</button>
    `;
    box.appendChild(block);

    document.getElementById("sbLoginBtn").onclick = async () => {
      const email = document.getElementById("sbEmailInput").value.trim();
      const pass = document.getElementById("sbPassInput").value;
      if (!email || !pass) return alert("Email aur Password dono daalo!");
      try {
        await login(email, pass);
        document.getElementById("settingsModal").style.display = "none";
        addCard("☁️ Business Cloud (Supabase) connect ho gaya Boss! Ab 📋 Leads aur ⏰ Reminders live chalenge.");
      } catch (e) {
        alert("Login error: " + e.message);
      }
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", injectSettingsUi);
  else injectSettingsUi();

  return { showLeads, showReminders, login };
})();
