package expo.modules.nfcshare

import android.nfc.cardemulation.HostApduService
import android.os.Bundle

/**
 * Lets this phone answer like an NFC tag holding a round's link while the app
 * shares one (NfcShareModule's start): another phone held to it reads the
 * link and opens it, as it would from a sticker. The rest of the time it says
 * there's no tag here. Android starts this service when a reader selects the
 * NDEF tag application (res/xml/nfc_share_apdu_service.xml).
 */
class NdefTagService : HostApduService() {
  // The reader being answered, from its select to when it moves away.
  private var tag: Type4Tag? = null

  override fun processCommandApdu(commandApdu: ByteArray?, extras: Bundle?): ByteArray {
    val command = commandApdu ?: return Type4Tag.WRONG_LENGTH
    if (Type4Tag.selectsApplication(command)) {
      tag = SharedLink.message?.let { Type4Tag(it) }
    }
    return tag?.process(command) ?: Type4Tag.NOT_FOUND
  }

  override fun onDeactivated(reason: Int) {
    tag = null
  }
}

/** The link being shared, as an NDEF message, or null: set by the module, read by the service (one process). */
internal object SharedLink {
  @Volatile var message: ByteArray? = null
}
