package expo.modules.nfcshare

/**
 * A link as NFC tags carry it: one NDEF message holding one URI record (type
 * "U", well known), with the usual start of the link ("https://") shortened to
 * one byte. Phones that read tags open such a link in the browser.
 *
 * Plain Kotlin, no Android classes, so it's tested on the JVM (Type4TagTest).
 */
object NdefUri {
  // NFC Forum URI Record Type Definition: the prefixes a link may start with.
  // Longer prefixes come first so "https://www." wins over "https://".
  private val PREFIXES = listOf(
    "http://www." to 0x01,
    "https://www." to 0x02,
    "http://" to 0x03,
    "https://" to 0x04,
  )

  private const val TNF_WELL_KNOWN = 0x01
  private const val MESSAGE_BEGIN = 0x80
  private const val MESSAGE_END = 0x40
  private const val SHORT_RECORD = 0x10
  private val TYPE_URI = byteArrayOf(0x55) // "U"

  fun message(uri: String): ByteArray {
    val prefix = PREFIXES.firstOrNull { uri.startsWith(it.first) }
    val code = prefix?.second ?: 0x00
    val rest = if (prefix != null) uri.substring(prefix.first.length) else uri
    val payload = byteArrayOf(code.toByte()) + rest.toByteArray(Charsets.UTF_8)
    val flags = MESSAGE_BEGIN or MESSAGE_END or TNF_WELL_KNOWN
    val header = if (payload.size <= 0xFF) {
      byteArrayOf((flags or SHORT_RECORD).toByte(), TYPE_URI.size.toByte(), payload.size.toByte())
    } else {
      // A long record gives the payload's length in four bytes.
      byteArrayOf(
        flags.toByte(),
        TYPE_URI.size.toByte(),
        (payload.size ushr 24).toByte(),
        (payload.size ushr 16).toByte(),
        (payload.size ushr 8).toByte(),
        payload.size.toByte(),
      )
    }
    return header + TYPE_URI + payload
  }
}
