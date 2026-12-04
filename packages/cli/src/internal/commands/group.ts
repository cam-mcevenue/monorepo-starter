import { Effect } from "effect";
import * as RepoCliError from "../../RepoCliError.ts";
import * as Args from "../args.ts";
import * as Interaction from "../interaction.ts";
import * as Output from "../output.ts";

/**
 * The handler for a command group run without one of its commands, such as
 * `vpr cli pkg`: fails with `MissingSubcommand`, listing the group's commands
 * and the command to run, with the global flags as given.
 */
export const withoutCommand =
  (options: {
    /** The group's path as help shows it, such as `["cli", "pkg"]`. */
    readonly path: ReadonlyArray<string>;
    readonly commands: ReadonlyArray<{ readonly name: string }>;
  }) =>
  () =>
    Effect.gen(function* () {
      const flags = { json: yield* Output.Json, noInput: yield* Interaction.NoInput };
      return yield* new RepoCliError.MissingSubcommand({
        usage: ["vpr", ...options.path, "<command>", ...Args.toArguments(flags)].join(" "),
        available: options.commands.map((command) => command.name),
      });
    });
