package com.busyassistant.app.util

import com.busyassistant.app.data.AiAnalysis
import com.busyassistant.app.data.Urgency
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object GeminiSummarizer {

    private const val ENDPOINT =
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"

    fun analyze(apiKey: String, callerName: String, phone: String, message: String): AiAnalysis? {
        if (apiKey.isBlank() || message.isBlank()) return null

        return try {
            val prompt = buildString {
                appendLine("You are helping screen a missed phone call SMS reply while the user is busy.")
                appendLine("Return strictly valid JSON with keys: \"summary\" (1 concise sentence, max 140 chars) and \"urgency\" (\"HIGH\" | \"NORMAL\" | \"LOW\").")
                if (callerName.isNotBlank()) appendLine("Caller: $callerName")
                if (phone.isNotBlank()) appendLine("Phone: $phone")
                appendLine("Reply SMS: $message")
            }

            val payload = JSONObject().apply {
                put(
                    "contents",
                    JSONArray().put(
                        JSONObject().put(
                            "parts",
                            JSONArray().put(JSONObject().put("text", prompt))
                        )
                    )
                )
                put(
                    "generationConfig",
                    JSONObject()
                        .put("temperature", 0.2)
                        .put("responseMimeType", "application/json")
                )
            }

            val conn = (URL(ENDPOINT).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("x-goog-api-key", apiKey.trim())
            }

            try {
                conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
                if (conn.responseCode !in 200..299) return null
                val raw = conn.inputStream.bufferedReader().use { it.readText() }
                val root = JSONObject(raw)
                val text = root
                    .optJSONArray("candidates")
                    ?.optJSONObject(0)
                    ?.optJSONObject("content")
                    ?.optJSONArray("parts")
                    ?.optJSONObject(0)
                    ?.optString("text")
                    .orEmpty()
                if (text.isBlank()) return null

                val parsed = JSONObject(text)
                val summary = parsed.optString("summary").trim().take(180).ifEmpty { null }
                val urgencyRaw = parsed.optString("urgency").trim().uppercase()
                val urgency = if (urgencyRaw in listOf(Urgency.HIGH, Urgency.NORMAL, Urgency.LOW)) {
                    urgencyRaw
                } else {
                    null
                }
                AiAnalysis(summary = summary, urgency = urgency)
            } finally {
                conn.disconnect()
            }
        } catch (_: Exception) {
            null
        }
    }
}
