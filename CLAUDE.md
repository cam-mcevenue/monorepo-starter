# This repo

A pnpm monorepo on Effect 4, Vite+ and TypeScript 7. It is also the template other repos are
scaffolded from with `vp create github:`, so the root config is both what this repo runs on and
what every generated repo inherits.

## Layout

| Path | Holds |
| --- | --- |
| `ai-docs/` | agent docs: routers, glossaries, ADRs, and overrides to the shared skills |
| `apps/*` | deployable applications |
| `packages/*` | libraries, scope `@repo/*` |
| `packages/cli` | the dev CLI, and the templates `pkg add` copies |
| `tsconfig.base.json` | the shared compiler rules every project extends by relative path |
| `scratchpad/` | throwaway playground, outside the conventions |

## Agent docs

Agent docs live in `ai-docs/`. Start every session at [ai-docs/ROUTER.md](./ai-docs/ROUTER.md).
