package com.keyvault

import org.junit.Assert.*
import org.junit.Test

class VaultSessionTest {
    @Test fun closingErasesAllReferencesToTheUnwrappedKey() {
        val key = ByteArray(32) { (it + 1).toByte() }
        val session = VaultStore.Session(key, ByteArray(60), null)
        session.close()
        assertArrayEquals(ByteArray(32), key)
        assertArrayEquals(ByteArray(32), session.key)
    }

    @Test fun closingAnOldSessionTwiceCannotClearANewSession() {
        val old = VaultStore.Session(ByteArray(32) { 1 }, ByteArray(60), null)
        old.close()
        val fresh = VaultStore.Session(ByteArray(32) { 2 }, ByteArray(60), null)
        old.close()
        assertArrayEquals(ByteArray(32) { 2 }, fresh.key)
        fresh.close()
    }
}
