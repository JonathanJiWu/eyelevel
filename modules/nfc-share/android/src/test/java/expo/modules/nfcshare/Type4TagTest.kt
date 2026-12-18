package expo.modules.nfcshare

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The phone-as-a-tag protocol, command by command, the way a phone that reads
 * tags (Android's or an iPhone's) talks to it.
 */
class Type4TagTest {
  private val link = "https://eyelevel-pi.vercel.app/swipe/K7P4QX"

  private fun hex(text: String): ByteArray = text.replace(" ", "").chunked(2).map { it.toInt(16).toByte() }.toByteArray()

  private fun ByteArray.hex(): String = joinToString("") { "%02X".format(it) }

  private fun status(response: ByteArray) = response.copyOfRange(response.size - 2, response.size).hex()

  private fun data(response: ByteArray) = response.copyOfRange(0, response.size - 2)

  private val selectApplication = hex("00 A4 04 00 07 D2 76 00 00 85 01 01 00")
  private val selectContainer = hex("00 A4 00 0C 02 E1 03")
  private val selectNdef = hex("00 A4 00 0C 02 E1 04")

  private fun read(offset: Int, length: Int) = byteArrayOf(0x00, 0xB0.toByte(), (offset ushr 8).toByte(), offset.toByte(), length.toByte())

  @Test
  fun aLinkIsOneShortUriRecord() {
    val message = NdefUri.message(link)
    val rest = "eyelevel-pi.vercel.app/swipe/K7P4QX".toByteArray()
    // Message begin and end, short record, well known; type "U"; "https://" as 04.
    assertEquals("D101", message.copyOfRange(0, 2).hex())
    assertEquals(rest.size + 1, message[2].toInt() and 0xFF)
    assertEquals("5504", message.copyOfRange(3, 5).hex())
    assertArrayEquals(rest, message.copyOfRange(5, message.size))
  }

  @Test
  fun commonStartsOfLinksAreShortened() {
    assertEquals(0x02, NdefUri.message("https://www.example.com/")[4].toInt())
    assertEquals(0x01, NdefUri.message("http://www.example.com/")[4].toInt())
    assertEquals(0x03, NdefUri.message("http://192.168.1.5:3000/swipe/K7P4QX")[4].toInt())
    assertEquals(0x00, NdefUri.message("eyelevel://swipe/K7P4QX")[4].toInt())
  }

  @Test
  fun aLongLinkIsALongRecord() {
    val long = "https://example.com/" + "a".repeat(300)
    val message = NdefUri.message(long)
    assertEquals("C1", message.copyOfRange(0, 1).hex())
    val length = message.copyOfRange(2, 6).fold(0) { acc, b -> (acc shl 8) or (b.toInt() and 0xFF) }
    assertEquals(1 + long.length - "https://".length, length)
    assertEquals(6 + 1 + length, message.size)
  }

  @Test
  fun aPhoneReadsTheLinkLikeFromASticker() {
    val message = NdefUri.message(link)
    val tag = Type4Tag(message)
    assertTrue(Type4Tag.selectsApplication(selectApplication))
    assertEquals("9000", status(tag.process(selectApplication)))

    // The capability container: version 2.0, the NDEF file E104, readable, not writable.
    assertEquals("9000", status(tag.process(selectContainer)))
    val container = tag.process(read(0, 15))
    assertEquals("9000", status(container))
    val cc = data(container)
    assertEquals(15, cc.size)
    assertEquals("000F", cc.copyOfRange(0, 2).hex())
    assertEquals("20", cc.copyOfRange(2, 3).hex())
    val maxRead = ((cc[3].toInt() and 0xFF) shl 8) or (cc[4].toInt() and 0xFF)
    assertEquals(Type4Tag.MAX_READ, maxRead)
    assertEquals("0406E104", cc.copyOfRange(7, 11).hex())
    val fileSize = ((cc[11].toInt() and 0xFF) shl 8) or (cc[12].toInt() and 0xFF)
    assertEquals(message.size + 2, fileSize)
    assertEquals("00FF", cc.copyOfRange(13, 15).hex())

    // The NDEF file: its length, then the message in pieces no longer than allowed.
    assertEquals("9000", status(tag.process(selectNdef)))
    val head = tag.process(read(0, 2))
    assertEquals("9000", status(head))
    val length = ((head[0].toInt() and 0xFF) shl 8) or (head[1].toInt() and 0xFF)
    assertEquals(message.size, length)
    var read = ByteArray(0)
    while (read.size < length) {
      val piece = tag.process(read(2 + read.size, minOf(maxRead, length - read.size)))
      assertEquals("9000", status(piece))
      read += data(piece)
    }
    assertArrayEquals(message, read)
  }

