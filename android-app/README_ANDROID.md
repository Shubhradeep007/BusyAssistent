# Busy Call Assistant — Native Android App (100% Free, On-Device)

Runs **directly on your Android phone** — no laptop, no PC running, and no cloud server required.

## What It Does
- **1-tap Busy Mode toggle** inside the app **and** as an Android **Quick Settings tile** (`Busy Call`).
- Automatically detects incoming calls while Busy Mode is ON:
  - Silences **or** rejects the call (configurable).
  - Sends a **free SIM SMS** via your selected SIM card (dual-SIM supported!).
  - Uses per-caller **cooldown** (default 5 min) so repeat callers don't get duplicate SMS replies.
- Automatically **captures the caller's SMS reply** (filters to recently screened callers by default so bank OTPs are ignored!).
- **Lists everything cleanly inside the app** with filters (`All` / `SMS Replies` / `Screened Calls` / `Open Only`), urgency tags, **Call Back**, **Mark Done**, and **Delete**.
- **Optional free forwarding** directly from your phone to **Telegram Bot**, **ntfy.sh**, or **Discord Webhook**, plus optional free **Gemini API** issue summary & urgency detection.

---

## How to Get the `.apk` on Your Phone (Free — Choose Either Method)

### Option A (Fastest — No Android Studio Needed!): Build Free with GitHub Actions
This repo already includes [.github/workflows/build-apk.yml](../.github/workflows/build-apk.yml).

1. Create a free repository on **GitHub** and push `d:\Research`:
   ```powershell
   cd d:\Research
   git init
   git add .
   git commit -m "Initial Busy Call Assistant Android app"
   git branch -M main
   git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
   git push -u origin main
   ```
2. Open your repo on GitHub → click the **Actions** tab → click **Build Android APK** (starts automatically on push, or click **Run workflow**).
3. Wait ~2–3 minutes → download **`BusyCallAssistant-APK`** from the **Artifacts** section.
4. Transfer/open **`app-debug.apk`** on your Android phone and tap **Install**.

### Option B: Build Locally with Android Studio
1. Install **Android Studio** (free).
2. Open the folder `d:\Research\android-app` in Android Studio.
3. Let Gradle sync, connect your Android phone via USB (with USB Debugging ON), and click **Run ▶** (or **Build → Build Bundle(s) / APK(s) → Build APK(s)**).

---

## First-Time Setup on Your Android Phone

1. Open **Busy Call Assistant**.
2. Tap **Grant Permissions** and allow **Phone**, **Call Log**, **Contacts**, **SMS**, and **Notifications**.
   - *Android 13/14+ sideload tip:* If SMS permission is greyed out ("Restricted setting"), go to **Android Settings → Apps → Busy Call Assistant → ⋮ (top right) → Allow restricted settings**, then come back and grant SMS.
3. Tap **Enable Call Screening** → select **Busy Call Assistant** (on Android 10+).
4. Open **Settings** inside the app:
   - Customize your **Auto-Reply SMS Message**.
   - Pick the **SIM card** that has free SMS.
   - *(Optional)* Paste your **Telegram Bot Token + Chat ID**, **ntfy topic**, **Discord Webhook**, or **Gemini API Key** → tap **Send Test Forward Alert**.
5. Pull down Android **Quick Settings** → tap edit (**pencil icon**) → drag the **Busy Call** tile into your active tiles for 1-tap ON/OFF anywhere!
6. *(Recommended)* Go to **Android Settings → Apps → Busy Call Assistant → Battery → Unrestricted** so Android doesn't kill the SMS/call listener in the background.

---

## Honest Note on In-Call Voice
Modern non-rooted Android blocks normal apps from injecting AI voice directly *into* a live SIM call or recording the caller's voice from the cellular call line. Using **free SIM SMS auto-reply + capturing the SMS reply inside the app (and optionally forwarding to Telegram/ntfy/Discord)** works reliably on every Android phone — even when the caller has **no internet**.
