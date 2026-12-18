package com.keyvault

import android.app.Activity
import android.app.AlertDialog
import android.content.*
import android.content.pm.PackageManager
import android.net.Uri
import android.os.*
import android.provider.Settings
import android.util.Base64
import android.view.autofill.AutofillManager
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager

class VaultPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext) = listOf(VaultModule(reactContext))
    override fun createViewManagers(reactContext: ReactApplicationContext) = emptyList<ViewManager<*, *>>()
}

class VaultModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context), LifecycleEventListener {
    override fun getName() = "DeviceVault"
    private val main = Handler(Looper.getMainLooper())
    private var session: VaultStore.Session? = null
    private var auth: CancellationSignal? = null
    private var document: Promise? = null
    private var export: String? = null

    private fun Promise.fail() = reject("vault", "Could not complete the vault operation.")

    private val listener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != 7914) return
            val promise = document ?: return
            val payload = export
            document = null
            export = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri?.scheme != "content") return promise.fail()
            Thread {
                try {
                    val resolver = context.contentResolver
                    if (payload != null) {
                        checkNotNull(resolver.openOutputStream(uri, "wt")).use { it.write(payload.toByteArray()) }
                        promise.resolve(null)
                    } else {
                        val bytes = checkNotNull(resolver.openInputStream(uri)).use { stream ->
                            val result = java.io.ByteArrayOutputStream()
                            val buffer = ByteArray(8192)
                            while (true) {
                                val n = stream.read(buffer)
                                if (n < 0) break
                                require(result.size() + n <= VaultStore.LIMIT * 2)
                                result.write(buffer, 0, n)
                            }
                            result.toByteArray()
                        }
                        promise.resolve(bytes.toString(Charsets.UTF_8))
                    }
                } catch (_: Exception) { promise.fail() }
            }.start()
        }
    }

    init {
        context.addActivityEventListener(listener)
        context.addLifecycleEventListener(this)
    }

    private fun clear() {
        session?.close()
        session = null
    }
    override fun onHostPause() = clear()
    override fun onHostResume() {}
    override fun onHostDestroy() { clear(); auth?.cancel() }

    @ReactMethod fun exists(p: Promise) = p.resolve(VaultStore.exists(context))

    @ReactMethod fun unlock(create: Boolean, p: Promise) {
        main.post {
            val activity = context.currentActivity
            if (activity == null || auth != null) return@post p.fail()
            clear()
            val cancel = CancellationSignal()
            auth = cancel
            try {
                VaultStore.authenticate(activity, create, cancel, { auth = null; p.fail() }) { s, json ->
                    auth = null
                    session = s
                    p.resolve(json)
                }
            } catch (_: Exception) { auth = null; p.fail() }
        }
    }

    @ReactMethod fun lock() { main.post { clear(); auth?.cancel() } }

    @ReactMethod fun save(json: String, p: Promise) {
        main.post {
            try {
                VaultStore.save(context, checkNotNull(session), json)
                p.resolve(null)
            } catch (_: Exception) { p.fail() }
        }
    }

    @ReactMethod fun random(size: Double, p: Promise) {
        if (size.toInt() !in 1..4096) return p.fail()
        p.resolve(Base64.encodeToString(VaultStore.bytes(size.toInt()), Base64.NO_WRAP))
    }

    @ReactMethod fun copy(value: String, p: Promise) {
        main.post {
            if (session == null) return@post p.fail()
            val board = context.getSystemService(ClipboardManager::class.java)
            val marker = java.util.UUID.randomUUID().toString()
            val clip = ClipData.newPlainText("Keyvault", value)
            clip.description.extras = PersistableBundle().apply {
                putBoolean("android.content.extra.IS_SENSITIVE", true)
                putString("keyvault.copy", marker)
            }
            board.setPrimaryClip(clip)
            // Android can deny clipboard reads in the background. Never erase a newer copy.
            main.postDelayed({
                if (board.primaryClipDescription?.extras?.getString("keyvault.copy") == marker)
                    board.clearPrimaryClip()
            }, 30000)
            p.resolve(null)
        }
    }

    @ReactMethod fun document(payload: String?, p: Promise) {
        main.post {
            if (document != null) return@post p.fail()
            val action = if (payload == null) Intent.ACTION_OPEN_DOCUMENT else Intent.ACTION_CREATE_DOCUMENT
            val intent = Intent(action).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = if (payload == null) "*/*" else "application/json"
                if (payload != null) putExtra(Intent.EXTRA_TITLE, "keyvault.encrypted.json")
            }
            try {
                document = p
                export = payload
                checkNotNull(context.currentActivity).startActivityForResult(intent, 7914)
            } catch (_: Exception) { document = null; export = null; p.fail() }
        }
    }

    @ReactMethod fun enabled(p: Promise) =
        p.resolve(context.getSystemService(AutofillManager::class.java).hasEnabledAutofillServices())

    @ReactMethod fun settings(p: Promise) {
        try {
            val intent = Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE,
                Uri.parse("package:" + context.packageName))
            checkNotNull(context.currentActivity).startActivityForResult(intent, 7915)
            p.resolve(null)
        } catch (_: Exception) { p.fail() }
    }

    @ReactMethod fun linkApp(p: Promise) {
        main.post {
            val activity = context.currentActivity
            if (activity == null || session == null) return@post p.fail()
            val pm = context.packageManager
            val launch = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
            val packages = pm.queryIntentActivities(launch, 0)
                .map { it.activityInfo.packageName }.distinct().sorted()
                .filter { it != context.packageName && it != Targets.CHROME }
            val dialog = AlertDialog.Builder(activity).setTitle("Choose a trusted app")
                .setItems(packages.toTypedArray()) { _, index ->
                    val name = packages[index]
                    try {
                        val info = pm.getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES)
                        val link = Targets.link(name, info.signingInfo!!.apkContentsSigners)
                        if (session == null) p.fail() else p.resolve(link)
                    } catch (_: Exception) { p.fail() }
                }
                .setOnCancelListener { p.resolve(null) }
                .create()
            dialog.window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
            dialog.show()
        }
    }
}
