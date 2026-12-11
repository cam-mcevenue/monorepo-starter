# CliKit

How CliKit, the base for this repo's CLIs, applies the general practices in the `typescript-effect` skill's CLI reference, and what it adds on top of Effect. Read that reference first; this page covers only CliKit's own choices. Terms are in [GLOSSARY.md](./GLOSSARY.md).

Designed in issue #12; built by its sub-issues #13–#20. Made a package of its own in #29. Cut down to `effect/cli` plus what Effect can't do in #51 ([ADR-0005](./_adrs/0005-clikit-extends-effect-cli-only-where-effect-cant.md)).

## Where it lives

`packages/clikit`, the Public package `@camocado/clikit`: `Ask`, `Change`, `CliKit`, `CliKitError`, `Confirmation`, `Draft`, `DryRun`, `Output`, `Spacing`, `Style` and `Subprocess`, with its internals under `src/internal/`. It runs from `src/` in this Repo and ships `dist/` beside `src/` from npm (ADR-0002).

- **Imports** follow Effect: the root re-exports each module as a namespace (`import { CliKit, Style } from "@camocado/clikit"`), and each is also its own path (`@camocado/clikit/Style`). `"sideEffects": false` lets a bundler drop what a CLI doesn't use. `@camocado/clikit/internal/*` is blocked.
- **Dependencies**: `effect` is a peer at `~` the catalog's version (`~4.2.1` now), so a CLI and CliKit share one Effect. The range is one minor version, the one the tests run against: `effect/cli` is marked unstable, even its public API, so a later minor may break CliKit before any test of ours ran on it. A catalog bump raises the peer in the same change, once the tests and the release check pass on the new version, and the Release notes it. A wider range needs CI to run the tests at both ends of it. It is not `catalog:`, which pins an exact version and would publish an exact peer. `effect`, `@effect/platform-node` and `@effect/vitest` are devDependencies at `catalog:` for CliKit's own tests.
- **Compatibility**: nothing has been released to npm yet, so nothing outside this Repo depends on the Public packages. Until a first Release goes out, change their APIs freely: no compatibility shims, no deprecations, and no weighing a design by what it would break. A breaking change still takes a `minor` changeset (ADR-0003).
- **Boundary**: CliKit has no Repo dependency, and two rules in `@camocado/oxlint` (`packages/oxlint-plugin`) hold every package to that: a relative import never leaves its package, and a file imports only packages its `package.json` lists, with a published package's `src/` importing a devDependency for its types alone (`no-extraneous-dependencies`, ours until oxlint has its own).

repokit (`packages/repokit`, `@camocado/repokit`) is the CLI built on it: the `rk` bin, the repo model, the `pkg` and `dep` commands, `docs check`, which typechecks the examples in doc comments, and the templates and fragments they use. Its `Toolchain` runs `pnpm`, `vp` and the Repo's compiler through CliKit's `Subprocess` (ADR-0006). The root lists it as a devDependency, so pnpm links `rk` and the `rk` task runs it as an install would. It runs from `src/` because the workspace link resolves outside `node_modules`, where Node strips types; installed from npm it runs the built JavaScript in `dist/`, which the release check (`packages/release-check`) runs from a packed tarball.

repokit reads a Repo's settings from the `"repokit"` block of the root `package.json`, owned by its `Settings` module: `privateScope` (the **private scope**, `@repo` unless set) and `publicScope` (the **public scope**, recorded the first time one is given). A command that uses an unset scope records the value it used. The lint plugin reads neither.

`CliKitError` holds CliKit's own errors. repokit's filesystem errors and failures interpreting a tool's report live in `RepoError`.

## Starting a CLI

A CLI starts with Effect's own `Command.run`, run by `NodeRuntime.runMain`. CliKit adds a step on the root command and a layer:

```ts
Command.run(cli.pipe(Command.provide(appLayer), CliKit.withRunMode), { version }).pipe(
  Effect.provide(CliKit.layer({ invocation: "vpr rk", rootMarker: "pnpm-workspace.yaml" })),
  NodeRuntime.runMain,
);
```

