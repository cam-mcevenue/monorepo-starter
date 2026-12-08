# Public packages ship tsc's per-module output, not a bundle

Node refuses to strip types from files under `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`), so a public package can't ship only `.ts`: a CLI's `bin`, a library and an oxlint plugin all run through Node once installed. Inside this Repo they run from source, because pnpm links workspace packages outside `node_modules`. We compile each public package with `tsrs -b` into `dist/`, one `.js` and `.d.ts` per module, and ship `src/` with the maps beside it. We chose this over a bundler such as tsdown because the `"./*": "./src/*.ts"` exports map one subpath to one module, which per-module output keeps without listing entries, and the compiler's own declarations need no plugin.

## Consequences

- Nothing in this Repo builds to run or test: `publishConfig.exports` and `publishConfig.bin` point to `dist/`, and pnpm swaps them in only when packing.
- Pack with pnpm, never npm: npm ignores `publishConfig` overrides and the `workspace:` and `catalog:` ranges.
- Revisit for repokit alone if its measured startup from `dist/` is too slow: one bundled file loads fewer modules.
