package com.gentlemobile.unifiedpush

import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.junit.Assert.*
import org.junit.Test

class WebPushDecryptBoundsTest {
  private fun b64(t: String) = Base64.getUrlDecoder().decode(t)
  private val uaPublic = b64("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4")
  private val auth = b64("BTBZMqHH6r4Tts7J_aSIgg")
  private val shared = b64("kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs")
  private val rfc = b64("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")
  private fun hk(salt: ByteArray, ikm: ByteArray, info: ByteArray, n: Int): ByteArray {
    val a = Mac.getInstance("HmacSHA256"); a.init(SecretKeySpec(salt, "HmacSHA256"))
    val prk = a.doFinal(ikm)
    val b = Mac.getInstance("HmacSHA256"); b.init(SecretKeySpec(prk, "HmacSHA256"))
    b.update(info); b.update(1.toByte()); return b.doFinal().copyOf(n)
  }
  /** Re-seal `record` plaintext (already padded) under the RFC example's keys, header with rs. */
  private fun seal(plain: ByteArray, rs: Int = 4096, idLen: Int = 65): ByteArray {
    val salt = rfc.copyOfRange(0, 16); val keyId = rfc.copyOfRange(21, 86)
    val ikm = hk(auth, shared, "WebPush: info".toByteArray() + byteArrayOf(0) + uaPublic + keyId, 32)
    val cek = hk(salt, ikm, "Content-Encoding: aes128gcm".toByteArray() + byteArrayOf(0), 16)
    val nonce = hk(salt, ikm, "Content-Encoding: nonce".toByteArray() + byteArrayOf(0), 12)
    val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(cek, "AES"), GCMParameterSpec(128, nonce))
    val rec = c.doFinal(plain)
    return salt + java.nio.ByteBuffer.allocate(4).putInt(rs).array() + byteArrayOf(idLen.toByte()) + keyId + rec
  }
  private fun d(b: ByteArray) = WebPushDecrypt.decryptShared(b, shared, uaPublic, auth)
  private val msg = "hi".toByteArray()

  @Test fun okDelimiter2() = assertEquals("hi", String(d(seal(msg + byteArrayOf(2)))!!))
  @Test fun okZeroPaddingAfterDelimiter() = assertEquals("hi", String(d(seal(msg + byteArrayOf(2, 0, 0, 0)))!!))
  @Test fun nonLastDelimiter1Rejected() = assertNull(d(seal(msg + byteArrayOf(1))))
  @Test fun noDelimiterRejected() = assertNull(d(seal(msg)))
  @Test fun allZeroRejected() = assertNull(d(seal(ByteArray(40))))
  @Test fun delimiterThenGarbageRejected() = assertNull(d(seal(msg + byteArrayOf(2, 0, 7))))
  @Test fun recordLargerThanRsRejected() = assertNull(d(seal(msg + byteArrayOf(2), rs = 18)))
  @Test fun payloadAtCapOk() = assertNotNull(d(seal(ByteArray(4096) { 97 } + byteArrayOf(2), rs = 8000)))
  @Test fun payloadOverCapRejected() = assertNull(d(seal(ByteArray(4097) { 97 } + byteArrayOf(2), rs = 8000)))
  @Test fun wrongAuthLenRejected() = assertNull(WebPushDecrypt.decryptShared(rfc, shared, uaPublic, auth.copyOf(15)))
  @Test fun compressedSenderKeyRejected() { val b = rfc.copyOf(); b[21] = 2; assertNull(WebPushDecrypt.decrypt(b, java.security.KeyPairGenerator.getInstance("EC").apply { initialize(256) }.generateKeyPair().private as java.security.interfaces.ECPrivateKey, uaPublic, auth)) }
  @Test fun infinityAllZeroPointRejected() { assertNull(WebPushDecrypt.publicKey(ByteArray(65).also { it[0] = 4 })) }
}
