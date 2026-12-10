/**
 * `pkg add`, `make-public`, `sync`, `rm`, `protect` and `unprotect`. Each builds a plan through the
 * Repo, applies it or under `--dry-run` only reports it, and returns a Result
 * the output module prints as text or JSON.
 */
import { Command } from "effect/cli";
import { add } from "./pkg/add.ts";
import { makePublic } from "./pkg/make-public.ts";
import * as Options from "./options.ts";
import { protect } from "./pkg/protect.ts";
import { rm } from "./pkg/rm.ts";
import { sync } from "./pkg/sync.ts";
import { unprotect } from "./pkg/unprotect.ts";

const commands = [add, makePublic, sync, rm, protect, unprotect];

/** @internal */
export const pkg = Command.make("pkg").pipe(
  Command.withDescription("Manage packages in packages/"),
  Options.examples([
    { args: "add --help", description: "How to stub a new package" },
    { args: "sync --check", description: "Check every public package is in sync" },
  ]),
  Command.withSubcommands(commands),
);
