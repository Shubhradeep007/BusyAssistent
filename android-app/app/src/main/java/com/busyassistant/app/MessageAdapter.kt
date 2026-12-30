package com.busyassistant.app

import android.content.res.ColorStateList
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.RecyclerView
import com.busyassistant.app.data.EventType
import com.busyassistant.app.data.MessageEntry
import com.busyassistant.app.data.Urgency
import com.busyassistant.app.databinding.ItemMessageBinding
import com.busyassistant.app.util.PhoneUtils

class MessageAdapter(
    private val onCallBack: (MessageEntry) -> Unit,
    private val onToggleResolved: (MessageEntry) -> Unit,
    private val onDelete: (MessageEntry) -> Unit
) : RecyclerView.Adapter<MessageAdapter.VH>() {

    private val items = mutableListOf<MessageEntry>()

    fun submitList(newItems: List<MessageEntry>) {
        items.clear()
        items.addAll(newItems)
        notifyDataSetChanged()
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val binding = ItemMessageBinding.inflate(LayoutInflater.from(parent.context), parent, false)
        return VH(binding)
    }

    override fun onBindViewHolder(holder: VH, position: Int) {
        holder.bind(items[position])
    }

    override fun getItemCount(): Int = items.size

    inner class VH(private val b: ItemMessageBinding) : RecyclerView.ViewHolder(b.root) {
        fun bind(entry: MessageEntry) {
            val ctx = b.root.context
            val isReply = entry.eventType == EventType.SMS_REPLY

            b.tvTypeBadge.text = if (isReply) "SMS Reply" else "Screened Call"
            b.tvTypeBadge.setTextColor(
                ContextCompat.getColor(ctx, if (isReply) R.color.accent_blue else R.color.status_busy)
            )
            b.tvTypeBadge.backgroundTintList = ColorStateList.valueOf(
                ContextCompat.getColor(ctx, if (isReply) R.color.chip_reply_bg else R.color.chip_call_bg)
            )

            b.tvUrgencyBadge.visibility = if (isReply) View.VISIBLE else View.GONE
            b.tvUrgencyBadge.text = entry.urgency
            when (entry.urgency) {
                Urgency.HIGH -> {
                    b.tvUrgencyBadge.setTextColor(ContextCompat.getColor(ctx, R.color.danger))
                    b.tvUrgencyBadge.backgroundTintList =
                        ColorStateList.valueOf(ContextCompat.getColor(ctx, R.color.danger_bg))
                }
                Urgency.LOW -> {
                    b.tvUrgencyBadge.setTextColor(ContextCompat.getColor(ctx, R.color.text_secondary))
                    b.tvUrgencyBadge.backgroundTintList =
                        ColorStateList.valueOf(ContextCompat.getColor(ctx, R.color.bg_card_alt))
                }
                else -> {
                    b.tvUrgencyBadge.setTextColor(ContextCompat.getColor(ctx, R.color.text_primary))
                    b.tvUrgencyBadge.backgroundTintList =
                        ColorStateList.valueOf(ContextCompat.getColor(ctx, R.color.bg_card_alt))
                }
            }

            b.tvTimestamp.text = PhoneUtils.formatTimestamp(entry.createdAt)
            b.tvCallerName.text = entry.displayName.ifBlank { entry.phone }
            b.tvCallerPhone.text = entry.phone
            b.tvCallerPhone.visibility =
                if (entry.displayName == entry.phone) View.GONE else View.VISIBLE

            if (!entry.summary.isNullOrBlank()) {
                b.tvSummary.visibility = View.VISIBLE
                b.tvSummary.text = "Summary: ${entry.summary}"
            } else {
                b.tvSummary.visibility = View.GONE
            }

            b.tvBody.text = entry.body
            b.root.alpha = if (entry.isResolved) 0.68f else 1.0f

            val statusText = buildString {
                if (entry.forwardedTo.isNotBlank()) {
                    append("Forwarded: ${entry.forwardedTo}")
                } else {
                    append("Saved on phone only")
                }
                if (!entry.forwardError.isNullOrBlank()) {
                    append(" • Issue: ${entry.forwardError}")
                }
            }
            b.tvForwardStatus.text = statusText

            b.btnResolve.text = if (entry.isResolved) "Reopen" else "Mark Done"
            b.btnCallBack.setOnClickListener { onCallBack(entry) }
            b.btnResolve.setOnClickListener { onToggleResolved(entry) }
            b.btnDelete.setOnClickListener { onDelete(entry) }
        }
    }
}
