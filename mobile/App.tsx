import { methodsLabel } from './src/methods'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  View,
} from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { Check, Dices, FileKey2, Fingerprint, KeyRound, LockKeyhole, Settings2 } from './src/icons'
import { device, newId, random } from './src/device'
import { merge, parseVault, type Login, type Vault } from './src/model'
import { archive, encryptedFile, exportExtension, importExtension, restore } from './src/transfer'
import { Brand, Button, c, Dial, Field, Page, s } from './src/ui'
import { Editor, Generator, Logins } from './src/screens'
import { Backup, Settings, Transfers, type Transfer } from './src/settings'

type Screen = 'Vault' | 'Generator' | 'Settings' | 'editor' | 'transfers' | 'backup' | 'review'
const tabs = [
  ['Vault', KeyRound],
  ['Generator', Dices],
  ['Settings', Settings2],
] as const
type Pending = { mode: 'import' | 'restore'; json: string }

function Keyvault() {
  const [exists, found] = useState<boolean>()
  const [vault, display] = useState<Vault>()
  const [screen, go] = useState<Screen>('Vault')
  const [draft, edit] = useState<Partial<Login>>({})
  const [pending, stage] = useState<Pending>()
  const [code, enter] = useState('')
  const [backup, showBackup] = useState<{ json: string; code: string }>()
  const [review, preview] = useState<ReturnType<typeof merge>>()
  const [message, notify] = useState('')
  const [error, warn] = useState('')
  const [busy, loading] = useState(false)
  const session = useRef(0)
  const working = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const isOpen = useRef(false)

  const lock = useCallback(() => {
    ++session.current
    isOpen.current = false
    clearTimeout(timer.current)
    device.lock()
    display(undefined)
    edit({})
    enter('')
    showBackup(undefined)
    preview(undefined)
    stage(undefined)
    go('Vault')
    notify('')
    warn('')
  }, [])
  const activity = useCallback(() => {
    clearTimeout(timer.current)
    if (isOpen.current) timer.current = setTimeout(lock, 120000)
  }, [lock])
  useEffect(() => {
    device
      .exists()
      .then(found)
      .catch(() => warn('Unable to read the vault. Restart Keyvault.'))
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && isOpen.current) lock()
      if (state === 'background') enter('')
    })
    return () => {
      sub.remove()
      lock()
    }
  }, [lock])
  useEffect(() => {
    if (!message) return
    const timeout = setTimeout(() => notify(''), 3000)
    return () => clearTimeout(timeout)
  }, [message])
  const back = useCallback(() => {
    if (screen === 'Vault') return lock()
    if (screen === 'backup' || screen === 'review') go('transfers')
    else go(screen === 'transfers' ? 'Settings' : 'Vault')
    edit({})
    preview(undefined)
    showBackup(undefined)
  }, [screen, lock])
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pending) {
        lock()
        return true
      }
      if (!vault) return false
      back()
      return true
    })
    return () => sub.remove()
  }, [back, pending, vault, lock])

  // Every file picker ends the in-memory session. Keep only the encrypted
  // payload between pickers. Native unlock always re-reads the latest file.
  async function run(task: () => Promise<void>, failure: string) {
    if (working.current) return
    working.current = true
    loading(true)
    warn('')
    notify('')
    try {
      await task()
    } catch {
      if (!isOpen.current) {
        warn(failure)
        device
          .exists()
          .then(found)
          .catch(() => {})
      } else Alert.alert('Keyvault', failure)
    } finally {
      working.current = false
      loading(false)
    }
  }

  async function unlock(mode?: Transfer, payload?: string, recovery?: string) {
    const key = mode === 'import' || mode === 'export' ? await device.document(null) : undefined
    const token = session.current
    let current: Vault
    try {
      current = parseVault(await device.unlock(!exists))
    } catch (e) {
      device.lock()
      throw e
    }
    if (token !== session.current) return
    found(true)
    isOpen.current = true
    activity()
    display(current)
    enter('')
    stage(undefined)
    if (!mode) return
    if (mode === 'export') {
      const json = exportExtension(current.items, key!, await random(12))
      if (token === session.current) await saveFile(json)
      return
    }
    const items =
      mode === 'restore'
        ? restore(payload!, recovery!).items
        : importExtension(payload!, key!, await newId())
    if (token !== session.current) return
    preview(merge(current.items, items))
    go('review')
  }

  async function saveFile(json: string) {
    lock()
    await device.document(json)
    notify('Encrypted file saved')
  }

  function transfer(mode: Transfer) {
    lock()
    run(
      async () => {
        if (mode === 'export') await unlock(mode)
        else stage({ mode, json: encryptedFile(await device.document(null), mode === 'restore') })
      },
      mode === 'export'
        ? 'Export canceled or unavailable. Check the key and use a mobile backup for app-only logins or multiline fields.'
        : 'Selection canceled or incorrect file. Choose the encrypted JSON file first.',
    )
  }

  function commit(items: Login[], status: string) {
    const token = session.current
    run(async () => {
      const next: Vault = { version: 1, items }
      await device.save(JSON.stringify(next))
      if (token !== session.current) return
      display(next)
      edit({})
      preview(undefined)
      go('Vault')
      notify(status)
    }, 'Could not save. Check storage and unlock again to load the latest vault.')
  }

  function copy(value: string, label: string) {
    device
      .copy(value)
      .then(() => notify(label + ' copied'))
      .catch(() => notify('Could not copy'))
  }

  function content() {
    if (!vault && pending)
      return (
        <Page title={pending.mode === 'restore' ? 'Restore backup' : 'Import passwords'} back={lock}>
          {pending.mode === 'restore' ? (
            <Field label="Mobile recovery code" value={code} onChangeText={enter} secureTextEntry />
          ) : (
            <Text style={s.body}>
              Next, choose the matching keyvault_backup.json or encryption_key.json file. Keyvault uses
              it for this import only.
            </Text>
          )}
          {!!error && <Text style={s.alert}>{error}</Text>}
          <Button
            label={pending.mode === 'restore' ? 'Unlock and review' : 'Choose vault key'}
            icon={FileKey2}
            disabled={busy}
            onPress={() =>
              run(
                () => unlock(pending.mode, pending.json, code),
                'Could not import. Check both files or the recovery code and unlock again.',
              )
            }
          />
        </Page>
      )
    if (!vault)
      return (
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 26, gap: 14 }}>
          <Brand />
          <View style={[s.full, s.center, { gap: 12, paddingVertical: 10 }]}>
            <Dial />
            <Text style={[s.title, { textAlign: 'center' }]}>
              {exists ? 'Vault locked' : 'Your private vault'}
            </Text>
            <Text style={[s.body, { textAlign: 'center', maxWidth: 310 }]}>
              {exists
                ? 'Use your device lock to access your passwords.'
                : 'Save and autofill passwords with your fingerprint, face or device passcode.'}
            </Text>
          </View>
          {!!error && (
            <Text role="alert" style={s.alert}>
              {error}
            </Text>
          )}
          <Button
            icon={Fingerprint}
            label={exists ? 'Unlock Keyvault' : 'Create vault'}
            disabled={busy || exists === undefined}
            onPress={() =>
              run(
                () => unlock(),
                'Could not open the vault. Set up a screen lock on this device and try again.',
              )
            }
          />
          <View style={[s.row, s.center, { gap: 6 }]}>
            <LockKeyhole size={14} color={c.muted} />
            <Text style={s.small}>Encrypted on this device</Text>
          </View>
        </ScrollView>
      )

    switch (screen) {
      case 'Vault':
        return (
          <Logins
            items={vault.items}
            copy={copy}
            lock={lock}
            transfer={() => go('transfers')}
            edit={(item) => {
              edit(item ?? {})
              go('editor')
            }}
          />
        )
      case 'Generator':
        return (
          <Generator
            copy={copy}
            usePassword={(password) => {
              edit({ password })
              go('editor')
            }}
          />
        )
      case 'Settings':
        return <Settings lock={lock} transfer={() => go('transfers')} />
      case 'editor':
        return (
          <Editor
            initial={draft}
            back={back}
            copy={copy}
            commit={(item, remove) => {
              const rest = vault.items.filter((i) => i.id !== item.id)
              if (!remove && merge(rest, [item]).added === 0)
                return Alert.alert('Login already exists', 'Edit the saved login for this account.')
              commit(remove ? rest : [...rest, item], remove ? 'Login deleted' : 'Login saved')
            }}
          />
        )
      case 'transfers':
        return (
          <Transfers
            back={back}
            begin={transfer}
            backup={() => {
              const token = session.current
              run(async () => {
                const result = await archive(vault, random)
                if (token === session.current) {
                  showBackup(result)
                  go('backup')
                }
              }, 'Could not create backup.')
            }}
          />
        )
      case 'backup':
        return (
          <Backup
            code={backup!.code}
            back={back}
            save={() => run(() => saveFile(backup!.json), 'File save canceled or failed.')}
          />
        )
      case 'review':
        return (
          <Page title="Review import" back={back}>
            <Text style={s.heading}>{review!.added} new logins</Text>
            <Text style={s.body}>
              {review!.duplicates} duplicates and {review!.conflicts} conflicting entries skipped. Saved
              logins stay unchanged.
            </Text>
            <Button
              label="Import logins"
              disabled={!review!.added}
              icon={Check}
              onPress={() => commit(review!.merged, 'Import saved')}
            />
            {review!.merged.slice(vault.items.length).map((item) => (
              <View key={item.id}>
                <Text style={s.text}>{item.url || item.app?.split(':')[0]}</Text>
                <Text style={s.body}>{item.username}</Text>
                {!!methodsLabel(item) && (
                  <Text style={s.small}>{methodsLabel(item)} · Encrypted backup only</Text>
                )}
              </View>
            ))}
          </Page>
        )
    }
  }
  return (
    <SafeAreaView style={[s.full, { backgroundColor: c.bg }]} onTouchStart={activity}>
      <StatusBar barStyle="light-content" backgroundColor={c.bg} />
      <KeyboardAvoidingView
        style={[s.full, { width: '100%', maxWidth: 630, alignSelf: 'center' }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {content()}
        {!!message && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              bottom: 94,
              alignSelf: 'center',
              backgroundColor: c.soft,
              borderRadius: 18,
              padding: 13,
            }}
          >
            <Text accessibilityLiveRegion="polite" style={[s.text, { color: c.mint }]}>
              {message}
            </Text>
          </View>
        )}
        {vault && tabs.some(([name]) => screen === name) && (
          <View
            style={[s.row, { borderTopWidth: 1, borderColor: c.line, paddingTop: 12, paddingBottom: 8 }]}
          >
            {tabs.map(([name, Icon]) => {
              const color = screen === name ? c.mint : c.muted
              return (
                <Pressable
                  key={name}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: screen === name }}
                  style={[s.center, s.full, { gap: 5, minHeight: 49 }]}
                  onPress={() => go(name)}
                >
                  <Icon size={23} color={color} />
                  <Text style={{ fontSize: 12, fontWeight: '600', color }}>{name}</Text>
                </Pressable>
              )
            })}
          </View>
        )}
        {busy && (
          <View style={[s.center, { position: 'absolute', inset: 0, backgroundColor: '#0B101580' }]}>
            <ActivityIndicator color={c.mint} />
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Keyvault />
    </SafeAreaProvider>
  )
}
