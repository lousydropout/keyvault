import { useRef, useState, type MouseEvent } from "react";
import { ExternalLink } from "lucide-react";
import { CopyButton } from "../components/CopyButton";

const tokenPage = "https://github.com/settings/personal-access-tokens/new";
const pages = {
  repository: { title: "Create on GitHub", url: "https://github.com/new" },
  setup: { title: "Create a token on GitHub", url: tokenPage + "?name=Keyvault+setup&administration=write&expires_in=1" },
  sync: { title: "Create a token on GitHub", url: tokenPage + "?name=Keyvault+sync&contents=write" },
  device: { title: "Enter code on GitHub", url: "https://github.com/login/device" },
};

type Page = keyof typeof pages;

function Instructions({ page }: { page: Page }) {
  if (page === "repository") return <p>
    On GitHub, choose <strong>+ → New repository</strong>. Choose your personal account, enter a name,
    select <strong>Private</strong> and click <strong>Create repository</strong>. Return here to create the repository token.
  </p>;
  if (page === "device") return <p>Sign in to GitHub, enter the device code shown above and approve access. Return here to continue.</p>;
  return <ol className="list-decimal pl-4 space-y-2">
    <li>To find the page on GitHub, choose your profile picture → <strong>Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</strong>.</li>
    <li>Choose your personal account as the resource owner. {page === "setup"
      ? <>Name it <strong>Keyvault setup</strong>, set a one-day expiration and grant <strong>Administration → Read and write</strong> for repo creation only.</>
      : <>Name it <strong>Keyvault sync</strong>. Choose <strong>Only select repositories</strong>, pick your vault repo and grant <strong>Contents → Read and write</strong>.</>}</li>
    <li>Click <strong>Generate token</strong>. Copy the generated token, return to Keyvault and paste it in the token field.</li>
  </ol>;
}

export function GitHubLink({ page }: { page: Page }) {
  const { title, url } = pages[page];
  const guide = useRef<HTMLDetailsElement>(null);
  const [failed, setFailed] = useState(false);

  async function open(event: MouseEvent<HTMLAnchorElement>) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    // The browser can acknowledge a tab that the user never sees. Keep a
    // manually selectable address available even if the tab API succeeds.
    if (guide.current) guide.current.open = true;
    if (!globalThis.chrome?.tabs?.create) return;
    event.preventDefault();
    setFailed(false);
    try { await chrome.tabs.create({ url, active: true }); }
    catch { setFailed(true); }
  }

  return <div className="space-y-1">
    <div className="row">
      <a className="text-action inline-flex items-center gap-1" href={url} target="_blank"
        rel="noopener noreferrer" onClick={open}>{title}<ExternalLink size={14}/></a>
      <CopyButton value={url} label={"Copy " + (page === "repository" ? "repository" : page === "device" ? "device" : "token") + " link"} text="Copy link" />
    </div>
    <details ref={guide} className="hint space-y-2">
      <summary className="text-action">Tab didn’t open? Continue manually</summary>
      <div className="rounded-lg bg-background p-3 space-y-2">
        {failed && <p role="status" className="text-amber-200">Keyvault couldn’t open a new tab.</p>}
        <p>Choose <strong>Copy link</strong> or select and copy the address below. Open a new tab (Ctrl+T or ⌘T), paste and press Enter.</p>
        <code className="block text-xs text-violet-200 select-all break-all">{url}</code>
        <Instructions page={page} />
      </div>
    </details>
  </div>;
}
