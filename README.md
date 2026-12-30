# Busy Call Assistant (100% Free Stack)

A complete **Busy Mode call-screening system** built for **Android + Free SIM SMS**:

1. Turn **Busy Mode ON** (1-tap Android Quick Settings tile, `/admin` panel, or `/busy` in Telegram).
2. When someone calls you, **MacroDroid** sends a **free SMS** from your SIM containing your assistant link (`https://your-site/?from=[call_number]`).
3. The caller opens the link → hears the **voice greeting** (*"I'm currently busy and can't take your call. Please tell me what the issue is and I'll forward it right away."*) → speaks or types their message.
4. The backend transcribes it (browser live speech-to-text, plus optional free **Groq Whisper** / **Google Gemini** summary & urgency detection) and forwards the **caller info + transcript + voice clip** straight to your free notification app (**Telegram**, **ntfy.sh**, or **Discord**).

---

## What's Inside

- `public/index.html`, `public/styles.css`, `public/app.js` — Mobile-first voice assistant caller page (TTS greeting, `MediaRecorder` audio capture, live speech-to-text, type-instead tab, `?from=` phone prefill).
- `public/admin.html`, `public/admin.js` — Owner panel (Busy Mode toggle, copyable MacroDroid SMS & webhook templates, integration pills, recent messages log).
- `src/app-core.js` — Shared API handler (zero runtime dependencies; works identically in Node 24 and Cloudflare Workers).
- `src/worker.js` + `wrangler.toml` — Free 24/7 Cloudflare Workers deployment (optional KV storage for persistent Busy Mode toggle).
- `server.mjs` — Zero-dependency local Node.js server for instant testing.
- `MACRODROID_SETUP.md` — Exact Android MacroDroid setup steps.
- `tests/smoke.test.mjs` — Automated smoke tests.

---

## Step 1: Test Locally (Takes 10 Seconds)

```powershell
Copy-Item .env.example .env
npm start
```

Open:
- **Caller page:** `http://127.0.0.1:8787/?from=+919876543210`
- **Owner panel:** `http://127.0.0.1:8787/admin`

Run automated checks anytime:
```powershell
npm test
```

---

## Step 2: Connect a Free Notification Service

Pick **one** (or enable multiple — all are free):

### Option A (Recommended): Telegram Bot (Text + Voice Clip + `/busy` commands)
1. Open Telegram → search **@BotFather** → send `/newbot` → copy the **Bot Token**.
2. Search **@userinfobot** (or message your new bot once and open `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates`) to get your **Chat ID** (a number).
3. Put both in `.env` (for local) or Cloudflare Secrets (for live):
   - `TELEGRAM_BOT_TOKEN`
   - `TELEGRAM_CHAT_ID`

### Option B (Fastest Test, Zero Account): ntfy.sh
1. Install the free **ntfy** app on Android.
2. Subscribe to a unique hard-to-guess topic name (example: `my-busy-calls-83k9p2`).
3. Set `NTFY_TOPIC=my-busy-calls-83k9p2`.

### Option C: Discord Webhook
1. Create a private Discord server channel → **Settings → Integrations → Webhooks → New Webhook** → copy URL.
2. Set `DISCORD_WEBHOOK_URL=...`.

### Optional Free AI Upgrades (Recommended for iPhone/Safari callers + summaries)
- **Groq Whisper (free tier):** Get a key at https://console.groq.com/keys → set `GROQ_API_KEY`. Transcribes uploaded audio accurately across *all* browsers.
- **Google Gemini (free tier):** Get a key at https://aistudio.google.com/apikey → set `GEMINI_API_KEY`. Generates a 1-line summary + `HIGH` / `NORMAL` / `LOW` urgency tag (and transcribes audio if Groq isn't set).

---

## Step 3: Deploy Free 24/7 on Cloudflare Workers

Cloudflare Workers gives you a permanent public `https://...workers.dev` URL with **no sleep delay** and a generous free tier (no credit card required for basic Workers/Pages/KV).

1. **Login once:**
   ```powershell
   npx wrangler login
   ```
2. **Create free persistent storage (KV) for Busy Mode & logs:**
   ```powershell
   npx wrangler kv namespace create CALL_STATE
   ```
   Copy the `id` it prints, open `wrangler.toml`, uncomment the `[[kv_namespaces]]` block, and paste your `id`.
3. **Update `OWNER_NAME` and `GREETING_TEXT`** in `wrangler.toml` (optional).
4. **Set your private secrets** (prompts securely — never committed to git):
   ```powershell
   npx wrangler secret put ADMIN_TOKEN
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_CHAT_ID
   # Optional:
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   npx wrangler secret put NTFY_TOPIC
   npx wrangler secret put DISCORD_WEBHOOK_URL
   npx wrangler secret put GROQ_API_KEY
   npx wrangler secret put GEMINI_API_KEY
   ```
5. **Deploy:**
   ```powershell
   npm run cf:deploy
   ```
   Cloudflare prints your live URL, e.g. `https://busy-call-assistant.yourname.workers.dev`.

### Optional: Control Busy Mode From Telegram (`/busy`, `/free`, `/status`)
After deploying and setting `TELEGRAM_WEBHOOK_SECRET`, register the webhook once (replace placeholders):
```powershell
curl.exe -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" -H "Content-Type: application/json" -d '{\"url\":\"https://<YOUR-DOMAIN>/api/telegram/webhook\",\"secret_token\":\"<TELEGRAM_WEBHOOK_SECRET>\"}'
```

---

## Step 4: Set Up MacroDroid on Your Android Phone

Follow [MACRODROID_SETUP.md](MACRODROID_SETUP.md) to add:
1. A 1-tap **Busy Call** Quick Settings tile.
2. Automatic free SIM SMS replies pointing callers to `https://<YOUR-DOMAIN>/?from=[call_number]`.

---

## Security Notes
- Never commit `.env` or `.dev.vars` (both are gitignored).
- Always set a strong `ADMIN_TOKEN` when deployed online — the Worker fails closed (`503`) if `ADMIN_TOKEN` is missing.
- Telegram webhook commands strictly require both a matching `TELEGRAM_WEBHOOK_SECRET` and your own `TELEGRAM_CHAT_ID`.
- Without `GEMINI_API_KEY` / `GROQ_API_KEY`, the browser's live speech-to-text + raw voice recording still forward normally.
