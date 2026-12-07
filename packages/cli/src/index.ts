import { Command } from "effect/cli";
import { repo } from "./internal/commands/repo.ts";

/**
 * This repo's dev CLI. Add commands here as the repo grows — it is tooling for
 * working IN the monorepo, not a product surface.
 */
export const cli = Command.make("cli").pipe(
  Command.withDescription("Repo tooling"),
  Command.withExamples(({ commandPath }) => [
    {
      command: `vpr ${commandPath.join(" ")} repo --help`,
      description: "The commands about this repo",
    },
  ]),
  Command.withSubcommands([repo]),
);
