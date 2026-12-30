package com.busyassistant.app.service

import android.os.Build
import android.telecom.Call
import android.telecom.CallScreeningService
import com.busyassistant.app.data.Prefs
import com.busyassistant.app.util.CallAutomation

class BusyCallScreeningService : CallScreeningService() {

    override fun onScreenCall(callDetails: Call.Details) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            callDetails.callDirection != Call.Details.DIRECTION_INCOMING
        ) {
            respondToCall(callDetails, CallResponse.Builder().build())
            return
        }

        val prefs = Prefs(this)
        val rawPhone = callDetails.handle?.schemeSpecificPart
        val shouldScreen = CallAutomation.handleIncomingCall(this, rawPhone)

        val response = if (shouldScreen) {
            val builder = CallResponse.Builder()
                .setDisallowCall(prefs.rejectCalls)
                .setRejectCall(prefs.rejectCalls)
                .setSkipCallLog(false)
                .setSkipNotification(false)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                builder.setSilenceCall(!prefs.rejectCalls)
            }
            builder.build()
        } else {
            CallResponse.Builder().build()
        }
        respondToCall(callDetails, response)
    }
}
