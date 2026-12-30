package com.busyassistant.app.service

import android.content.Intent
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.busyassistant.app.data.Prefs

class BusyQuickTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        syncTile()
    }

    override fun onClick() {
        super.onClick()
        val prefs = Prefs(this)
        prefs.busyMode = !prefs.busyMode
        syncTile()
        sendBroadcast(Intent(Prefs.ACTION_DATA_UPDATED).setPackage(packageName))
    }

    private fun syncTile() {
        val tile = qsTile ?: return
        val busy = Prefs(this).busyMode
        tile.state = if (busy) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = if (busy) "Busy Mode: ON" else "Busy Mode: OFF"
        tile.updateTile()
    }
}
