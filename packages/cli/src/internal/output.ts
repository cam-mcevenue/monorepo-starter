import { Console, Data, Effect, Path, Runtime, Schema } from "effect";
import { CliConfig, CliOutput, Flag, GlobalFlag, TerminalCapabilities } from "effect/cli";
import * as RepoCliError from "../RepoCliError.ts";
import * as Workspace from "../Workspace.ts";
import * as Change from "./change.ts";
import * as Message from "../Message.ts";
import * as Result from "./result.ts";

/**
 * How the CLI prints. A command returns its result; this prints it, once, at
 * the edge: as text, or under `--json` as one envelope. stdout carries the
 * answer, stderr the commentary. A failure is printed the same way, then
 * reaches the runtime as `Reported`, which carries only the exit code.
 */

export const Json = GlobalFlag.Setting("json")({
  flag: Flag.Boolean("json").pipe(
    Flag.withDescription(
      "Print one JSON object on stdout, the result or the failure (pair with --no-input to never prompt)",
    ),
    Flag.withDefault(false),
  ),
});

/** The values Effect's boolean flags read as true, as in `--json=yes`. */
const TRUE_VALUES: ReadonlySet<string> = new Set(["true", "1", "y", "yes", "on"]);

/**
 * Whether `flag` was given among the raw arguments, before any `--`, read as
 * Effect's boolean flags read it (`--json`, `--json=yes`): known even when the
 * arguments fail to parse, and before any command runs.
 */
export const flagRequested = (args: ReadonlyArray<string>, flag: string) => {
  const end = args.indexOf("--");
  return (end === -1 ? args : args.slice(0, end)).some(
    (arg) =>
      arg === flag ||
      (arg.startsWith(`${flag}=`) && TRUE_VALUES.has(arg.slice(flag.length + 1).toLowerCase())),
  );
};

/**
 * `--no-input`: never prompt; a question fails with `MissingInput` naming the
 * flag to pass. The one flag that decides prompting, whatever the output
 * (`--json` only chooses the format). Read from the raw arguments
 * (`flagRequested`), since whether anyone can answer is settled before the
 * command line is parsed; this registration lets the parser accept it and
 * help list it.
 */
export const NoInput = GlobalFlag.Setting("no-input")({
  flag: Flag.Boolean("no-input").pipe(
    Flag.withDescription("Never prompt: fail naming the flag to pass instead (for agents and CI)"),
    Flag.withDefault(false),
  ),
});

/** A failure already printed. `runMain` exits with its code and logs nothing more. */
export class Reported extends Data.TaggedError("Reported")<{
  readonly exitCode: number;
  /** What was printed, kept for tests and debugging. */
  readonly error: RepoCliError.RepoCliError | undefined;
}> {
  override get [Runtime.errorExitCode]() {
    return this.exitCode;
  }
  override get [Runtime.errorReported]() {
    return false;
  }
}

/** Text for each stream. */
export interface Lines {
  readonly stdout: ReadonlyArray<Message.Message>;
  readonly stderr: ReadonlyArray<Message.Message>;
}

/** How text mode shows a command's result. */
export type Text<A> = (result: A) => Lines;

const printJson = (value: unknown) => Console.log(JSON.stringify(value, null, 2));

const printLines = Effect.fnUntraced(function* (lines: Lines, relative: Message.Relative) {
  const { canColor } = yield* TerminalCapabilities.TerminalCapabilities;
  for (const line of lines.stdout) {
    yield* Console.log(Message.render(line, { colors: canColor, relative }));
  }
  for (const line of lines.stderr) {
    yield* Console.error(Message.render(line, { colors: canColor, relative }));
  }
});

/** Commentary on stderr, such as what a prompt is about to ask. */
export const note = Effect.fnUntraced(function* (message: Message.Message) {
  const workspace = yield* Workspace.Workspace;
  const path = yield* Path.Path;
  yield* printLines({ stdout: [], stderr: [message] }, (absolute) =>
    path.relative(workspace.root, absolute),
  );
});

/** Print a failure, as text on stderr or as an envelope on stdout, and end the run with its code. */
export const fail = Effect.fnUntraced(function* (
  error: RepoCliError.RepoCliError,
  context: { readonly command?: string; readonly root?: string; readonly json: boolean },
) {
  const path = yield* Path.Path;
  const relative: Message.Relative = (absolute) =>
    context.root === undefined ? absolute : path.relative(context.root, absolute);
  if (context.json) {
    const failure: Result.Failure = {
      _tag: "Failure",
      ...(context.command === undefined ? {} : { command: context.command }),
      ...(context.root === undefined ? {} : { root: context.root }),
      message: Message.plain(error.text, relative),
      error,
    };
    yield* printJson(yield* Schema.encodeEffect(Result.Failure)(failure).pipe(Effect.orDie));
  } else if (Schema.is(RepoCliError.Cancelled)(error)) {
    // Nothing went wrong: the person stopped it.
    yield* Console.error(Message.plain(error.text));
  } else {
    // What sync wrote before finding problems is still the answer.
    if (Schema.is(RepoCliError.OutOfSync)(error)) {
      yield* printLines({ stdout: wroteLines(error.changes), stderr: [] }, relative);
    }
    const { canColor } = yield* TerminalCapabilities.TerminalCapabilities;
    const heading = canColor ? "\x1b[1m\x1b[31mERROR\x1b[0m" : "ERROR";
    yield* Console.error(
      `\n${heading}\n  ${Message.render(error.text, { colors: canColor, relative })}`,
    );
  }
  return yield* new Reported({ exitCode: Runtime.getErrorExitCode(error), error });
});