  @Test
  fun bigMessagesComeInSeveralPieces() {
    val message = NdefUri.message("https://example.com/" + "b".repeat(200))
    val tag = Type4Tag(message)
    tag.process(selectApplication)
    tag.process(selectNdef)
    var read = ByteArray(0)
    var reads = 0
    while (read.size < message.size) {
      read += data(tag.process(read(2 + read.size, minOf(Type4Tag.MAX_READ, message.size - read.size))))
      reads++
    }
    assertArrayEquals(message, read)
    assertTrue(reads > 1)
  }

  @Test
  fun leZeroReadsTheRest() {
    val message = NdefUri.message(link)
    val tag = Type4Tag(message)
    tag.process(selectApplication)
    tag.process(selectNdef)
    val all = tag.process(byteArrayOf(0x00, 0xB0.toByte(), 0x00, 0x00, 0x00))
    assertArrayEquals(byteArrayOf(0x00, message.size.toByte()) + message, data(all))
  }

  @Test
  fun nothingIsReadableBeforeTheApplicationIsSelected() {
    val tag = Type4Tag(NdefUri.message(link))
    assertEquals("6986", status(tag.process(read(0, 2))))
    assertEquals("6A82", status(tag.process(selectContainer)))
    assertEquals("6A82", status(tag.process(selectNdef)))
  }

  @Test
  fun otherApplicationsAndFilesAreNotHere() {
    val tag = Type4Tag(NdefUri.message(link))
    val payment = hex("00 A4 04 00 07 A0 00 00 00 04 10 10 00")
    assertFalse(Type4Tag.selectsApplication(payment))
    assertEquals("6A82", status(tag.process(payment)))
    tag.process(selectApplication)
    assertEquals("6A82", status(tag.process(hex("00 A4 00 0C 02 E1 05"))))
  }

  @Test
  fun itCantBeWrittenAndRefusesWhatItDoesntKnow() {
    val tag = Type4Tag(NdefUri.message(link))
    tag.process(selectApplication)
    tag.process(selectNdef)
    assertEquals("6982", status(tag.process(hex("00 D6 00 00 02 00 00"))))
    assertEquals("6D00", status(tag.process(hex("00 CA 00 00 00"))))
    assertEquals("6E00", status(tag.process(hex("80 B0 00 00 02"))))
    assertEquals("6700", status(tag.process(hex("00 A4"))))
    assertEquals("6700", status(tag.process(hex("00 A4 04 00 07 D2 76"))))
  }

  @Test
  fun readingPastTheEndIsRefused() {
    val message = NdefUri.message(link)
    val tag = Type4Tag(message)
    tag.process(selectApplication)
    tag.process(selectNdef)
    assertEquals("6B00", status(tag.process(read(message.size + 3, 1))))
    // Right at the end: nothing more to read.
    assertEquals("9000", tag.process(read(message.size + 2, 4)).hex())
  }

  @Test
  fun selectingTheApplicationAgainStartsOver() {
    val tag = Type4Tag(NdefUri.message(link))
    tag.process(selectApplication)
    tag.process(selectNdef)
    tag.process(selectApplication)
    assertEquals("6986", status(tag.process(read(0, 2))))
  }
}
