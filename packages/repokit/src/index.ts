/**
 * repokit's CLI, `rk`, which manages a Repo: its packages, their manifests and
 * build configs, the settings in the root manifest, and the examples in its
 * doc comments.
 *
 * @since 1.0.0
 */
import { Command } from "effect/cli";
import * as Options from "./internal/commands/options.ts";
import { dep } from "./internal/commands/dep.ts";
import { jsdoc } from "./internal/commands/jsdoc.ts";
import { pkg } from "./internal/commands/pkg.ts";

/**
 * repokit's root command, `rk`, with its commands noun before verb (`rk pkg add`,
 * `rk dep add`, `rk jsdoc typecheck` and their siblings).
 *
 * **When to use**
 *
 * Use to run repokit from another program, or to mount its commands in another
 * CLI. The `rk` executable runs it with CliKit's run mode and layer, and
 * provides its `Repo` and the Draft on the disk.
 *
 * @category commands
 * @since 1.0.0
 */
export const rk = Command.make("rk").pipe(
  Command.withDescription("Manage this repo"),
  Options.examples([
    { args: "pkg --help", description: "The commands for packages in packages/" },
    { args: "dep --help", description: "The commands for packages that depend on each other" },
    {
      args: "jsdoc --help",
      description: "The commands for the JSDoc comments in each package's src/",
    },
  ]),
  Command.withSubcommands([pkg, dep, jsdoc]),
);