/**
 * Run a command's handler and print what it returns, under `name` (such as
 * `pkg add`). Its failures are printed too; defects pass through untouched.
 */
export const command =
  <S extends Schema.Top>(options: {
    readonly name: string;
    readonly result: S;
    readonly text: Text<S["Type"]>;
  }) =>
  <E, R>(handler: Effect.Effect<S["Type"], E, R>) =>
    Effect.gen(function* () {
      const json = yield* Json;
      const workspace = yield* Workspace.Workspace;
      const path = yield* Path.Path;
      const root = workspace.root;
      // Only our errors are printed; anything else, such as a quit prompt, passes through.
      const result = yield* handler.pipe(
        Effect.catchIf(Schema.is(RepoCliError.RepoCliError), (error) =>
          fail(error, { command: options.name, root, json }),
        ),
      );
      if (json) {
        const success = {
          _tag: "Success" as const,
          command: options.name,
          root,
          result,
        };
        return yield* printJson(
          yield* Schema.encodeUnknownEffect(Result.Success(options.result))(success).pipe(
            Effect.orDie,
          ),
        );
      }
      yield* printLines(options.text(result), (absolute) => path.relative(root, absolute));
    });

/** The text for a plan's dry run: what would change, one line per change. */
export const dryRunLines = (changes: ReadonlyArray<Change.Change>) => [
  Message.msg`${Message.tag("Dry run", "caution")} nothing written. Would:`,
  ...changes.map(
    Change.Change.match({
      Copy: ({ from, to }) => Message.msg`  copy   ${Message.path(from)} -> ${Message.path(to)}`,
      Remove: ({ path }) =>
        Message.msg`  ${Message.styled("remove", "danger")} ${Message.path(path)}`,
      Write: ({ path }) => Message.msg`  write  ${Message.path(path)}`,
    }),
  ),
];

/** One `[Wrote]` line per file a plan wrote. */
export const wroteLines = (changes: ReadonlyArray<Change.Change>) =>
  changes.flatMap((change) =>
    change._tag === "Write"
      ? [Message.msg`${Message.tag("Wrote", "success")} ${Message.path(change.path)}`]
      : [],
  );

/** A result that applied a plan: its dry run, or under a real run what `done` says. */
export const planText = (
  result: { readonly dryRun: boolean; readonly changes: ReadonlyArray<Change.Change> },
  done: () => Lines,
): Lines => (result.dryRun ? { stdout: dryRunLines(result.changes), stderr: [] } : done());

/** Commands that relink after applying: what is left to do when `--no-install` skipped it. */
export const installHint = (outcome: Result.PlanOutcome): ReadonlyArray<Message.Message> =>
  outcome.installed
    ? []
    : [
        Message.msg`${Message.tag("Next", "info")} run ${Message.code("vp install")} to relink the workspace`,
      ];

/**
 * Effect's CLI output, routed by the stdout rule: a requested `--help` or
 * `--version` is the answer, so stdout; a bad command line's help and errors
 * are commentary, so stderr, and under `--json` nothing, since the envelope
 * carries the failure.
 */
export const presenter = (options: { readonly json: boolean }) =>
  CliOutput.layerPresenter({
    present: (event) =>
      event._tag === "Version" || (event._tag === "Help" && event.reason === "Requested")
        ? CliOutput.defaultPresenter.present(event)
        : options.json
          ? Effect.void
          : Effect.gen(function* () {
              const { canColor } = yield* TerminalCapabilities.TerminalCapabilities;
              const formatter = CliOutput.defaultFormatter({ colors: canColor });
              yield* Console.error(formatter.formatHelpDoc(event.helpDoc));
              if (event._tag === "InvalidInvocation") {
                yield* Console.error(formatter.formatErrors(event.errors));
              }
            }),
  });

/** Effect's built-in global flags this CLI offers: no `--wizard`, no `--log-level`. */
export const builtIns = CliConfig.layer({
  builtIns: [GlobalFlag.Help, GlobalFlag.Version, GlobalFlag.Completions],
});
