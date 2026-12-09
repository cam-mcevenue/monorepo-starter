import { CliConfig, GlobalFlag } from "effect/cli";

/**
 * Effect's built-in global flags a CliKit CLI offers: `--help`, `--version`
 * and `--completions`. Not `--wizard`, which asks for every flag before the
 * handler runs, a second way to prompt beside `Interaction` (ADR-0001), and
 * not `--log-level`, since a CLI's diagnostics aren't its output.
 */
export const flags = [GlobalFlag.Help, GlobalFlag.Version, GlobalFlag.Completions];

/** Configures Effect with `flags`. */
export const layer = CliConfig.layer({ builtIns: flags });
