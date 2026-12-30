package com.busyassistant.app.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import com.busyassistant.app.data.AppDatabase
import com.busyassistant.app.data.EventType
import com.busyassistant.app.data.MessageEntry
import com.busyassistant.app.data.Prefs
import com.busyassistant.app.data.Urgency
import com.busyassistant.app.util.Forwarder
import com.busyassistant.app.util.GeminiSummarizer
import com.busyassistant.app.util.Notifier
import com.busyassistant.app.util.PhoneUtils
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class SmsReplyReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        if (messages.isNullOrEmpty()) return

        // Combine multi-part SMS from the same sender cleanly.
        val grouped = linkedMapOf<String, StringBuilder>()
        for (sms in messages) {
            val sender = sms.originatingAddress ?: continue
            val text = sms.messageBody ?: continue
            grouped.getOrPut(sender) { StringBuilder() }.append(text)
        }
        if (grouped.isEmpty()) return

        val appCtx = context.applicationContext
        val prefs = Prefs(appCtx)
        val db = AppDatabase.get(appCtx)
        val pendingResult = goAsync()

        CoroutineScope(Dispatchers.IO).launch {
            try {
                // Only capture replies from callers screened within the last 12 hours when strict filter is ON.
                val screenedWindowMs = 12L * 60 * 60 * 1000

                for ((sender, bodyBuilder) in grouped) {
                    val body = bodyBuilder.toString().trim()
                    if (body.isEmpty()) continue

                    val normalized = PhoneUtils.normalize(sender)
                    val isRealPhone = PhoneUtils.looksLikeRealPhone(sender)
                    val wasScreened = isRealPhone && db.wasScreenedRecently(normalized, screenedWindowMs)

                    val shouldCapture = if (prefs.captureScreenedOnly) {
                        wasScreened
                    } else {
                        prefs.busyMode && isRealPhone
                    }
                    if (!shouldCapture) continue

                    val displayName = PhoneUtils.lookupContactName(appCtx, sender) ?: sender
                    val now = System.currentTimeMillis()
                    val rowId = db.insertMessage(
                        MessageEntry(
                            eventType = EventType.SMS_REPLY,
                            phone = sender,
                            normalizedPhone = normalized,
                            displayName = displayName,
                            body = body,
                            urgency = Urgency.NORMAL,
                            forwardedTo = "",
                            createdAt = now
                        )
                    )

                    // Optional free Gemini summary & urgency detection
                    val ai = GeminiSummarizer.analyze(prefs.geminiApiKey, displayName, sender, body)
                    val summary = ai?.summary
                    val urgency = Urgency.normalize(ai?.urgency)

                    // Forward over Telegram / ntfy / Discord (if configured)
                    val outcome = if (prefs.hasAnyForwardingChannel()) {
                        Forwarder.forwardReply(prefs, displayName, sender, body, summary, urgency, now)
                    } else {
                        null
                    }

                    val sentLabel = outcome?.sentChannels?.joinToString(", ").orEmpty()
                    val errLabel = outcome?.errors?.joinToString("; ")?.ifEmpty { null }
                    db.updateForwardStatus(rowId, summary, urgency, sentLabel, errLabel)

                    Notifier.showSmsReply(appCtx, displayName, sender, summary ?: body, urgency)
                    appCtx.sendBroadcast(Intent(Prefs.ACTION_DATA_UPDATED).setPackage(appCtx.packageName))
                }
            } finally {
                pendingResult.finish()
            }
        }
    }
}
