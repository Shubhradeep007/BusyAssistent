const DEFAULT_GREETING =
  "Hi! I'm currently busy and can't take your call. Please tell me what the issue is and I'll forward it right away.";

const MAX_MESSAGES_LOG = 25;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 8;

const ALLOWED_AUDIO_MIME_PREFIXES = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/aac",
  "audio/m4a",
  "audio/x-m4a",
  "video/webm",
];

const memoryRateLimits = new Map();

/**
 * Constant-time string comparison (works in both Node and Cloudflare Workers).
 */
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function normalizePhone(raw) {
  const cleaned = String(raw ?? "")
    .trim()
    .slice(0, 32);
  if (!cleaned) return "";
  return cleaned.replace(/[^0-9+\-() ]/g, "");
}

function phoneForTelLink(raw) {
  return String(raw ?? "").replace(/[^0-9+]/g, "");
}

function cleanText(raw, maxLen) {
  return String(raw ?? "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, maxLen);
}

function getExtensionForMime(mimeType) {
  const base = String(mimeType || "").split(";")[0].trim().toLowerCase();
  if (base === "audio/ogg") return "ogg";
  if (base === "audio/mp4" || base === "audio/m4a" || base === "audio/x-m4a") return "m4a";
  if (base === "audio/mpeg" || base === "audio/mp3") return "mp3";
  if (base === "audio/wav" || base === "audio/x-wav") return "wav";
  if (base === "audio/aac") return "aac";
  return "webm";
}

function isAllowedAudioMime(mimeType) {
  const base = String(mimeType || "").split(";")[0].trim().toLowerCase();
  if (!base) return true; // fallback when browser omits MIME on Blob
  return ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) => base === prefix);
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function getConfiguredChannels(env) {
  const channels = [];
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) channels.push("telegram");
  if (env.NTFY_TOPIC) channels.push("ntfy");
  if (env.DISCORD_WEBHOOK_URL) channels.push("discord");
  return channels;
}

function getPublicConfig(env, state) {
  const ownerName = cleanText(env.OWNER_NAME, 60) || "User";
  const defaultBusy = String(env.DEFAULT_BUSY ?? "true").toLowerCase() !== "false";
  const busy = typeof state?.busy === "boolean" ? state.busy : defaultBusy;
  const customGreeting = cleanText(env.GREETING_TEXT, 400);
  const greeting =
    customGreeting ||
    `Hi! I'm ${ownerName}'s assistant. They are currently busy and can't take your call. Please tell me what the issue is and I'll forward it right away.`;

  return {
    busy,
    ownerName,
    greeting,
    updatedAt: state?.updatedAt || null,
    updatedBy: state?.updatedBy || null,
    maxAudioMb: Number(env.MAX_AUDIO_MB) > 0 ? Number(env.MAX_AUDIO_MB) : 10,
    aiEnabled: Boolean(env.GROQ_API_KEY || env.GEMINI_API_KEY),
    channels: getConfiguredChannels(env),
  };
}

function extractAdminToken(request) {
  const auth = request.headers.get("Authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const headerToken = request.headers.get("X-Admin-Token") || "";
  return headerToken.trim();
}

function verifyAdmin(request, env, isLocalDev) {
  const configured = String(env.ADMIN_TOKEN ?? "").trim();
  if (!configured) {
    if (isLocalDev) return { ok: true, devOpen: true };
    return {
      ok: false,
      status: 503,
      error: "ADMIN_TOKEN is not configured on the server. Set it as a secret before using /admin.",
    };
  }
  const supplied = extractAdminToken(request);
  if (!supplied || !safeEqual(supplied, configured)) {
    return { ok: false, status: 401, error: "Invalid or missing admin token." };
  }
  return { ok: true, devOpen: false };
}

function checkRateLimit(clientKey) {
  const now = Date.now();
  const key = clientKey || "unknown";
  const existing = memoryRateLimits.get(key) || [];
  const recent = existing.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    memoryRateLimits.set(key, recent);
    return false;
  }
  recent.push(now);
  memoryRateLimits.set(key, recent);
  // Periodically prune stale buckets
  if (memoryRateLimits.size > 500) {
    for (const [k, list] of memoryRateLimits.entries()) {
      const alive = list.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
      if (alive.length === 0) memoryRateLimits.delete(k);
      else memoryRateLimits.set(k, alive);
    }
  }
  return true;
}

