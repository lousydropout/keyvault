package app.keyvault.fixture

import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.*
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.util.regex.Pattern

class VaultTest {
    private val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
    private val vault = "com.keyvault.preview"
    private val client = "app.keyvault.fixture"
    private val account = "fixture@example.test"

    private fun shell(command: String) = device.executeShellCommand(command).trim()
    private fun find(selector: BySelector, timeout: Long = 10000): UiObject2 =
        device.wait(Until.findObject(selector), timeout)
            ?: error("Missing $selector in ${device.currentPackageName}")

    private fun text(value: String) = find(By.text(value))
    private fun tap(value: String) = text(value).click()
    private fun action(value: String) = find(By.desc(value)).click()
    private fun input(label: String) = find(By.clazz("android.widget.EditText").desc(label))

    private fun verifyPassword(expected: String) {
        action("Reveal password")
        val revealed = By.clazz("android.widget.EditText").desc("Password").text(expected)
        assertTrue("Unexpected password in the vault", device.wait(Until.hasObject(revealed), 5000))
    }

    private fun openVault() { shell("am start -W -n $vault/com.keyvault.MainActivity") }

    private fun authenticate() {
        // Always wait for Android's credential prompt. Never type into an app field.
        find(By.pkg("com.android.systemui").desc("Enter"))
        shell("input text 827514")
        device.pressEnter()
    }

    private fun unlock() {
        tap("Unlock Keyvault")
        authenticate()
        text("Passwords")
    }

    private fun freshVault() {
        assertEquals("Success", shell("pm clear $vault"))
        openVault()
        tap("Create vault")
        authenticate()
        text("Your first login")
    }

    @Before fun setup() {
        // Only the runner's own throwaway virtual device may be reset.
        val name = InstrumentationRegistry.getArguments().getString("avd")
        require(name != null && name.startsWith("KeyvaultE2E") &&
            shell("getprop ro.boot.qemu") == "1" && shell("getprop ro.boot.qemu.avd_name") == name)
        Configurator.getInstance().waitForIdleTimeout = 300
        device.pressHome()
        freshVault()
    }

    @Test fun lifecycle() {
        tap("Generator")
        tap("Use in a new login")
        input("Website").text = "demo.example"
        input("Username or email").text = account
        action("Reveal password")
        val generated = find(By.desc("Password").text(Pattern.compile("[!-~]{24}"))).text
        action("Favorite")
        tap("Save login")
        text("demo.example")
        device.pressHome()
        openVault()
        text("Vault locked")
        assertFalse(device.hasObject(By.text(account)))
        tap("Unlock Keyvault")
        find(By.pkg("com.android.systemui").desc("Enter"))
        device.pressBack()
        text("Vault locked")
        text("Could not open the vault. Set up a screen lock on this device and try again.")
        unlock()
        tap("Favorites")
        tap("demo.example")
        verifyPassword(generated)
        input("Username or email").text = "renamed"
        tap("Save changes")
        text("renamed")
        shell("am force-stop $vault")
        openVault()
        unlock()
        input("Search logins").text = "nomatch"
        text("No matching logins")
        action("Clear search")
        tap("renamed")
        tap("Delete login")
        tap("DELETE")
        text("Your first login")
        action("Lock vault")
        unlock()
        text("Your first login")
    }

    private fun openClient() {
        shell("am start -W -f 0x10008000 -n $client/.LoginActivity")
        text("Request autofill")
    }

    // The keyboard can reposition Autofill and the credential sheet can still
    // be animating when their text first becomes visible. Retry the selection
    // only if the original system picker is still in front. authenticate()
    // separately requires the System UI keypad before typing the test PIN.
    private fun chooseProvider(label: String, picker: String) {
        val choice = By.text(label)
        find(choice)
        device.waitForIdle(1500)
        find(choice).click()
        if (!device.wait(Until.gone(choice), 2000) && device.currentPackageName == picker) {
            device.findObject(choice)?.click()
        }
        authenticate()
    }

    private fun requestFill() {
        tap("Request autofill")
        chooseProvider("Unlock Keyvault", "android")
        text("Fill in $client")
    }

