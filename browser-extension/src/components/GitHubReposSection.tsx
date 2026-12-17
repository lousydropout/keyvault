import { SecretInput } from "@/components/SecretInput";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Github, Plus } from "lucide-react";
import { GitHubRepo, parseGitHubRepoUrl, validatePat } from "@/utils/github";

export type GitHubReposSectionProps = {
  githubRepos: GitHubRepo[];
  addRepo: (repo: GitHubRepo) => Promise<void>;
  removeRepo: (url: string) => Promise<void>;
  hasLoaded: boolean;
};

export const gitHubReposSectionHelpers = {
  validateForm: (
    url: string,
    pat: string
  ): { urlError: string; patError: string; patWarning: string } => {
    const parsed = parseGitHubRepoUrl(url);
    const urlError = parsed
      ? ""
      : "Enter a valid GitHub URL: https://github.com/owner/repo";

    const patResult = validatePat(pat);
    const patError = patResult.valid ? "" : "PAT must not be empty";
    const patWarning = patResult.valid ? (patResult.warning ?? "") : "";

    return { urlError, patError, patWarning };
  },

  resolveDisplayName: (displayName: string, url: string): string => {
    const trimmed = displayName.trim();
    if (trimmed) return trimmed;
    const parsed = parseGitHubRepoUrl(url);
    return parsed ? `${parsed.owner}/${parsed.repo}` : url;
  },
};

// ---------------------------------------------------------------------------
// Pure view sub-components
// ---------------------------------------------------------------------------

export type RepoRowProps = {
  repo: GitHubRepo;
  onRemove: (url: string) => void;
};

export const RepoRow = ({ repo, onRemove }: RepoRowProps) => (
  <div
    className="row"
    data-repo-url={repo.url}
  >
    <span className="flex-1 min-w-0">{repo.name}</span>
    <Button
      variant="ghost" className="shrink-0 text-rose-300"
      size="sm"
      onClick={() => onRemove(repo.url)}
      aria-label={`Remove repository ${repo.name}`}
    >
      Remove
    </Button>
  </div>
);

export type RepoListViewProps = {
  githubRepos: GitHubRepo[];
  onRemove: (url: string) => void;
  showEmptyState: boolean;
};

export const RepoListView = ({
  githubRepos,
  onRemove,
  showEmptyState,
}: RepoListViewProps) => {
  if (showEmptyState && githubRepos.length === 0) {
    return (
      <p className="hint">
        Add a private repository to back up encrypted entries.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {githubRepos.map((repo) => (
        <RepoRow key={repo.url} repo={repo} onRemove={onRemove} />
      ))}
    </div>
  );
};

// ---------------------------------------------------------------------------

export function GitHubReposSection({ githubRepos, addRepo, removeRepo, hasLoaded }: GitHubReposSectionProps) {
  const [showForm, setShowForm] = useState(false);
  const [url, setUrl] = useState("");
  const [pat, setPat] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const validation = gitHubReposSectionHelpers.validateForm(url.trim(), pat.trim());

  function close() {
    setShowForm(false);
    setUrl("");
    setPat("");
    setDisplayName("");
    setError("");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || validation.urlError || validation.patError) return;
    setBusy(true);
    try {
      const name = gitHubReposSectionHelpers.resolveDisplayName(displayName, url.trim());
      await addRepo({ name, url: url.trim(), pat: pat.trim() });
      close();
    } catch { setError("Could not save repository settings."); }
    finally { setBusy(false); }
  }

  return <section className="surface space-y-3">
    <h2 className="flex items-center gap-2"><Github size={16} className="text-violet-300" />GitHub repositories</h2>
    <RepoListView githubRepos={githubRepos} showEmptyState={!showForm} onRemove={url => {
      if (window.confirm("Disconnect this repository? Files on GitHub will remain there.")) {
        void removeRepo(url).catch(() => setError("Could not remove repository."));
      }
    }} />
    <details className="hint">
      <summary className="text-violet-300">How to set up a GitHub backup</summary>
      <ol className="list-decimal pl-5 mt-2 space-y-2">
        <li>Create a <a className="text-action underline" href="https://github.com/new" target="_blank" rel="noreferrer">private repository</a> for encrypted backups.</li>
        <li>Create a <a className="text-action underline" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">fine-grained token</a> for just that repository. Grant read and write access to Contents.</li>
        <li>Add the URL and token below. Open Sync and choose Push under GitHub Repositories.</li>
      </ol>
    </details>
    {showForm ? <form onSubmit={save} className="space-y-3" autoComplete="off">
      <label className="field">Repository URL<Input required type="url" placeholder="https://github.com/owner/repo"
        value={url} onChange={e => setUrl(e.target.value)} /></label>
      {url && validation.urlError && <p role="alert">{validation.urlError}</p>}
      <SecretInput id="github-token" label="Personal access token" required disabled={busy}
        value={pat} onChange={e => setPat(e.target.value)} />
      {pat && validation.patWarning && <p className="hint">{validation.patWarning}</p>}
      <label className="field">Display name<Input placeholder="Optional" value={displayName} onChange={e => setDisplayName(e.target.value)} /></label>
      <div className="row">
        <Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" disabled={busy || !!validation.urlError || !!validation.patError}>Save repository</Button>
      </div>
    </form> : <Button variant="secondary" disabled={!hasLoaded} className="w-full" onClick={() => setShowForm(true)}>
      <Plus size={16} />Add repository
    </Button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