/**
 * Optional Groq Whisper free-tier transcription.
 */
async function transcribeWithGroq(audioBlob, filename, env) {
  if (!env.GROQ_API_KEY || !audioBlob) return null;
  try {
    const form = new FormData();
    form.append("file", audioBlob, filename);
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "json");

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GROQ_API_KEY}`,
      },
      body: form,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = cleanText(data?.text, 3000);
    return text || null;
  } catch {
    return null;
  }
}

/**
 * Optional Google Gemini free-tier summary, urgency detection, and fallback audio transcription.
 */
async function analyzeWithGemini({ text, audioBytes, audioMimeType, callerName, callerPhone, env }) {
  if (!env.GEMINI_API_KEY) return null;
  const model = cleanText(env.GEMINI_MODEL, 80) || "gemini-2.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const parts = [];
  const hasTranscript = Boolean(text);
  const instruction = [
    "You are helping screen a missed phone call while the user is busy.",
    hasTranscript
      ? `Analyze this caller message transcript and return JSON only.`
      : `Transcribe the attached caller voice message and analyze it. Return JSON only.`,
    'Return strictly valid JSON with keys: "transcript" (string), "summary" (1 concise sentence max 160 chars), "urgency" ("HIGH" | "NORMAL" | "LOW"), "reason" (2-5 word topic label).',
    callerName ? `Caller name: ${callerName}` : "",
    callerPhone ? `Caller phone: ${callerPhone}` : "",
    hasTranscript ? `Caller text/transcript: ${text}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  parts.push({ text: instruction });

  // Only send inline audio to Gemini if we don't already have a transcript (saves tokens & stays fast)
  if (!hasTranscript && audioBytes && audioBytes.length > 0 && audioBytes.length <= 8 * 1024 * 1024) {
    parts.push({
      inline_data: {
        mime_type: (audioMimeType || "audio/webm").split(";")[0].trim(),
        data: bytesToBase64(audioBytes),
      },
    });
  }

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = JSON.parse(rawText);
    const urgency = ["HIGH", "NORMAL", "LOW"].includes(String(parsed?.urgency).toUpperCase())
      ? String(parsed.urgency).toUpperCase()
      : null;

    return {
      transcript: cleanText(parsed?.transcript, 3000) || null,
      summary: cleanText(parsed?.summary, 200) || null,
      reason: cleanText(parsed?.reason, 80) || null,
      urgency,
    };
  } catch {
    return null;
  }
}

function formatReadableTimestamp(iso) {
  try {
    const d = new Date(iso);
    return d.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  } catch {
    return iso;
  }
}

async function sendTelegramNotification(record, audioBlob, filename, env) {
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { channel: "telegram", skipped: true };

  const badge =
    record.urgency === "HIGH" ? "🚨 URGENT" : record.urgency === "LOW" ? "ℹ️ Low" : "📩 New Call Message";
  const lines = [
    `<b>${badge}</b>`,
    "",
    `<b>From:</b> ${escapeHtml(record.callerName || "Unknown Caller")}`,
    record.callerPhone
      ? `<b>Phone:</b> <code>${escapeHtml(record.callerPhone)}</code>`
      : `<b>Phone:</b> Not provided`,
  ];

  if (record.reason) lines.push(`<b>Topic:</b> ${escapeHtml(record.reason)}`);
  if (record.summary) lines.push(`<b>Summary:</b> ${escapeHtml(record.summary)}`);
  lines.push("");
  lines.push(`<b>Message:</b>\n${escapeHtml(record.message || "(Voice recording attached below)")}`);
  lines.push("");
  lines.push(`<i>${escapeHtml(formatReadableTimestamp(record.createdAt))}</i>`);

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return { channel: "telegram", ok: false, error: `HTTP ${res.status} ${errText.slice(0, 120)}` };
    }

    if (audioBlob) {
      const form = new FormData();
      form.append("chat_id", String(chatId));
      form.append("audio", audioBlob, filename);
      form.append(
        "title",
        `Voice message from ${record.callerName || record.callerPhone || "Caller"}`.slice(0, 60)
      );
      form.append("caption", record.summary ? record.summary.slice(0, 200) : "Caller voice recording");
      const audioRes = await fetch(`https://api.telegram.org/bot${token}/sendAudio`, {
        method: "POST",
        body: form,
      });
      if (!audioRes.ok) {
        return { channel: "telegram", ok: true, warning: "Text sent, audio upload failed." };
      }
    }

    return { channel: "telegram", ok: true };
  } catch (err) {
    return { channel: "telegram", ok: false, error: String(err?.message || err) };
  }
}

