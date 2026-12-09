/**
 * `dep add` and `dep rm`: one package of the Repo depending on another, by
 * `workspace:`. Each builds a plan through the Repo, applies it or under
 * `--dry-run` only reports it, and returns a Result the output module prints
 * as text or JSON. Packages from npm are the package manager's.
 */
import { Command } from "effect/cli";
import { add } from "./dep/add.ts";
import { rm } from "./dep/rm.ts";
import * as Options from "./options.ts";

/** @internal */
export const dep = Command.make("dep").pipe(
  Command.withDescription("Manage Repo dependencies: packages that depend on each other"),
  Options.examples([
    { args: "add --help", description: "How to make one package depend on another" },
    { args: "rm --help", description: "How to remove one" },
  ]),
  Command.withSubcommands([add, rm]),
);
