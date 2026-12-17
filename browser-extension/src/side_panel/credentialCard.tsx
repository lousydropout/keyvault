import { AuthenticatorCode } from "./otp";
import { credentialOrigin } from "@/utils/credentialOrigin";
import { View } from "@/components/header";
import { CopyIcon } from "@/components/icons/copy";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import {
  CRED_TO_BE_EDITED,
  VIEW,
} from "@/constants/hookVariables";
import { withCurrentLogins } from "@/utils/loginStore";
import { useBrowserStore } from "@/hooks/useBrowserStore";
import {
  basePasswordCred,
  deletePasswordCred,
  type PasswordAdditionCred,
} from "@/utils/credentials";
import { useState } from "react";

const defaultPassword = "********";

const CardRow = ({
  value,
  isSecret = false,
}: {
  value: string;
  isSecret?: boolean;
}) => {
  const [showTooltip, setShowTooltip] = useState<boolean>(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(value);
    setShowTooltip(true);
    setTimeout(() => setShowTooltip(false), 1000);
  };
  return (
    <div className="relative flex justify-end gap-2 items-center text-purple-200 text-opacity-100 text-lg">
      <span>{isSecret ? defaultPassword : value}</span>
      <button
        type="button"
        onClick={handleCopy}
        className="hover:text-purple-400 active:text-purple-500 focus:outline-none"
      >
        <CopyIcon className="w-6 h-6" />
      </button>
      {showTooltip && (
        <div className="absolute -top-8 -right-12 bg-purple-500 text-white p-2 rounded-md text-sm">
          Copied!
        </div>
      )}
    </div>
  );
};

const Left = ({ className }: { className: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
    strokeWidth="1.5"
    stroke="currentColor"
    className={className}
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M15.75 19.5 8.25 12l7.5-7.5"
    />
  </svg>
);

const CredentialCard = ({
  cred,
  tab,
}: {
  cred: PasswordAdditionCred;
  tab: chrome.tabs.Tab | undefined;
}) => {
  const [_view, setView] = useBrowserStore<View>(VIEW, "Current Page");
  const [_credToBeEdited, setCredToBeEdited] =
    useBrowserStore<PasswordAdditionCred>(CRED_TO_BE_EDITED, basePasswordCred);
  const [saveError, setSaveError] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const origin = credentialOrigin(cred.url);
  const canFill = !!cred.password && !!origin && origin === credentialOrigin(tab?.url) && tab?.id !== undefined;
  return (
    <div className="flex w-full sm:w-96 mx-auto gap-2 items-center justify-end">
      <Card className="flex flex-1 min-w-0 p-0 py-4 bg-transparent border-opacity-10 text-purple-200">
        <CardHeader className="my-0 py-0 w-full flex">
          <div className="flex gap-2 justify-between items-center">
            {cred.password && <button
              type="button"
              disabled={!canFill}
              aria-label="Fill credentials"
              title={canFill ? "Fill this page" : "Open the matching HTTPS site or edit the saved URL to include https://"}
              className="self-end disabled:opacity-30"
              onClick={() => {
                if (!canFill || tab?.id === undefined) return;
                void chrome.tabs.sendMessage(tab.id, {
                  type: "FROM_EXTENSION", action: "fillCredentials",
                  expectedOrigin: origin, username: cred.username, password: cred.password,
                }, { frameId: 0 }).catch(() => undefined);
              }}
            >
              <Left className="w-12 text-purple-400" />
            </button>}
            <div className="flex flex-col gap-2 items-end ml-auto break-all">
              <CardRow value={cred.username} />
              {cred.password && <CardRow value={cred.password} isSecret />}
            </div>
          </div>
          {cred.passkeys?.map(key => <p className="text-sm break-all" key={key.id}>
            Passkey · {key.rpId} · <bdi>{key.username}</bdi>
          </p>)}
          {cred.otp && <div className="text-sm pt-2 mt-2 border-t border-purple-200/20">
            <AuthenticatorCode cred={cred} />
          </div>}
        </CardHeader>
      </Card>
      <div className="h-full flex flex-col gap-2 justify-start">
        <Button
          variant="link"
          className="text-slate-400 text-md p-0 text-left"
          onClick={async () => {
            try {
              await setCredToBeEdited(cred);
              await setView("Edit Credential");
            } catch { /* The storage hook records persistence failures. */ }
          }}
        >
          EDIT
        </Button>
        <Button
          variant="link"
          className="text-red-500 text-md px-2 text-left"
          disabled={deleting}
          onClick={async () => {
            if ((cred.otp || cred.passkeys?.length) &&
                !window.confirm("Delete this login and its authenticators from Keyvault? Make sure you have another way to sign in.")) return;
            setDeleting(true);
            const deletedCred = deletePasswordCred(cred);
            
            // A pending edit does not prove that no revision was published.
            // Always retain a tombstone, including for never-published entries.
            try {
              await withCurrentLogins((_, append) => append(deletedCred, cred));
            } catch { setSaveError(true); setDeleting(false); }
          }}
        >
          DELETE
        </Button>
        {saveError && <p role="alert">Could not delete. Check for newer changes before retrying.</p>}
      </div>
    </div>
  );
};

export { CredentialCard };
