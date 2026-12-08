/**
 * The words that start repokit in this repo: the `rk` task, then the root
 * command. Every command it suggests, in help examples and in its errors,
 * begins with these.
 */
export const invocation = "vpr rk";

/** A command line to suggest: the invocation, then the command path below the root, then any arguments. */
export const commandLine = (commandPath: ReadonlyArray<string>, args = "") =>
  [invocation, ...commandPath.slice(1), args].filter((part) => part !== "").join(" ");
