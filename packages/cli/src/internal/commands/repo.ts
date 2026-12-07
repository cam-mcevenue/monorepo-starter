import { Command } from "effect/cli";
import { pkg } from "./repo/pkg.ts";

/**
 * Commands about the repo, noun before verb: `repo pkg add` and its siblings
 * now, and whatever else acts on the repo later.
 */
export const repo = Command.make("repo").pipe(
  Command.withDescription("Work on this repo"),
  Command.withExamples(({ commandPath }) => [
    {
      command: `vpr ${commandPath.join(" ")} pkg --help`,
      description: "The commands for packages in packages/",
    },
  ]),
  Command.withSubcommands([pkg]),
);
