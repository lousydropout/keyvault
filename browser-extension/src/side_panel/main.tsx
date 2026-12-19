import { RestoreConnections } from "./SyncConnections";
import { useWorkflow } from "../hooks/useWorkflow";
import { providerMachine } from "../machines/wallet.machine";
import { PageMessages } from "./pageMessages";
import { CloudSetup } from "../storage/CloudSetup";
import { readPending } from "@/utils/loginIndex";
import { Contacts } from "./contacts";
import { GitHubSetup } from "../github/Setup";
import { GitHubDashboard } from "../github/Dashboard";
import { GITHUB_DASHBOARD } from "../constants/steps";
import { mountAutomaticSync } from "../components/AutomaticSync.solid";
import { cacheField, type Connection } from "../sync/browserSync";
import type { View } from "@/components/header";
import { mountHeader } from "@/components/header.solid";
import {
  CREDS_BY_URL,
  ENCRYPTEDS,
  KEYPAIRS,
  NUM_ENTRIES,
  PENDING_CREDS,
  PUBKEY,
  SECRET_SHARES,
  STEP,
  VIEW,
} from "@/constants/hookVariables";
import { DASHBOARD, SETUP_ENCRYPTION_KEY, WELCOME } from "@/constants/steps";
import { useBrowserStore, useBrowserStoreLocal, useStoreWriter, useStoreSelection } from "@/hooks/useBrowserStore";
import { useCryptoKeyManager } from "@/hooks/useCryptoKey";
import { useEnabledChains } from "@/hooks/useEnabledChains";
import { useSourceChain } from "@/hooks/useSourceChain";
import { SolidScreen } from "@/components/SolidScreen";
import { AddCred, EditCred } from "@/side_panel/loginForm";
import { AutomaticPasskeys } from "./passkeys";
import { Credentials } from "@/side_panel/credentials";
import { EncryptDecrypt } from "@/side_panel/encryptDecrypt";
import { mountWalletSetup } from "./walletSetup.solid";
import { GenerateKeypair } from "@/side_panel/generateKeypair";
import { Settings } from "@/side_panel/settings";
import { Sync } from "@/side_panel/sync";
import {
  Cred,
  CredsByUrl,
  decryptAndCategorizeEntries,
  decryptEntries,
  DecryptionError,
  getCredsByUrl,
  isPasswordCred,
  reconcileChainRead,
  KeypairCred,
  SecretShareCred,
} from "@/utils/credentials";
import { Encrypted } from "@/utils/encryption";
import { getEntries } from "@/utils/getEntries";
import { logger } from "@/utils/logger";
import { useEffect, useState } from "react";
import { Hex } from "viem";
import { hardhat } from "viem/chains";

export const Root = () => {
  const [step, , loaded, error] = useBrowserStoreLocal<number>(STEP, WELCOME);
  const [provider, choose] = useWorkflow(providerMachine);
  if (error) return <p role="alert">Could not read local vault settings.</p>;
  if (!loaded) return null;
  if (step === GITHUB_DASHBOARD) return <GitHubDashboard />;
  if (provider.matches("cloud")) return <CloudSetup moving={step === DASHBOARD} cancel={() => choose({ type: "BACK" })} />;
  if (provider.matches("github")) return <GitHubSetup moving={step === DASHBOARD} cancel={() => choose({ type: "BACK" })} />;
  if (provider.matches("connections")) return <RestoreConnections close={() => choose({ type: "BACK" })} />;
  const onCloud = () => choose({ type: "CLOUD" });
  const onGitHub = () => choose({ type: "GITHUB" });
  if (step === DASHBOARD) return <WalletRoot onCloud={onCloud} onGitHub={onGitHub} />;
  if (step !== WELCOME && step !== SETUP_ENCRYPTION_KEY) return <p role="alert">Unknown vault setup step.</p>;
  return <SolidScreen key={step} mount={mountWalletSetup}
    props={{ step, onCloud, onGitHub, onRestore: () => choose({ type: "CONNECTIONS" }) }} />;
};

// A new object signals automatic sync even on a same-count change.
const pendingSignal = (rows: Cred[]) => ({ count: rows.length });
const rebuild = async (key: CryptoKey, entries: Encrypted[]) =>
  decryptAndCategorizeEntries(key, entries, await readPending());