async function sendNtfyNotification(record, env) {
  const topic = cleanText(env.NTFY_TOPIC, 120);
  if (!topic) return { channel: "ntfy", skipped: true };

  const server = (cleanText(env.NTFY_SERVER, 200) || "https://ntfy.sh").replace(/\/+$/, "");
  const priority = record.urgency === "HIGH" ? "5" : record.urgency === "LOW" ? "2" : "4";
  const tags = record.urgency === "HIGH" ? "rotating_light,telephone_receiver" : "telephone_receiver";
  const title = `Busy Call: ${record.callerName || record.callerPhone || "Unknown Caller"}`;

  const bodyLines = [];
  if (record.callerPhone) bodyLines.push(`Phone: ${record.callerPhone}`);
  if (record.summary) bodyLines.push(`Summary: ${record.summary}`);
  if (record.message) bodyLines.push(`Message: ${record.message}`);
  if (record.hasAudio) bodyLines.push("(Voice recording captured)");

  const headers = {
    Title: title,
    Priority: priority,
    Tags: tags,
  };
  const tel = phoneForTelLink(record.callerPhone);
  if (tel) {
    headers.Actions = `view, Call Back, tel:${tel}`;
  }

  try {
    const res = await fetch(`${server}/${encodeURIComponent(topic)}`, {
      method: "POST",
      headers,
      body: bodyLines.join("\n"),
    });
    return { channel: "ntfy", ok: res.ok, error: res.ok ? undefined : `HTTP ${res.status}` };
  } catch (err) {
    return { channel: "ntfy", ok: false, error: String(err?.message || err) };
  }
}

async function sendDiscordNotification(record, audioBlob, filename, env) {
  const webhookUrl = cleanText(env.DISCORD_WEBHOOK_URL, 500);
  if (!webhookUrl) return { channel: "discord", skipped: true };

  const color =
    record.urgency === "HIGH" ? 0xef4444 : record.urgency === "LOW" ? 0x64748b : 0x3b82f6;

  const payload = {
    username: "Busy Call Assistant",
    embeds: [
      {
        title:
          record.urgency === "HIGH"
            ? "🚨 Urgent Missed Call Message"
            : "📞 Missed Call Message",
        color,
        fields: [
          { name: "Caller", value: record.callerName || "Unknown", inline: true },
          { name: "Phone", value: record.callerPhone || "Not provided", inline: true },
          { name: "Urgency", value: record.urgency || "NORMAL", inline: true },
          ...(record.reason ? [{ name: "Topic", value: record.reason, inline: false }] : []),
          ...(record.summary ? [{ name: "AI Summary", value: record.summary, inline: false }] : []),
          {
            name: "Message / Transcript",
            value: (record.message || "(Voice recording attached)").slice(0, 1000),
            inline: false,
          },
        ],
        timestamp: record.createdAt,
      },
    ],
  };

  try {
    let res;
    if (audioBlob) {
      const form = new FormData();
      form.append("payload_json", JSON.stringify(payload));
      form.append("files[0]", audioBlob, filename);
      res = await fetch(webhookUrl, { method: "POST", body: form });
    } else {
      res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    }
    return { channel: "discord", ok: res.ok, error: res.ok ? undefined : `HTTP ${res.status}` };
  } catch (err) {
    return { channel: "discord", ok: false, error: String(err?.message || err) };
  }
}

