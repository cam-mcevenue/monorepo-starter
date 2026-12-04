import { Command } from "effect/cli";
import * as Group from "./group.ts";
import { add } from "./pkg/add.ts";
import { makePublic } from "./pkg/make-public.ts";
import * as Options from "./pkg/options.ts";
import { rm } from "./pkg/rm.ts";
import { sync } from "./pkg/sync.ts";

/**
 * `pkg add`, `make-public`, `sync` and `rm`. Each builds a plan through the
 * workspace, applies it or under `--dry-run` only reports it, and returns a
 * result the output module prints as text or JSON.
 */
const commands = [add, makePublic, sync, rm];

export const pkg = Command.make(
  "pkg",
  {},
  Group.withoutCommand({ path: ["cli", "pkg"], commands }),
).pipe(
  Command.withDescription("Manage packages in packages/"),
  Options.examples([
    { args: "add --help", description: "How to stub a new package" },
    { args: "sync --check", description: "Check every public package is in sync" },
  ]),
  Command.withSubcommands(commands),
);
