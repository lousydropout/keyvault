import assert from 'node:assert/strict';
import { generateKey, encrypt } from '../../../browser-extension/src/utils/encryption.ts';
import { createNewPasswordCred, decryptAndCategorizeEntries, prunePendingCreds, updatePasswordCred, encryptEntries } from '../../../browser-extension/src/utils/credentials.ts';
import { getHostname } from '../../../browser-extension/src/utils/getHostname.ts';
import { calculateDeltaEntries } from '../../../browser-extension/src/machines/multiChainSync.machine.ts';

const key = await generateKey();
const pending = createNewPasswordCred({url:'example.com',username:'synthetic',password:'synthetic-only',description:''});
const emptyResult = await decryptAndCategorizeEntries(key, [], [pending]);
assert.equal(emptyResult.pendings.length, 0);
console.log('CONFIRMED: pending-only reconciliation removes the never-uploaded credential.');
const other = {...pending, id: pending.id + 1};
const result = await decryptAndCategorizeEntries(key, [await encryptEntries(key,[other])], [pending]);
assert.equal(result.pendings.length, 0);
console.log('CONFIRMED: receiving an unrelated encrypted entry clears the unsaved pending credential.');
assert.equal(prunePendingCreds([pending],[updatePasswordCred(pending,{password:'changed'})]).length,0);
console.log('CONFIRMED: old on-chain revision also prunes a newer unsaved revision by ID.');
assert.equal(getHostname('https://bank.co.uk'),getHostname('https://attacker.co.uk'));
assert.equal(getHostname('https://alice.github.io'),getHostname('https://attacker.github.io'));
console.log('CONFIRMED: bank.co.uk and attacker.co.uk match; alice.github.io and attacker.github.io match.');
assert.equal(calculateDeltaEntries([{iv:'A',ciphertext:'A'}],1).length,0);
console.log('CONFIRMED: equal-length divergent histories produce an empty delta.');
const large = createNewPasswordCred({url:'example.com',username:'synthetic',password:'synthetic-only',description:'x'.repeat(250000)});
try { await encryptEntries(key,[large]); console.log('Large bundle encryption succeeded.'); }
catch(e) { console.log('CONFIRMED: 250 KB bundle encryption fails:',e instanceof Error?e.message:String(e)); }
const duplicateIV='AAAAAAAAAAAAAAAA';
const oldRandom=crypto.getRandomValues.bind(crypto);
Object.defineProperty(crypto,'getRandomValues',{configurable:true,value:(array: Uint8Array)=>{array.fill(0);return array;}});
const enc=await encrypt(key,{synthetic:true},{ivs:new Set([duplicateIV])});
assert.equal(enc.iv,duplicateIV);
Object.defineProperty(crypto,'getRandomValues',{configurable:true,value:oldRandom});
console.log('CONFIRMED: supplied IV exclusion Set does not prevent a duplicate IV (forced RNG stub).');
