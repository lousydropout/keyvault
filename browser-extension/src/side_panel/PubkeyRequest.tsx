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
  setStep: (step: number) => void;
};

export const PubkeyRequest = ({ setStep }: PubkeyRequestProps) => {
  const [pubkey, setPubkey] = useBrowserStoreLocal<string>(PUBKEY, "");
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
      <h1>Connect a wallet</h1>
      <h2 className="hint">
        Enter the public wallet address for chain sync. Never enter a private key or seed phrase.
      </h2>
      <Input
        type="text"
        placeholder="0x..."
        id="pubkey" aria-label="Wallet address"
        onKeyDown={(event) => {
          if (event.key === "Enter") handleSetPubkey();
        }}
      />
      <Button onClick={handleSetPubkey}>
        Confirm
      </Button>
      {errorMessage && <p role="alert">{errorMessage}</p>}
    </div>
  );
};
