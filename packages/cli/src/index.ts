import { Command } from "effect/cli";
import { pkg } from "./internal/commands/pkg.ts";
import * as Group from "./internal/commands/group.ts";

/**
 * This repo's dev CLI. Add commands here as the repo grows — it is tooling for
 * working IN the monorepo, not a product surface.
 */
export const cli = Command.make(
  "cli",
  {},
  Group.withoutCommand({ path: ["cli"], commands: [pkg] }),
).pipe(
  Command.withDescription("Repo tooling"),
  Command.withExamples(({ commandPath }) => [
    {
      command: `vpr ${commandPath.join(" ")} pkg --help`,
      description: "The commands for packages in packages/",
    },
  ]),
  Command.withSubcommands([pkg]),
);
