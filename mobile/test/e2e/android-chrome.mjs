// Only called with the disposable emulator's transport, after VaultTest.autofill.
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright-core'

export async function checkChrome(target, shell) {
  const chrome = 'com.android.chrome'
  const open = () =>
    shell('am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', 'about:blank', '-p', chrome)
  // Match only known US-English labels and packages. Never guess keypad coordinates.
  function find(pkg, labels) {
    const dump = shell('uiautomator', 'dump', '/sdcard/chrome-ui.xml')
    if (!dump.includes('dumped to')) return
    const xml = shell('cat', '/sdcard/chrome-ui.xml')
    for (const [node] of xml.matchAll(/<node [^>]+>/g)) {
      if (!node.includes(`package="${pkg}"`)) continue
      const label = labels.find(
        (s) => node.includes(`text="${s}"`) || node.includes(`content-desc="${s}"`),
      )
      if (!label) continue
      const [, left, top, right, bottom] = node
        .match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
        .map(Number)
      return {
        label,
        tap: () => shell('input', 'tap', String((left + right) >> 1), String((top + bottom) >> 1)),
      }
    }
  }
  async function wait(pkg, ...labels) {
    for (let i = 0; i < 5; i++) {
      const match = find(pkg, labels)
      if (match) return match
      await sleep(300)
    }
    throw Error(`Missing ${labels.join(' or ')} in ${pkg}`)
  }
  const click = async (...labels) => (await wait(chrome, ...labels)).tap()
  shell('am', 'force-stop', chrome)
  shell('am', 'set-debug-app', '--persistent', chrome)
  shell(
    'echo "chrome --disable-fre --no-first-run --disable-background-networking" > /data/local/tmp/chrome-command-line',
  )
  open()
  const menus = ['Customize and control Google Chrome', 'Update available. More options']
  const first = await wait(chrome, 'No thanks', ...menus)
  first.tap()
  if (first.label === 'No thanks') await click(...menus)
  await click('Settings')
  if (!find(chrome, ['Autofill services'])) shell('input', 'swipe', '500', '2030', '500', '960', '400')
  await click('Autofill services')
  await click('Autofill using another service')
  await click('Restart Chrome')
  await wait(chrome, ...menus)

  const port = target(['forward', 'tcp:0', 'localabstract:chrome_devtools_remote'])
  let browser
  try {
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port)
    console.log('Testing Android Chrome', browser.version())
    const page = browser.contexts()[0].pages()[0]
    await page.bringToFront()
    // Synthetic origin only. No external requests or form submissions.
    await page.route('**/*', (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({
            contentType: 'text/html',
            body: `
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <form><label>Email<input type="email" autocomplete="username"></label>
        <p><label>Password<input type="password" autocomplete="current-password"></label></p>
        <button type="button">Sign in</button></form>`,
          })
        : route.abort(),
    )
    const vault = 'com.keyvault.preview'
    const account = 'fixture@example.test'
    for (const [host, outcome] of [
      ['wrong.example', 'reject'],
      ['login.demo.example', 'reject'],
      ['demo.example', 'cancel'],
      ['demo.example', 'fill'],
    ]) {
      await page.goto(`https://${host}/${outcome}`)
      await page.locator('input[type=password]').click()
      const values = () =>
        page.locator('input').evaluateAll((fields) => fields.map((field) => field.value))
      const empty = async () => assert.deepEqual(await values(), ['', ''])
      await wait(vault, 'Unlock Keyvault')
      await empty()
      // The keyboard can move the Autofill popup after its first layout.
      // Reacquire only the unlock suggestion, never retry account approval.
      const picker = await wait(vault, 'Unlock Keyvault')
      picker.tap()
      if (shell('dumpsys', 'window').match(/mCurrentFocus=.*Autofill UI/)) {
        find(vault, ['Unlock Keyvault'])?.tap()
      }
      await wait('com.android.systemui', 'Enter')
      shell('input', 'text', '827514')
      shell('input', 'keyevent', 'KEYCODE_ENTER')
      await wait(vault, 'Fill in https://' + host)
      if (outcome === 'reject') {
        await wait(vault, 'No matching passwords. Add a login or link this app in Keyvault.')
        assert.ok(!find(vault, [account]))
      } else {
        await wait(vault, account)
      }
      await empty()
      const choice = await wait(vault, outcome === 'fill' ? account : 'CANCEL')
      choice.tap()
      await wait(chrome, ...menus)
      if (outcome === 'fill') assert.deepEqual(await values(), [account, 'Synthetic-42!'])
      else await empty()
      console.log('Android Chrome Autofill passed:', host, outcome)
    }
  } finally {
    await browser?.close()
    target(['forward', '--remove', 'tcp:' + port])
  }
}
