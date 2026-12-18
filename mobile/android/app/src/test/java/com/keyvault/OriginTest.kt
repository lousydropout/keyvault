package com.keyvault

import org.junit.Assert.*
import org.junit.Test

class OriginTest {
    @Test fun trustedChromeNeedsTheReleasePackageAndSigningFingerprint() {
        val digest = "f0fd6c5b410f25cb25c3b53346c8972fae30f8ee7411df910480ad6b2d60db83"
        assertTrue(Targets.trustedBrowser("com.android.chrome:$digest"))
        assertFalse(Targets.trustedBrowser("org.example:$digest"))
        assertFalse(Targets.trustedBrowser("com.android.chrome:" + "0".repeat(64)))
    }

    @Test fun secureDefaultPortAndHostCaseAreCanonicalized() {
        assertEquals("https://login.example.org", Targets.website("HTTPS://LOGIN.Example.ORG:443/a?b#c"))
    }

    @Test fun malformedOrMissingAuthoritiesFailClosed() {
        for (input in listOf("", "/relative", "https://", "https:///host", "https://bad..example",
            "https://example.org:", "https://example.org:0443", "https://example.org%40evil.org",
            "https://example.org\u0000.evil")) {
            assertNull(input, Targets.website(input))
        }
    }

    @Test fun matchingAppCannotOverrideWrongWebOrigin() {
        val target = "https://login.example.org"
        assertFalse(Targets.matches(target, "https://evil.org", target))
    }

    @Test fun exactAppBindingWorksWithoutAWebsite() {
        val app = "org.example.demo:" + "a".repeat(64)
        assertTrue(Targets.matches(app, "", app))
        assertFalse(Targets.matches(app, app, ""))
    }
}
