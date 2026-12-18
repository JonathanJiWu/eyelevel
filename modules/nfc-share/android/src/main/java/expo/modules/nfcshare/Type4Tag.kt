package expo.modules.nfcshare

/**
 * A read-only NFC Forum Type 4 Tag (mapping version 2.0) holding one NDEF
 * message: what a phone reading tags talks to when it touches this one. It
 * answers one command (an ISO 7816-4 APDU) at a time, as a reader sends them:
 *
 *  1. select the NDEF tag application (its AID, D2760000850101)
 *  2. select the capability container (file E103) and read it: where the
 *     NDEF file is, how big it is, and that it can be read but not written
 *  3. select the NDEF file (E104), read its first two bytes (the message's
 *     length), then the message, in pieces no longer than the container allows
 *
 * Anything else is refused. One instance serves one reader, from its select
 * to when it moves away.
 *
 * Plain Kotlin, no Android classes, so it's tested on the JVM (Type4TagTest).
 */
class Type4Tag(message: ByteArray) {
  private val ndefFile: ByteArray
  private val capabilityContainer: ByteArray
  private var applicationSelected = false
  private var selected: ByteArray? = null

  init {
    require(message.isNotEmpty() && message.size <= MAX_MESSAGE) { "An NDEF message of ${message.size} bytes doesn't fit" }
    ndefFile = byteArrayOf((message.size ushr 8).toByte(), message.size.toByte()) + message
    capabilityContainer = byteArrayOf(
      0x00, 0x0F, // CCLEN: the container is 15 bytes
      0x20, // mapping version 2.0
      (MAX_READ ushr 8).toByte(), MAX_READ.toByte(), // MLe: the most data one read returns
      (MAX_COMMAND ushr 8).toByte(), MAX_COMMAND.toByte(), // MLc: the most data one command may carry
      0x04, 0x06, // NDEF File Control TLV: type and length
      NDEF_FILE[0], NDEF_FILE[1], // the NDEF file's id
      (ndefFile.size ushr 8).toByte(), ndefFile.size.toByte(), // its size
      0x00, // read access: anyone
      0xFF.toByte(), // write access: no one
    )
  }

  /** The answer to one command: any data, then a status word. */
  fun process(command: ByteArray): ByteArray {
    if (command.size < 4) return WRONG_LENGTH
    if (command[0] != 0x00.toByte()) return CLASS_NOT_SUPPORTED
    return when (command[1]) {
      INS_SELECT -> select(command)
      INS_READ_BINARY -> read(command)
      INS_UPDATE_BINARY -> NOT_WRITABLE
      else -> INSTRUCTION_NOT_SUPPORTED
    }
  }

  private fun select(command: ByteArray): ByteArray {
    if (command.size < 5) return WRONG_LENGTH
    val length = command[4].toInt() and 0xFF
    if (command.size < 5 + length) return WRONG_LENGTH
    val name = command.copyOfRange(5, 5 + length)
    return when (command[2].toInt() and 0xFF) {
      SELECT_BY_NAME -> if (name.contentEquals(NDEF_APPLICATION)) {
        applicationSelected = true
        selected = null
        OK
      } else {
        NOT_FOUND
      }
      SELECT_BY_FILE_ID -> when {
        !applicationSelected -> NOT_FOUND
        name.contentEquals(CC_FILE) -> {
          selected = capabilityContainer
          OK
        }
        name.contentEquals(NDEF_FILE) -> {
          selected = ndefFile
          OK
        }
        else -> NOT_FOUND
      }
      else -> NOT_FOUND
    }
  }

  private fun read(command: ByteArray): ByteArray {
    val file = selected ?: return NO_FILE_SELECTED
    val offset = ((command[2].toInt() and 0x7F) shl 8) or (command[3].toInt() and 0xFF)
    if ((command[2].toInt() and 0x80) != 0 || offset > file.size) return WRONG_OFFSET
    // Le 00 asks for as much as there is (up to 256 bytes).
    val asked = if (command.size > 4) command[4].toInt() and 0xFF else 0
    val end = minOf(file.size, offset + (if (asked == 0) 256 else asked))
    return file.copyOfRange(offset, end) + OK
  }

  companion object {
    /** The NDEF tag application of NFC Forum Type 4 tags, version 2.0. */
    val NDEF_APPLICATION = bytes(0xD2, 0x76, 0x00, 0x00, 0x85, 0x01, 0x01)
    private val CC_FILE = bytes(0xE1, 0x03)
    private val NDEF_FILE = bytes(0xE1, 0x04)

    /** The most data one read returns, and one command may carry (what readers expect of small tags). */
    const val MAX_READ = 0x3B
    const val MAX_COMMAND = 0x34

    /** The longest message the two-byte length (and readers) allow. */
    const val MAX_MESSAGE = 0x7FFD

    private const val INS_SELECT: Byte = 0xA4.toByte()
    private const val INS_READ_BINARY: Byte = 0xB0.toByte()
    private const val INS_UPDATE_BINARY: Byte = 0xD6.toByte()
    private const val SELECT_BY_NAME = 0x04
    private const val SELECT_BY_FILE_ID = 0x00

    val OK = bytes(0x90, 0x00)
    val NOT_FOUND = bytes(0x6A, 0x82)
    val WRONG_LENGTH = bytes(0x67, 0x00)
    val WRONG_OFFSET = bytes(0x6B, 0x00)
    val NO_FILE_SELECTED = bytes(0x69, 0x86)
    val NOT_WRITABLE = bytes(0x69, 0x82)
    val CLASS_NOT_SUPPORTED = bytes(0x6E, 0x00)
    val INSTRUCTION_NOT_SUPPORTED = bytes(0x6D, 0x00)

    /** Whether a command selects the NDEF tag application: how every reader starts. */
    fun selectsApplication(command: ByteArray): Boolean =
      command.size >= 5 + NDEF_APPLICATION.size &&
        command[0] == 0x00.toByte() &&
        command[1] == INS_SELECT &&
        (command[2].toInt() and 0xFF) == SELECT_BY_NAME &&
        (command[4].toInt() and 0xFF) == NDEF_APPLICATION.size &&
        command.copyOfRange(5, 5 + NDEF_APPLICATION.size).contentEquals(NDEF_APPLICATION)

    private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }
  }
}
