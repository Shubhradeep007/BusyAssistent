package com.busyassistant.app

import android.Manifest
import android.app.role.RoleManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.service.quicksettings.TileService
import android.view.View
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.LinearLayoutManager
import com.busyassistant.app.data.AppDatabase
import com.busyassistant.app.data.Prefs
import com.busyassistant.app.databinding.ActivityMainBinding
import com.busyassistant.app.service.BusyQuickTileService
import com.busyassistant.app.util.Notifier
import com.busyassistant.app.util.PhoneUtils

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var prefs: Prefs
    private lateinit var db: AppDatabase
    private lateinit var adapter: MessageAdapter

    private var currentFilter: String = AppDatabase.FILTER_ALL

    private val updateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            refreshUi()
        }
    }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) {
        updatePermissionBanner()
    }

    private val callRoleLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        updatePermissionBanner()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        prefs = Prefs(this)
        db = AppDatabase.get(this)
        Notifier.ensureChannels(this)

        adapter = MessageAdapter(
            onCallBack = { entry ->
                val intent = Intent(Intent.ACTION_DIAL, Uri.parse(PhoneUtils.telUri(entry.phone)))
                startActivity(intent)
            },
            onToggleResolved = { entry ->
                db.setResolved(entry.id, !entry.isResolved)
                refreshUi()
            },
            onDelete = { entry ->
                db.deleteMessage(entry.id)
                refreshUi()
            }
        )

        binding.recyclerMessages.layoutManager = LinearLayoutManager(this)
        binding.recyclerMessages.adapter = adapter

        binding.btnSettings.setOnClickListener {
            startActivity(Intent(this, SettingsActivity::class.java))
        }

        binding.switchBusyMode.setOnCheckedChangeListener { _, isChecked ->
            if (prefs.busyMode != isChecked) {
                prefs.busyMode = isChecked
                requestTileRefresh()
                renderBusyCard()
            }
        }

        binding.btnGrantPerms.setOnClickListener { requestMissingPermissions() }
        binding.btnCallRole.setOnClickListener { requestCallScreeningRole() }

        binding.chipGroupFilter.setOnCheckedStateChangeListener { _, checkedIds ->
            currentFilter = when (checkedIds.firstOrNull()) {
                R.id.chipReplies -> AppDatabase.FILTER_REPLIES
                R.id.chipCalls -> AppDatabase.FILTER_CALLS
                R.id.chipOpen -> AppDatabase.FILTER_OPEN
                else -> AppDatabase.FILTER_ALL
            }
            refreshList()
        }
    }

    override fun onStart() {
        super.onStart()
        ContextCompat.registerReceiver(
            this,
            updateReceiver,
            IntentFilter(Prefs.ACTION_DATA_UPDATED),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        refreshUi()
    }

    override fun onStop() {
        super.onStop()
        try {
            unregisterReceiver(updateReceiver)
        } catch (_: IllegalArgumentException) {
            // already unregistered
        }
    }

    private fun refreshUi() {
        renderBusyCard()
        updatePermissionBanner()
        refreshList()
    }

    private fun renderBusyCard() {
        val busy = prefs.busyMode
        if (binding.switchBusyMode.isChecked != busy) {
            binding.switchBusyMode.isChecked = busy
        }
        if (busy) {
            binding.tvBusyTitle.text = "Busy Mode is ON"
            binding.tvBusyTitle.setTextColor(ContextCompat.getColor(this, R.color.status_busy))
            binding.tvBusyDesc.text = if (prefs.rejectCalls) {
                "Rejecting calls & sending your free SIM SMS."
            } else {
                "Silencing calls & sending your free SIM SMS."
            }
        } else {
            binding.tvBusyTitle.text = "Busy Mode is OFF"
            binding.tvBusyTitle.setTextColor(ContextCompat.getColor(this, R.color.text_primary))
            binding.tvBusyDesc.text = "Normal calls ring as usual."
        }

        val (calls, replies, openCount) = db.getStats()
        binding.tvStatCalls.text = calls.toString()
        binding.tvStatReplies.text = replies.toString()
        binding.tvStatOpen.text = openCount.toString()

        val channels = buildList {
            if (prefs.telegramBotToken.isNotEmpty() && prefs.telegramChatId.isNotEmpty()) add("Telegram")
            if (prefs.ntfyTopic.isNotEmpty()) add("ntfy")
            if (prefs.discordWebhookUrl.isNotEmpty()) add("Discord")
        }
        binding.tvForwardingStatus.text = if (channels.isNotEmpty()) {
            "Also forwarding replies to: ${channels.joinToString(", ")}"
        } else {
            "Forwarding: On-phone inbox only (add Telegram/ntfy/Discord in Settings)"
        }
    }

    private fun refreshList() {
        val items = db.getMessages(currentFilter)
        adapter.submitList(items)
        binding.tvEmpty.visibility = if (items.isEmpty()) View.VISIBLE else View.GONE
        binding.recyclerMessages.visibility = if (items.isEmpty()) View.GONE else View.VISIBLE
    }

    private fun requiredPermissions(): List<String> {
        val list = mutableListOf(
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.READ_CALL_LOG,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.SEND_SMS,
            Manifest.permission.RECEIVE_SMS
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            list.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        return list
    }

    private fun missingPermissions(): List<String> = requiredPermissions().filter {
        ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
    }

    private fun hasCallScreeningRole(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return true
        val rm = getSystemService(RoleManager::class.java) ?: return false
        return rm.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING) &&
            rm.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)
    }

    private fun updatePermissionBanner() {
        val missing = missingPermissions()
        val hasRole = hasCallScreeningRole()
        if (missing.isEmpty() && hasRole) {
            binding.cardPermissions.visibility = View.GONE
            return
        }

        binding.cardPermissions.visibility = View.VISIBLE
        binding.btnGrantPerms.visibility = if (missing.isNotEmpty()) View.VISIBLE else View.GONE
        binding.btnCallRole.visibility = if (!hasRole) View.VISIBLE else View.GONE

        val note = buildList {
            if (missing.isNotEmpty()) add("grant Phone/SMS permissions (${missing.size} missing)")
            if (!hasRole) add("enable Call Screening role for Android 10+ auto-silence/reject")
        }.joinToString(" and ")
        binding.tvPermMessage.text = "Almost ready: please $note."
    }

    private fun requestMissingPermissions() {
        val missing = missingPermissions()
        if (missing.isNotEmpty()) {
            permissionLauncher.launch(missing.toTypedArray())
        }
    }

    private fun requestCallScreeningRole() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        val rm = getSystemService(RoleManager::class.java) ?: return
        if (rm.isRoleAvailable(RoleManager.ROLE_CALL_SCREENING)) {
            callRoleLauncher.launch(rm.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING))
        }
    }

    private fun requestTileRefresh() {
        try {
            TileService.requestListeningState(
                this,
                ComponentName(this, BusyQuickTileService::class.java)
            )
        } catch (_: Exception) {
            // safe to ignore on older OEM skins
        }
    }
}