async function handleTelegramWebhook(request, env, store) {
  const token = env.TELEGRAM_BOT_TOKEN;
  const allowedChatId = String(env.TELEGRAM_CHAT_ID ?? "").trim();
  const webhookSecret = String(env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();

  if (!token || !allowedChatId) {
    return jsonResponse({ ok: false, error: "Telegram bot is not configured." }, 404);
  }

  if (webhookSecret) {
    const headerSecret = request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "";
    if (!safeEqual(headerSecret, webhookSecret)) {
      return jsonResponse({ ok: false, error: "Unauthorized webhook request." }, 401);
    }
  } else {
    return jsonResponse(
      { ok: false, error: "TELEGRAM_WEBHOOK_SECRET must be set to accept webhook commands." },
      503
    );
  }

  let update;
  try {
    update = await request.json();
  } catch {
    return jsonResponse({ ok: true });
  }

  const msg = update?.message || update?.edited_message;
  if (!msg || String(msg?.chat?.id) !== allowedChatId) {
    // Ignore messages from anyone else silently so Telegram doesn't retry forever.
    return jsonResponse({ ok: true });
  }

  const text = String(msg.text || "").trim().toLowerCase();
  const cmd = text.split(/\s+/)[0].split("@")[0];
  let reply = "";

  if (cmd === "/busy" || cmd === "/on") {
    const state = await store.getState();
    await store.setState({ ...state, busy: true, updatedAt: new Date().toISOString(), updatedBy: "telegram" });
    reply = "Busy Mode is now ON. Incoming callers sent your link will be asked to leave a message.";
  } else if (cmd === "/free" || cmd === "/off") {
    const state = await store.getState();
    await store.setState({ ...state, busy: false, updatedAt: new Date().toISOString(), updatedBy: "telegram" });
    reply = "Busy Mode is now OFF. You are marked as available.";
  } else if (cmd === "/status") {
    const state = await store.getState();
    const cfg = getPublicConfig(env, state);
    reply = cfg.busy
      ? "Status: BUSY (call screening active)."
      : "Status: FREE (available to take calls).";
  } else if (cmd === "/help" || cmd === "/start") {
    reply = [
      "Busy Call Assistant Commands:",
      "/busy - Turn Busy Mode ON",
      "/free - Turn Busy Mode OFF",
      "/status - Check current mode",
    ].join("\n");
  }

  if (reply) {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: allowedChatId, text: reply }),
    }).catch(() => {});
  }

  return jsonResponse({ ok: true });
}

/**
 * Shared request handler for all `/api/*` endpoints.
 * `store` provides: getState(), setState(state), getMessages(), addMessage(record).
 */
