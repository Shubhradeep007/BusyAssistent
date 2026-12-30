package com.busyassistant.app

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.telephony.SubscriptionManager
import android.widget.ArrayAdapter
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.busyassistant.app.data.AppDatabase
import com.busyassistant.app.data.Prefs
import com.busyassistant.app.data.Urgency
import com.busyassistant.app.databinding.ActivitySettingsBinding
import com.busyassistant.app.util.Forwarder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class SettingsActivity : AppCompatActivity() {

    private lateinit var binding: ActivitySettingsBinding
    private lateinit var prefs: Prefs
    private val simOptions = mutableListOf<Pair<Int, String>>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivitySettingsBinding.inflate(layoutInflater)
        setContentView(binding.root)

        prefs = Prefs(this)

        binding.btnBack.setOnClickListener { finish() }
        loadFields()
        loadSimPicker()

        binding.btnSave.setOnClickListener {
            saveFields()
            Toast.makeText(this, "Settings saved", Toast.LENGTH_SHORT).show()
            finish()
        }

        binding.btnTestForward.setOnClickListener {
            saveFields()
            runForwardTest()
        }

        binding.btnClearLogs.setOnClickListener {
            AlertDialog.Builder(this)
                .setTitle("Clear all logs?")
                .setMessage("This deletes all saved screened calls, SMS replies, and cooldown history.")
                .setPositiveButton("Clear") { _, _ ->
                    AppDatabase.get(this).clearAllMessages()
                    Toast.makeText(this, "Cleared all logs", Toast.LENGTH_SHORT).show()
                }
                .setNegativeButton("Cancel", null)
                .show()
        }
    }

    private fun loadFields() {
        binding.etSmsTemplate.setText(prefs.smsTemplate)
        binding.etCooldown.setText(prefs.cooldownMinutes.toString())
        binding.switchRejectCalls.isChecked = prefs.rejectCalls
        binding.switchUnknownOnly.isChecked = prefs.unknownOnly
        binding.switchScreenedOnly.isChecked = prefs.captureScreenedOnly
        binding.etTelegramToken.setText(prefs.telegramBotToken)
        binding.etTelegramChatId.setText(prefs.telegramChatId)
        binding.etNtfyTopic.setText(prefs.ntfyTopic)
        binding.etDiscordUrl.setText(prefs.discordWebhookUrl)
        binding.etGeminiKey.setText(prefs.geminiApiKey)
    }

    private fun saveFields() {
        prefs.smsTemplate = binding.etSmsTemplate.text?.toString().orEmpty()
        prefs.cooldownMinutes = binding.etCooldown.text?.toString()?.toIntOrNull() ?: 5
        prefs.rejectCalls = binding.switchRejectCalls.isChecked
        prefs.unknownOnly = binding.switchUnknownOnly.isChecked
        prefs.captureScreenedOnly = binding.switchScreenedOnly.isChecked
        prefs.telegramBotToken = binding.etTelegramToken.text?.toString().orEmpty()
        prefs.telegramChatId = binding.etTelegramChatId.text?.toString().orEmpty()
        prefs.ntfyTopic = binding.etNtfyTopic.text?.toString().orEmpty()
        prefs.discordWebhookUrl = binding.etDiscordUrl.text?.toString().orEmpty()
        prefs.geminiApiKey = binding.etGeminiKey.text?.toString().orEmpty()

        val selectedPos = binding.spinnerSim.selectedItemPosition
        if (selectedPos in simOptions.indices) {
            prefs.simSubscriptionId = simOptions[selectedPos].first
        }
    }

    private fun loadSimPicker() {
        simOptions.clear()
        simOptions.add(-1 to "System Default SIM")

        val hasPhonePerm = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.READ_PHONE_STATE
        ) == PackageManager.PERMISSION_GRANTED

        if (hasPhonePerm) {
            try {
                val subMgr = getSystemService(SubscriptionManager::class.java)
                val activeList = subMgr?.activeSubscriptionInfoList.orEmpty()
                for (info in activeList) {
                    val slot = info.simSlotIndex + 1
                    val carrier = info.carrierName?.toString().orEmpty().ifBlank { "Carrier" }
                    simOptions.add(info.subscriptionId to "SIM $slot — $carrier")
                }
            } catch (_: SecurityException) {
                // fallback to default SIM only
            }
        }

        val labels = simOptions.map { it.second }
        val spinnerAdapter = ArrayAdapter(this, android.R.layout.simple_spinner_item, labels).apply {
            setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        }
        binding.spinnerSim.adapter = spinnerAdapter

        val idx = simOptions.indexOfFirst { it.first == prefs.simSubscriptionId }
        binding.spinnerSim.setSelection(if (idx >= 0) idx else 0)
    }

    private fun runForwardTest() {
        if (!prefs.hasAnyForwardingChannel()) {
            AlertDialog.Builder(this)
                .setTitle("No forwarding channel set")
                .setMessage("Add a Telegram Bot Token + Chat ID, ntfy topic, or Discord Webhook URL first.")
                .setPositiveButton("OK", null)
                .show()
            return
        }

        binding.btnTestForward.isEnabled = false
        binding.btnTestForward.text = "Sending test alert..."

        CoroutineScope(Dispatchers.IO).launch {
            val outcome = Forwarder.forwardReply(
                prefs = prefs,
                displayName = "Test Caller",
                phone = "+919876543210",
                message = "This is a test alert from your Busy Call Assistant Android app.",
                summary = "Test notification check",
                urgency = Urgency.NORMAL,
                createdAt = System.currentTimeMillis()
            )
            withContext(Dispatchers.Main) {
                binding.btnTestForward.isEnabled = true
                binding.btnTestForward.text = "Send Test Forward Alert"

                val summary = buildString {
                    if (outcome.sentChannels.isNotEmpty()) {
                        appendLine("Sent successfully to: ${outcome.sentChannels.joinToString(", ")}")
                    }
                    if (outcome.errors.isNotEmpty()) {
                        appendLine("Errors:")
                        outcome.errors.forEach { appendLine("• $it") }
                    }
                }.trim()

                AlertDialog.Builder(this@SettingsActivity)
                    .setTitle(if (outcome.errors.isEmpty()) "Test Succeeded" else "Test Result")
                    .setMessage(summary.ifEmpty { "Nothing sent." })
                    .setPositiveButton("OK", null)
                    .show()
            }
        }
    }
}
