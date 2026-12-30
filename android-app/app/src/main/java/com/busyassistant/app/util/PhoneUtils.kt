package com.busyassistant.app.util

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.ContactsContract
import androidx.core.content.ContextCompat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object PhoneUtils {

    /**
     * Normalizes a phone number for matching across formats (+919876543210 vs 09876543210 vs 9876543210).
     */
    fun normalize(raw: String?): String {
        val digits = raw.orEmpty().filter { it.isDigit() }
        if (digits.isEmpty()) return ""
        return if (digits.length > 10) digits.takeLast(10) else digits
    }

    /** Rejects obvious alphanumeric sender IDs (e.g., VK-HDFCBK) or very short service codes. */
    fun looksLikeRealPhone(raw: String?): Boolean {
        val text = raw.orEmpty().trim()
        if (text.isEmpty()) return false
        if (text.any { it.isLetter() }) return false
        val digits = text.filter { it.isDigit() }
        return digits.length >= 7
    }

    fun telUri(raw: String?): String {
        val cleaned = raw.orEmpty().filter { it.isDigit() || it == '+' }
        return "tel:$cleaned"
    }

    /** Returns the saved contact's display name, or null if unknown or permission missing. */
    fun lookupContactName(context: Context, phone: String?): String? {
        if (phone.isNullOrBlank()) return null
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_CONTACTS
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) return null

        return try {
            val uri = Uri.withAppendedPath(
                ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                Uri.encode(phone)
            )
            context.contentResolver.query(
                uri,
                arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0)?.takeIf { it.isNotBlank() } else null
            }
        } catch (_: Exception) {
            null
        }
    }

    fun escapeHtml(text: String): String = text
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")

    fun formatTimestamp(ms: Long): String {
        val fmt = SimpleDateFormat("dd MMM, hh:mm a", Locale.getDefault())
        return fmt.format(Date(ms))
    }
}
