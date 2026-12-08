# Monorepo template

## Language

### CLIs

**repokit**:
The CLI that manages a Repo, built on CliKit and invoked as `rk`.
_Avoid_: dev CLI, repo CLI

**CliKit**:
The base a command-line tool is built on: how a run starts, prints, prompts and fails, whatever its commands do.
_Avoid_: CLI core, framework, CLI base

**Exit kind**:
Which of four reasons a run ended without success, each with one exit code: `usage` (2, the command line alone is wrong), `refused` (1, a complete command the tool declined), `failed` (3, something underneath failed: the tool tried and couldn't, where `refused` could and wouldn't) and `cancelled` (130, the person stopped it).
_Avoid_: error category, error level

**Invocation**:
The words a person types to start the tool, such as `vpr rk`, which every suggested command begins with.
_Avoid_: binary name, prefix

**Repo**:
The repository repokit works in: one root, its packages, and how they depend on each other.
_Avoid_: workspace, monorepo, project

**Run mode**:
How one run behaves whatever its command: whether it prints JSON (`--json`) and whether it may prompt (`--no-input`).
_Avoid_: global flags, output mode

**Prompted parameter**:
A flag or argument a command asks for when it was not given, and names as a placeholder in the command to run instead when nobody can answer.
_Avoid_: interactive flag, optional flag
