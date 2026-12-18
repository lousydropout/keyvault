import { useRef, useState, type MouseEvent } from "react";
import { ExternalLink } from "lucide-react";
import { CopyButton } from "../components/CopyButton";
import { buttonVariants } from "../components/ui/buttonVariants";

// Keep a reminder on GitHub even if switching tabs hides the panel. GitHub
// can't preselect one repo via URL, so never prefill write permissions here.
const tokenFields = new URLSearchParams({
  name: "Keyvault sync",
  description: "Keyvault sync for one private repo. Under Add permissions choose Contents, then set Access to Read and write.",
});

const pages = {
  repository: { title: "Create on GitHub", url: "https://github.com/new?owner=@me&visibility=private" },
  sync: { title: "Create a token on GitHub", url: "https://github.com/settings/personal-access-tokens/new?" + tokenFields },
  device: { title: "Enter code on GitHub", url: "https://github.com/login/device" },
};

type Page = keyof typeof pages;

function Instructions({ page }: { page: Page }) {
  if (page === "repository") return <p>
    Or choose <strong>+ → New repository</strong> on GitHub. Check the owner, name and <strong>Private</strong> visibility before creating it.
  </p>;
  if (page === "device") return <p>Sign in to GitHub, enter the device code shown above and approve access. Return here to continue.</p>;
  return <p>Or choose your GitHub profile picture → <strong>Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</strong>.
    Name it <strong>Keyvault sync</strong> and follow the permission steps below.</p>;
}

export function GitHubTokenGuide({ name }: { name?: string }) {
  return <div className="hint space-y-3 [&_strong]:text-foreground">
    <GitHubLink page="sync" />
    <ol aria-label="GitHub token setup" className="list-decimal pl-4 space-y-1.5">
      <li>Use your personal account as <strong>Resource owner</strong> and set an expiration.</li>
      <li>Choose <strong>Only select repositories</strong>. Pick just <strong className="inline-block max-w-full align-top">{name || "your private vault repo"}</strong>.</li>
      <li>In <strong>Repositories</strong>, click <strong>Add permissions</strong>.
        Search for <strong>Contents</strong> and check it.</li>
      <li>Close the menu. On the <strong>Contents</strong> row, set <strong>Access</strong> to <strong>Read and write</strong>.</li>
    </ol>
    <div role="group" aria-label="Expected GitHub permissions" className="bg-background border rounded-lg px-3 py-2 space-y-1.5">
      <div className="flex items-center gap-4 border-b pb-1.5 font-medium">
        <span>Repositories <strong>2</strong></span><span>Account <strong>0</strong></span>
      </div>
      <dl className="space-y-1">
        <div className="row"><dt>Contents</dt><dd className="text-violet-200 font-medium">Read and write</dd></div>
        <div className="row"><dt>Metadata</dt><dd>Read-only</dd></div>
      </dl>
      <p className="text-xs">Two permissions for one repo. GitHub adds Metadata automatically.</p>
    </div>
    <p>Leave All repositories and Administration off. Click <strong>Generate token</strong> and paste it below.</p>
  </div>;
}

export function GitHubLink({ page, name }: { page: Page; name?: string }) {
  const { title } = pages[page];
  const url = pages[page].url + (page === "repository" && name ? "&name=" + encodeURIComponent(name) : "");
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
      <a className={page === "repository" && name ? buttonVariants({ className: "flex-1 px-2" }) : "text-action inline-flex items-center gap-1"} href={url} target="_blank"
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
