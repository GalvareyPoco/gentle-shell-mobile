package com.gentlemobile.unifiedpush

import java.math.BigInteger
import java.security.KeyFactory
import java.security.interfaces.ECPrivateKey
import java.security.spec.ECPrivateKeySpec
import java.util.Base64
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class WebPushDecryptTest {
  private fun b64(text: String): ByteArray = Base64.getUrlDecoder().decode(text)

  private val uaPrivate = b64("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94")
  private val uaPublic = b64("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4")
  private val auth = b64("BTBZMqHH6r4Tts7J_aSIgg")
  private val shared = b64("kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs")
  private val body = b64(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
  )
  private val plaintext = "When I grow up, I want to be a watermelon"

  private fun privateKey(): ECPrivateKey =
    KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(BigInteger(1, uaPrivate), WebPushDecrypt.p256())) as ECPrivateKey

  @Test
  fun decryptsTheRfcExampleWithTheUserAgentsPrivateKey() {
    val out = WebPushDecrypt.decrypt(body, privateKey(), uaPublic, auth)
    assertNotNull(out)
    assertEquals(plaintext, String(out!!, Charsets.UTF_8))
  }

  @Test
  fun decryptsTheRfcExampleFromItsSharedSecret() {
    val out = WebPushDecrypt.decryptShared(body, shared, uaPublic, auth)
    assertEquals(plaintext, String(out!!, Charsets.UTF_8))
  }

  @Test
  fun readsTheUserAgentsPublicKeyBackUncompressed() {
    val key = WebPushDecrypt.publicKey(uaPublic)
    assertNotNull(key)
    assertArrayEquals(uaPublic, WebPushDecrypt.uncompressed(key!!))
  }

  @Test
  fun dropsATamperedRecord() {
    val tampered = body.copyOf()
    tampered[tampered.size - 20] = (tampered[tampered.size - 20].toInt() xor 1).toByte()
    assertNull(WebPushDecrypt.decrypt(tampered, privateKey(), uaPublic, auth))
  }

  @Test
  fun dropsAMessageForAnotherAuthSecret() {
    val other = auth.copyOf().also { it[0] = (it[0].toInt() xor 1).toByte() }
    assertNull(WebPushDecrypt.decrypt(body, privateKey(), uaPublic, other))
  }

  @Test
  fun dropsATruncatedOrOversizedBody() {
    assertNull(WebPushDecrypt.decrypt(body.copyOf(40), privateKey(), uaPublic, auth))
    assertNull(WebPushDecrypt.decrypt(ByteArray(0), privateKey(), uaPublic, auth))
    val huge = body + ByteArray(WebPushDecrypt.MAX_BODY)
    assertNull(WebPushDecrypt.decrypt(huge, privateKey(), uaPublic, auth))
  }

  @Test
  fun dropsAHeaderWithAnotherKeyIdLengthOrARecordLargerThanDeclared() {
    val badId = body.copyOf().also { it[20] = 64 }
    assertNull(WebPushDecrypt.decrypt(badId, privateKey(), uaPublic, auth))
    // Record size 16 (< 18, and smaller than the record).
    val badSize = body.copyOf().also {
      it[16] = 0
      it[17] = 0
      it[18] = 0
      it[19] = 16
    }
    assertNull(WebPushDecrypt.decrypt(badSize, privateKey(), uaPublic, auth))
  }

  @Test
  fun dropsASenderKeyOffTheCurve() {
    val offCurve = body.copyOf().also { it[21 + 64] = (it[21 + 64].toInt() xor 1).toByte() }
    assertNull(WebPushDecrypt.decrypt(offCurve, privateKey(), uaPublic, auth))
  }
}
