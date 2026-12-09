# CLIs for Agents

Build CLIs so coding agents can run them reliably. Human-oriented CLIs often block agents: interactive prompts, huge upfront docs, and help text without copy-pasteable examples. Prefer patterns that work headlessly and compose in pipelines.

Build them with Effect's CLI module, and extend it only where Effect can't do what a practice below needs. Whatever Effect already does (help, parse errors, exit codes, interruption, terminal detection, printing errors) it does its own way, and the CLI keeps that way. The extensions these practices need are few: questions asked from the handler, `--no-input`, the whole corrected invocation, `--json` for results, and text styled by meaning. For Effect's API (commands, flags, arguments, help, prompts), read the CLI examples in the installed package's `ai-docs/src/` and confirm signatures in `src/`, per the Source Rule. [In Effect](#in-effect) below covers the pieces these practices need.

## Non-interactive first

- Every input should be expressible as a flag or flag value. Do not require arrow keys, menus, or timed prompts.
- If flags are missing, **then** fall back to interactive mode—not the other way around.
- Prompt only when someone can answer: stdin and stdout are both terminals, and `--no-input` wasn't given. Otherwise fail fast, as below.
- `--no-input` is the one flag that turns prompts off. `--json` chooses the output only: a program reading stdout means stdout isn't a terminal, so it never sees a prompt, and a person at a terminal can still answer one and get JSON at the end. Agents and CI pass `--json --no-input`.

**Bad:** `mycli deploy` → `? Which environment? (use arrow keys)`  
**Good:** `mycli deploy --env staging`

## Discoverability without dumping context

- Agents discover subcommands incrementally: `mycli`, then `mycli deploy --help`. Do not print the entire manual on every run.
- Let each subcommand own its documentation so unused commands stay out of context.
- A command group run without a command shows its help and exits 0, as Effect does: it was a request for what the group offers.

## `--help` that works

- Every command has `--help`, groups and the root included.
- Every `--help` includes **Examples** with real invocations. Examples do more than prose for pattern-matching.
- A flag that defaults to on names its negation in its description (`--cache … (on by default; --no-cache skips it)`).
- Help stays text, even under `--json`: it is for reading.

```text
Options:
  --env     Target environment (staging, production)
  --tag     Image tag (default: latest)
  --force   Skip confirmation

Examples:
  mycli deploy --env staging
  mycli deploy --env production --tag v1.2.3
  mycli deploy --env staging --force
```

## stdin, flags, and pipelines

- Accept stdin where it makes sense (e.g. `cat config.json | mycli config import --stdin`).
- Avoid odd positional ordering.
- Support chaining: `mycli deploy --env staging --tag $(mycli build --output tag-only)`.

## Fail fast with actionable errors

- A command line that doesn't parse (an unknown flag, a bad value, a missing required flag) is Effect's to report: help, then the errors, exit 1.
- Input the handler would ask for, with nobody to answer: exit immediately with a clear message and the **whole corrected invocation**: everything the caller gave, with a `<placeholder>` for every value still missing, so it runs once filled in.
- When the input was a choice (a template, a package, an environment), list the valid ones. A choice built at run time that comes up empty fails before asking, naming what was looked for.
- An error that leaves something for the caller to decide names the options, so its message alone is enough to act on.

```text
ERROR
  No image tag specified. Available: v1.2.2, v1.2.3
  mycli deploy --env staging --tag <image-tag>
```

## Idempotency

- Agents retry often. The same successful command run twice should be safe: a no-op that exits 0 and says the work is already done, not a failure and not duplicate side effects.
- Check for "already done" before asking for input the work would need, so a retry never stops on a prompt.

## Destructive actions

- Add `--dry-run` (or equivalent) so agents can preview plans before committing. A dry run returns the same result shape as a real run.
- Offer `--yes` / `--force` to skip confirmations while keeping the safe default for humans.

## Predictable structure

- Use a consistent pattern everywhere, e.g. `resource` + `verb`: if `mycli service list` exists, `mycli deploy list` and `mycli config list` should follow the same shape.

## Results

Each command returns one typed **result** when it succeeds, and both outputs are renderings of it: text for people, JSON under a global `--json` flag for programs. Rendering happens once, at the edge, so the two never drift. A failure is never a result.

- **Text** reports what happened with machine-useful data: names, paths, IDs, URLs, durations. Paths, in text and in error messages, are relative to a root the CLI knows, such as the repository it manages, as compilers, linters and test runners print them: the output reads the same on every machine and from any directory. A path outside that root stays absolute.
- **JSON** is the result itself, with no envelope around it:

```json
{ "dryRun": false, "changes": [ ... ] }
```

- The written contract is the command's result schema; tests decode output against it. An envelope (`{ "_tag": "Success", "command", "result" }`) adds nothing a caller lacks: the exit code tells success from failure, the caller knows the command it ran, and commentary belongs on stderr.
- Paths in JSON are absolute: a program resolves a relative path against its own working directory, which is rarely the one the CLI ran in.
- A result with distinct outcomes is a tagged union (`Deployed` | `AlreadyDeployed`), so no case carries fields it can't fill.
- A failure, under `--json` too, is the error's message as text on stderr, with a non-zero exit. A caller checks the exit code first, then reads stdout for the result or stderr for what went wrong.

## Streams

stdout carries the **answer**: what a pipe or `$(…)` should capture. stderr carries the **commentary**: progress, hints, advice such as the next command to run, warnings, a subprocess's own output, prompts and their explainers, errors.

- Under `--json`, a successful run's stdout holds exactly one JSON value: the result.
- A subprocess the CLI runs (an install, a build) writes to stderr, so it can't corrupt stdout.
- Colour follows Effect's `TerminalCapabilities.canColor`, decided once. Style result text by meaning (code, label, success, caution, info, danger), not by colour; with colour off, styling returns the text as it was, so no escape code reaches a pipe, a file or JSON.

## Exit codes

Exit codes are Effect's. Each tells an agent which stream to read next; the error's tag and message say what happened.

| Code | Meaning |
| --- | --- |
| 0 | Success, including "already done", and a command group run without a command |
| 1 | Any failure: a command line that doesn't parse, missing input with nobody to ask, a refusal, something underneath that broke, a defect |
| 130 | Interrupted: Ctrl-C at a prompt or during a run, or `SIGTERM`. Nothing more is done |

An error's code is Effect's own `Runtime.errorExitCode`, which `Runtime.getErrorExitCode` reads and which is 1 when the error declares none. So an error the CLI doesn't own, such as one from a database library, is reported as it is: exit 1, its own `message`. Don't wrap a library's errors one by one to give them codes.

- An error sets `Runtime.errorExitCode` only when a caller acts on that code differently from 1. A library that wants to support CLIs can set it too, without depending on any CLI.
- When one error means something different in one command, remap it in that command with `Effect.catchTag`.

Codes follow the shell's conventions: 0 success, 1 general error, 3–125 for the application, 126 and above reserved by the shell (126 can't execute, 127 not found, 128+N killed by signal N, so 130 is Ctrl-C). A code of the CLI's or a library's own belongs in 3–125.

