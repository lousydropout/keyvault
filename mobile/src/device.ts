import { NativeModules } from 'react-native'
import { base64, hex } from '@scure/base'

interface DeviceVault {
  exists(): Promise<boolean>
  unlock(create: boolean): Promise<string>
  save(json: string): Promise<void>
  lock(): void
  copy(value: string): Promise<void>
  random(size: number): Promise<string>
  enabled(): Promise<boolean>
  settings(): Promise<void>
  linkApp(): Promise<string | null>
  document(payload: string): Promise<void>
  document(payload: null): Promise<string>
}
export const device: DeviceVault = NativeModules.DeviceVault
export async function random(size: number) {
  const data = base64.decode(await device.random(size))
  if (data.length !== size) throw new Error('Randomness unavailable')
  return data
}
export const newId = async () => hex.encode(await random(16))
