/**
 * Text edits to a build config. Each is a splice rather than a JSON round-trip,
 * so JSONC comments elsewhere in the file survive.
 */
import type { Path } from "effect";

/**
 * The file name of a package's build config.
 *
 * @internal
 */
export const BUILD_CONFIG = "tsconfig.build.json";

/**
 * A relative path as written into a config file: `/` between segments on every
 * platform.
 *
 * @internal
 */
export const toPosix = (path: Pick<Path.Path, "sep">, relative: string) =>
  relative.split(path.sep).join("/");

/** @internal */
const REFERENCES = /"references"\s*:\s*\[[^\]]*\]/;

/**
 * The `path` of each entry in a build config's `references`, or `undefined`
 * when it has no `references` array.
 *
 * @internal
 */
export const referencesIn = (buildConfig: string): ReadonlyArray<string> | undefined => {
  const match = REFERENCES.exec(buildConfig);
  return match === null
    ? undefined
    : [...match[0].matchAll(/"path"\s*:\s*"([^"]+)"/g)].map((entry) => entry[1] ?? "");
};

/** @internal */
const renderReferences = (paths: ReadonlyArray<string>) =>
  paths.length === 0
    ? `"references": []`
    : `"references": [\n${paths.map((p) => `    { "path": "${p}" }`).join(",\n")}\n  ]`;

/**
 * Replaces only the `references` array of a build config.
 *
 * **Details**
 *
 * A config without one gets it as its first property.
 *
 * @internal
 */
export const spliceReferences = (buildConfig: string, paths: ReadonlyArray<string>) =>
  REFERENCES.test(buildConfig)
    ? buildConfig.replace(REFERENCES, renderReferences(paths))
    : buildConfig.replace("{", `{\n  ${renderReferences(paths)},`);

/**
 * Repoints a tsconfig's relative `extends` after moving it from `fromDir` to
 * `toDir`.
 *
 * **When to use**
 *
 * Use when copying a template. A template is a package in the Repo, so its
 * `extends` resolves from where the template sits, and its copy lands at a
 * different depth.
 *
 * @internal
 */
export const retargetExtends = (
  contents: string,
  fromDir: string,
  toDir: string,
  path: Pick<Path.Path, "relative" | "resolve" | "sep">,
): string =>
  contents.replace(/("extends"\s*:\s*")(\.{1,2}\/[^"]*)"/, (_, prefix: string, from: string) => {
    const relative = toPosix(path, path.relative(toDir, path.resolve(fromDir, from)));
    return `${prefix}${relative.startsWith(".") ? relative : `./${relative}`}"`;
  });
