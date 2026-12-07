import { Effect } from "effect";
import * as RepoCliError from "../../RepoCliError.ts";
import * as RunMode from "../run-mode.ts";

/**
 * The handler for a command group run without one of its commands, such as
 * `vpr cli pkg`: fails with `MissingSubcommand`, listing the group's commands
 * and the command to run, with the run mode's flags as given.
 */
export const withoutCommand =
  (options: {
    /** The group's path as help shows it, such as `["cli", "pkg"]`. */
    readonly path: ReadonlyArray<string>;
    readonly commands: ReadonlyArray<{ readonly name: string }>;
  }) =>
  () =>
    Effect.gen(function* () {
      const mode = { json: yield* RunMode.Json, noInput: yield* RunMode.NoInput };
      return yield* new RepoCliError.MissingSubcommand({
        usage: ["vpr", ...options.path, "<command>", ...RunMode.toArguments(mode)].join(" "),
        available: options.commands.map((command) => command.name),
      });
    });
