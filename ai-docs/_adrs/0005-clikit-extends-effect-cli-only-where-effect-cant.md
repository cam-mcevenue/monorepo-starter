# CliKit extends effect/cli only where Effect can't

CliKit adds to `effect/cli` only what Effect can't do: questions asked from a command's handler through `Ask` (ADR-0001), `--no-input`, one command to run naming every suggested parameter still missing, `--json` for a command's Result, and semantic `Style` for Result text. Everything Effect already does, CliKit leaves to Effect: errors are plain `Schema.TaggedError`s that set `userMessage` and Effect prints, exit codes are Effect's, and help, parse errors and interruption are Effect's own. We chose this over CliKit's first design, where each error carried its exit kind and a styled sentence through mixins, with CliKit's own runner, presenter and error printing. That design kept CliKit's guarantees only inside this Repo, since a mixin's `abstract` member doesn't survive into a published `.d.ts`, and it made CliKit a second CLI framework to learn beside Effect's.

## Consequences

- CliKit has five errors of its own, shaped like Effect's `CliError`s. `Ask` raises `MissingInput` and `EmptyChoices`, `Subprocess` raises `ProcessNotStarted` and `ProcessExited`, and `Check` raises `CheckFailed` (ADR-0006).
- A failure is never printed as JSON: under `--json` it goes to stderr as text, and only a Result goes to stdout.
- A bare command group shows help and exits 0, as Effect's does.
- CliKit changes how Effect prints an error only to show paths relative to `Root`, the project's root or where the CLI ran, through Effect's own `Formatter`: Effect prints errors, but can't know the application's root.
