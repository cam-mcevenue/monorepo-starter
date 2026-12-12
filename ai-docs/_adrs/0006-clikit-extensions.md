# CLIs build on CliKit and its extensions; repokit is only its commands

CliKit is the core: CLI primitives, and contracts with no I/O of their own. Those contracts include `DryRun` and confirmation, keeping a tool's output off stdout (`Subprocess`), the `Draft` service's interface with an in-memory layer, and `Findings` with a check that changes nothing unless given `--fix`. Extensions build on it: `clikit-fs` implements `Draft` on the disk and edits JSON, and `clikit-repo` holds the primitives for working in a pnpm monorepo, with its planners requiring only core's `Draft`. repokit is a program of commands that provides `clikit-fs`'s layer. We chose this over growing repokit, so a second file-based CLI can build on the same primitives, and over putting the file and repo code in CliKit, which stays within ADR-0005: Effect's CLI has no dry run, confirmation, draft or check, and CliKit defines them without implementing any I/O, as `effect` defines `FileSystem` and `@effect/platform-node` implements it.

## Consequences

- A program that runs a planner without providing a `Draft` layer doesn't compile: the missing service is in its type.
- Extensions list what they build on as peer dependencies, so a CLI gets one copy of each; programs list them as dependencies.
- An error lives with the code that raises it. Core owns the failure a check raises and `Subprocess`'s errors; extensions and programs own theirs.
- Spawning a process stays Effect's. CliKit's `Subprocess` only keeps a tool's output off stdout, which carries the Result.
