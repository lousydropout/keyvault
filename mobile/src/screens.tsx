import { methodsLabel } from './methods'
import React, { useEffect, useMemo, useState } from 'react'
import { Alert, FlatList, Platform, Pressable, Switch, Text, TextInput, View } from 'react-native'
import {
  ArrowDownAZ,
  Check,
  Clock3,
  Copy,
  Dices,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  LockKeyhole,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Star,
  Trash2,
  X,
} from './icons'
import {
  appName,
  defaultOptions,
  generate,
  normalizeSite,
  site,
  type Login,
  type Options,
} from './model'
import { device, newId, random } from './device'
import { Action, Brand, Button, c, Dial, Field, mono, Page, s } from './ui'

type CopyText = (value: string, label: string) => void
const palette = [c.mint, '#FBAC8D', '#94BFFF', '#C6ACFF', c.gold, '#F096C6']

export function Logins({
  items,
  edit,
  copy,
  lock,
  transfer,
}: {
  items: Login[]
  edit(item?: Login): void
  copy: CopyText
  lock(): void
  transfer(): void
}) {
  const [query, setQuery] = useState('')
  const [favorites, setFavorites] = useState(false)
  const [recent, setRecent] = useState(false)
  const list = useMemo(() => {
    const term = query.trim().toLowerCase()
    return items
      .filter(
        (i) =>
          (!favorites || i.favorite) &&
          [i.url, i.username, i.description, appName(i)].some((v) => v.toLowerCase().includes(term)),
      )
      .sort((a, b) => (recent ? b.updated - a.updated : site(a).localeCompare(site(b))))
  }, [items, query, favorites, recent])

  return (
    <View style={[s.full, { paddingHorizontal: 22, paddingTop: 12, gap: 17 }]}>
      <View style={s.spaced}>
        <Brand />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Lock vault"
          onPress={lock}
          style={[s.center, { width: 44, height: 44, borderRadius: 22, backgroundColor: c.panel }]}
        >
          <LockKeyhole size={19} color={c.muted} />
        </Pressable>
      </View>
      <View style={s.spaced}>
        <Text style={s.title}>Passwords</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add login"
          onPress={() => edit()}
          style={[s.center, { width: 46, height: 46, backgroundColor: c.mint, borderRadius: 16 }]}
        >
          <Plus size={26} color={c.ink} />
        </Pressable>
      </View>
      {!items.length ? (
        <FlatList
          data={[]}
          renderItem={null}
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingBottom: 30 }}
          ListEmptyComponent={
            <View style={{ alignItems: 'center', gap: 12 }}>
              <Dial small />
              <Text style={s.heading}>Your first login</Text>
              <Text style={[s.body, { textAlign: 'center', maxWidth: 280 }]}>
                Save a password on this device or bring your logins over from Keyvault.
              </Text>
              <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 12 }}>
                <Button label="Add a login" onPress={() => edit()} icon={Plus} />
                <Button label="Import passwords" onPress={transfer} secondary icon={FileDown} />
              </View>
            </View>
          }
        />
      ) : (
        <>
          <View style={[s.box, { paddingLeft: 15 }]}>
            <Search size={19} color={c.muted} />
            <TextInput
              style={s.input}
              placeholder="Search logins"
              accessibilityLabel="Search logins"
              autoCorrect={false}
              importantForAutofill="no"
              autoCapitalize="none"
              placeholderTextColor={c.muted}
              selectionColor={c.mint}
              value={query}
              onChangeText={setQuery}
            />
            {!!query && <Action icon={X} label="Clear search" onPress={() => setQuery('')} />}
          </View>
          <View style={s.spaced}>
            <View style={[s.row, { gap: 8 }]}>
              {[false, true].map((star) => (
                <Pressable
                  key={String(star)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: favorites === star }}
                  onPress={() => setFavorites(star)}
                  style={[
                    s.row,
                    {
                      gap: 6,
                      borderRadius: 22,
                      paddingVertical: 10,
                      paddingHorizontal: 14,
                      backgroundColor: favorites === star ? c.soft : c.panel,
                    },
                  ]}
                >
                  {star && <Star size={15} color={favorites ? c.mint : c.muted} />}
                  <Text
                    style={[
                      s.small,
                      { fontWeight: '600', color: favorites === star ? c.mint : c.muted },
                    ]}
                  >
                    {star ? 'Favorites' : 'All  ' + items.length}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Action
              icon={recent ? Clock3 : ArrowDownAZ}
              label={recent ? 'Sort alphabetically' : 'Sort by most recent'}
              onPress={() => setRecent(!recent)}
            />
          </View>
          <FlatList
            data={list}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(item) => item.id}
            ListEmptyComponent={
              <Text style={[s.body, { textAlign: 'center', paddingTop: 50 }]}>
                {query ? 'No matching logins' : 'Star a login to keep it here.'}
              </Text>
            }
            ItemSeparatorComponent={() => <View style={[s.separator, { marginLeft: 62 }]} />}
            renderItem={({ item }) => {
              const title = site(item)
              const color =
                palette[
                  [...title].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % palette.length
                ]
              return (
                <View style={[s.row, { minHeight: 82 }]}>
                  <Pressable
                    onPress={() => edit(item)}
                    accessibilityRole="button"
                    style={[s.full, s.row, { paddingVertical: 12 }]}
                  >
                    <View
                      style={[
                        s.center,
                        { width: 48, height: 48, backgroundColor: color + '1A', borderRadius: 16 },
                      ]}
                    >
                      <Text style={[s.heading, { color }]}>
                        {title.replace(/^www\./, '')[0]?.toUpperCase() || '?'}
                      </Text>
                    </View>
                    <View style={[s.full, { gap: 4 }]}>
                      <View style={[s.row, { gap: 6 }]}>
                        <Text numberOfLines={1} style={[s.text, { flexShrink: 1 }]}>
                          {title}
                        </Text>
                        {item.favorite && <Star size={13} color={c.gold} fill={c.gold} />}
                      </View>
                      <Text numberOfLines={1} style={s.small}>
                        {item.username || 'No username'}
                      </Text>
                      {!!methodsLabel(item) && (
                        <Text style={s.small}>{methodsLabel(item)} · Backup only</Text>
                      )}
                    </View>
                  </Pressable>
                  {!!item.password && (
                    <Action
                      icon={Copy}
                      label={'Copy password for ' + title}
                      onPress={() => copy(item.password, 'Password')}
                    />
                  )}
                </View>
              )
            }}
          />
        </>
      )}
    </View>
  )
}