- **`CliKit.withRunMode`** goes last on the root command. It adds the run mode's flags, `--json` and `--no-input`, so Effect's parser accepts them and its help lists them. It also provides the root command to every handler as `Ask.CommandTree`: Effect gives a handler only its own input, and a question needs the whole tree to build a command to run. Every question requires `CommandTree` in its type, so a CLI whose commands ask doesn't compile without `withRunMode`.
- **The CLI's own services** go on the root command with Effect's `Command.provide`, once: it reaches every subcommand. A failure building them then happens inside the handler, where Effect prints it like any other. Provided around `Command.run` instead, a failure such as repokit's `NoRepoRoot` would be reported as an unexpected failure.
- **`CliKit.layer`** provides `Ask`, `Style`, the `Invocation`, Effect's `Formatter` (see [Output](#output)), and Effect's built-in flags limited to `--help`, `--version` and `--completions`. Not `--wizard`, which asks for every flag before the handler runs, a second way to prompt (ADR-0001), and not `--log-level`. It reads the arguments from `Stdio`, as `Command.run` does, to see `--no-input`. It also provides `Root` (see [Paths](#paths)).

## Errors

Errors are Effect's (ADR-0005). An error is a plain `Schema.TaggedError` with a plain-text `message` built from its fields. One meant for people also sets Effect's `[CliError.userMessage]` to that message, and `Command.run` prints it under its `ERROR` heading on stderr, under `--json` too. No error carries styled text, an exit code of CliKit's, or a sentence beyond `message`:

```ts
class AlreadyExists extends Schema.TaggedError<AlreadyExists, { readonly brand: unique symbol }>()(
  "AlreadyExists",
  { dir: Schema.String },
) {
  override get message() {
    return `${this.dir} already exists`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}
```

- **Exit codes are Effect's:** an error's own `Runtime.errorExitCode`, otherwise 1; 130 on interruption, including a quit at a prompt. CliKit adds no exit-code model.
- **An error without `userMessage`**, and a defect, are left to the runtime, which reports them as unexpected failures and exits 1.
- **CliKit's own errors** in `CliKitError` have a type ID that `CliKitError.isCliKitError` checks and a `userMessage` that Effect prints. They exit 1. `MissingInput` holds the parameter as Effect's `InvalidValue` does, by its `param` name and its `kind`, `flag` or `argument`, and spells it `--name` or `<name>` only in its message.
- **A failure is never JSON.** Under `--json` a failure's message goes to stderr; a caller checks the exit code, then reads the right stream. A command line that doesn't parse is the exception Effect makes: its help goes to stdout, its errors to stderr, exit 1.

## Output

- A command returns its Result, and `Output.command` prints it once: under `--json` one JSON value on stdout, the Result itself with no envelope; otherwise the command's `text`, an effect giving the lines for stdout. Failures pass through untouched, for Effect to print.
- `Subprocess.run` streams a tool's output to stderr. `Subprocess.output` returns its stdout on success, and `Subprocess.outputAndExitCode` also gives back a non-zero exit code when the caller needs to read the report. Effect handles spawning and cleanup. `ProcessNotStarted` and `ProcessExited` name the tool, and `ProcessExited` includes its exit code.
- stdout carries only the Result. Advice, such as "run `vp install`", is a function of the Result given to `Output.command` as `advice`, which prints it on stderr after the Result, in both modes, and never after a failure. A handler doesn't print advice itself: printed mid-run, it lands before the Result on a terminal. Commentary that must come before a question, such as why a prompt asks, is not advice: the prompt prints it on stderr as it asks.
- Result text is styled by meaning through the `Style` service: `code`, `label`, `addition`, `alteration`, `danger`, `caution`, `info`, and `tag`, which makes a status tag bold. A tag takes the meaning of the change it reports, so `[Removed]` is the red of a dry run's `remove`. Changes run by risk: `addition` green, `alteration` yellow, `danger` red; `caution` is orange and `info` light blue, so a warning never looks like a change, nor an instruction like a name. CliKit builds it once from Effect's `TerminalCapabilities.canColor`; with colour off each function returns its input, so no escape code reaches a pipe, a file or JSON. Errors don't use it: their messages are plain text, which Effect's formatter escapes.
- Every command CliKit suggests starts with the **invocation**, given once to `CliKit.layer` (`vpr rk` here): the command to run in `MissingInput`. A command that suggests a command of its own reads it from the `CliKit.Invocation` service, as `pkg sync` does for the command that repairs what it found. A message built in an error's `message` getter can't read a service, so the command reads it when it raises the error and stores the suggested command as one of the error's fields.
- **Help examples**: a CLI writes them from the command path (`${commandPath.join(" ")} …`), and CliKit's `Formatter`, Effect's default with `formatHelpDoc` changed, prints each one starting with the invocation in place of the root command's name, so it runs as printed. An example that starts with anything else prints as written. The invocation is given once, at the CLI's entry point.

## Paths

A CLI shows paths relative to a root it knows, as its toolchain (Vite+, oxlint, Vitest) does, so output reads the same on every machine. A CLI that works on a project from anywhere inside it gives a `rootMarker`; one that doesn't gives none, and its root is where it was run, as a compiler shows paths relative to the directory it ran in.

- **`rootMarker`** names the file that marks the root. Its type suggests `package.json`, `pnpm-workspace.yaml`, `tsconfig.json`, `vite.config.ts` and `.git`, and accepts any string. Without one, the root is where the CLI was run.
- **`CliKit.Root`**, always provided, is the nearest directory at or above the current one holding the `rootMarker`, as a real path; without a marker, or when none holds it, the directory the CLI was run in.
- **Errors**: CliKit's `Formatter`, with `formatError` changed, strips the root from the messages Effect prints. Errors keep absolute paths in their fields, since a message getter can't read a service. A path outside the root stays absolute, and CliKit's own errors print as given: their message is a command to run.
- **Results**: text is the command's own, and reads `Root` to show paths relative to it; repokit's reads the Repo root, the same directory. JSON keeps every path absolute.
- **repokit** gives `rootMarker: Repo.ROOT_MARKER`, `pnpm-workspace.yaml`. repokit is for monorepos only: `Repo.layer` loads from `Root` and fails with `NoRepoRoot` when it holds no `pnpm-workspace.yaml`, so outside a Repo every command fails, a bare group included.

## Dry runs

Commands that can preview changes declare `dryRun: DryRun.flag` in their config and pipe the command through `DryRun.provide`. The handler and its effects read `DryRun.DryRun` from context. Preview and real runs use the same Result schema. `Confirmation.confirm` returns `true` during a dry run without asking.

`DryRun` has no default, because a missing one would make real changes during what was meant as a preview. Code that reads it, `Confirmation.confirm` included, has `DryRun` in its type, so a command that forgets `DryRun.provide` doesn't compile. A command with no dry run that calls such code provides it as `false` with `Effect.provideService(DryRun.DryRun, false)`.

## The Draft

A command changes files through the `Draft` service (ADR-0006), never by writing them itself. CliKit defines it and ships `Draft.layerMemory({ files })` for tests; it does no I/O of its own, and the disk layer comes with `clikit-fs`. `Draft` has no default, so a program that requires it without providing a layer doesn't compile.

- **Reads** (`readFileString`, `exists`, `readDirectory`) see the run's earlier changes, falling through to the files as they are otherwise. They fail with Effect's `PlatformError`, as `FileSystem` does.
- **Changes** (`writeFileString`, `copy`, `remove`) are held, in order. A write is reported as `Update` when the file was there before the command and `Create` otherwise, inside a copy too. A second write to a file nothing has touched since takes the first's place, so it is one change.
- **After-commit actions**: `afterCommitAction(label, effect)` queues one, taking its requirements from where it is queued; `adviseAfterCommit(label)` queues one left for the person to run, such as an install `--no-install` turned off.
- **`commit`** applies the changes in order, then runs the actions in order, and empties the Draft. It requires `DryRun`: under a dry run it applies and runs nothing, and reports the same. A command that needs no action when nothing changed queues none. A removal of what isn't there, and a write that leaves a file as it is, hold nothing.
- **Its Result** is `Draft.Committed`, `{ dryRun, changes, runs, userRuns }`, each change a `Change.Change` (its own module, since other Results report changes too), the shape repokit's commands report. Pass `Draft.text` and `Draft.advice` to `Output.command`: a dry run lists what it would `copy`, `create`, `update` and `remove` and each action it would `run`; a real run prints `[Created]`, `[Updated]` and `[Removed]` lines, paths relative to `CliKit.Root`; and the actions left for the person are one `[Next] run …` line on stderr, under a dry run too. `Draft.advice(result, { purpose })` adds why to run each.

## Prompting

One mechanism: [ADR-0001](./_adrs/0001-one-prompting-mechanism.md).

- Commands ask through the `Ask` module. Each question runs one of Effect's prompts, is named for it, and takes its options: `Ask.String` (`Prompt.String`), `Ask.Select` (`Prompt.Select`), `Ask.MultiSelect` (`Prompt.MultiSelect`), `Ask.Toggle` (`Prompt.Toggle`) and `Ask.Confirm` (`Prompt.Confirm`), with `Ask.Prompt({ prompt, param })` for any other prompt. Each but `Ask.Prompt` adds `param`, the parameter that answers it, and `provided`, what that parameter parsed: a value given is returned without asking, and a confirmation returns `true` without asking when `provided` is `true` (a flag such as `--auto-confirm`). `Ask.Toggle` is Effect's on-or-off switch for any setting, such as whether to watch: its flag is optional (`Flag.optional`), so `--watch` or `--no-watch` given is told apart from neither, which asks.
  - **A confirmation's strictness is the command's choice.** `Ask.Confirm` is the convenient one, on Effect's `Prompt.Confirm`: one key answers, `y` or `t` confirming, `n`, `f` or Enter alone answering no. `Ask.ConfirmToggle`, on `Prompt.Toggle` labelled `yes` and `no`, starts at no and is moved with the arrow keys or tab then submitted with Enter, so confirming takes two deliberate keys: for a change that is hard to undo. `Ask.ConfirmTyped`, on `Prompt.String` mapped to a boolean, takes only `yes` or `no` typed in full: for one that can't be undone. All three skip under their flag, and none takes `initial`, so Enter alone never confirms; `Ask.Confirm` takes no `placeholder` either, so its `(y/N)` always says so. Declare `Confirmation.flag` in the command config for `--auto-confirm`, and call `Confirmation.confirm({ question: Ask.Confirm, provided, message })` with the parsed flag value. Choose `Ask.ConfirmToggle` or `Ask.ConfirmTyped` for a stricter question.
  - **Not `Fallback`.** The questions are a fallback for a value not given, but Effect's fallbacks (`withFallbackPrompt`, `withFallbackConfig`, `withDefault`) are its parse-time mechanism, the one ADR-0001 doesn't use, and `CommandSpec` reports them as `fallbacks`. A question also asks things no parameter falls back to, such as a confirmation.
  - **`Ask.MultiSelect`'s `min` and `max`** are Effect's: the prompt won't submit fewer or more. Values given on the command line are held to them too: a person who gives any is answering on the command line, so fewer or more fails with Effect's `InvalidValue` inside the `UserError` Effect prints a handler's failure with, worded as Effect's parser words `Flag.between`. Nothing given is what asks. With a `min` of 1 or more, nobody to answer fails with `MissingInput` listing the choices; without one, nothing picked or nobody to answer gives an empty list.
  - **`param`** is the `Flag` or `Argument` itself, as the command declares it, with its `Ask` mark: declare each asked parameter once as a `const` and use it in both the command's config and its question. A question never spells a parameter: its spelling, `--name` for a flag and `<name>` for an argument, is read from the param through Effect's `CommandSpec`, as the command to run is. Its type is checked: `Ask.String` and `Ask.Select` take a param whose value is an `Option<string>`, `Ask.MultiSelect` one whose value is a `ReadonlyArray<string>`, `Ask.Toggle` an `Option<boolean>` one, `Ask.Confirm`, `Ask.ConfirmToggle` and `Ask.ConfirmTyped` a boolean one, and `Ask.Prompt` any param; each only a marked one. A param with more than one name (built with `orElse`), and one the command being run lacks, are defects naming it, whether or not anyone could answer.
  - `Ask.MultiSelect`'s values come from a repeatable flag (`Flag.atLeast(0)`) or a variadic argument (`Argument.variadic()`), both allowed in one command, in any order on the command line. Declare either with a minimum of 0: a minimum of 1 makes Effect's parser fail before the handler can ask. Whether one is needed is `min`'s to say.
  - A variadic argument goes last. Effect accepts one before another argument, but it takes every positional, so the later argument is always missing (`MissingArgument`).
- Every parameter a question takes is marked, last in its pipe, with when the command asks for it, and a question takes no other: an unmarked one doesn't compile (`Ask.Asked`). `Ask.ifMissing` marks one every run needs, asked whenever it wasn't given, which makes it a **suggested parameter**: the command to run names it whenever it is missing, so one refusal lists everything still needed. `Ask.conditionally` marks one only some runs need, asked as the handler decides (`--public-scope`, only for a public package in a repo with no scope): the command to run names it only when it is the one asked. Neither mark asks; a question in the handler does. A parameter never asked, such as `--dry-run`, has neither. `Flag.optional` can't carry this: every asked parameter is optional on the command line, or Effect's parser refuses it before the handler can ask.
- **Spacing**: a run's questions form one **question block** on stderr. `ask` prints padding before the first question, or before its intro when it has one, and a gap before each later one. Once a run has asked anything, the block closes after the last answer: padding, the **result separator**, then padding below it. `Output.command` closes it before the Result (a handler that succeeds without `Output.command` leaves it open), and `withRunMode` closes it when the handler fails, before Effect prints the error (whose own formatter starts with a blank line). An interruption leaves it open, and a run that asked nothing prints none of it. Nothing reaches stdout.
  - How much is the CLI's setting, in the `Spacing` module: `questionTopPadding` (1), `questionGap` (0), `questionBottomPadding` (0), `resultSeparator` (`Option.some("---")`; `Option.none()` for none) and `resultSeparatorBottomPadding` (0, and only with a separator). Each padding and gap counts blank lines as Effect's `Schema.Natural`, so anything but 0 or a whole number above it fails building the layer, as a defect. It is a `Context.Reference` with `defaults`, `make` and `layer`, shaped like Effect's own `CliConfig`, and a CLI sets it once by providing `Spacing.layer({ … })` to the program `Command.run` returns. Not Effect's `Config`: that reads from the environment, and this is the author's choice. It is its own module rather than a general settings module because CliKit's other settings (`invocation`, `rootMarker`) are the CLI's own and stay on `CliKit.layer`; a setting with a default that belongs to no existing module is the time to add one, shaped like `CliConfig`.
  - The run's state, where its block is (not begun, open, or closed), is internal (`src/internal/spacing.ts`) and reads `Spacing` as it prints.
- A question is asked only when `TerminalCapabilities.canPrompt` is true and `--no-input` wasn't given. A quit at a prompt (Ctrl-C, or the end of input) interrupts the run, which exits 130.
- A choice built at run time that comes up empty fails with `EmptyChoices`, naming what was looked for, whether or not anyone could answer.
- When nobody can answer, CliKit fails with `MissingInput` and builds the command to run instead from Effect's `CommandSpec`: the invocation, the command path, the arguments as given, then a placeholder for every suggested parameter still missing (`--flag <metavar>`, or `<name>` for a positional argument). A parameter that repeats says so: `<name...>` for a variadic argument, as Effect's usage line writes it, and `--flag <metavar>...` for a repeatable flag, which Effect's help has no mark for. Commands never build usage strings.

## Groups and help

Groups are plain `Command.withSubcommands`, and help is Effect's, unchanged. A group run without a subcommand shows its help on stdout and exits 0, as does `--help`.

## Tests for a CLI

Tests run the CLI in-process the way it starts: `Command.run` with `CliKit.withRunMode` and `CliKit.layer`, the arguments given through `Stdio.layerTest`, the terminal described with a `TerminalCapabilities` layer, and output read from Effect's `TestConsole`, which `@effect/vitest`'s `it.effect` provides. The exit code is the one `Runtime.defaultTeardown` gives for the run's `Exit`. See `packages/clikit/test/CliKit.test.ts` and `packages/repokit/test/commands.test.ts`.
