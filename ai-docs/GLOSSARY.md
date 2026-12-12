# Monorepo template

## Language

### CLIs

**repokit**:
The CLI that manages a Repo, built on CliKit and invoked as `rk`.
_Avoid_: dev CLI, repo CLI

**CliKit**:
The base a command-line tool is built on: how a run starts, prints, prompts and fails, whatever its commands do.
_Avoid_: CLI core, framework, CLI base

**Extension**:
A package that builds on CliKit for one kind of work, such as changing files or working in a Repo, which a CLI adds alongside it.
_Avoid_: plugin, add-on, module

**Draft**:
The changes a command has made to files but not yet written: a dry run shows it, a commit writes it.
_Avoid_: plan, changeset, diff, staging

**After-commit action**:
A step a command runs once its Draft is committed, such as an install or a format, and lists in a dry run.
_Avoid_: follow-up, hook, post-hook

**Finding**:
Something a check found out of place, at a location: one the command can fix itself, or one that needs a decision.
_Avoid_: issue, diagnostic

**Check**:
A run that changes nothing and fails listing every Finding, so CI can run it. Given `--fix`, it fixes what it can and fails only on what needs a decision.
_Avoid_: lint, verify

**Invocation**:
The words a person types to start the tool, such as `vpr rk`, which every suggested command begins with.
_Avoid_: binary name, prefix

**Result**:
What a command gives back when it succeeds: printed as text for people, or as one JSON value under `--json`. A failure is never a result.
_Avoid_: output, response

**Repo**:
The repository repokit works in: one root, its packages, and how they depend on each other.
_Avoid_: workspace, monorepo, project

**Repo dependency**:
One package of a Repo depending on another package of the same Repo, declared with the `workspace:` protocol rather than a version from npm.
_Avoid_: workspace dependency, local dependency, internal dependency

**Private scope**:
The npm scope a Repo's private packages are named under, `@repo` unless the Repo's settings say otherwise.
_Avoid_: workspace scope, internal scope

**Public scope**:
The npm scope a Repo's public packages publish under, set the first time a package goes public.
_Avoid_: npm scope, publish scope

**Public package**:
A package in `packages/` published to npm under the Public scope, so other Repos can install it.
_Avoid_: published package, external package

**Release**:
One new version of every Public package, staged on npm by CI and live only once the operator approves it.
_Avoid_: publish, deploy

**Run mode**:
How one run behaves whatever its command: whether it prints JSON (`--json`) and whether it may prompt (`--no-input`).
_Avoid_: global flags, output mode

**Suggested parameter**:
A flag or argument the command to run instead names as a placeholder whenever it is missing, because the command asks for it whenever it was not given.
_Avoid_: askable parameter, prompted parameter, interactive flag, optional flag

**Question block**:
A run's questions, set apart on stderr as one block: padding before the first question, a gap between questions, and, after the last answer, padding, the Result separator and padding below it. Each is set per CLI with `Spacing`.
_Avoid_: prompt section, question group

**Result separator**:
The line that closes a Question block on stderr, before the Result or the error, so what the person answered reads apart from what the command did. `---` unless the CLI sets its own, or none.
_Avoid_: divider, answer separator, rule
