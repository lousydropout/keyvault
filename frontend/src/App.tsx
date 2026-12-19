import {
  ArrowUpRight,
  Check,
  ShieldCheck,
  Wallet,
  PanelsTopLeft,
  FileCheck2,
} from "lucide-react";
import { useAccount } from "wagmi";
import { CHAIN_CONFIGS } from "@/chainConfig";
import { useEffect, useRef, useState } from "react";
import { PublicationError } from "@/machines/publication";
import { Button } from "@/components/ui/button";
import { ChainBanner } from "@/components/ChainBanner";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Toaster } from "@/components/ui/toaster";
import { useExpectedChain } from "@/hooks/useExpectedChain";
import { useBatchSubmission } from "@/hooks/useBatchSubmission";

export default function App() {
  const destination = useExpectedChain();
  const account = useAccount();
  const {
    // State flags
    isWaiting,
    isSubmitting,
    isBlocked,
    isError,
    isCompleted,

    // Context
    total,
    submitted,
    remaining,
    currentBatchSize,
    expectedAddress,
    expectedChainId,
    error,

    // Derived
    progress,
    blockReason,

    // Actions
    retry,
    recover,
  } = useBatchSubmission();

  const [recoveryError, setRecoveryError] = useState("");
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isError || document.activeElement !== document.body) return;
    // Bring the explanation and the next action into view together. Leave
    // the action itself one Tab away so a repeated Enter cannot retry.
    feedback.current?.focus({ preventScroll: true });
    feedback.current?.scrollIntoView({ block: "center" });
  }, [isError, error]);

  const target =
    expectedChainId ?? (destination.isFromUrl ? destination.chainId : null);
  const network = target == null ? undefined : CHAIN_CONFIGS[target]?.name;
  const wrongNetwork =
    account.isConnected && target != null && account.chainId !== target;
  const walletReady = account.isConnected && !wrongNetwork && !isBlocked;
  const step = isCompleted ? 4 : !walletReady ? 1 : isWaiting ? 2 : 3;
  const status = [
    account.isConnected ? "Check your wallet" : "Connect to start",
    "Ready for updates",
    "Sync in progress",
    "Sync complete",
  ][step - 1];
  const steps = [
    {
      icon: Wallet,
      title:
        walletReady || isCompleted
          ? "Wallet connected"
          : account.isConnected
            ? "Check your account and network"
            : "Connect your wallet",
      detail:
        walletReady || isCompleted
          ? network ||
            CHAIN_CONFIGS[account.chainId ?? 0]?.name ||
            "Account connected"
          : "Use the same MetaMask account you chose in Keyvault.",
    },
    {
      icon: PanelsTopLeft,
      title: isWaiting
        ? "Send updates from Keyvault"
        : "Encrypted updates received",
      detail: isWaiting ? (
        <>
          Keep this tab active. In the extension, open <strong>Sync</strong>.
          Under <strong>Manual uploads</strong>, choose <strong>Push</strong>
          {network ? ` for ${network}` : " for your network"}.
        </>
      ) : (
        `${total} ${total === 1 ? "entry" : "entries"} from the extension`
      ),
    },
    {
      icon: FileCheck2,
      title: isCompleted
        ? "Transaction confirmed"
        : isError
          ? "Check transaction"
          : "Approve in your wallet",
      detail: isCompleted
        ? "You can close this tab."
        : "Review the network and fee before approving each transaction.",
    },
  ];

  return (
    <ErrorBoundary>
      <section className="hero">
        <div>
          <p className="eyebrow">
            <span /> Wallet sync {network && <> · {network}</>}
          </p>
          <h1>
            Sync your
            <br />
            <em>encrypted vault.</em>
          </h1>
          <p className="intro">
            Publish encrypted updates from the Keyvault extension to{" "}
            {network || "Astar or Base"}. Your wallet asks you to approve the
            network fee.
          </p>
          <div className="actions">
            <a
              className="primary"
              href="https://www.blockchainkeyvault.com/preview#wallet"
              target="_blank"
              rel="noreferrer"
            >
              Wallet sync guide <ArrowUpRight size={18} />
            </a>
            <a
              className="textlink"
              href="https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo"
              target="_blank"
              rel="noreferrer"
            >
              Get the extension <ArrowUpRight size={16} />
            </a>
          </div>
          <p className="fine">
            Using a GitHub vault?{" "}
            <a
              href="https://www.blockchainkeyvault.com/preview#github"
              target="_blank"
              rel="noreferrer"
            >
              Sync directly in the extension
            </a>
            .
          </p>
        </div>
        <div className="stage">
          <section className="panel" aria-label="Sync progress">
            <div className="sync-status" role="status">
              <h2>{isError ? "Sync paused" : status}</h2>
              {isCompleted ? <Check /> : <span>Step {step} of 3</span>}
            </div>
            <ol>
              {steps.map(({ icon: Icon, title, detail }, index) => (
                <li
                  key={index}
                  aria-current={step === index + 1 ? "step" : undefined}
                  className={step > index + 1 ? "done" : ""}
                >
                  <span className="marker" aria-hidden="true">
                    {step > index + 1 ? (
                      <Check size={19} />
                    ) : (
                      <Icon size={19} />
                    )}
                  </span>
                  <div>
                    <h3>{title}</h3>
                    <p>{detail}</p>
                    {index === 0 && !isCompleted && (
                      <>
                        {wrongNetwork && target != null && network && (
                          <ChainBanner
                            expectedChainId={target}
                            expectedChainName={network}
                          />
                        )}
                        {isBlocked && blockReason === "addressMismatch" && (
                          <p role="alert">
                            Switch to the account for these updates in MetaMask.
                            Expected account {expectedAddress}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            {(isSubmitting || remaining > 0) && !isBlocked && !isError && (
              <div className="feedback" role="status">
                <progress
                  value={progress}
                  max={100}
                  aria-label="Sync progress"
                />
                <p>
                  {submitted} of {total} synced ·{" "}
                  {isSubmitting
                    ? `Confirming batch of ${currentBatchSize}`
                    : "Preparing next batch"}
                </p>
              </div>
            )}
            {/* Error with retry */}
            {isError && (
              <div ref={feedback} tabIndex={-1} className="feedback flex flex-col gap-4" role="alert">
                <p>{error}</p>
                {error?.startsWith("Broadcast status unknown") ? (
                  <form
                    className="flex flex-col gap-3"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      setRecoveryError("");
                      try {
                        await recover(
                          String(new FormData(event.currentTarget).get("hash")),
                        );
                      } catch (cause) {
                        setRecoveryError(
                          cause instanceof PublicationError
                            ? cause.message
                            : "Could not check transaction.",
                        );
                      }
                    }}
                  >
                    <label>
                      Transaction hash from your wallet
                      <input
                        className="block w-full rounded bg-slate-800 p-2"
                        required
                        name="hash"
                        placeholder="0x…"
                      />
                    </label>
                    {recoveryError && <p role="alert">{recoveryError}</p>}
                    <Button type="submit">Verify transaction</Button>
                  </form>
                ) : (
                  <Button variant="outline" className="h-auto min-h-10 whitespace-normal text-foreground" onClick={retry}>
                    Retry or check confirmation
                  </Button>
                )}
              </div>
            )}

            {isCompleted && (
              <p role="status" className="feedback">
                {total} {total === 1 ? "entry" : "entries"} synced successfully.
              </p>
            )}
            <p className="sync-note">
              <ShieldCheck size={18} /> Never enter a password or upload your
              backup here.
            </p>
          </section>
        </div>
      </section>
      <Toaster />
    </ErrorBoundary>
  );
}