export function Editor({
  initial,
  back,
  commit,
  copy,
}: {
  initial: Partial<Login>
  back(): void
  commit(item: Login, remove?: boolean): void
  copy: CopyText
}) {
  const [draft, set] = useState({
    username: '',
    password: '',
    url: '',
    favorite: false,
    description: '',
    ...initial,
  })
  const [visible, toggle] = useState(false)
  const [error, warn] = useState('')
  const edit = !!initial.id
  async function save() {
    if ((!draft.password && !methodsLabel(draft)) || (!draft.url.trim() && !draft.app))
      return warn('Add a website or app and a password.')
    let url: string
    try {
      url = initial.url === draft.url ? draft.url : normalizeSite(draft.url)
    } catch {
      return warn('Enter a domain like example.com or an HTTPS address.')
    }
    try {
      commit({ ...draft, id: initial.id || (await newId()), updated: Date.now(), url })
    } catch {
      warn('Could not create the login.')
    }
  }
  const link = draft.app?.split(':')[0]
  return (
    <Page
      title={edit ? 'Edit login' : 'New login'}
      back={back}
      right={
        <Action
          icon={Star}
          color={draft.favorite ? c.gold : c.muted}
          active={draft.favorite}
          label={draft.favorite ? 'Unfavorite' : 'Favorite'}
          onPress={() => set({ ...draft, favorite: !draft.favorite })}
        />
      }
    >
      {!!methodsLabel(draft) && (
        <Text style={s.body}>
          {methodsLabel(draft)} saved for encrypted backups. Use the Chrome extension to sign in with
          these methods.
        </Text>
      )}
      <Field
        label="Website"
        editable={!methodsLabel(draft)}
        placeholder="example.com"
        keyboardType="url"
        value={draft.url}
        onChangeText={(url) => set({ ...draft, url })}
      />
      <Field
        label="Username or email"
        placeholder="you@example.com"
        value={draft.username}
        editable={!methodsLabel(draft)}
        onChangeText={(username) => set({ ...draft, username })}
        action={
          !!draft.username && (
            <Action icon={Copy} label="Copy username" onPress={() => copy(draft.username, 'Username')} />
          )
        }
      />
      <Field
        label="Password"
        placeholder="Enter or generate a password"
        value={draft.password}
        secureTextEntry={!visible}
        onChangeText={(password) => set({ ...draft, password })}
        action={
          <>
            <Action
              label={visible ? 'Hide password' : 'Reveal password'}
              icon={visible ? EyeOff : Eye}
              onPress={() => toggle(!visible)}
            />
            {!!draft.password && (
              <Action
                icon={Copy}
                label="Copy password"
                onPress={() => copy(draft.password, 'Password')}
              />
            )}
          </>
        }
      />
      <Pressable
        accessibilityRole="button"
        style={[s.row, { alignSelf: 'flex-start', minHeight: 36 }]}
        onPress={async () => {
          try {
            const password = await generate(24, defaultOptions, random)
            set((d) => ({ ...d, password }))
            toggle(true)
          } catch {
            warn('Could not generate a password.')
          }
        }}
      >
        <Dices color={c.mint} size={19} />
        <Text style={[s.text, { color: c.mint }]}>Generate password</Text>
      </Pressable>
      <Field
        label="Notes"
        placeholder="Optional"
        value={draft.description}
        multiline
        onChangeText={(description) => set({ ...draft, description })}
      />
      {Platform.OS === 'android' && (
        <View style={{ gap: 6 }}>
          <View style={s.row}>
            <Smartphone size={20} color={c.muted} />
            <Pressable
              accessibilityRole="button"
              style={[s.full, { paddingVertical: 12 }]}
              onPress={async () => {
                try {
                  const app = await device.linkApp()
                  if (app) set({ ...draft, app })
                } catch {
                  warn('Could not link this app.')
                }
              }}
            >
              <Text style={[s.text, { color: c.mint }]}>{link || 'Link an Android app'}</Text>
            </Pressable>
            {link && (
              <Action label="Unlink app" icon={X} onPress={() => set({ ...draft, app: undefined })} />
            )}
          </View>
          {link && <Text style={s.small}>Only link an app you trust with this password.</Text>}
        </View>
      )}
      {!!error && (
        <Text role="alert" style={s.alert}>
          {error}
        </Text>
      )}
      <Button label={edit ? 'Save changes' : 'Save login'} onPress={save} icon={Check} />
      {edit && (
        <Pressable
          accessibilityRole="button"
          style={[s.row, s.center, { minHeight: 44 }]}
          onPress={() =>
            Alert.alert(
              'Delete this login?',
              'This removes it from this device. Other copies stay unchanged.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => commit(initial as Login, true) },
              ],
            )
          }
        >
          <Trash2 size={18} color={c.danger} />
          <Text style={[s.text, { color: c.danger }]}>Delete login</Text>
        </Pressable>
      )}
    </Page>
  )
}

