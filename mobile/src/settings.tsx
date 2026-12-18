import React, { useEffect, useState } from 'react'
import { Alert, Platform, Text, View } from 'react-native'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  FileKey2,
  Fingerprint,
  FolderOpen,
  LockKeyhole,
  ShieldCheck,
  Smartphone,
} from './icons'
import { device } from './device'
import { Action, Button, c, Field, mono, Page, Row, s } from './ui'

export type Transfer = 'import' | 'export' | 'restore'

export function Settings({ lock, transfer }: { lock(): void; transfer(): void }) {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    device
      .enabled()
      .then(setEnabled)
      .catch(() => {})
  }, [])
  const android = Platform.OS === 'android'
  const guide = android
    ? 'In Passwords, passkeys & autofill, choose Keyvault as your preferred service.'
    : 'Open Settings and search for AutoFill & Passwords. Turn on Keyvault.'
  return (
    <Page title="Settings" right={<Action icon={LockKeyhole} onPress={lock} label="Lock vault" />}>
      <Text style={s.label}>PASSWORD PROVIDER</Text>
      <View style={s.card}>
        <View style={s.row}>
          <ShieldCheck size={23} color={c.mint} />
          <Text style={s.text}>{enabled ? 'Autofill enabled' : 'Set up autofill'}</Text>
        </View>
        <Text style={s.body}>
          {android
            ? 'For Android apps, link a trusted app when editing a login. For Chrome, save the exact HTTPS domain.'
            : 'Choose Keyvault from the password menu on a login form. Unlock to see logins for that domain.'}
        </Text>
        {!enabled && (
          <>
            <Text style={s.body}>{guide}</Text>
            <Button
              label="Open autofill settings"
              onPress={() => device.settings().catch(() => Alert.alert('Enable Keyvault', guide))}
            />
          </>
        )}
      </View>
      <Text style={s.label}>VAULT</Text>
      <View style={s.card}>
        <Row
          icon={FileKey2}
          label="Backups & transfers"
          detail="Import, export or restore passwords"
          onPress={transfer}
        />
        <View style={s.separator} />
        <Row icon={LockKeyhole} label="Lock now" onPress={lock} />
      </View>
      <View style={s.row}>
        <Fingerprint size={21} color={c.muted} />
        <Text style={[s.small, s.full]}>
          Keyvault locks in the background and after two minutes of inactivity. Anyone who can unlock
          this device can open this vault.
        </Text>
      </View>
      <View style={s.row}>
        <Smartphone size={21} color={c.muted} />
        <Text style={[s.small, s.full]}>
          Your passwords stay on this device. Back up changes before removing the app or resetting your
          screen lock.
        </Text>
      </View>
    </Page>
  )
}

export function Transfers({
  back,
  begin,
  backup,
}: {
  back(): void
  begin(mode: Transfer): void
  backup(): void
}) {
  return (
    <Page title="Backups & transfers" back={back}>
      <Text style={s.body}>
        Transfers are manual. Opening Files locks your vault. You’ll unlock again before importing.
      </Text>
      <Text style={s.label}>MOBILE BACKUP</Text>
      <View style={s.card}>
        <Row
          icon={FileKey2}
          label="Create encrypted backup"
          detail="Includes all logins and favorites"
          onPress={backup}
        />
        <View style={s.separator} />
        <Row
          icon={FolderOpen}
          label="Restore a backup"
          detail="Choose a mobile file and enter its code"
          onPress={() => begin('restore')}
        />
      </View>
      <Text style={s.label}>BROWSER EXTENSION</Text>
      <View style={s.card}>
        <Row
          icon={ArrowDownToLine}
          label="Import from extension"
          detail="Choose the encrypted JSON export first"
          onPress={() => begin('import')}
        />
        <View style={s.separator} />
        <Row
          icon={ArrowUpFromLine}
          label="Export for extension"
          detail="Choose the extension’s vault backup key"
          onPress={() => begin('export')}
        />
      </View>
      <Text style={s.body}>
        In extension Settings, use “Export as Encrypted JSON” and “Download vault backup”. Keep the key
        private and separate from the encrypted passwords. Authenticator keys and passkeys are included
        in encrypted transfers. Use them in Chrome.
      </Text>
      <Text style={s.small}>
        Both apps skip existing logins during import. Browser files omit favorites and Android links. Use
        a mobile backup for app-only logins or multiline fields.
      </Text>
    </Page>
  )
}

export function Backup({ code, save, back }: { code: string; save(): void; back(): void }) {
  const [check, set] = useState('')
  return (
    <Page title="Mobile backup" back={back}>
      <Text style={s.heading}>Record this recovery code</Text>
      <Text style={s.body}>
        This code opens only the file you’re about to save. Write it down and store it separately.
        Keyvault can’t recover a lost code.
      </Text>
      <View style={s.card}>
        <Text
          style={{ fontFamily: mono, fontSize: 21, lineHeight: 34, textAlign: 'center', color: c.mint }}
        >
          {code.replace(/^(.{19})-/, '$1\n')}
        </Text>
      </View>
      <Field
        label="Confirm the last four characters"
        autoCapitalize="characters"
        maxLength={4}
        value={check}
        onChangeText={set}
      />
      <Button
        label="Save encrypted file"
        icon={Check}
        disabled={check.toUpperCase() !== code.slice(-4)}
        onPress={save}
      />
    </Page>
  )
}
