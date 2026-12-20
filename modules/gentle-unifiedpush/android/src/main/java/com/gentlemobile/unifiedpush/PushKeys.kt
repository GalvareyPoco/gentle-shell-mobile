// Web Push keys (RFC 8291), encrypted with an AES-256-GCM key that never leaves the Android
// Keystore.

package com.gentlemobile.unifiedpush

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.nio.ByteBuffer
import java.security.GeneralSecurityException
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.SecureRandom
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class PushKeys(val privateKey: ECPrivateKey, val publicKey: ByteArray, val auth: ByteArray) {
  /** base64url without padding, as a browser's `PushSubscription.toJSON` gives them. */
  fun p256dh(): String = encode(publicKey)
  fun authText(): String = encode(auth)

  companion object {
    private const val PREFS = "gentle_unifiedpush_keys"
    private const val ENTRY = "keys"
    private const val ALIAS = "gentle_unifiedpush_wrap"
    private const val KEYSTORE = "AndroidKeyStore"
    private const val IV = 12

    fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

    @Synchronized
    fun load(context: Context): PushKeys? {
      val stored = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(ENTRY, null) ?: return null
      return try {
        val sealed = Base64.decode(stored, Base64.NO_WRAP)
        if (sealed.size <= IV) return null
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, wrapKey(create = false) ?: return null, GCMParameterSpec(128, sealed.copyOfRange(0, IV)))
        unpack(cipher.doFinal(sealed.copyOfRange(IV, sealed.size)))
      } catch (_: GeneralSecurityException) {
        null
      } catch (_: IllegalArgumentException) {
        null
      }
    }

    @Synchronized
    fun loadOrCreate(context: Context): PushKeys {
      load(context)?.let { return it }
      val generator = KeyPairGenerator.getInstance("EC")
      generator.initialize(ECGenParameterSpec("secp256r1"))
      val pair = generator.generateKeyPair()
      val auth = ByteArray(16).also { SecureRandom().nextBytes(it) }
      val keys = PushKeys(pair.private as ECPrivateKey, WebPushDecrypt.uncompressed(pair.public as ECPublicKey), auth)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, wrapKey(create = true))
      val sealed = cipher.iv + cipher.doFinal(pack(keys))
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(ENTRY, Base64.encodeToString(sealed, Base64.NO_WRAP)).commit()
      return keys
    }

    /** Forget the keys: the next registration makes new ones. */
    @Synchronized
    fun reset(context: Context) {
      context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(ENTRY).commit()
    }

    private fun wrapKey(create: Boolean): SecretKey? {
      val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
      (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
      if (!create) return null
      val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
      generator.init(
        KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256)
          .build(),
      )
      return generator.generateKey()
    }

    /** private key length (2) | PKCS#8 private key | public key (65) | auth (16). */
    private fun pack(keys: PushKeys): ByteArray {
      val pkcs8 = keys.privateKey.encoded
      return ByteBuffer.allocate(2 + pkcs8.size + keys.publicKey.size + keys.auth.size)
        .putShort(pkcs8.size.toShort())
        .put(pkcs8)
        .put(keys.publicKey)
        .put(keys.auth)
        .array()
    }

    private fun unpack(bytes: ByteArray): PushKeys? {
      if (bytes.size < 2 + 65 + 16) return null
      val buffer = ByteBuffer.wrap(bytes)
      val length = buffer.short.toInt() and 0xffff
      if (bytes.size != 2 + length + 65 + 16) return null
      val pkcs8 = ByteArray(length).also { buffer.get(it) }
      val publicKey = ByteArray(65).also { buffer.get(it) }
      val auth = ByteArray(16).also { buffer.get(it) }
      val privateKey = KeyFactory.getInstance("EC").generatePrivate(PKCS8EncodedKeySpec(pkcs8)) as? ECPrivateKey ?: return null
      return PushKeys(privateKey, publicKey, auth)
    }
  }
}
