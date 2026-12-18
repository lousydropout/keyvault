package com.keyvault

import android.app.Activity
import android.content.Context
import android.hardware.biometrics.BiometricManager.Authenticators
import android.hardware.biometrics.BiometricPrompt
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

// One process, two possible writers (the editor and Credential Manager).
// Keep the wrapping key in Keystore. Only hold the unwrapped data key for
// the active session. A stale editor must never undo an intervening save.
object VaultStore {
    private const val ALIAS = "keyvault.wrap.v1"
    private const val AUTH = Authenticators.BIOMETRIC_STRONG or Authenticators.DEVICE_CREDENTIAL
    private const val WRAPPED_SIZE = 12 + 32 + 16
    const val LIMIT = 8 * 1024 * 1024
    private val random = SecureRandom()
    fun bytes(count: Int) = ByteArray(count).also(random::nextBytes)
    private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, "vault.v1"))
    @Synchronized fun exists(context: Context) = file(context).baseFile.exists()

    private fun wrappingKey(create: Boolean): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val key = store.getKey(ALIAS, null) as? SecretKey
        if (key != null) return key
        check(create)
        val spec = KeyGenParameterSpec.Builder(ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setUserAuthenticationParameters(15, KeyProperties.AUTH_BIOMETRIC_STRONG or
                KeyProperties.AUTH_DEVICE_CREDENTIAL)
            .build()
        return KeyGenerator.getInstance("AES", "AndroidKeyStore").run {
            init(spec)
            generateKey()
        }
    }

    private fun seal(key: SecretKey, data: ByteArray) = Cipher.getInstance("AES/GCM/NoPadding").run {
        init(Cipher.ENCRYPT_MODE, key)
        check(iv.size == 12)
        iv + doFinal(data)
    }

    private fun unseal(key: SecretKey, data: ByteArray) = Cipher.getInstance("AES/GCM/NoPadding").run {
        init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, data, 0, 12))
        doFinal(data, 12, data.size - 12)
    }

    class Session(val key: ByteArray, val wrapped: ByteArray, var revision: ByteArray?) {
        fun close() = key.fill(0)
    }

    private fun digest(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes)

    @Synchronized private fun open(context: Context, create: Boolean): Pair<Session, String> {
        val file = file(context)
        check(create != file.baseFile.exists())
        val wrapping = wrappingKey(create)
        if (create) {
            val key = bytes(32)
            val session = Session(key, seal(wrapping, key), null)
            val empty = """{"version":1,"items":[]}"""
            save(context, session, empty)
            return session to empty
        }
        val bytes = file.readFully()
        val wrapped = bytes.copyOfRange(0, WRAPPED_SIZE)
        val key = unseal(wrapping, wrapped)
        val data = unseal(SecretKeySpec(key, "AES"), bytes.copyOfRange(WRAPPED_SIZE, bytes.size))
        return try {
            Session(key, wrapped, digest(bytes)) to data.toString(Charsets.UTF_8)
        } finally { data.fill(0) }
    }

    @Synchronized fun save(context: Context, session: Session, json: String) {
        val file = file(context)
        check(session.key.any { it != 0.toByte() })
        val current = if (file.baseFile.exists()) digest(file.readFully()) else null
        check(current.contentEquals(session.revision))
        val data = json.toByteArray()
        val sealed = try {
            require(data.size <= LIMIT)
            session.wrapped + seal(SecretKeySpec(session.key, "AES"), data)
        } finally { data.fill(0) }
        val out = file.startWrite()
        try {
            out.write(sealed)
            out.fd.sync()
            file.finishWrite(out)
        } catch (e: Exception) {
            file.failWrite(out)
            throw e
        }
        check(file.readFully().contentEquals(sealed))
        session.revision = digest(sealed)
    }

    fun authenticate(activity: Activity, create: Boolean, cancel: CancellationSignal,
                     failure: () -> Unit, success: (Session, String) -> Unit) {
        BiometricPrompt.Builder(activity)
            .setTitle(if (create) "Create Keyvault" else "Unlock Keyvault")
            .setAllowedAuthenticators(AUTH)
            .build().authenticate(cancel, activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationError(code: Int, message: CharSequence) = failure()
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    if (cancel.isCanceled || activity.isFinishing) return failure()
                    val (session, data) = try { open(activity, create) } catch (_: Exception) { return failure() }
                    success(session, data)
                }
            })
    }
}
