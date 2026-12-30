package com.busyassistant.app.service

import android.telecom.Call
import android.telecom.CallScreeningService
import com.busyassistant.app.data.Prefs
import com.busyassistant.app.util.CallAutomation

class BusyCallScreeningService : CallScreeningService() {

    override fun onScreenCall(callDetails: Call.Details) {
        if (callDetails.callDirection != Call.Details.DIRECTION_INCOMING) {
            respondToCall(callDetails, CallResponse.Builder().build())
            return
        }

        val prefs = Prefs(this)
        val rawPhone = callDetails.handle?.schemeSpecificPart
        val shouldScreen = CallAutomation.handleIncomingCall(this, rawPhone)

        val response = if (shouldScreen) {
            CallResponse.Builder()
                .setDisallowCall(prefs.rejectCalls)
                .setRejectCall(prefs.rejectCalls)
                .setSilenceCall(!prefs.rejectCalls)
                .setSkipCallLog(false)
                .setSkipNotification(false)
                .build()
        } else {
            CallResponse.Builder().build()
        }
        respondToCall(callDetails, response)
    }
}
