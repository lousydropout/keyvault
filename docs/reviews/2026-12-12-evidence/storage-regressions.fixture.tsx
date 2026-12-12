import {describe,it,expect,vi,beforeEach} from 'vitest';
import {renderHook,act,waitFor} from '@testing-library/react';
const env=vi.hoisted(()=>({stored:{} as any,set:vi.fn(),listeners:new Set<Function>(),cryptoKey:{type:'secret'}}));
vi.mock('/home/lousydropout/src/keyvault/browser-extension/node_modules/webextension-polyfill/dist/browser-polyfill.js',()=>({default:{storage:{
 local:{get:async()=>env.stored,set:(v:any)=>{env.set(v);return Promise.resolve();}},
 session:{get:async()=>env.stored,set:(v:any)=>{env.set(v);return Promise.resolve();}},
 onChanged:{addListener:(fn:Function)=>env.listeners.add(fn),removeListener:(fn:Function)=>env.listeners.delete(fn)}
}}}));
vi.mock('./utils/encryption',()=>({exportCryptoKey:vi.fn(),generateKey:vi.fn(),importCryptoKey:async()=>env.cryptoKey}));
import {useBrowserStoreLocal} from './hooks/useBrowserStore';
import {useCryptoKeyManager} from './hooks/useCryptoKey';
beforeEach(()=>{env.stored={};env.set.mockClear();env.listeners.clear();});
describe('Storage review reproductions (assert defective current behavior)',()=>{
 it('drops one of two functional updates in the same render',async()=>{
  const {result}=renderHook(()=>useBrowserStoreLocal<string[]>('synthetic',[]));
  await waitFor(()=>expect(result.current[2]).toBe(true));
  act(()=>{result.current[1](prev=>[...prev,'A']);result.current[1](prev=>[...prev,'B']);});
  expect(result.current[0]).toEqual(['B']);
 });
 it('retains the imported CryptoKey after the stored JWK is cleared',async()=>{
  env.stored={jwk:JSON.stringify({kty:'oct',k:'synthetic-only'})};
  const {result}=renderHook(()=>useCryptoKeyManager());
  await waitFor(()=>expect(result.current[2]).toBe(env.cryptoKey));
  act(()=>{for(const fn of env.listeners)fn({jwk:{newValue:null}},'local');});
  await waitFor(()=>expect(result.current[0]).toBe(null));
  expect(result.current[2]).toBe(env.cryptoKey);
 });
});
