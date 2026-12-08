#!/usr/bin/env node
import * as NodeModule from "node:module";

/**
 * Turns on Node's compile cache, then loads the CLI. Static imports load
 * before any code runs, so the CLI comes through a dynamic import: from the
 * second run on, its modules (Effect's above all) load from the cache.
 */
NodeModule.enableCompileCache();
await import("./internal/run.ts");
