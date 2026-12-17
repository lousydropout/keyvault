import React, { type ReactNode } from 'react'
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native'
import Svg, { Circle, Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg'
import { ArrowLeft, ChevronRight, type LucideIcon } from './icons'

export const c = {
  bg: '#0B1015',
  panel: '#151D24',
  line: '#263039',
  text: '#F5F8F9',
  muted: '#A2AFBD',
  mint: '#6CE9BC',
  ink: '#09281E',
  soft: '#163930',
  danger: '#FF9A93',
  gold: '#FFD080',
}
export const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace'
export const s = StyleSheet.create({
  full: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  spaced: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontWeight: '700', fontSize: 34, letterSpacing: -1.2, color: c.text },
  heading: { fontWeight: '600', fontSize: 21, letterSpacing: -0.45, color: c.text },
  text: { fontSize: 16, color: c.text, fontWeight: '500' },
  body: { fontSize: 15, lineHeight: 22, color: c.muted },
  small: { fontSize: 13, lineHeight: 19, color: c.muted },
  label: { color: c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 1.35, marginTop: 9 },
  alert: { fontSize: 14, color: c.danger, lineHeight: 20 },
  card: {
    backgroundColor: c.panel,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.line,
    padding: 17,
    gap: 14,
  },
  input: {
    color: c.text,
    paddingVertical: 15,
    paddingHorizontal: 15,
    fontSize: 16,
    flex: 1,
    minHeight: 54,
  },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: c.panel,
    borderRadius: 14,
    borderColor: c.line,
    borderWidth: 1,
  },
  separator: { height: 1, backgroundColor: c.line },
})

export function Mark({ size = 36 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 80 80">
      <Path
        fill={c.mint}
        fillRule="evenodd"
        d="M40 2 73 15V37C73 55 57 71 40 78 23 71 7 55 7 37V15ZM40 20A12 12 0 0 0 34 42L30 58H50L46 42A12 12 0 0 0 40 20Z"
      />
    </Svg>
  )
}

export function Brand() {
  return (
    <View style={[s.row, { gap: 8 }]}>
      <Mark size={30} />
      <Text style={s.heading}>Keyvault</Text>
    </View>
  )
}

// The safe dial and its fine ticks are drawn locally, even when offline.
export function Dial({ small = false }: { small?: boolean }) {
  const size = small ? 178 : 300
  return (
    <View style={[s.center, { height: size, width: size }]}>
      <Svg width={size} height={size} viewBox="0 0 300 300">
        <Defs>
          <RadialGradient id="glow">
            <Stop offset="0" stopColor="#52F9BA" stopOpacity={0.26} />
            <Stop offset="1" stopColor="#52F9BA" stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="metal" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#24473F" />
            <Stop offset="1" stopColor="#101B20" />
          </LinearGradient>
        </Defs>
        <Circle cx="150" cy="150" r="150" fill="url(#glow)" />
        {[146, 128, 109, 102, 78].map((r, i) => (
          <Circle
            key={r}
            cx={150}
            cy={150}
            r={r}
            fill="none"
            stroke={c.mint}
            opacity={0.07 + i * 0.03}
          />
        ))}
        {Array.from({ length: 72 }, (_, i) => (
          <G key={i} transform={'rotate(' + i * 5 + ' 150 150)'}>
            <Rect
              x={149}
              y={i % 6 ? 58 : 54}
              width={i % 6 ? 1.3 : 2.5}
              height={i % 6 ? 7 : 12}
              rx={1}
              fill={c.mint}
              opacity={i % 6 ? 0.38 : 0.9}
            />
          </G>
        ))}
        <Circle cx={150} cy={150} r={70} fill="url(#metal)" stroke="#477665" strokeWidth={1.5} />
        <Circle cx={150} cy={150} r={61} stroke="#0E1F1D" fill="none" />
        <Path d="M144 30H156L150 41Z" fill={c.mint} />
      </Svg>
      <View style={{ position: 'absolute' }}>
        <Mark size={size * 0.255} />
      </View>
    </View>
  )
}

type ButtonProps = {
  label: string
  onPress(): void
  icon?: LucideIcon
  secondary?: boolean
  disabled?: boolean
}
export function Button({ label, onPress, icon: Icon, secondary, disabled }: ButtonProps) {
  const color = secondary ? c.text : c.ink
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        s.center,
        {
          minHeight: 54,
          padding: 12,
          borderRadius: 16,
          backgroundColor: secondary ? c.panel : c.mint,
          opacity: pressed || disabled ? 0.55 : 1,
        },
      ]}
    >
      {Icon && <Icon size={21} color={color} />}
      <Text style={[s.text, { color, fontWeight: '700' }]}>{label}</Text>
    </Pressable>
  )
}
export function Action({
  label,
  icon: Icon,
  onPress,
  color = c.muted,
  active = false,
}: Required<Pick<ButtonProps, 'label' | 'onPress' | 'icon'>> & { color?: string; active?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        s.center,
        { width: 44, height: 44, borderRadius: 15, backgroundColor: pressed ? c.line : 'transparent' },
      ]}
    >
      <Icon color={color} fill={active ? color : 'none'} size={21} />
    </Pressable>
  )
}
export function Row({
  label,
  detail,
  icon: Icon,
  onPress,
}: Required<Pick<ButtonProps, 'label' | 'onPress' | 'icon'>> & { detail?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [s.row, { minHeight: 48, opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon color={c.mint} size={22} />
      <View style={s.full}>
        <Text style={s.text}>{label}</Text>
        {detail && <Text style={s.small}>{detail}</Text>}
      </View>
      <ChevronRight color={c.muted} size={18} />
    </Pressable>
  )
}
export function Field({
  label,
  action,
  ...props
}: TextInputProps & { label: string; action?: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={s.small}>{label}</Text>
      <View style={s.box}>
        <TextInput
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
          spellCheck={false}
          textContentType="none"
          importantForAutofill="no"
          placeholderTextColor="#8593A1"
          accessibilityLabel={label}
          selectionColor={c.mint}
          style={s.input}
          {...props}
        />
        {action}
      </View>
    </View>
  )
}
export function Page({
  title,
  back,
  right,
  children,
}: {
  title: string
  back?: () => void
  right?: ReactNode
  children: ReactNode
}) {
  return (
    <ScrollView
      style={s.full}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ padding: 22, gap: 17, paddingBottom: 48 }}
    >
      <View style={[s.spaced, { minHeight: 46, marginBottom: 6 }]}>
        {back && (
          <View style={{ marginLeft: -12 }}>
            <Action label="Back" icon={ArrowLeft} onPress={back} />
          </View>
        )}
        <Text style={[back ? s.heading : s.title, s.full]}>{title}</Text>
        {right}
      </View>
      {children}
    </ScrollView>
  )
}
