package com.busyassistant.app.util

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import com.busyassistant.app.data.AppDatabase
import com.busyassistant.app.data.EventType
import com.busyassistant.app.data.MessageEntry
import com.busyassistant.app.data.Prefs
import com.busyassistant.app.data.Urgency

object CallAutomation {

    /**
     * Handles an incoming call while Busy Mode is ON:
     * - Checks "unknown numbers only" rule
     * - Checks per-caller cooldown so repeat callers don't get spammed
     * - Sends free SIM SMS via chosen SIM subscription
     * - Logs the screened call locally in SQLite and notifies the user
     *
     * Returns true if the call should be rejected/silenced by CallScreeningService.
     */
    fun handleIncomingCall(context: Context, rawPhone: String?): Boolean {
        val prefs = Prefs(context)
        if (!prefs.busyMode) return false
        if (!PhoneUtils.looksLikeRealPhone(rawPhone)) return false

        val phone = rawPhone!!.trim()
        val normalized = PhoneUtils.normalize(phone)
        val contactName = PhoneUtils.lookupContactName(context, phone)
        val displayName = contactName ?: "Unknown Caller"

        if (prefs.unknownOnly && contactName != null) {
            return false
        }

        val db = AppDatabase.get(context)
        val cooldownMs = prefs.cooldownMinutes * 60_000L
        if (db.wasScreenedRecently(normalized, cooldownMs)) {
            // Still silence/reject during cooldown, just don't send a duplicate SMS.
            return true
        }

        val smsResult = sendBusySms(context, prefs, phone)
        db.markReplied(normalized, displayName)

        val logBody = if (smsResult == null) {
            "Auto-replied via free SIM SMS: \"${prefs.smsTemplate}\""
        } else {
            "Call screened, but SMS failed: $smsResult"
        }

        db.insertMessage(
            MessageEntry(
                eventType = EventType.MISSED_CALL,
                phone = phone,
                normalizedPhone = normalized,
                displayName = displayName,
                body = logBody,
                urgency = Urgency.NORMAL,
                forwardedTo = if (smsResult == null) "SIM SMS Sent" else "",
                forwardError = smsResult
            )
        )

        Notifier.showCallScreened(context, displayName, phone, smsSent = smsResult == null)
        context.sendBroadcast(Intent(Prefs.ACTION_DATA_UPDATED).setPackage(context.packageName))
        return true
    }

    /** Sends an SMS using the user's chosen SIM (supports multi-part SMS). Returns null on success. */
    @Suppress("DEPRECATION")
    private fun sendBusySms(context: Context, prefs: Prefs, destination: String): String? {
        val hasPerm = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.SEND_SMS
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasPerm) return "SEND_SMS permission not granted"

        return try {
            val subId = prefs.simSubscriptionId
            val smsManager: SmsManager = when {
                subId != -1 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
                    context.getSystemService(SmsManager::class.java).createForSubscriptionId(subId)
                }
                subId != -1 -> {
                    SmsManager.getSmsManagerForSubscriptionId(subId)
                }
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
                    context.getSystemService(SmsManager::class.java)
                }
                else -> {
                    SmsManager.getDefault()
                }
            }

            val parts = smsManager.divideMessage(prefs.smsTemplate)
            if (parts.size > 1) {
                smsManager.sendMultipartTextMessage(destination, null, parts, null, null)
            } else {
                smsManager.sendTextMessage(destination, null, prefs.smsTemplate, null, null)
            }
            null
        } catch (e: Exception) {
            e.message ?: "Could not send SMS"
        }
    }
}
