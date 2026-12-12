# Pull requests

This repo's context for the `pr` skill. A PR is squash-merged, so its title becomes the commit on `main`.

## Titles

`<type>(<scope>): <what the change does>`, such as `feat(repokit): rk jsdoc typecheck typechecks the examples in JSDoc comments`.

- **Type**: `feat` (a new capability), `fix` (something broken), `ref` (a change in how code is built, behaviour kept or removed), `docs` (docs and doc comments only), `test` (tests only), `chore` (tooling, CI, dependencies).
- **Scope**: the package the change is about, by its short name: `repokit`, `clikit`, `oxlint`, `release-check`. Left out, with its parentheses, for a change across the Repo, such as `chore: bump effect`.
- **The rest** says what the change does, in the glossary's terms, as the PR's title did before the prefix.
