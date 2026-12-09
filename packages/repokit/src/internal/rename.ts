/**
 * Which files a package name is rewritten in, and how. Two collections use these: a
 * template copied into `packages/`, and `pkg make-public` across the repo.
 */

/**
 * Directories a repo-wide rename never enters.
 *
 * @internal
 */
export const REPO_PRUNE: ReadonlySet<string> = new Set([
  "node_modules",
  "dist",
  ".git",
  "coverage",
]);
/** @internal */
export const REPO_EXTENSIONS: ReadonlyArray<string> = [".ts", ".tsx", ".json"];

/**
 * Directories never carried over from a template: they belong to its own install.
 *
 * @internal
 */
export const TEMPLATE_PRUNE: ReadonlySet<string> = new Set(["node_modules", "dist"]);
/** @internal */
export const TEMPLATE_EXTENSIONS: ReadonlyArray<string> = [".ts", ".json"];

/** @internal */
export const hasExtension = (file: string, extensions: ReadonlyArray<string>) =>
  extensions.some((extension) => file.endsWith(extension));

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * Not followed by a name character, so renaming @repo/foo leaves @repo/foo-extra alone.
 *
 * @internal
 */
export const inText = (text: string, from: string, to: string) =>
  text.replace(new RegExp(`${escapeRegExp(from)}(?![\\w-])`, "g"), to);
