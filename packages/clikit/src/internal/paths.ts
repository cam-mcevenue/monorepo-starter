/**
 * Absolute paths as the Draft compares them, with `/` or `\` between names,
 * so a layer works with the paths its platform's `Path` gives.
 *
 * @internal
 */
import { PlatformError } from "effect";

const isSeparator = (char: string | undefined) => char === "/" || char === "\\";

/** `path` is inside `dir`. */
export const isInside = (options: { readonly dir: string; readonly path: string }) =>
  options.path.length > options.dir.length &&
  options.path.startsWith(options.dir) &&
  isSeparator(options.path[options.dir.length]);

/** `path` is `dir` or inside it. */
export const isWithin = (options: { readonly dir: string; readonly path: string }) =>
  options.path === options.dir || isInside(options);

/** The name in `dir` that leads to `path`, which is inside it: `a` for `dir/a/b/c`. */
export const nameIn = (options: { readonly dir: string; readonly path: string }) => {
  const relative = options.path.slice(options.dir.length + 1);
  const end = relative.search(/[/\\]/);
  return end === -1 ? relative : relative.slice(0, end);
};

/** `path` is directly in `dir`, not deeper. */
export const isChild = (options: { readonly dir: string; readonly path: string }) =>
  isInside(options) && nameIn(options) === options.path.slice(options.dir.length + 1);

export const withoutTrailingSeparator = (path: string) =>
  path.length > 1 && isSeparator(path.at(-1)) ? path.slice(0, -1) : path;

/** Every directory above `path`, nearest first, up to the root. */
export const parentsOf = (path: string): ReadonlyArray<string> => {
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (separator === -1) return [];
  if (separator === 0) return path.length > 1 ? [path.slice(0, 1)] : [];
  const parent = path.slice(0, separator);
  return [parent, ...parentsOf(parent)];
};

/** The failure for nothing at `path`, as Effect's `FileSystem` reports it. */
export const notFound = (options: { readonly method: string; readonly path: string }) =>
  PlatformError.systemError({
    _tag: "NotFound",
    module: "Draft",
    method: options.method,
    pathOrDescriptor: options.path,
  });