## In Effect

Verified against Effect 4.2.1; confirm in the installed package's `src/` per the Source Rule.

- **Entry point**: Effect's own `Command.run`, which reads the arguments from `Stdio`, run by `NodeRuntime.runMain`. Extensions arrive as global flags and a layer around it, never as a runner of the CLI's own.
- **Examples**: `Command.withExamples(({ commandPath }) => [...])` builds them from the path help shows, so they stay right wherever the command is mounted.
- **`--json`** and **`--no-input`**: each a `GlobalFlag.Setting`, added with `Command.withGlobalFlags` on the root, so the parser accepts them and help lists them. Handlers read them from context.
- **Results**: each command's result is a schema, and printing it happens once around the handler: encoded with that schema under `--json`, otherwise the command's text rendering of it. A result with distinct outcomes is a `Schema.TaggedStruct` per case, combined with `Schema.Union([...]).pipe(Schema.toTaggedUnion("_tag"))`.
- **Errors**: every error is a `Schema.TaggedError` named for what happened (`NotFound`, `AlreadyExists`), with a plain `message` built from its fields, as in Effect's own `CliError` module. An error meant for people also sets `[CliError.userMessage]` to that message, and `Command.run` prints it through `CliOutput.Formatter.formatError` under its `ERROR` heading. The formatter escapes control characters, so a message stays plain text; styling is for results. An error without `userMessage` is reported by the runtime as an unexpected failure, which is right for one nobody meant a person to read.
- **Parse errors and help**: Effect collects the command line's token errors (unknown flags, bad values, unknown subcommands) and shows help with them, exit 1. Missing required flags and arguments come one at a time, after the tokens parse. A group without a handler shows help with `reason: "Implicit"` and exits 0.
- **Interruption**: Effect turns a quit at a prompt (`Terminal.QuitError`) into an interruption, and `NodeRuntime.runMain` interrupts on `SIGINT` and `SIGTERM`; the runtime exits 130. Cleanup goes in finalizers (`Effect.ensuring`, `Effect.onInterrupt`).
- **Prompts**: ask only when `TerminalCapabilities.canPrompt` is true (stdin and stdout are terminals, and `TERM` isn't `dumb`) and `--no-input` wasn't given. Whether anyone can answer is settled before the handler runs, so the prompting service reads `--no-input` from the arguments in `Stdio`.
  - Prompt in the handler, through one service that takes any Effect `Prompt` with the flag or argument that answers it: it runs the prompt when someone can answer, and otherwise fails with the whole corrected invocation and the valid choices. Keep it the only way the CLI prompts. Parameters it may ask for are optional to Effect.
  - `Flag.withFallbackPrompt` / `Argument.withFallbackPrompt` don't meet [Fail fast with actionable errors](#fail-fast-with-actionable-errors): they run while the command line is parsed, before the handler, are skipped when `canPrompt` is false, and then fail with Effect's `MissingOption`, which carries no corrected invocation. Running before the handler also fixes their order: every fallback question comes before any handler question, so choices can't be read at run time and a question can't depend on an earlier answer.
- **Styling**: a service of synchronous semantic functions, built once from `TerminalCapabilities.canColor`, each returning its input when colour is off. Escape codes stay inside it.
- **Subprocess output**: spawn with `stdout: "pipe"` and run its stdout into stderr, `Stream.run(handle.stdout, stdio.stderr({ endOnDone: false }))`, alongside `handle.exitCode`. `"inherit"` would write into the CLI's stdout.
- **Testing**: run the CLI in-process through `Command.run` with its arguments, describe the terminal with a `TerminalCapabilities` layer, and read Effect's `TestConsole` and the exit code.

## When reviewing an existing CLI

- Check: Effect's behaviour kept wherever Effect has one, non-interactive path, layered help with examples on every command, stdin/pipeline story, errors with the whole corrected invocation and valid choices, idempotent retries that exit 0, dry-run with the real result shape, confirmation bypass flags, consistent command structure, one result per command rendered as text and JSON, one JSON value on stdout for a success under `--json` and text on stderr for a failure, stdout/stderr split, Effect's exit codes.
