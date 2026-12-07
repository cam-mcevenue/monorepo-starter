import { Effect, Layer, Schema } from "effect";
import { CliError, Command } from "effect/cli";
import { pkg } from "./internal/commands/pkg.ts";
import * as Args from "./internal/args.ts";
import * as Group from "./internal/commands/group.ts";
import * as Interaction from "./internal/interaction.ts";
import * as Output from "./internal/output.ts";
import * as RepoCliError from "./RepoCliError.ts";
import * as Workspace from "./Workspace.ts";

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
  // After the subcommands, so the setting they read counts as provided.
  Command.withGlobalFlags([Output.Json, Interaction.NoInput]),
);

const VERSION = "0.0.0";

/**
 * Run the CLI on `args` with `layer` (the workspace and what it needs). Every
 * typed failure is printed, as text or under `--json` as one envelope, and
 * ends the run as `Output.Reported` with its exit code: the commands print
 * their own, and this prints the rest — a command line that doesn't parse, or
 * a workspace that can't be loaded, whatever error that layer fails with. `--json` is read from the raw arguments here, since
 * Effect only hands the parsed flag to a command that runs.
 */
export const main = <E, RIn>(options: {
  readonly args: ReadonlyArray<string>;
  readonly layer: Layer.Layer<Workspace.Workspace, E, RIn>;
}) => {
  const flags = Args.read(options.args);
  const { json } = flags;
  const output = Layer.mergeAll(
    Output.presenter({ json }),
    Output.builtIns,
    Interaction.layer(flags),
  );
  return Command.runWith(cli, { version: VERSION, renderErrors: !json })(options.args).pipe(
    Effect.provide(Layer.merge(options.layer, output)),
    Effect.catchIf(Schema.is(CliError.ShowHelp), (help) =>
      help.errors.length === 0
        ? Effect.void
        : json
          ? Output.fail(new RepoCliError.InvalidUsage({ errors: help.errors }), {
              // The path without the root's own name; none when the root itself failed.
              ...(help.commandPath.length > 1
                ? { command: help.commandPath.slice(1).join(" ") }
                : {}),
              json,
            })
          : // The presenter has printed the help and the errors, on stderr.
            Effect.fail(new Output.Reported({ exitCode: 2, error: undefined })),
    ),
    // Every typed failure not yet printed, whoever raised it.
    Effect.catchIf(
      (error) => !(error instanceof Output.Reported),
      (error) => Output.fail(error, { json }),
    ),
  );
};
