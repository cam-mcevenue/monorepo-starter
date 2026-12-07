import {
  Config,
  Console,
  Data,
  Effect,
  Option,
  Path,
  Predicate,
  Runtime,
  Schema,
  Stdio,
} from "effect";
import { CliConfig, CliOutput, Flag, GlobalFlag, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "../CliKitError.ts";
import * as RepoCliError from "../RepoCliError.ts";
import * as Workspace from "../Workspace.ts";
import * as Change from "./change.ts";
import * as Message from "../Message.ts";
import * as Args from "./args.ts";
import * as Result from "./result.ts";

/**
 * How the CLI prints. A command returns its result; this prints it, once, at
 * the edge: as text, or under `--json` as one envelope. stdout carries the
 * answer, stderr the commentary. A failure is printed the same way, then
 * reaches the runtime as `Reported`, which carries only the exit code.
 */

export const Json = GlobalFlag.Setting(Args.JSON_FLAG)({
  flag: Flag.Boolean(Args.JSON_FLAG).pipe(
    Flag.withDescription(
      "Print one JSON object on stdout, the result or the failure (pair with --no-input to never prompt)",
    ),
    Flag.withDefault(false),
  ),
});

/** A failure already printed. `runMain` exits with its code and logs nothing more. */
export class Reported extends Data.TaggedError("Reported")<{
  readonly exitCode: number;
  /** What was printed, kept for tests and debugging. */
  readonly error: unknown;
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

/** An environment variable, empty when unset or unreadable. */
const env = Effect.fnUntraced(
  function* (name: string) {
    return yield* Config.String(name).pipe(Config.withDefault(""));
  },
  Effect.orElseSucceed(() => ""),
);

/**
 * Colour for what goes to stderr, decided for stderr itself: Effect's
 * `canColor` decides for stdout, so `… | jq` would lose colour on a terminal
 * stderr. The same rules as Effect's, which aren't exported: `TERM=dumb` and
 * `NO_COLOR` turn it off, a truthy `FORCE_COLOR` turns it on, and otherwise
 * stderr must be a terminal. `Stdio` is read optionally, since Effect's
 * presenter can't require services.
 */
const colorOnStderr = Effect.gen(function* () {
  if ((yield* env("TERM")) === "dumb" || (yield* env("NO_COLOR")) !== "") {
    return false;
  }
  const force = (yield* env("FORCE_COLOR")).toLowerCase();
  if (force !== "" && force !== "0" && force !== "false") {
    return true;
  }
  const stdio = yield* Effect.serviceOption(Stdio.Stdio);
  return Option.isSome(stdio) && (yield* stdio.value.stderrIsTerminal);
});

const printJson = (value: unknown) => Console.log(JSON.stringify(value, null, 2));

const printLines = Effect.fnUntraced(function* (lines: Lines, relative: Message.Relative) {
  const stdoutColor = (yield* TerminalCapabilities.TerminalCapabilities).canColor;
  const stderrColor = yield* colorOnStderr;
  for (const line of lines.stdout) {
    yield* Console.log(Message.render(line, { colors: stdoutColor, relative }));
  }
  for (const line of lines.stderr) {
    yield* Console.error(Message.render(line, { colors: stderrColor, relative }));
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

/**
 * What a failure says, and what `--json` reports it as: a CliKit error's
 * styled `text`, else its `message`. An error outside the CLI's union is
 * reported by its tag and that sentence.
 */
const describe = (
  error: unknown,
): { readonly text: Message.Message; readonly reported: Result.Failure["error"] } => {
  const text = CliKitError.isCliKitError(error)
    ? error.text
    : Message.msg`${Predicate.isError(error) ? error.message : String(error)}`;
  if (Schema.is(RepoCliError.RepoCliError)(error)) {
    return { text, reported: error };
  }
  const tag =
    Predicate.hasProperty(error, "_tag") && Predicate.isString(error._tag)
      ? { _tag: error._tag }
      : {};
  return { text, reported: { ...tag, message: Message.plain(text) } };
};

/**
 * Print a failure, as text on stderr or as an envelope on stdout, and end the
 * run with its code: Effect's own `Runtime.errorExitCode`, 1 when it has none.
 */
export const fail = Effect.fnUntraced(function* (
  error: unknown,
  context: { readonly command?: string; readonly root?: string; readonly json: boolean },
) {
  const { text, reported } = describe(error);
  const path = yield* Path.Path;
  const relative: Message.Relative = (absolute) =>
    context.root === undefined ? absolute : path.relative(context.root, absolute);
  if (context.json) {
    const failure: Result.Failure = {
      _tag: "Failure",
      ...(context.command === undefined ? {} : { command: context.command }),
      ...(context.root === undefined ? {} : { root: context.root }),
      message: Message.plain(text, relative),
      error: reported,
    };
    yield* printJson(yield* Schema.encodeEffect(Result.Failure)(failure).pipe(Effect.orDie));
  } else if (Schema.is(RepoCliError.Cancelled)(error)) {
    // Nothing went wrong: the person stopped it.
    yield* Console.error(Message.plain(text));
  } else {
    // What sync wrote before finding problems is still the answer.
    if (Schema.is(RepoCliError.OutOfSync)(error)) {
      yield* printLines({ stdout: wroteLines(error.changes), stderr: [] }, relative);
    }
    const stderrColor = yield* colorOnStderr;
    const heading = stderrColor ? "\x1b[1m\x1b[31mERROR\x1b[0m" : "ERROR";
    yield* Console.error(
      `\n${heading}\n  ${Message.render(text, { colors: stderrColor, relative })}`,
    );
  }
  return yield* new Reported({ exitCode: Runtime.getErrorExitCode(error), error });
});

/**
 * Run a command's handler and print what it returns, under `name` (such as
 * `pkg add`). Its typed failures are printed too, whoever raised them;
 * defects pass through untouched.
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
      const result = yield* handler.pipe(
        Effect.catch((error) => fail(error, { command: options.name, root, json })),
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
              const stderrColor = yield* colorOnStderr;
              const formatter = CliOutput.defaultFormatter({ colors: stderrColor });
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
