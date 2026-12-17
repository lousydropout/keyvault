package app.keyvault.fixture

import android.app.Activity
import android.os.Bundle
import android.text.InputType
import android.view.View
import android.view.autofill.AutofillManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.credentials.*
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.GetCredentialException

// This client has no dependency on Keyvault. Verify the actual values returned
// to a caller, rather than just the presence of a suggestion or picker.
class LoginActivity : Activity() {
    private val manager by lazy { CredentialManager.create(this) }
    private val status by lazy { TextView(this) }
    private val username = "fixture@example.test"
    private val password = "Synthetic-42!"

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 240, 32, 32)
        }
        fun field(hint: String) = EditText(this).apply {
            setAutofillHints(hint)
            layout.addView(this)
        }
        fun button(label: String, action: () -> Unit) {
            layout.addView(Button(this).apply {
                text = label
                isAllCaps = false
                setOnClickListener { status.text = ""; action() }
            })
        }
        val user = field(View.AUTOFILL_HINT_USERNAME)
        val secret = field(View.AUTOFILL_HINT_PASSWORD)
        secret.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        button("Request autofill") {
            secret.requestFocus()
            getSystemService(AutofillManager::class.java).requestAutofill(secret)
        }
        button("Check form") {
            status.text = when {
                user.text.toString() == username && secret.text.toString() == password -> "Form matches"
                user.text.isEmpty() && secret.text.isEmpty() -> "Form empty"
                else -> "Unexpected form values"
            }
        }
        button("Create credential") { save(password) }
        button("Update credential") { save("Updated-42!") }
        button("Request credential") {
            manager.getCredentialAsync(this, GetCredentialRequest(listOf(GetPasswordOption())), null,
                mainExecutor, object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                    override fun onResult(result: GetCredentialResponse) {
                        val login = result.credential as? PasswordCredential
                        status.text = when {
                            login?.id != username -> "Unexpected account"
                            login.password == password -> "Original password matches"
                            login.password == "Updated-42!" -> "Updated password matches"
                            else -> "Unexpected password"
                        }
                    }
                    override fun onError(e: GetCredentialException) { status.text = "No credential" }
                })
        }
        layout.addView(status)
        setContentView(layout)
    }

    private fun save(value: String) {
        manager.createCredentialAsync(this, CreatePasswordRequest(username, value), null,
            mainExecutor, object : CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException> {
                override fun onResult(result: CreateCredentialResponse) { status.text = "Saved by provider" }
                override fun onError(e: CreateCredentialException) { status.text = "No save" }
            })
    }
}