export async function handleApiRequest(request, env, store, options = {}) {
  const isLocalDev = Boolean(options.isLocalDev);
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  // GET /api/status (public caller-facing status, no secrets!)
  if (path === "/api/status" && request.method === "GET") {
    const state = await store.getState();
    const pub = getPublicConfig(env, state);
    return jsonResponse({
      busy: pub.busy,
      ownerName: pub.ownerName,
      greeting: pub.greeting,
      updatedAt: pub.updatedAt,
      maxAudioMb: pub.maxAudioMb,
      aiEnabled: pub.aiEnabled,
      channelsCount: pub.channels.length,
    });
  }

  // GET /api/admin/status (authenticated owner dashboard info)
  if (path === "/api/admin/status" && request.method === "GET") {
    const auth = verifyAdmin(request, env, isLocalDev);
    if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);
    const state = await store.getState();
    const pub = getPublicConfig(env, state);
    const messages = await store.getMessages();
    return jsonResponse({
      ...pub,
      channels: getConfiguredChannels(env),
      aiProviders: {
        groqWhisper: Boolean(env.GROQ_API_KEY),
        gemini: Boolean(env.GEMINI_API_KEY),
      },
      devOpen: auth.devOpen,
      persistent: Boolean(store.isPersistent),
      messages,
    });
  }

  // POST /api/busy (toggle Busy Mode ON/OFF - used by /admin and Android MacroDroid webhook)
  if (path === "/api/busy" && (request.method === "POST" || request.method === "PUT")) {
    const auth = verifyAdmin(request, env, isLocalDev);
    if (!auth.ok) return jsonResponse({ error: auth.error }, auth.status);

    let body = {};
    const ct = request.headers.get("Content-Type") || "";
    if (ct.includes("application/json")) {
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "Invalid JSON body." }, 400);
      }
    }

    const queryBusy = url.searchParams.get("busy");
    const rawBusy = body.busy !== undefined ? body.busy : queryBusy;
    const state = await store.getState();
    const current = getPublicConfig(env, state).busy;

    let nextBusy;
    if (rawBusy === undefined || rawBusy === "toggle") {
      nextBusy = !current;
    } else if (typeof rawBusy === "boolean") {
      nextBusy = rawBusy;
    } else if (String(rawBusy).toLowerCase() === "true" || String(rawBusy) === "1" || String(rawBusy).toLowerCase() === "on") {
      nextBusy = true;
    } else if (String(rawBusy).toLowerCase() === "false" || String(rawBusy) === "0" || String(rawBusy).toLowerCase() === "off") {
      nextBusy = false;
    } else {
      return jsonResponse({ error: "busy must be true, false, or toggle." }, 400);
    }

    const nextState = {
      busy: nextBusy,
      updatedAt: new Date().toISOString(),
      updatedBy: cleanText(body.source, 30) || "admin",
    };
    await store.setState(nextState);
    return jsonResponse({ ok: true, ...nextState });
  }

  // POST /api/message (submit caller voice clip and/or transcript)
  if (path === "/api/message" && request.method === "POST") {
    const clientIp =
      request.headers.get("CF-Connecting-IP") ||
      request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
      "local";

    if (!isLocalDev && !checkRateLimit(clientIp)) {
      return jsonResponse(
        { error: "Too many messages submitted recently. Please wait a few minutes and try again." },
        429
      );
    }

    const maxAudioMb = Number(env.MAX_AUDIO_MB) > 0 ? Number(env.MAX_AUDIO_MB) : 10;
    const maxAudioBytes = maxAudioMb * 1024 * 1024;

    let callerName = "";
    let callerPhone = "";
    let transcript = "";
    let callerUrgency = "NORMAL";
    let audioBlob = null;
    let audioBytes = null;
    let audioMimeType = "";
    let filename = "voice-message.webm";

    const contentType = request.headers.get("Content-Type") || "";

    if (contentType.includes("multipart/form-data")) {
      let form;
      try {
        form = await request.formData();
      } catch {
        return jsonResponse({ error: "Could not parse uploaded form data." }, 400);
      }
      callerName = cleanText(form.get("callerName"), 80);
      callerPhone = normalizePhone(form.get("callerPhone"));
      transcript = cleanText(form.get("transcript"), 3000);
      const rawUrg = String(form.get("urgency") || "NORMAL").toUpperCase();
      callerUrgency = ["HIGH", "NORMAL", "LOW"].includes(rawUrg) ? rawUrg : "NORMAL";

      const fileEntry = form.get("audio");
      if (fileEntry && typeof fileEntry === "object" && typeof fileEntry.arrayBuffer === "function" && fileEntry.size > 0) {
        if (fileEntry.size > maxAudioBytes) {
          return jsonResponse({ error: `Audio recording exceeds ${maxAudioMb} MB limit.` }, 413);
        }
        audioMimeType = String(fileEntry.type || "audio/webm");
        if (!isAllowedAudioMime(audioMimeType)) {
          return jsonResponse({ error: "Unsupported audio format." }, 415);
        }
        const buf = await fileEntry.arrayBuffer();
        audioBytes = new Uint8Array(buf);
        audioBlob = new Blob([audioBytes], { type: audioMimeType });
        const ext = getExtensionForMime(audioMimeType);
        filename = `caller-message-${Date.now()}.${ext}`;
      }
    } else if (contentType.includes("application/json")) {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "Invalid JSON body." }, 400);
      }
      callerName = cleanText(body?.callerName, 80);
      callerPhone = normalizePhone(body?.callerPhone);
      transcript = cleanText(body?.transcript || body?.message, 3000);
      const rawUrg = String(body?.urgency || "NORMAL").toUpperCase();
      callerUrgency = ["HIGH", "NORMAL", "LOW"].includes(rawUrg) ? rawUrg : "NORMAL";
    } else {
      return jsonResponse({ error: "Unsupported Content-Type." }, 415);
    }

    if (!transcript && !audioBlob) {
      return jsonResponse({ error: "Please record a voice message or type your issue first." }, 400);
    }

    // Step 1: Optional Groq Whisper transcription for better accuracy across all browsers
    let finalMessage = transcript;
    let transcriptSource = transcript ? "browser_or_typed" : null;
    if (audioBlob && env.GROQ_API_KEY) {
      const groqText = await transcribeWithGroq(audioBlob, filename, env);
      if (groqText) {
        finalMessage = groqText;
        transcriptSource = "groq_whisper";
      }
    }

    // Step 2: Optional Gemini summary + urgency detection (+ fallback audio transcription)
    let summary = null;
    let reason = null;
    let urgency = callerUrgency;
    const geminiResult = await analyzeWithGemini({
      text: finalMessage,
      audioBytes,
      audioMimeType,
      callerName,
      callerPhone,
      env,
    });
    if (geminiResult) {
      if (!finalMessage && geminiResult.transcript) {
        finalMessage = geminiResult.transcript;
        transcriptSource = "gemini";
      }
      summary = geminiResult.summary;
      reason = geminiResult.reason;
      // Never downgrade an explicit HIGH urgency chosen by the caller
      if (callerUrgency !== "HIGH" && geminiResult.urgency) {
        urgency = geminiResult.urgency;
      }
    }

    const record = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      callerName: callerName || "Unknown Caller",
      callerPhone: callerPhone || "",
      message: finalMessage,
      transcriptSource,
      summary,
      reason,
      urgency,
      hasAudio: Boolean(audioBlob),
      audioMimeType: audioBlob ? audioMimeType : null,
      audioSizeBytes: audioBytes ? audioBytes.length : 0,
    };

    // Step 3: Forward over every configured free channel
    const deliveryResults = await Promise.all([
      sendTelegramNotification(record, audioBlob, filename, env),
      sendNtfyNotification(record, env),
      sendDiscordNotification(record, audioBlob, filename, env),
    ]);

    const activeResults = deliveryResults.filter((r) => !r.skipped);
    const deliveredTo = activeResults.filter((r) => r.ok).map((r) => r.channel);
    const failedChannels = activeResults.filter((r) => !r.ok);

    const savedRecord = {
      ...record,
      deliveredTo,
      deliveryErrors: failedChannels.length ? failedChannels : undefined,
    };
    await store.addMessage(savedRecord);

    // If the user hasn't connected any notification service yet, still return success locally
    // (or in test mode) with a clear indicator so the caller isn't confused.
    return jsonResponse({
      ok: true,
      id: savedRecord.id,
      summary: savedRecord.summary,
      urgency: savedRecord.urgency,
      reason: savedRecord.reason,
      transcript: savedRecord.message,
      deliveredTo,
      configuredChannels: activeResults.length,
      note:
        activeResults.length === 0
          ? "Message saved in local log. Configure Telegram, ntfy, or Discord to receive live alerts."
          : undefined,
    });
  }

  // POST /api/telegram/webhook (optional bot command listener)
  if (path === "/api/telegram/webhook" && request.method === "POST") {
    return handleTelegramWebhook(request, env, store);
  }

  return jsonResponse({ error: "API route not found." }, 404);
}

export { DEFAULT_GREETING, MAX_MESSAGES_LOG };
