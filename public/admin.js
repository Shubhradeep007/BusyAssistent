const STORAGE_KEY = "busy_assistant_admin_token";

const els = {
  statusPill: document.getElementById("adminStatusPill"),
  statusText: document.getElementById("adminStatusText"),
  authBox: document.getElementById("authBox"),
  adminTokenInput: document.getElementById("adminTokenInput"),
  saveTokenBtn: document.getElementById("saveTokenBtn"),
  adminError: document.getElementById("adminError"),
  adminContent: document.getElementById("adminContent"),
  devNotice: document.getElementById("devNotice"),
  modeTitle: document.getElementById("modeTitle"),
  modeMeta: document.getElementById("modeMeta"),
  toggleBusyBtn: document.getElementById("toggleBusyBtn"),
  integrationPills: document.getElementById("integrationPills"),
  smsTemplate: document.getElementById("smsTemplate"),
  copySmsBtn: document.getElementById("copySmsBtn"),
  webhookUrl: document.getElementById("webhookUrl"),
  copyWebhookBtn: document.getElementById("copyWebhookBtn"),
  refreshBtn: document.getElementById("refreshBtn"),
  messagesList: document.getElementById("messagesList"),
};

let currentBusy = true;

function getToken() {
  return sessionStorage.getItem(STORAGE_KEY) || "";
}

function authHeaders(extra = {}) {
  const token = getToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
}

function showError(msg) {
  if (!msg) {
    els.adminError.classList.add("hidden");
    els.adminError.textContent = "";
    return;
  }
  els.adminError.textContent = msg;
  els.adminError.classList.remove("hidden");
}

function addChip(label, enabled) {
  const span = document.createElement("span");
  span.className = `info-chip${enabled ? " on" : ""}`;
  span.textContent = `${enabled ? "●" : "○"} ${label}`;
  els.integrationPills.appendChild(span);
}

function renderMessages(messages) {
  els.messagesList.innerHTML = "";
  if (!messages || messages.length === 0) {
    const empty = document.createElement("p");
    empty.className = "helper-text";
    empty.textContent = "No caller messages yet. Submit a test message from the Caller Page.";
    els.messagesList.appendChild(empty);
    return;
  }

  for (const m of messages) {
    const item = document.createElement("article");
    item.className = "msg-item";

    const top = document.createElement("div");
    top.className = "msg-top";

    const who = document.createElement("strong");
    who.textContent = m.callerPhone ? `${m.callerName || "Unknown"} (${m.callerPhone})` : m.callerName || "Unknown";

    const badge = document.createElement("span");
    badge.className = `badge ${m.urgency || "NORMAL"}`;
    badge.textContent = m.urgency || "NORMAL";

    top.appendChild(who);
    top.appendChild(badge);
    item.appendChild(top);

    if (m.summary) {
      const sum = document.createElement("p");
      sum.className = "msg-body";
      sum.style.color = "#bae6fd";
      sum.style.marginBottom = "6px";
      sum.textContent = `Summary: ${m.summary}`;
      item.appendChild(sum);
    }

    const body = document.createElement("p");
    body.className = "msg-body";
    body.textContent = m.message || "(Voice recording attached)";
    item.appendChild(body);

    const foot = document.createElement("div");
    foot.className = "msg-foot";
    const delivered = m.deliveredTo?.length ? `Sent to: ${m.deliveredTo.join(", ")}` : "Saved locally only";
    const audioNote = m.hasAudio ? " • Voice clip included" : "";
    const ts = m.createdAt ? new Date(m.createdAt).toLocaleString() : "";
    foot.textContent = `${ts} • ${delivered}${audioNote}`;
    item.appendChild(foot);

    els.messagesList.appendChild(item);
  }
}

async function loadAdmin() {
  showError("");
  try {
    const res = await fetch("/api/admin/status", {
      headers: authHeaders(),
      cache: "no-store",
    });

    if (res.status === 401) {
      els.authBox.classList.remove("hidden");
      els.adminContent.classList.add("hidden");
      els.statusText.textContent = "Locked";
      return;
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Could not load status.");
    }

    els.authBox.classList.add("hidden");
    els.adminContent.classList.remove("hidden");
    els.devNotice.classList.toggle("hidden", !data.devOpen);

    currentBusy = Boolean(data.busy);
    els.statusPill.classList.remove("busy", "free");
    els.statusPill.classList.add(currentBusy ? "busy" : "free");
    els.statusText.textContent = currentBusy ? "Busy Mode ON" : "Available";
    els.modeTitle.textContent = currentBusy ? "Busy Mode is ON" : "You are marked Available";
    els.modeMeta.textContent = data.updatedAt
      ? `Last changed ${new Date(data.updatedAt).toLocaleString()} (${data.updatedBy || "system"})`
      : "Using default setting";
    els.toggleBusyBtn.textContent = currentBusy ? "Turn OFF" : "Turn ON";
    els.toggleBusyBtn.className = currentBusy ? "btn btn-secondary btn-lg" : "btn btn-primary btn-lg";

    els.integrationPills.innerHTML = "";
    const channels = new Set(data.channels || []);
    addChip("Telegram", channels.has("telegram"));
    addChip("ntfy", channels.has("ntfy"));
    addChip("Discord", channels.has("discord"));
    addChip("Groq Whisper", Boolean(data.aiProviders?.groqWhisper));
    addChip("Gemini AI", Boolean(data.aiProviders?.gemini));
    addChip("Persistent KV", Boolean(data.persistent));

    const origin = window.location.origin;
    els.smsTemplate.textContent =
      `I'm busy right now and can't take calls. Please tell me what the issue is here and I'll get it immediately: ${origin}/?from=[call_number]`;
    els.webhookUrl.textContent = `${origin}/api/busy`;

    renderMessages(data.messages || []);
  } catch (err) {
    showError(err.message);
  }
}

els.saveTokenBtn.addEventListener("click", () => {
  const val = els.adminTokenInput.value.trim();
  if (!val) return;
  sessionStorage.setItem(STORAGE_KEY, val);
  loadAdmin();
});

els.toggleBusyBtn.addEventListener("click", async () => {
  showError("");
  els.toggleBusyBtn.disabled = true;
  try {
    const res = await fetch("/api/busy", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ busy: !currentBusy, source: "admin-panel" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Toggle failed.");
    await loadAdmin();
  } catch (err) {
    showError(err.message);
  } finally {
    els.toggleBusyBtn.disabled = false;
  }
});

async function copyText(el, btn, label) {
  try {
    await navigator.clipboard.writeText(el.textContent || "");
    btn.textContent = "Copied!";
    setTimeout(() => {
      btn.textContent = label;
    }, 1500);
  } catch {
    showError("Could not copy automatically — please select and copy the text.");
  }
}

els.copySmsBtn.addEventListener("click", () =>
  copyText(els.smsTemplate, els.copySmsBtn, "Copy SMS Template")
);
els.copyWebhookBtn.addEventListener("click", () =>
  copyText(els.webhookUrl, els.copyWebhookBtn, "Copy Webhook URL")
);
els.refreshBtn.addEventListener("click", loadAdmin);

loadAdmin();