export function Generator({ copy, usePassword }: { copy: CopyText; usePassword(value: string): void }) {
  const [length, resize] = useState(24)
  const [options, set] = useState(defaultOptions)
  const [sequence, refresh] = useState(0)
  const [password, show] = useState('')
  const [error, warn] = useState(false)
  useEffect(() => {
    let current = true
    show('')
    warn(false)
    generate(length, options, random)
      .then((p) => {
        if (current) show(p)
      })
      .catch(() => {
        if (current) warn(true)
      })
    return () => {
      current = false
    }
  }, [length, options, sequence])
  return (
    <Page
      title="Generator"
      right={
        <Action
          label="Generate again"
          icon={RefreshCw}
          color={c.mint}
          onPress={() => refresh(sequence + 1)}
        />
      }
    >
      <View style={[s.card, { gap: 22 }]}>
        <Text style={s.label}>GENERATED PASSWORD</Text>
        {error ? (
          <Text style={s.alert}>Generation failed. Tap refresh to retry.</Text>
        ) : (
          <Text style={{ fontFamily: mono, fontSize: 23, lineHeight: 34, color: c.text }}>
            {[...password].map((v, i) => (
              <Text
                key={i}
                style={{ color: /\d/.test(v) ? c.mint : /[a-z]/i.test(v) ? c.text : c.gold }}
              >
                {v}
              </Text>
            ))}
          </Text>
        )}
        <Button
          label="Copy password"
          icon={Copy}
          disabled={!password}
          onPress={() => copy(password, 'Password')}
        />
      </View>
      <View style={s.card}>
        <View style={s.spaced}>
          <Text style={s.text}>Length</Text>
          <View style={s.row}>
            <Action label="Shorter" icon={Minus} onPress={() => resize(Math.max(12, length - 1))} />
            <Text style={s.heading}>{length}</Text>
            <Action label="Longer" icon={Plus} onPress={() => resize(Math.min(64, length + 1))} />
          </View>
        </View>
        <View style={s.separator} />
        {(Object.keys(options) as (keyof Options)[]).map((k) => (
          <View key={k} style={s.spaced}>
            <Text style={s.text}>{k}</Text>
            <Switch
              accessibilityLabel={k}
              value={options[k]}
              disabled={options[k] && Object.values(options).filter(Boolean).length === 1}
              trackColor={{ true: c.mint, false: c.line }}
              thumbColor={c.text}
              onValueChange={(v) => set({ ...options, [k]: v })}
            />
          </View>
        ))}
      </View>
      <Button
        secondary
        label="Use in a new login"
        icon={KeyRound}
        disabled={!password}
        onPress={() => usePassword(password)}
      />
    </Page>
  )
}
