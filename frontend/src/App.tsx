import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ChainBanner } from "@/components/ChainBanner";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Toaster } from "@/components/ui/toaster";
import { useExpectedChain } from "@/hooks/useExpectedChain";
import { useBatchSubmission } from "@/hooks/useBatchSubmission";

export default function App() {
  const { chainId: expectedChainId, chainName: expectedChainName, isFromUrl } =
    useExpectedChain();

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
    error,

    // Derived
    progress,
    blockReason,

    // Actions
    retry,
    recover,
  } = useBatchSubmission();

  const [recoveryError, setRecoveryError] = useState("");

  return (
    <ErrorBoundary>
      <div className="flex flex-1 flex-col items-center mt-16 gap-8">
        <h1 className="text-slate-200 text-center text-4xl">
          Sync with the Keyvault extension
        </h1>

        {/* Chain banner - shows expected chain and blocks if wrong chain */}
        {isFromUrl && (
          <ChainBanner
            expectedChainId={expectedChainId}
            expectedChainName={expectedChainName}
          />
        )}

        {/* Blocked: Wrong chain */}
        {isBlocked && blockReason === "chainMismatch" && (
          <p className="text-slate-400 text-lg text-center">
            Switch to {expectedChainName} to continue syncing.
          </p>
        )}

        {/* Blocked: Address mismatch */}
        {isBlocked && blockReason === "addressMismatch" && (
          <p className="text-red-300">
            Error: The data you sent is for a different account: {expectedAddress}
          </p>
        )}

        {/* Waiting for data */}
        {isWaiting && (
          <section className="max-w-lg space-y-5 rounded-2xl border border-slate-600 bg-slate-900/40 p-6 text-slate-200">
            <h2 className="text-xl font-semibold">Waiting for encrypted updates</h2>
            <ol className="list-decimal space-y-3 pl-5 leading-relaxed">
              <li>Connect the wallet you use with Keyvault.</li>
              <li>Keep this tab active. Open the extension, choose <strong>Sync</strong> and send your updates to {isFromUrl ? expectedChainName : "your network"}.</li>
              <li>Review the network and transaction fee in your wallet before approving.</li>
            </ol>
            <p className="text-sm text-slate-300">Never enter a password or upload your vault backup on this page.</p>
            <a className="inline-block text-violet-300 underline underline-offset-4 hover:text-violet-200"
              href="https://chromewebstore.google.com/detail/keyvault-password-manager/mgdcnfdccekpbegddnhalbibogjohfoo"
              target="_blank" rel="noopener noreferrer">Install Keyvault for Chrome or Brave</a>
          </section>
        )}

        {/* Syncing progress */}
        {(isSubmitting || remaining > 0) && !isBlocked && !isError && (
          <div className="flex flex-col items-center gap-4">
            {/* Progress bar */}
            <div className="w-64 bg-slate-700 rounded-full h-4 overflow-hidden">
              <div
                className="bg-purple-500 h-full transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="text-slate-300 text-lg">
              Syncing: {submitted}/{total} entries
            </p>
            <p className="text-slate-400 text-sm">
              {isSubmitting
                ? `Confirming batch of ${currentBatchSize} entries...`
                : `Preparing next batch...`}
            </p>
          </div>
        )}

        {/* Error with retry */}
        {isError && (
          <div className="flex flex-col items-center gap-4">
            <p className="text-red-400">{error}</p>
            {error?.startsWith("Broadcast status unknown") ? (
              <form className="flex flex-col gap-3" onSubmit={async event => {
                event.preventDefault();
                setRecoveryError("");
                try { await recover(String(new FormData(event.currentTarget).get("hash"))); }
                catch (cause) { setRecoveryError(cause instanceof Error ? cause.message : "Could not check transaction."); }
              }}>
                <label>Transaction hash from your wallet
                  <input className="block w-full rounded bg-slate-800 p-2" required name="hash" placeholder="0x…" />
                </label>
                {recoveryError && <p role="alert">{recoveryError}</p>}
                <Button type="submit">Verify transaction</Button>
              </form>
            ) : <Button variant="outline" onClick={retry}>Retry or check confirmation</Button>}
          </div>
        )}

        {/* All entries completed */}
        {isCompleted && (
          <div className="text-center">
            <p className="text-green-400 text-lg">
              All {total} {total === 1 ? "entry" : "entries"} synced successfully!
            </p>
            <p className="text-slate-400 mt-2">You can close this tab.</p>
          </div>
        )}

        <Toaster />
      </div>
    </ErrorBoundary>
  );
}
