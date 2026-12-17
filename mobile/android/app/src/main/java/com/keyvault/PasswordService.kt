package com.keyvault

import android.app.PendingIntent
import android.content.Intent
import android.os.CancellationSignal
import android.os.OutcomeReceiver
import androidx.annotation.RequiresApi
import androidx.credentials.exceptions.*
import androidx.credentials.provider.*
import java.security.SecureRandom

@RequiresApi(34)
class PasswordService : CredentialProviderService() {
    private fun action(name: String) = PendingIntent.getActivity(this, SecureRandom().nextInt(),
        Intent(this, ProviderActivity::class.java).setAction(name), PendingIntent.FLAG_MUTABLE)

    override fun onBeginGetCredentialRequest(request: BeginGetCredentialRequest, cancellationSignal: CancellationSignal,
        callback: OutcomeReceiver<BeginGetCredentialResponse, GetCredentialException>) {
        val option = request.beginGetCredentialOptions.filterIsInstance<BeginGetPasswordOption>().firstOrNull()
        val response = BeginGetCredentialResponse.Builder()
        // Never publish a username index outside the encrypted vault. Resolve
        // matches inside the private picker when Android supplies the caller.
        if (option != null && VaultStore.exists(this))
            response.addCredentialEntry(PasswordCredentialEntry(this, "Unlock Keyvault", action("get"), option))
        callback.onResult(response.build())
    }

    override fun onBeginCreateCredentialRequest(request: BeginCreateCredentialRequest, cancellationSignal: CancellationSignal,
        callback: OutcomeReceiver<BeginCreateCredentialResponse, CreateCredentialException>) {
        val response = BeginCreateCredentialResponse.Builder()
        if (request is BeginCreatePasswordCredentialRequest && VaultStore.exists(this))
            response.addCreateEntry(CreateEntry("Keyvault", action("create")))
        callback.onResult(response.build())
    }

    override fun onClearCredentialStateRequest(request: ProviderClearCredentialStateRequest, cancellationSignal: CancellationSignal,
        callback: OutcomeReceiver<Void?, ClearCredentialException>) = callback.onResult(null)
}
