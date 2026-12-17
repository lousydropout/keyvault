package com.keyvault

import android.content.pm.Signature
import java.net.URI
import java.security.MessageDigest

object Targets {
    // Release signing identity from https://www.gstatic.com/gpm-passkeys-privileged-apps/apps.json
    const val CHROME = "com.android.chrome"
    private const val SIGNER = "F0:FD:6C:5B:41:0F:25:CB:25:C3:B5:33:46:C8:97:2F:AE:30:F8:EE:74:11:DF:91:04:80:AD:6B:2D:60:DB:83"
    const val ALLOWLIST = """{"apps":[{"type":"android","info":{"package_name":"$CHROME","signatures":[{"build":"release","cert_fingerprint_sha256":"$SIGNER"}]}}]}"""

    fun link(name: String, signers: Array<Signature>): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(signers.single().toByteArray())
        return name + ":" + digest.joinToString("") { "%02x".format(it) }
    }

    fun trustedBrowser(link: String) = link == CHROME + ":" + SIGNER.replace(":", "").lowercase()

    fun website(value: String): String? = runCatching {
        val uri = URI(value)
        require(uri.scheme.equals("https", true) && uri.rawUserInfo == null)
        val host = requireNotNull(uri.host).lowercase()
        require(uri.rawAuthority.equals(host, true) || uri.rawAuthority.equals("$host:443", true))
        "https://$host"
    }.getOrNull()

    fun matches(target: String, url: String, app: String) =
        if (target.startsWith("https://")) website(url) == target
        else target.isNotBlank() && app == target
}
