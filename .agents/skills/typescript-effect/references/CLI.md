# CLIs for Agents

Build CLIs so coding agents can run them reliably. Human-oriented CLIs often block agents: interactive prompts, huge upfront docs, and help text without copy-pasteable examples. Prefer patterns that work headlessly and compose in pipelines.

Build them with Effect's CLI module. For its API (commands, flags, arguments, help, prompts), read the CLI examples in the installed package's `ai-docs/src/` and confirm signatures in `src/`, per the Source Rule. [In Effect](#in-effect) below covers the pieces these practices need.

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
- Avoid odd positional ordering and avoid falling back to interactive prompts for missing values.
- Support chaining: `mycli deploy --env staging --tag $(mycli build --output tag-only)`.

## Fail fast with actionable errors

- On missing or invalid input: exit immediately with a clear message and the **whole corrected invocation**: everything the caller gave, with `<placeholders>` for what is missing, so it runs once filled in.
- When the input was a choice (a template, a package, an environment), list the valid ones.

```text
Error: No image tag specified. Available: v1.2.2, v1.2.3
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

Each command returns one typed **result**, and both outputs are renderings of it: text for people, JSON under a global `--json` flag for programs. Rendering happens once, at the edge, so the two never drift.

- **Text** reports what happened with machine-useful data: names, paths, IDs, URLs, durations. Paths are relative to the project root, for reading.
- **JSON** is one **envelope** per run, a tagged union defined as a schema, so the schema is the written contract and tests decode output against it:

```json
{ "_tag": "Success", "command": "deploy", "root": "/abs/project", "result": { ... } }
{ "_tag": "Failure", "command": "deploy", "root": "/abs/project",
  "message": "No image tag specified",
  "error": { "_tag": "MissingInput", "flags": ["--tag"], "usage": "mycli deploy --env staging --tag <image-tag>" } }
```

- Paths in JSON are absolute: a program resolves a relative path against its own working directory, which is rarely the project root. `root` lets a caller relativise one.
- `message` is the same sentence text mode prints, so a caller can show something readable without knowing every error `_tag`.
- **Every** failure under `--json` is a `Failure` envelope: refusals, crashes, command lines that fail to parse, and a command group run without a command (exit 2, listing its commands).
- Commands that share a shape share a field group (e.g. every command that changes files carries `dryRun` and `changes`), and each result extends it.
- A result with distinct outcomes is a tagged union (`Deployed` | `AlreadyDeployed`), so no case carries fields it can't fill.

## Streams

stdout carries the **answer**: what a pipe or `$(…)` should capture. stderr carries the **commentary**: progress, hints, warnings, a subprocess's own output, prompts and their explainers, errors in text mode.

- Under `--json`, stdout holds exactly one object: the envelope, success or failure.
- A subprocess the CLI runs (an install, a build) writes to stderr, so it can't corrupt stdout.
- Colour each stream by its own terminal. Effect's `canColor` decides for stdout; for stderr apply the same rules (`TERM=dumb` and `NO_COLOR` off, a truthy `FORCE_COLOR` on, otherwise stderr is a terminal), so `mycli … | jq` keeps colour on a terminal stderr and a piped stderr gets no escape codes.

## Exit codes

Sort each error by what the CLI had to look at to reject the request. An agent can then pick its next move from the code alone:

| Code | Meaning | Next move |
| --- | --- | --- |
| 0 | Success, including "already done" | Continue |
| 1 | A complete, well-formed command, refused by the state it acts on (not found, still in use, a check found problems) | Change the state, or the target |
| 2 | Malformed or incomplete command line, rejected before reading any state (unknown flag, invalid value format, conflicting flags, missing input with nobody to prompt) | Fix the command |
| 3 | Something underneath broke (filesystem, subprocess, unexpected output) | Retry or escalate |
| 130 | The person cancelled a prompt (Ctrl-C, or input ended): nothing was done | Ask again, or pass the flag |

Each error type declares its own code, so a new error can't exist without one. State the rule in one sentence at the top of the errors module.

## In Effect

Verified against Effect 4.1.4; confirm in the installed package's `src/` per the Source Rule.

- **Examples**: `Command.withExamples(({ commandPath }) => [...])` builds them from the path help shows, so they stay right wherever the command is mounted.
- **`--json`**: a `GlobalFlag.Setting` added with `Command.withGlobalFlags` on the root. Handlers read it from context.
- **Envelope and results**: each case is a `Schema.TaggedStruct`, combined with `Schema.Union([...]).pipe(Schema.toTaggedUnion("_tag"))`. The `Success` case is a function of the command's result schema. A shared field group is a `Schema.Struct` whose `.fields` each result spreads.
- **Errors**: every error is a `Schema.TaggedError` in one errors module, which also exports their union as a type and as a schema: the schema is `Failure.error`'s, and a test checks every error class is in it. As in Effect's own `CliError` module, the union's name ends in `Error` and each case is named for what happened (`NotFound`, `InvalidUsage`, `ProcessExited`).
  - Each class defines its sentence once as `text` (styled parts, paths kept absolute), sets `message` to that text plain, and sets `[Runtime.errorExitCode]`, which `NodeRuntime.runMain` exits with. Write each class out: a function that builds the classes loses their constructor types without a cast.
  - The entry point prints every failure from `text`, relativising paths and styling for the terminal, so `CliError.userMessage` isn't needed.
- **Prompts**: ask only when `TerminalCapabilities.canPrompt` is true (stdin and stdout are terminals, and `TERM` isn't `dumb`) and `--no-input` wasn't given, as Effect's own fallback prompts do. Read `--no-input` from the raw arguments, like `--json` (see Parse failures): whether anyone can answer is settled before the command line is parsed. Register it as a `GlobalFlag.Setting` too, so the parser accepts it and help lists it.
  - `Flag.withFallbackPrompt` / `Argument.withFallbackPrompt` prompt for a missing value with no code of your own, but they run while the command line is parsed, before the handler, and fail with Effect's `MissingOption` when nobody can answer. Use them for a plain value. When a prompt should come after a check (refuse an unknown target before asking for more) or the failure should carry the corrected invocation and valid choices, prompt in the handler instead.
- **Subprocess output**: spawn with `stdout: "pipe"` and run its stdout into stderr, `Stream.run(handle.stdout, stdio.stderr({ endOnDone: false }))`, alongside `handle.exitCode`. `"inherit"` would write into the CLI's stdout.
- **Parse failures**: Effect parses global flags first but passes their values only to handlers, and a command line that fails to parse never reaches one. So the entry point checks the raw arguments for `--json` itself, the way the flag reads it (`--json`, or `--json=` one of `true`, `1`, `y`, `yes`, `on`), stopping at a bare `--`. In JSON mode it:
  - runs `Command.runWith(cli, { version, renderErrors: false })`;
  - replaces the presenter (`CliOutput.layerPresenter`) so the help text Effect prints before a parse error is skipped, while an explicit `--help` still renders;
  - encodes the failure's `errors` (Effect's CLI errors are `Schema.TaggedError` too) into a usage-error case such as `InvalidUsage`, exit code 2, with no `command` when the root itself failed to parse;
  - fails with an error carrying `[Runtime.errorExitCode]` and `[Runtime.errorReported] = false`, so `runMain` exits with the code and logs nothing more.

  Test that this check and the global flag always agree, for each spelling, on a command line that parses; for a flag that changes how a failure prints, such as `--json`, also on one that doesn't.

## When reviewing an existing CLI

- Check: non-interactive path, layered help with examples on every command, stdin/pipeline story, errors with the whole corrected invocation and valid choices, idempotent retries that exit 0, dry-run with the real result shape, confirmation bypass flags, consistent command structure, one result per command rendered as text and JSON, the envelope on every failure, stdout/stderr split, exit codes by the 0/1/2/3 rule.
