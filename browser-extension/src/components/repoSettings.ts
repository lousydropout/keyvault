import { parseGitHubRepoUrl, validatePat } from "@/utils/github";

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
