package expo.modules.nfcshare

import android.content.ComponentName
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.nfc.cardemulation.CardEmulation
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Tap phones to join: while a round's invite is on screen, the app shares its
 * link through NdefTagService, so a friend's phone held to this one opens it.
 * Used from modules/nfc-share/index.ts.
 */
class NfcShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NfcShare")

    // Whether this phone can act as a tag (NFC host card emulation).
    Function("isSupported") {
      appContext.reactContext?.packageManager?.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION) == true
    }

    // Whether NFC is switched on in the phone's settings.
    Function("isEnabled") {
      appContext.reactContext?.let { NfcAdapter.getDefaultAdapter(it)?.isEnabled } == true
    }

    Function("start") { url: String ->
      SharedLink.message = NdefUri.message(url)
      prefer(true)
    }

    Function("stop") {
      SharedLink.message = null
      prefer(false)
    }

    OnActivityEntersForeground {
      if (SharedLink.message != null) prefer(true)
    }

    OnActivityEntersBackground {
      prefer(false)
    }

    OnDestroy {
      SharedLink.message = null
    }
  }

  /**
   * While sharing with the app on screen, it answers taps even if another app
   * on the phone also acts as a tag (Android would otherwise ask which one).
   */
  private fun prefer(on: Boolean) {
    val activity = appContext.currentActivity ?: return
    val adapter = NfcAdapter.getDefaultAdapter(activity) ?: return
    val emulation = runCatching { CardEmulation.getInstance(adapter) }.getOrNull() ?: return
    val service = ComponentName(activity, NdefTagService::class.java)
    activity.runOnUiThread {
      runCatching {
        if (on) emulation.setPreferredService(activity, service) else emulation.unsetPreferredService(activity)
      }
    }
  }
}
