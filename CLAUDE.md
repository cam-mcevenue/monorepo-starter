# This repo

A pnpm monorepo on Effect 4, Vite+ and TypeScript 7. It is also the template other repos are
scaffolded from with `vp create github:`, so the root config is both what this repo runs on and
what every generated repo inherits.

## Layout

| Path | Holds |
| --- | --- |
| `ai-docs/` | agent docs: routers, glossaries, ADRs, and overrides to the shared skills |
| `apps/*` | deployable applications |
| `packages/*` | libraries: private ones under `@repo/*`, Public packages under `@camocado/*` |
| `packages/clikit` | `@camocado/clikit`, CliKit, the base this repo's CLIs are built on |
| `packages/clikit-fs` | `@camocado/clikit-fs`, the CliKit extension for changing files: the Draft on the disk, and JSON editing |
| `packages/repokit` | `@camocado/repokit`, repokit, the `rk` CLI that manages this repo, and the templates `pkg add` copies |
| `packages/oxlint-plugin` | `@camocado/oxlint`, this repo's own lint rules, as the `repokit` plugin; `oxlint.config.ts` extends its `recommended` config |
| `packages/release-check` | the release check: the Public packages packed, installed into a throwaway Repo and run from `node_modules`, as a `vp test` suite |
| `tsconfig.base.json` | the shared compiler rules every project extends by relative path |
| `scratchpad/` | throwaway playground, outside the conventions |

## Agent docs

Agent docs live in `ai-docs/`. Start every session at [ai-docs/ROUTER.md](./ai-docs/ROUTER.md).
