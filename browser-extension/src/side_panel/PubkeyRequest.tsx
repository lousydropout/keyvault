import { RestoreConnections } from "./SyncConnections";
import { Cloud, Github, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PUBKEY } from "@/constants/hookVariables";
import { SETUP_ENCRYPTION_KEY } from "@/constants/steps";
import { useBrowserStoreLocal } from "@/hooks/useBrowserStore";
import { useState } from "react";
import { isAddress } from "viem/utils";

const isValidPublicKey = (publicKey: string): boolean => {
  return isAddress(publicKey, { strict: false });
};

type PubkeyRequestProps = {
  onCloud: () => void;
  onGitHub: () => void;
  setStep: (step: number) => void;
};

export const PubkeyRequest = ({ setStep, onGitHub, onCloud }: PubkeyRequestProps) => {
  const [pubkey, setPubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
  const [restore, setRestore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string>("");

  const handleSetPubkey = () => {
    setErrorMessage("");
    const elem = document.getElementById(PUBKEY) as HTMLInputElement;
    const pubkey = elem.value;

    if (isValidPublicKey(pubkey)) {
      setPubkey(pubkey);
    } else {
      setErrorMessage("Enter a valid wallet address.");
    }
  };

  if (restore) return <RestoreConnections close={() => setRestore(false)} />;
  if (pubkey) {
    return (
      <div className="page">
        <h1>Connect a wallet</h1>
        <h2>Confirm your wallet address</h2>
        <h4 className="text-sm">{pubkey}</h4>
        <div className="flex flex-row gap-4 justify-around">
          <Button variant="outline" onClick={() => setPubkey("")}>
            Cancel
          </Button>
          <Button onClick={() => setStep(SETUP_ENCRYPTION_KEY)}>
            Continue
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Choose your storage</h1>
      <Button className="w-full" variant="outline" onClick={() => setRestore(true)}>Restore from connections file</Button>
      <section className="surface space-y-3">
        <h2 className="flex gap-2 items-center"><Github size={18} className="text-violet-300" />GitHub</h2>
        <p className="hint">Create or restore an encrypted vault in a private repository. No wallet required.</p>
        <Button className="w-full" onClick={onGitHub}>Use GitHub</Button>
      </section>
      <section className="surface space-y-3">
        <h2 className="flex gap-2 items-center"><Cloud size={18} className="text-violet-300" />Cloud storage</h2>
        <p className="hint">Use a private bucket or Google Drive app data. Bring your own access credentials.</p>
        <Button className="w-full" variant="secondary" onClick={onCloud}>Use S3 or Google Drive</Button>
      </section>
      <section className="surface space-y-3">
      <h2 className="flex gap-2 items-center"><Wallet size={18} className="text-violet-300" />Blockchain</h2>
      <p className="hint">
        Keyvault checks your public address with Astar and Base. Publishing makes encrypted records and transaction details public. Never enter a private key or seed phrase.
      </p>
      <Input
        type="text"
        placeholder="0x..."
        id="pubkey" aria-label="Wallet address"
        onKeyDown={(event) => {
          if (event.key === "Enter") handleSetPubkey();
        }}
      />
      <Button variant="secondary" className="w-full" onClick={handleSetPubkey}>
        Confirm
      </Button>
      {errorMessage && <p role="alert">{errorMessage}</p>}
      </section>
    </div>
  );
};
