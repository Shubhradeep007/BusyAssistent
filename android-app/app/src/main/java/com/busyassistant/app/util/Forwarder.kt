package com.busyassistant.app.util

import com.busyassistant.app.data.ForwardOutcome
import com.busyassistant.app.data.Prefs
import com.busyassistant.app.data.Urgency
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

object Forwarder {

    fun forwardReply(
        prefs: Prefs,
        displayName: String,
        phone: String,
        message: String,
        summary: String?,
        urgency: String,
        createdAt: Long
    ): ForwardOutcome {
        val sent = mutableListOf<String>()
        val errors = mutableListOf<String>()

        if (prefs.telegramBotToken.isNotEmpty() && prefs.telegramChatId.isNotEmpty()) {
            val err = sendTelegram(prefs.telegramBotToken, prefs.telegramChatId, displayName, phone, message, summary, urgency, createdAt)
            if (err == null) sent.add("Telegram") else errors.add("Telegram: $err")
        }

        if (prefs.ntfyTopic.isNotEmpty()) {
            val err = sendNtfy(prefs.ntfyServer, prefs.ntfyTopic, displayName, phone, message, summary, urgency)
            if (err == null) sent.add("ntfy") else errors.add("ntfy: $err")
        }

        if (prefs.discordWebhookUrl.isNotEmpty()) {
            val err = sendDiscord(prefs.discordWebhookUrl, displayName, phone, message, summary, urgency)
            if (err == null) sent.add("Discord") else errors.add("Discord: $err")
        }

        return ForwardOutcome(sent, errors)
    }

    private fun sendTelegram(
        token: String,
        chatId: String,
        displayName: String,
        phone: String,
        message: String,
        summary: String?,
        urgency: String,
        createdAt: Long
    ): String? {
        val badge = when (urgency) {
            Urgency.HIGH -> "🚨 URGENT Call Reply"
            Urgency.LOW -> "ℹ️ Low Priority Reply"
            else -> "📩 Busy Call SMS Reply"
        }
        val text = buildString {
            appendLine("<b>$badge</b>")
            appendLine()
            appendLine("<b>From:</b> ${PhoneUtils.escapeHtml(displayName)}")
            appendLine("<b>Phone:</b> <code>${PhoneUtils.escapeHtml(phone)}</code>")
            if (!summary.isNullOrBlank()) {
                appendLine("<b>Summary:</b> ${PhoneUtils.escapeHtml(summary)}")
            }
            appendLine()
            appendLine("<b>Message:</b>")
            appendLine(PhoneUtils.escapeHtml(message))
            appendLine()
            append("<i>${PhoneUtils.escapeHtml(PhoneUtils.formatTimestamp(createdAt))}</i>")
        }

        val body = JSONObject()
            .put("chat_id", chatId)
            .put("text", text)
            .put("parse_mode", "HTML")
            .put("disable_web_page_preview", true)
            .toString()

        return postJson("https://api.telegram.org/bot$token/sendMessage", body)
    }

    private fun sendNtfy(
        server: String,
        topic: String,
        displayName: String,
        phone: String,
        message: String,
        summary: String?,
        urgency: String
    ): String? {
        return try {
            val cleanServer = server.trimEnd('/')
            val encodedTopic = URLEncoder.encode(topic, "UTF-8").replace("+", "%20")
            val url = URL("$cleanServer/$encodedTopic")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Title", "Busy Reply: $displayName")
                setRequestProperty(
                    "Priority",
                    when (urgency) {
                        Urgency.HIGH -> "5"
                        Urgency.LOW -> "2"
                        else -> "4"
                    }
                )
                setRequestProperty(
                    "Tags",
                    if (urgency == Urgency.HIGH) "rotating_light,telephone_receiver" else "telephone_receiver"
                )
                val tel = PhoneUtils.telUri(phone)
                if (tel.length > 4) {
                    setRequestProperty("Actions", "view, Call Back, $tel")
                }
            }
            val body = buildString {
                appendLine("Phone: $phone")
                if (!summary.isNullOrBlank()) appendLine("Summary: $summary")
                append(message)
            }
            try {
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                if (conn.responseCode in 200..299) null else "HTTP ${conn.responseCode}"
            } finally {
                conn.disconnect()
            }
        } catch (e: Exception) {
            e.message ?: "Network error"
        }
    }

    private fun sendDiscord(
        webhookUrl: String,
        displayName: String,
        phone: String,
        message: String,
        summary: String?,
        urgency: String
    ): String? {
        val color = when (urgency) {
            Urgency.HIGH -> 0xEF4444
            Urgency.LOW -> 0x64748B
            else -> 0x3B82F6
        }
        val fields = JSONArray()
            .put(JSONObject().put("name", "Caller").put("value", displayName).put("inline", true))
            .put(JSONObject().put("name", "Phone").put("value", phone).put("inline", true))
            .put(JSONObject().put("name", "Urgency").put("value", urgency).put("inline", true))
        if (!summary.isNullOrBlank()) {
            fields.put(JSONObject().put("name", "Summary").put("value", summary).put("inline", false))
        }
        fields.put(JSONObject().put("name", "SMS Reply").put("value", message.take(1000)).put("inline", false))

        val payload = JSONObject()
            .put("username", "Busy Call Assistant")
            .put(
                "embeds",
                JSONArray().put(
                    JSONObject()
                        .put("title", if (urgency == Urgency.HIGH) "🚨 Urgent Call Reply" else "📩 Busy Call SMS Reply")
                        .put("color", color)
                        .put("fields", fields)
                )
            )
            .toString()

        return postJson(webhookUrl, payload)
    }

    private fun postJson(urlStr: String, jsonBody: String): String? {
        return try {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            try {
                conn.outputStream.use { it.write(jsonBody.toByteArray(Charsets.UTF_8)) }
                if (conn.responseCode in 200..299) null else "HTTP ${conn.responseCode}"
            } finally {
                conn.disconnect()
            }
        } catch (e: Exception) {
            e.message ?: "Network error"
        }
    }
}
