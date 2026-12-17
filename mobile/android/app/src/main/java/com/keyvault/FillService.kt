package com.keyvault

import android.app.PendingIntent
import android.app.assist.AssistStructure.ViewNode
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.CancellationSignal
import android.service.autofill.*
import android.text.InputType
import android.view.autofill.AutofillId
import android.widget.RemoteViews
import java.security.SecureRandom

fun prompt(context: Context) = RemoteViews(context.packageName, android.R.layout.simple_list_item_1)
    .apply { setTextViewText(android.R.id.text1, "Unlock Keyvault") }

@Suppress("DEPRECATION")
class FillService : AutofillService() {
    override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) = callback.onSuccess()

    override fun onFillRequest(request: FillRequest, cancel: CancellationSignal, callback: FillCallback) {
        if (!cancel.isCanceled) callback.onSuccess(runCatching { build(request) }.getOrNull())
    }

    private fun build(request: FillRequest): FillResponse? {
        if (!VaultStore.exists(this)) return null
        val structure = request.fillContexts.last().structure
        val name = structure.activityComponent.packageName
        if (name == packageName || structure.windowNodeCount != 1) return null
        val signing = packageManager.getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo!!
        val link = Targets.link(name, signing.apkContentsSigners)
        val browser = Targets.trustedBrowser(link)
        var target: String? = if (browser) null else link
        val passwords = mutableListOf<AutofillId>()
        val usernames = mutableListOf<AutofillId>()
        var focus: AutofillId? = null

        // Refuse mixed origins, untrusted WebViews, ambiguous fields and sign-up forms.
        fun visit(node: ViewNode, parentOrigin: String?) {
            var origin = parentOrigin
            if (node.webDomain != null) {
                require(browser && node.webScheme == "https")
                origin = requireNotNull(Targets.website("https://" + node.webDomain))
                require(target == null || target == origin)
                target = origin
            }
            val id = node.autofillId
            if (id != null && node.visibility == 0 && node.isEnabled) {
                val hints = node.autofillHints.orEmpty().map { it.lowercase() }
                val html = node.htmlInfo?.attributes?.associate { it.first to it.second }.orEmpty()
                val type = node.inputType and (InputType.TYPE_MASK_CLASS or InputType.TYPE_MASK_VARIATION)
                require("newpassword" !in hints && html["autocomplete"] != "new-password")
                val password = "password" in hints || "current-password" in hints ||
                    html["type"] == "password" || type == 0x81 || type == 0xe1
                val username = hints.any { it in listOf("username", "emailaddress", "email") } ||
                    html["autocomplete"] == "username" || html["type"] == "email" || type == 0x21
                if (password || username) {
                    require(!browser || origin != null)
                    if (password) passwords.add(id) else usernames.add(id)
                    if (node.isFocused) focus = id
                }
            }
            for (i in 0 until node.childCount) visit(node.getChildAt(i), origin)
        }
        visit(structure.getWindowNodeAt(0).rootViewNode, null)
        if (focus == null || passwords.size != 1 || usernames.size > 1 || target == null) return null
        val intent = Intent(this, ProviderActivity::class.java).setAction("fill")
            .putExtra("target", target).putExtra("password", passwords.single())
            .putExtra("username", usernames.singleOrNull())
        val pending = PendingIntent.getActivity(this, SecureRandom().nextInt(), intent,
            PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE)
        val data = Dataset.Builder(prompt(this)).setAuthentication(pending.intentSender)
        for (field in passwords + usernames) data.setValue(field, null)
        return FillResponse.Builder().addDataset(data.build()).build()
    }
}
