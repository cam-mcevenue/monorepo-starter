import { Command } from "effect/cli";
import * as Options from "./internal/commands/pkg/options.ts";
import { pkg } from "./internal/commands/pkg.ts";

/**
 * repokit's root command, `rk`: the CLI that manages a Repo, with its
 * commands noun before verb (`rk pkg add` and its siblings).
 */
export const rk = Command.make("rk").pipe(
  Command.withDescription("Manage this repo"),
  Options.examples([{ args: "pkg --help", description: "The commands for packages in packages/" }]),
  Command.withSubcommands([pkg]),
);
