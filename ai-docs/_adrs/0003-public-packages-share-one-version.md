# Public packages release together on one version

Every public package carries the same version, as Effect's packages do, and a release bumps them all, even one that didn't change. Changesets' `fixed` mode does it. We chose this over versioning each package on its own so that one number names a set known to work together: repokit, clikit and the oxlint package are installed side by side in every Repo, and nobody has to work out which versions match.

## Consequences

- Until 1.0, a breaking change is a `minor` changeset and anything else a `patch`: a `major` on `0.x` jumps to `1.0.0`.
- Private packages get no version and no changelog.
