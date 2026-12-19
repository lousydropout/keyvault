/** @jsxImportSource @solidjs/web */
import { createSignal, untrack } from "solid-js";
import { CopyButton, Icon } from "@/components/controls.solid";
import { mountSolid } from "@/components/mountSolid";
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

export function GitHubTokenGuide(props: { name?: string }) {
  return <div class="hint space-y-3 [&_strong]:text-foreground">
    <GitHubLink page="sync" />
    <ol aria-label="GitHub token setup" class="list-decimal pl-4 space-y-1.5">
      <li>Use your personal account as <strong>Resource owner</strong> and set an expiration.</li>
      <li>Choose <strong>Only select repositories</strong>. Pick just <strong class="inline-block max-w-full align-top">{props.name || "your private vault repo"}</strong>.</li>
      <li>In <strong>Repositories</strong>, click <strong>Add permissions</strong>.
        Search for <strong>Contents</strong> and check it.</li>
      <li>Close the menu. On the <strong>Contents</strong> row, set <strong>Access</strong> to <strong>Read and write</strong>.</li>
    </ol>
    <div role="group" aria-label="Expected GitHub permissions" class="bg-background border rounded-lg px-3 py-2 space-y-1.5">
      <div class="flex items-center gap-4 border-b pb-1.5 font-medium">
        <span>Repositories <strong>2</strong></span><span>Account <strong>0</strong></span>
      </div>
      <dl class="space-y-1">
        <div class="row"><dt>Contents</dt><dd class="text-violet-200 font-medium">Read and write</dd></div>
        <div class="row"><dt>Metadata</dt><dd>Read-only</dd></div>
      </dl>
      <p class="text-xs">Two permissions for one repo. GitHub adds Metadata automatically.</p>
    </div>
    <p>Leave All repositories and Administration off. Click <strong>Generate token</strong> and paste it below.</p>
  </div>;
}

export type LinkProps = { page: Page; name?: string };

export function GitHubLink(props: LinkProps) {
  // The host keys each link by page. Only the repository name can change in place.
  const page = untrack(() => props.page);
  const { title } = pages[page];
  const url = () => pages[page].url + (page === "repository" && props.name ? "&name=" + encodeURIComponent(props.name) : "");
  let guide!: HTMLDetailsElement;
  const [failed, setFailed] = createSignal(false);

  async function open(event: MouseEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    // The browser can acknowledge a tab that the user never sees. Keep a
    // manually selectable address available even if the tab API succeeds.
    guide.open = true;
    if (!globalThis.chrome?.tabs?.create) return;
    event.preventDefault();
    setFailed(false);
    try { await chrome.tabs.create({ url: url(), active: true }); }
    catch { setFailed(true); }
  }

  return <div class="space-y-1">
    <div class="row">
      <a class={page === "repository" && props.name ? buttonVariants({ className: "flex-1 px-2" }) : "text-action inline-flex items-center gap-1"} href={url()} target="_blank"
        rel="noopener noreferrer" onClick={open}>{title}<Icon name="external" size={14}/></a>
      <CopyButton value={url()} label={"Copy " + (page === "repository" ? "repository" : page === "device" ? "device" : "token") + " link"} text="Copy link" />
    </div>
    <details ref={element => { guide = element; }} class="hint space-y-2">
      <summary class="text-action">Tab didn’t open? Continue manually</summary>
      <div class="rounded-lg bg-background p-3 space-y-2">
        {failed() && <p role="status" class="text-amber-200">Keyvault couldn’t open a new tab.</p>}
        <p>Choose <strong>Copy link</strong> or select and copy the address below. Open a new tab (Ctrl+T or ⌘T), paste and press Enter.</p>
        <code class="block text-xs text-violet-200 select-all break-all">{url()}</code>
        <Instructions page={page} />
      </div>
    </details>
  </div>;
}

export const mountLink = mountSolid<LinkProps>(props => <GitHubLink {...props()} />);
export const mountGuide = mountSolid<{ name?: string }>(props => <GitHubTokenGuide {...props()} />);
