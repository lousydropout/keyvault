import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
const env = vi.hoisted(() => ({ address:'0x1111111111111111111111111111111111111111', chainId:592, queue:[] as any[], total:0, write:vi.fn(), client:null as any, pub:null as any }));
vi.mock('wagmi',()=>({
 useAccount:()=>({address:env.address}), useChainId:()=>env.chainId,
 useWalletClient:()=>({data:env.client}), usePublicClient:()=>env.pub,
}));
vi.mock('./config',()=>({abi:[],getContractAddress:(id:number)=>id===592?'0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa':'0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'}));
vi.mock('./hooks/useMessage',()=>({useMessage:()=>({queue:env.queue,total:env.total,advance:()=>{}})}));
vi.mock('./hooks/use-toast',()=>({useToast:()=>({toast:()=>{}})}));
import {useBatchSubmission} from './hooks/useBatchSubmission';

beforeEach(()=>{
 env.chainId=592; env.queue=[]; env.total=0; env.write=vi.fn().mockResolvedValue('0xsynthetic');
 env.client={account:{address:env.address},chain:{id:592},writeContract:env.write};
 env.pub={waitForTransactionReceipt:vi.fn().mockResolvedValue({status:'success'})};
});
const entry=(chainId:number,ciphertext:string)=>({address:env.address,chainId,encrypted:{iv:'synthetic',ciphertext},numEntries:0});
describe('Review reproductions (assert current defective behavior)',()=>{
 it('keeps the previous network contract address after switching to the requested chain',async()=>{
  env.queue=[entry(8453,'first')];env.total=1;
  const {result,rerender}=renderHook(()=>useBatchSubmission());
  await waitFor(()=>expect(result.current.isBlocked).toBe(true));
  env.chainId=8453; env.client={...env.client,chain:{id:8453}};
  rerender();
  await waitFor(()=>expect(env.write).toHaveBeenCalledTimes(1));
  expect(env.write.mock.calls[0][0].chain.id).toBe(8453);
  expect(env.write.mock.calls[0][0].address).toBe('0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
 });
 it('ignores a second distinct batch with the same entry count',async()=>{
  env.queue=[entry(592,'first')];env.total=1;
  const {result,rerender}=renderHook(()=>useBatchSubmission());
  await waitFor(()=>expect(result.current.isCompleted).toBe(true));
  env.queue=[entry(592,'second')];rerender();
  await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20));});
  expect(env.write).toHaveBeenCalledTimes(1);
 });
 it('accepts a foreign-origin message as extension data',async()=>{
  const {useMessage}=await vi.importActual<any>('./hooks/useMessage');
  const {result}=renderHook(()=>useMessage());
  act(()=>window.dispatchEvent(new MessageEvent('message',{
   origin:'https://attacker.example',source:null,
   data:{type:'FROM_EXTENSION',data:{encrypteds:[{iv:'synthetic',ciphertext:'injected'}],address:env.address,startIndex:0,chainId:592}},
  })));
  expect(result.current.total).toBe(1);
  expect(result.current.queue[0].encrypted.ciphertext).toBe('injected');
 });
});
