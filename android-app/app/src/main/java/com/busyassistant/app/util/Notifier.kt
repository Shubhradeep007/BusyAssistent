package com.busyassistant.app.util

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.busyassistant.app.MainActivity
import com.busyassistant.app.R
import com.busyassistant.app.data.Urgency

object Notifier {
    private const val CHANNEL_REPLIES = "busy_replies"
    private const val CHANNEL_CALLS = "busy_calls"

    fun ensureChannels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val replyChannel = NotificationChannel(
            CHANNEL_REPLIES,
            "Caller SMS Replies",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Alerts when a screened caller replies with their issue."
        }
        val callChannel = NotificationChannel(
            CHANNEL_CALLS,
            "Screened Calls",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "Quiet log alerts when Busy Mode auto-replies to an incoming call."
        }
        manager.createNotificationChannel(replyChannel)
        manager.createNotificationChannel(callChannel)
    }

    private fun canPost(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        }
        return true
    }

    fun showCallScreened(context: Context, displayName: String, phone: String, smsSent: Boolean) {
        if (!canPost(context)) return
        ensureChannels(context)
        val openIntent = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val body = if (smsSent) {
            "Sent free Busy SMS to $displayName ($phone)"
        } else {
            "Logged missed call from $displayName ($phone)"
        }
        val notif = NotificationCompat.Builder(context, CHANNEL_CALLS)
            .setSmallIcon(R.drawable.ic_tile_busy)
            .setContentTitle("Call Screened (Busy Mode)")
            .setContentText(body)
            .setAutoCancel(true)
            .setContentIntent(openIntent)
            .build()
        NotificationManagerCompat.from(context).notify((System.currentTimeMillis() % 100000).toInt(), notif)
    }

    fun showSmsReply(
        context: Context,
        displayName: String,
        phone: String,
        message: String,
        urgency: String
    ) {
        if (!canPost(context)) return
        ensureChannels(context)
        val openIntent = PendingIntent.getActivity(
            context,
            1,
            Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val dialIntent = PendingIntent.getActivity(
            context,
            phone.hashCode(),
            Intent(Intent.ACTION_DIAL, Uri.parse(PhoneUtils.telUri(phone))),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val titlePrefix = if (urgency == Urgency.HIGH) "URGENT reply: " else "Reply from "
        val notif = NotificationCompat.Builder(context, CHANNEL_REPLIES)
            .setSmallIcon(R.drawable.ic_tile_busy)
            .setContentTitle("$titlePrefix$displayName")
            .setContentText(message)
            .setStyle(NotificationCompat.BigTextStyle().bigText("$message\n($phone)"))
            .setPriority(
                if (urgency == Urgency.HIGH) NotificationCompat.PRIORITY_HIGH
                else NotificationCompat.PRIORITY_DEFAULT
            )
            .setAutoCancel(true)
            .setContentIntent(openIntent)
            .addAction(0, "Call Back", dialIntent)
            .build()
        NotificationManagerCompat.from(context).notify((System.currentTimeMillis() % 100000).toInt() + 100, notif)
    }
}
