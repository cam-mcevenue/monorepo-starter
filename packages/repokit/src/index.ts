import { Command } from "effect/cli";
import { commandLine } from "./internal/invocation.ts";
import { pkg } from "./internal/commands/pkg.ts";

/**
 * repokit's root command, `rk`: the CLI that manages a Repo, with its
 * commands noun before verb (`rk pkg add` and its siblings).
 */
export const rk = Command.make("rk").pipe(
  Command.withDescription("Manage this repo"),
  Command.withExamples(({ commandPath }) => [
    {
      command: commandLine(commandPath, "pkg --help"),
      description: "The commands for packages in packages/",
    },
  ]),
  Command.withSubcommands([pkg]),
);
