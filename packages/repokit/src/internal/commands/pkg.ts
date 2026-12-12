/**
 * `pkg add`, `make-public`, `check` and `rm`. `check` holds what it fixes in the
 * Draft. Each of the others builds a plan through the Repo, applies it or under
 * `--dry-run` only reports it. All return a Result the output module prints as
 * text or JSON.
 */
import { Command } from "effect/cli";
import { add } from "./pkg/add.ts";
import { check } from "./pkg/check.ts";
import { makePublic } from "./pkg/make-public.ts";
import * as Options from "./options.ts";
import { rm } from "./pkg/rm.ts";

const commands = [add, makePublic, check, rm];

/** @internal */
export const pkg = Command.make("pkg").pipe(
  Command.withDescription("Manage packages in packages/"),
  Options.examples([
    { args: "add --help", description: "How to stub a new package" },
    { args: "check", description: "Check every package against the Repo" },
  ]),
  Command.withSubcommands(commands),
);
