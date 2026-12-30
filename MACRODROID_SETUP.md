# Android MacroDroid Setup (Free SIM SMS Auto-Reply)

Use the **free version of MacroDroid** from the Google Play Store (free tier allows up to 5 macros — you only need **2 macros**!).

> **Important:** Make sure you deploy the web app first (see [README.md](README.md)) so you have a real public `https://...` URL instead of `http://127.0.0.1:8787`.

---

## Macro 1: One-Tap "Busy Mode" Toggle (Quick Settings Tile)

This gives you a button in your Android pull-down Quick Settings shade (next to Wi-Fi / Flashlight).

1. Open **MacroDroid** → tap **Variables** → create a **Boolean** variable named `busy_mode` (default: `False`).
2. Go to **Macros** → **+** (Add Macro):
   - **Name:** `Toggle Busy Mode`
   - **Trigger:** **Device Events** → **Quick Settings Tile** → choose **Tile 1** → label it `Busy Call`.
   - **Actions:**
     1. **Variables** → **Set Variable** → `busy_mode` → **Invert** (toggles True ↔ False).
     2. *(Optional, keeps your web page in sync)* **Applications / Connectivity** → **HTTP Request**:
        - **Method:** `POST`
        - **URL:** `https://YOUR-DOMAIN.workers.dev/api/busy`
        - **Content Type:** `application/json`
        - **Headers:** `Authorization: Bearer YOUR_ADMIN_TOKEN`
        - **Body:** `{"busy": [lv=busy_mode], "source": "android"}`
          *(Note: MacroDroid global boolean is `[v=busy_mode]`; test this output or use an If/Else sending `{"busy": true}` and `{"busy": false}`.)*
     3. **Notifications** → **Display Notification** (or **Pop-up Message**) so you can see whether Busy Mode is ON or OFF.
3. Pull down your Android notification shade → tap the **edit (pencil)** icon → drag the **Busy Call** tile into your active tiles!

*(Tip: You can also use `/busy` and `/free` in your Telegram Bot if you only want to switch from chat.)*

---

## Macro 2: Auto-Reply Free SMS When Someone Calls in Busy Mode

1. Go to **Macros** → **+** (Add Macro):
   - **Name:** `Busy Call SMS Reply`
   - **Trigger:** **Call/SMS** → **Call Incoming** → **Any Number** *(or choose "Not in Contacts" / specific groups if you prefer).*
     - *(Alternative: use **Call Missed** if you prefer letting the phone ring silently instead of rejecting the call.)*
   - **Actions:**
     1. *(Optional)* **Call/SMS** → **Reject Call** (immediately hangs up so callers go straight to your SMS) **OR** **Volume** → **Silence Ringer**.
     2. **Call/SMS** → **Send SMS**:
        - **Phone Number:** `[call_number]`
        - **SIM:** pick the SIM that has free SMS (important on dual-SIM phones!)
        - **Message:**
          ```text
          I'm busy right now and can't take calls. Please tap here to tell me what the issue is — it will be forwarded to me immediately: https://YOUR-DOMAIN.workers.dev/?from=[call_number]
          ```
     3. *(Optional anti-spam cooldown)* Create a **Stopwatch** or wait **5 minutes**, or use **MacroDroid Constraint** → **Global Variable** to avoid replying to the exact same caller twice in a row.
        - Easy built-in way: store `[call_number]` in a string variable `last_caller` with a constraint `last_caller != [call_number]`, OR add **MacroDroid Action → MacroDroid Specific → Disable Macro** + wait 30 seconds + re-enable for quick rate-limiting.
   - **Constraints:**
     - **MacroDroid Variable** → `busy_mode` **= True**
2. **Grant Android Permissions** when MacroDroid asks:
   - Phone / Call logs (to read `[call_number]`)
   - Send SMS (to send via your SIM)
   - Disable battery optimization for MacroDroid so Android doesn't put it to sleep!

---

## Quick Test Checklist

1. Turn **Busy Call** tile **ON**.
2. Ask a friend (or use a second phone) to call your Android phone.
3. Confirm:
   - Your phone rejects/silences the call.
   - The caller receives your free SMS with their number filled in `?from=+91...`.
   - When they open the link, tap **Start Voice Assistant**, speak their issue, and tap **Forward Message** — you receive it instantly on **Telegram / ntfy / Discord**!
4. Turn **Busy Call** tile **OFF** and verify normal calls come through without any SMS reply.

## Notes on Android / Carriers
- **Avoid SMS spam blocks:** In India (TRAI) / most carriers, standard personal SMS packs allow ~100 free SMS/day, so enabling a cooldown rule keeps you well within limits.
- **Same number calling twice:** Use `last_caller` + a 5-minute reset macro so a persistent caller doesn't get 3 identical links.
- **No links in first SMS?** Rarely, a carrier might delay SMS messages containing unfamiliar domains. If that happens, test with your own second phone first.
