// Never attach to an existing user device or modify an existing AVD.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const chrome = process.argv.includes('--chrome')
const sdk = process.env.ANDROID_HOME
assert.ok(sdk, 'Set ANDROID_HOME to the Android SDK directory')
const android = resolve(import.meta.dirname, '../../android')
const adb = join(sdk, 'platform-tools/adb')
const avdmanager = join(sdk, 'cmdline-tools/latest/bin/avdmanager')
const emulator = join(sdk, 'emulator/emulator')
const arch = process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64'
const image = 'system-images;android-37.0;google_apis;' + arch
const run = (file, args, options) =>
  execFileSync(file, args, { cwd: android, encoding: 'utf8', ...options })?.trim()

// Keep the test client and instrumentation out of normal Gradle builds.
run(
  './gradlew',
  [
    '-PkeyvaultE2e',
    '-PreactNativeArchitectures=' + arch,
    ':app:assemblePreview',
    ':e2e:assembleDebug',
    ':e2e:assembleDebugAndroidTest',
  ],
  { stdio: 'inherit' },
)

const tmp = mkdtempSync(join(tmpdir(), 'keyvault-e2e-'))
const avd = 'KeyvaultE2E' + process.pid
const env = { ...process.env, ANDROID_AVD_HOME: tmp }
const log = join(tmp, 'emulator.log')
let vm

try {
  const extension = (mode) =>
    run('bun', [join(import.meta.dirname, 'extension.mjs'), mode, tmp], {
      cwd: resolve(android, '../../browser-extension'),
      stdio: 'inherit',
    })
  if (!chrome) extension('prepare')
  run(avdmanager, ['create', 'avd', '-n', avd, '-k', image, '-d', 'pixel_8'], { env, input: 'no\n' })
  const devices = run(adb, ['devices'])
  let port = 5580
  while (devices.includes('emulator-' + port)) port += 2
  assert.ok(port <= 5682, 'No emulator port available')
  const serial = 'emulator-' + port
  const fd = openSync(log, 'w')
  vm = spawn(
    emulator,
    [
      '-avd',
      avd,
      '-port',
      String(port),
      '-no-window',
      '-no-audio',
      '-no-snapshot',
      '-gpu',
      'swiftshader_indirect',
      '-memory',
      '3072',
    ],
    { env, stdio: ['ignore', fd, fd] },
  )
  closeSync(fd)
  await once(vm, 'spawn')
  const device = (args, timeout = 30000) => run(adb, ['-s', serial, ...args], { timeout })
  console.log('Booting disposable ' + image)
  const deadline = Date.now() + 180000
  for (;;) {
    if (vm.exitCode !== null || vm.signalCode || Date.now() > deadline) {
      throw new Error('Emulator failed to boot\n' + readFileSync(log, 'utf8').slice(-1500))
    }
    const ready = run(adb, ['devices'])
      .split('\n')
      .some((line) => line.trim() === serial + '\tdevice')
    if (ready && device(['shell', 'getprop', 'sys.boot_completed']) === '1') break
    await sleep(1000)
  }
  // Bind commands to our own process and verify the AVD name before changing
  // settings, installing packages or resetting any test data.
  assert.equal(device(['shell', 'getprop', 'ro.boot.qemu.avd_name']), avd)
  const transport = run(adb, ['devices', '-l'])
    .split('\n')
    .find((line) => line.split(/\s+/)[0] === serial)
    ?.match(/\btransport_id:(\d+)/)?.[1]
  assert.ok(transport, 'Could not identify emulator transport')
  const target = (args, options) => run(adb, ['-t', transport, ...args], { timeout: 60000, ...options })
  const shell = (...args) => target(['shell', ...args])
  assert.equal(shell('getprop', 'ro.boot.qemu.avd_name'), avd)
  // sys.boot_completed can precede the initial keyguard animation. Dismiss
  // the throwaway emulator's empty lock screen before provisioning its PIN.
  shell('input', 'keyevent', 'KEYCODE_WAKEUP')
  shell('wm', 'dismiss-keyguard')
  shell('input', 'keyevent', 'KEYCODE_HOME')
  const homeDeadline = Date.now() + 30000
  while (!/mCurrentFocus=.*launcher/i.test(shell('dumpsys', 'window'))) {
    assert.ok(Date.now() < homeDeadline, 'Emulator did not reach the home screen before PIN setup')
    await sleep(500)
  }
  assert.match(shell('locksettings', 'set-pin', '827514'), /Pin set/i)
  shell('settings', 'put', 'system', 'screen_off_timeout', '3600000')
  for (const setting of [
    'window_animation_scale',
    'transition_animation_scale',
    'animator_duration_scale',
  ])
    shell('settings', 'put', 'global', setting, '0')
  for (const path of [
    'app/build/outputs/apk/preview/app-preview.apk',
    'e2e/build/outputs/apk/debug/e2e-debug.apk',
    'e2e/build/outputs/apk/androidTest/debug/e2e-debug-androidTest.apk',
  ]) {
    assert.match(target(['install', '-t', path]), /Success/)
  }
  const component = 'com.keyvault.preview/com.keyvault.'
  shell('settings', 'put', 'secure', 'autofill_service', component + 'FillService')
  for (const key of ['credential_service', 'credential_service_primary'])
    shell('settings', 'put', 'secure', key, component + 'PasswordService')
  if (!chrome) {
    for (const name of ['credentials.json', 'key.json', 'wrong.json'])
      target(['push', join(tmp, name), '/sdcard/Download/' + name])
  }

  console.log('Running Keyvault and the separate login app')
  const report = target(
    [
      'shell',
      'am',
      'instrument',
      '-w',
      '-e',
      'avd',
      avd,
      ...(chrome ? ['-e', 'class', 'app.keyvault.fixture.VaultTest#autofill'] : []),
      'app.keyvault.fixture.test/androidx.test.runner.AndroidJUnitRunner',
    ],
    { timeout: 420000 },
  )
  console.log(report)
  // am instrument can exit zero even when AndroidJUnitRunner reports failures.
  if (chrome) {
    assert.match(report, /OK \(1 test\)/, 'Android Autofill fixture failed or was skipped')
    const { checkChrome } = await import('./android-chrome.mjs')
    await checkChrome(target, shell)
  } else {
    assert.match(report, /OK \(5 tests\)/, 'Android E2E tests failed or were skipped')
    target(['pull', '/sdcard/Download/returned.json', join(tmp, 'returned.json')])
    extension('verify')
  }
} finally {
  if (vm?.pid && vm.exitCode === null && !vm.signalCode) {
    vm.kill('SIGTERM')
    const timer = setTimeout(() => vm.kill('SIGKILL'), 25000)
    await once(vm, 'exit')
    clearTimeout(timer)
  }
  rmSync(tmp, { recursive: true, force: true })
}
