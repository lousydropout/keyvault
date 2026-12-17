package com.keyvault

import org.junit.Assert.*
import org.junit.Test

class TargetsTest {
    @Test fun exactSecureOrigin() {
        val target = "https://example.org"
        assertTrue(Targets.matches(target, "https://EXAMPLE.ORG:443/path", ""))
        for (value in listOf("http://example.org", "https://example.org.evil", "https://login.example.org",
            "https://example.org:8443", "https://evil@example.org", "https://example.org@evil",
            "https://example.org\\@evil", "example.org")) {
            assertFalse(Targets.matches(target, value, ""))
        }
    }

    @Test fun nativeAppRequiresExactSignerAndPackage() {
        val app = "org.example:signature"
        assertTrue(Targets.matches(app, "", app))
        assertFalse(Targets.matches("org.example:other", "https://example.org", app))
        assertFalse(Targets.matches("org.evil:signature", "https://example.org", app))
        assertFalse(Targets.matches("", "", ""))
        assertFalse(Targets.trustedBrowser("com.android.chrome:other"))
    }
}