    @Test fun autofill() {
        tap("Add a login")
        input("Website").text = "demo.example"
        input("Username or email").text = account
        input("Password").text = "Synthetic-42!"
        tap("Save login")
        text("demo.example")
        openClient()
        requestFill()
        text("No matching passwords. Add a login or link this app in Keyvault.")
        assertFalse(device.hasObject(By.text(account)))
        tap("CANCEL")
        tap("Check form")
        text("Form empty")
        openVault()
        unlock()
        tap("demo.example")
        tap("Link an Android app")
        tap(client)
        tap("Save changes")
        text("demo.example")
        openClient()
        requestFill()
        tap(account)
        tap("Check form")
        text("Form matches")
    }

    private fun request(button: String) {
        // Activity startup can replace the accessibility tree between lookup and click.
        // Reacquire only the fixture's launch button, never a system approval.
        val launch = By.pkg(client).text(button)
        device.waitForIdle(1500)
        try {
            find(launch).click()
        } catch (_: StaleObjectException) {
            find(launch).click()
        }
        chooseProvider("Continue", "com.android.credentialmanager")
    }

    @Test fun credentialManager() {
        openClient()
        request("Create credential")
        text("Save password for $client?")
        tap("SAVE")
        text("Saved by provider")
        request("Update credential")
        text("Update password for $client?")
        tap("CANCEL")
        // Cancelling the provider returns to the system picker. Dismiss it too.
        text("Continue")
        device.pressBack()
        text("No save")
        request("Request credential")
        tap(account)
        text("Original password matches")
        request("Update credential")
        tap("UPDATE")
        text("Saved by provider")
        request("Request credential")
        tap(account)
        text("Updated password matches")
        openVault()
        unlock()
        text("All  1")
        tap(account)
        verifyPassword("Updated-42!")
    }

    private fun transfers() {
        tap("Settings")
        tap("Backups & transfers")
    }

    private fun pickFile(name: String) {
        val roots = find(By.desc("Show roots"))
        if (!device.hasObject(By.text(name)) && device.hasObject(By.text("Recent"))) {
            roots.click()
            tap("Downloads")
        }
        tap(name)
    }

    private fun saveFile(name: String) {
        find(By.clazz("android.widget.EditText").text("keyvault.encrypted.json")).text = name
        tap("SAVE")
        text("Encrypted file saved")
        text("Vault locked")
    }

    private fun importFile(key: String) {
        transfers()
        tap("Import from extension")
        pickFile("credentials.json")
        tap("Choose vault key")
        pickFile(key)
        authenticate()
    }

    @Test fun extensionTransfer() {
        importFile("wrong.json")
        find(By.textStartsWith("Could not import."))
        tap("OK")
        text("Your first login")
        importFile("key.json")
        text("1 new logins")
        tap("Import logins")
        tap("transfer.example")
        input("Notes").text = "Edited on Android"
        tap("Save changes")
        text("transfer.example")
        importFile("key.json")
        text("0 new logins")
        find(By.textStartsWith("0 duplicates and 1 conflicting entries skipped."))
        action("Back")
        tap("Export for extension")
        pickFile("key.json")
        authenticate()
        saveFile("returned.json")
    }

    private fun restore(code: String) {
        transfers()
        tap("Restore a backup")
        pickFile("archive.json")
        input("Mobile recovery code").text = code
        tap("Unlock and review")
        authenticate()
    }

    @Test fun recovery() {
        tap("Add a login")
        input("Website").text = "recovery.example"
        input("Username or email").text = account
        input("Password").text = "Archive-42!"
        action("Favorite")
        tap("Save login")
        text("recovery.example")
        transfers()
        tap("Create encrypted backup")
        val code = find(By.text(Pattern.compile("[A-Z0-9-]{19}\\s+[A-Z0-9-]{19}"))).text
            .replace(Regex("[^A-Z0-9]"), "")
        input("Confirm the last four characters").text = code.takeLast(4)
        find(By.desc("Save encrypted file").enabled(true)).click()
        saveFile("archive.json")

        freshVault()
        val wrong = (if (code.startsWith("A")) "B" else "A") + code.drop(1)
        restore(wrong)
        find(By.textStartsWith("Could not import."))
        tap("OK")
        text("Your first login")
        restore(code)
        text("1 new logins")
        tap("Import logins")
        tap("Favorites")
        tap("recovery.example")
        verifyPassword("Archive-42!")
    }
}
