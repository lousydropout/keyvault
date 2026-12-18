import { useState } from "react";
import { LogOut, Wallet } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { formatAddress } from "@/lib/utils";
import { WalletConnector } from "@/WalletConnector";
import { useAccount, useConnect, useDisconnect } from "wagmi";

const allowedWallets = new Set(["io.metamask"]);

export const Connect = () => {
  const [open, setOpen] = useState(false);
  const { isConnected, address } = useAccount();
  const { connectors, connect, isPending, isError, reset } = useConnect();
  const { disconnect } = useDisconnect();
  const wallets = connectors.filter((connector) =>
    allowedWallets.has(connector.id),
  );

  if (isConnected && address) {
    return (
      <button
        className="outline-link"
        title={address}
        aria-label={`Disconnect wallet ${address}`}
        onClick={() => disconnect()}
      >
        <span className="dot" /> {formatAddress(address)}
        <LogOut size={16} /> <span className="disconnect">Disconnect</span>
      </button>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (value && !isPending) reset();
        setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <button id="connect-wallet-modal" className="outline-link">
          <Wallet size={17} /> Connect wallet
        </button>
      </DialogTrigger>
      <DialogContent className="w-[90%] max-w-sm rounded-xl bg-[#171926]">
        <ErrorBoundary>
          <DialogHeader>
            <DialogTitle>Connect wallet</DialogTitle>
            <DialogDescription>
              Use the same MetaMask account you selected in Keyvault.
            </DialogDescription>
          </DialogHeader>
          {!wallets.length && (
            <p>
              MetaMask wasn’t detected. Enable it in this browser or{" "}
              <a
                className="underline"
                href="https://metamask.io/download/"
                target="_blank"
                rel="noreferrer"
              >
                install MetaMask
              </a>
              , then reload this tab.
            </p>
          )}
          {isPending ? (
            <p role="status">Check your wallet for a connection request.</p>
          ) : (
            wallets.map((connector) => (
              <WalletConnector
                key={connector.uid}
                connector={connector}
                onClick={() =>
                  connect({ connector }, { onSuccess: () => setOpen(false) })
                }
              />
            ))
          )}
          {isError && (
            <p role="alert">Couldn’t connect. Unlock MetaMask and try again.</p>
          )}
        </ErrorBoundary>
      </DialogContent>
    </Dialog>
  );
};
