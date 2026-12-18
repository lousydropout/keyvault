package com.keyvault

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.service.autofill.Dataset
import android.view.WindowManager
import android.view.autofill.*
import android.widget.Toast
import androidx.annotation.RequiresApi
import androidx.credentials.*
import androidx.credentials.provider.CallingAppInfo
import androidx.credentials.provider.PendingIntentHandler
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

@Suppress("DEPRECATION")
class ProviderActivity : Activity() {
    private val cancel = CancellationSignal()
    private var session: VaultStore.Session? = null
    private var dialog: AlertDialog? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        setResult(RESULT_CANCELED)
        VaultStore.authenticate(this, false, cancel, { finish() }) { key, json ->
            session = key
            runCatching {
                val vault = JSONObject(json)
                require(vault.getInt("version") == 1)
                val items = vault.getJSONArray("items")
                if (intent.action == "fill") {
                    choose(requireNotNull(intent.getStringExtra("target")), items, emptySet(), ::fill)
                } else if (Build.VERSION.SDK_INT >= 34) {
                    credentials(vault, items)
                } else finish()
            }.onFailure { finish() }
        }
    }

    private fun choose(target: String, items: JSONArray, allowed: Set<String>, complete: (JSONObject) -> Unit) {
        val matches = (0 until items.length()).map { items.getJSONObject(it) }.filter {
            it.getString("password").isNotEmpty() &&
                Targets.matches(target, it.getString("url"), it.optString("app")) &&
                (allowed.isEmpty() || it.getString("username") in allowed)
        }
        val label = if (target.startsWith("https://")) target else target.substringBefore(':')
        val builder = AlertDialog.Builder(this).setTitle("Fill in $label")
            .setNegativeButton("Cancel", null)
        if (matches.isEmpty()) {
            builder.setMessage("No matching passwords. Add a login or link this app in Keyvault.")
        } else {
            builder.setItems(matches.map { it.getString("username") }.toTypedArray()) { _, i ->
                runCatching { complete(matches[i]) }.onFailure { finish() }
            }
        }
        show(builder)
    }

    private fun show(builder: AlertDialog.Builder) {
        dialog = builder.setOnDismissListener { finish() }.create().apply {
            window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            show()
            window?.decorView?.postDelayed({ if (isShowing) dismiss() }, 60000)
        }
    }

    private fun fill(item: JSONObject) {
        val password = requireNotNull(intent.getParcelableExtra<AutofillId>("password"))
        val username = intent.getParcelableExtra<AutofillId>("username")
        val data = Dataset.Builder(prompt(this))
            .setValue(password, AutofillValue.forText(item.getString("password")))
        if (username != null) data.setValue(username, AutofillValue.forText(item.getString("username")))
        setResult(RESULT_OK, Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, data.build()))
    }

    @RequiresApi(34)
    private fun target(caller: CallingAppInfo): String {
        val origin = caller.getOrigin(Targets.ALLOWLIST)
        if (origin != null) return requireNotNull(Targets.website(origin))
        require(caller.packageName != Targets.CHROME)
        return Targets.link(caller.packageName, caller.signingInfoCompat.apkContentsSigners.toTypedArray())
    }

    @RequiresApi(34)
    private fun credentials(vault: JSONObject, items: JSONArray) {
        val result = Intent()
        if (intent.action == "get") {
            val request = requireNotNull(PendingIntentHandler.retrieveProviderGetCredentialRequest(intent))
            val option = request.credentialOptions.filterIsInstance<GetPasswordOption>().first()
            choose(target(request.callingAppInfo), items, option.allowedUserIds) {
                val password = PasswordCredential(it.getString("username"), it.getString("password"))
                PendingIntentHandler.setGetCredentialResponse(result, GetCredentialResponse(password))
                setResult(RESULT_OK, result)
            }
        } else {
            require(intent.action == "create")
            val request = requireNotNull(PendingIntentHandler.retrieveProviderCreateCredentialRequest(intent))
            val password = request.callingRequest as CreatePasswordRequest
            val target = target(request.callingAppInfo)
            val web = target.startsWith("https://")
            val label = if (web) target else target.substringBefore(':')
            val existing = (0 until items.length()).map { items.getJSONObject(it) }.filter {
                Targets.matches(target, it.getString("url"), it.optString("app")) &&
                    it.getString("username") == password.id
            }
            require(existing.size <= 1)
            val action = if (existing.isEmpty()) "Save" else "Update"
            show(AlertDialog.Builder(this).setTitle("$action password for $label?")
                .setMessage(password.id).setNegativeButton("Cancel", null)
                .setPositiveButton(action) { _, _ ->
                    runCatching {
                        val item = existing.singleOrNull() ?: JSONObject().apply {
                            put("id", UUID.randomUUID().toString())
                            put("description", "")
                            put("username", password.id)
                            put("favorite", false)
                            put("url", if (web) target else "")
                            if (!web) put("app", target)
                            items.put(this)
                        }
                        item.put("password", password.password).put("updated", System.currentTimeMillis())
                        VaultStore.save(this, checkNotNull(session), vault.toString())
                        PendingIntentHandler.setCreateCredentialResponse(result, CreatePasswordResponse())
                        setResult(RESULT_OK, result)
                    }.onFailure { Toast.makeText(this, "Could not save password.", Toast.LENGTH_LONG).show() }
                })
        }
    }

    override fun onStop() {
        super.onStop()
        if (session != null) {
            session?.close()
            dialog?.dismiss()
            finish()
        }
    }

    override fun onDestroy() {
        cancel.cancel()
        session?.close()
        super.onDestroy()
    }
}
