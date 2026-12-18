import { useRef, useState, type MouseEvent } from "react";
import { ExternalLink } from "lucide-react";
import { CopyButton } from "../components/CopyButton";
import { buttonVariants } from "../components/ui/button";

const pages = {
  repository: { title: "Create on GitHub", url: "https://github.com/new?owner=@me&visibility=private" },
  // GitHub can't preselect a single repository via this form's URL. Requesting
  // write permissions here can cause GitHub to default to All repositories.
  sync: { title: "Create a token on GitHub", url: "https://github.com/settings/personal-access-tokens/new?name=Keyvault+sync" },
  device: { title: "Enter code on GitHub", url: "https://github.com/login/device" },
};

type Page = keyof typeof pages;

function Instructions({ page }: { page: Page }) {
  if (page === "repository") return <p>
    Or choose <strong>+ → New repository</strong> on GitHub. Check the owner, name and <strong>Private</strong> visibility before creating it.
  </p>;
  if (page === "device") return <p>Sign in to GitHub, enter the device code shown above and approve access. Return here to continue.</p>;
  return <p>Or choose your GitHub profile picture → <strong>Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</strong>.
    Name it <strong>Keyvault sync</strong> and follow the permission steps above.</p>;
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