const WalletRoot = ({ onGitHub, onCloud }: { onCloud: () => void; onGitHub: () => void }) => {
  const [view, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const [pubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [, , cryptoKey, , , keys] = useCryptoKeyManager();
  const [numOnChain] = useBrowserStoreLocal<number>(NUM_ENTRIES, -1);
  const [encrypteds, setEncrypteds, encryptedsLoaded] = useBrowserStoreLocal<Encrypted[]>(
    ENCRYPTEDS,
    []
  );
  const setCredsByUrl = useStoreWriter<CredsByUrl>(CREDS_BY_URL, {});
  const [pending, setPendingCreds, pendingCredsLoaded] =
    useStoreSelection(PENDING_CREDS, [] as Cred[], pendingSignal);
  const setKeypairs = useStoreWriter<KeypairCred[]>(KEYPAIRS, []);
  const setSecretShares = useStoreWriter<SecretShareCred[]>(SECRET_SHARES, []);
  const [decryptionErrors, setDecryptionErrors] = useState<DecryptionError[]>(
    []
  );
  const [devMode] = useBrowserStoreLocal<boolean>("devMode", false);
  const { enabledChainIds, removeChain, hasLoaded: chainsLoaded } = useEnabledChains();
  const [connection, , cacheLoaded, cacheFailure] = useBrowserStoreLocal<Connection | null>(cacheField, null);
  const saveConnection = useStoreWriter<Connection | null>(cacheField, null);
  const [blocked, setBlocked] = useState(true);
  const { sourceChainId, discoverSourceChain } = useSourceChain({ step: DASHBOARD });

  // Sync: remove localhost from enabledChainIds when devMode is off
  useEffect(() => {
    if (!chainsLoaded) return;
    if (!devMode && enabledChainIds.includes(hardhat.id)) {
      removeChain(hardhat.id);
    }
  }, [chainsLoaded, devMode, enabledChainIds, removeChain]);

  // Cache-only changes also need to update the non-password views.
  useEffect(() => {
    if (!connection || !cryptoKey || !pendingCredsLoaded || !encryptedsLoaded) return;
    let active = true;
    void rebuild(cryptoKey, encrypteds).then(result => {
      if (!active || result.errors.length) return;
      void setKeypairs(result.keypairs);
      void setSecretShares(result.secretShares);
    });
    return () => { active = false; };
  }, [connection, cryptoKey, pendingCredsLoaded, encryptedsLoaded, encrypteds, pending, setKeypairs, setSecretShares]);

  // Retry failed decryptions
  const retryFailed = async () => {
    if (!cryptoKey || decryptionErrors.length === 0) return;

    // Extract failed entries
    const failedEntries = decryptionErrors
      .map((err) => err.encrypted)
      .filter((enc): enc is Encrypted => enc !== undefined);

    if (failedEntries.length === 0) {
      setDecryptionErrors([]);
      return;
    }

    // Retry decryption for failed entries
    const result = await decryptEntries(cryptoKey, failedEntries);

    if (result.errors.length === 0) {
      // All retries succeeded, clear errors
      setDecryptionErrors([]);
      // Re-run full decryption to update all credentials
      // First, decrypt only on-chain entries to get synced credentials
      decryptEntries(cryptoKey as CryptoKey, encrypteds)
        .then((onChainResult) => {
          // Extract only on-chain password credentials for credsByUrl
          const onChainPasswords = onChainResult.credentials.filter(
            isPasswordCred
          );
          const syncedCredsByUrl = getCredsByUrl(onChainPasswords);
          setCredsByUrl(syncedCredsByUrl);

          // Include pending records when rebuilding the other categories.
          return rebuild(cryptoKey as CryptoKey, encrypteds);
        })
        .then((decrypted) => {
          if (!connection) {
            setKeypairs(decrypted.keypairs);
            setSecretShares(decrypted.secretShares);
          }

          setDecryptionErrors(decrypted.errors);
        });
    } else {
      // Some retries still failed, update error state
      setDecryptionErrors(result.errors);
    }
  };

  // query and convert on-chain entries to creds automatically
  useEffect(() => {
    if (!cryptoKey) return;
    // Wait for pendingCreds to load from storage before running
    // to avoid overwriting stored values with empty array
    if (!cacheLoaded || !pendingCredsLoaded || !encryptedsLoaded || !pubkey) return;
    // Wait for source chain discovery to complete
    if (!sourceChainId) return;

    logger.debug(
      "[Main] numOnChain, encrypteds.length: ",
      numOnChain,
      encrypteds.length
    );
    if (numOnChain > encrypteds.length) {
      // query entries on chain (from source chain with most entries)
      const limit = numOnChain - encrypteds.length;
      const updatedEncrypteds = structuredClone(encrypteds);

      getEntries(pubkey as Hex, encrypteds.length, limit, sourceChainId)
        .then(async (newEntries) => {
          logger.debug("[Main] Received entry count", newEntries.length);
          updatedEncrypteds.push(...newEntries);
          await setEncrypteds(updatedEncrypteds);

          // Decrypt only on-chain entries to get synced credentials
          return reconcileChainRead(cryptoKey, encrypteds, newEntries);
        })
        .then(async (onChainResult) => {
          // Extract only on-chain password credentials for credsByUrl
          const onChainPasswords = onChainResult.credentials.filter(
            isPasswordCred
          );
          const syncedCredsByUrl = getCredsByUrl(onChainPasswords);
          await setCredsByUrl(syncedCredsByUrl);
          if (!connection) await setPendingCreds(onChainResult.reconcilePending);

          // Include pending records when rebuilding the other categories.
          return rebuild(cryptoKey as CryptoKey, updatedEncrypteds);
        })
        .then((decrypted) => {
          if (!connection) {
            setKeypairs(decrypted.keypairs);
            setSecretShares(decrypted.secretShares);
          }

          setDecryptionErrors(decrypted.errors);
        })
        .catch(() => {
          logger.error("[Main] Could not process vault data");
          // Don't set errors here as decryptAndCategorizeEntries handles its own errors
        });
    } else if (encrypteds.length > 0) {
      // Decrypt existing entries to get synced credentials
      // Reopening cached history cannot acknowledge pending work.
      decryptEntries(cryptoKey as CryptoKey, encrypteds)
        .then((onChainResult) => {
          // Extract only on-chain password credentials for credsByUrl
          const onChainPasswords = onChainResult.credentials.filter(
            isPasswordCred
          );
          const syncedCredsByUrl = getCredsByUrl(onChainPasswords);
          setCredsByUrl(syncedCredsByUrl);
          
          // Keep decryption failures visible without acknowledging invalid records.
          setDecryptionErrors(onChainResult.errors);
        })
        .catch(() => {
          logger.error("[Main] Could not process vault data");
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheLoaded, connection, numOnChain, encrypteds.length, cryptoKey, pendingCredsLoaded, encryptedsLoaded, pubkey, sourceChainId]);

  return (
    <>
      <SolidScreen mount={mountHeader} props={{ view, setView }} />
      <AutomaticPasskeys />
      {cacheFailure && <p role="alert">Unable to open automatic sync settings.</p>}
      {view === "Sync" && <div className="px-4 pt-5 pb-4 space-y-1">
        <h1>Sync</h1>
        <p className="hint">Your edits save locally first.</p>
      </div>}
      {cacheLoaded && keys && pubkey && pendingCredsLoaded && encryptedsLoaded &&
        <SolidScreen key={pubkey + keys.scope.vault} mount={mountAutomaticSync} props={{ keys, wallet: pubkey, chainId: sourceChainId,
          history: encrypteds, pending, connection, visible: view === "Sync", save: saveConnection,
          refresh: discoverSourceChain, report: setBlocked }} />}
      {view === "Sync" && cacheLoaded && (!connection || !blocked) && <Sync cryptoKey={cryptoKey} />}
      {decryptionErrors.length > 0 && (
        <div className="bg-red-900/20 border border-red-500 p-2 rounded-md text-sm text-red-400 mx-4 mt-2">
          {decryptionErrors.length} credential(s) failed to decrypt.
          <button
            onClick={retryFailed}
            className="ml-2 underline hover:text-red-300"
          >
            Retry
          </button>
        </div>
      )}
      {view === "All Credentials" && <Credentials />}
      {view === "Current Page" && <Credentials />}
      {view === "Settings" && <Settings onGitHub={onGitHub} onCloud={onCloud} canMove={cacheLoaded && !cacheFailure && !connection} />}
      {view === "New Credential" && <AddCred />}
      {view === "Edit Credential" && <EditCred />}
      {view === "Page messages" && <PageMessages />}
      {view === "Contacts" && <Contacts />}
      {view === "Generate Keypair" && <GenerateKeypair />}
      {view === "Encrypt message" && <EncryptDecrypt />}
    </>
  );
};
