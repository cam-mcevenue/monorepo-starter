import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import packageJson from "../../package.json" with { type: "json" };
import * as CliKit from "@camocado/clikit/CliKit";
import { rk } from "../index.ts";
import * as Toolchain from "../Toolchain.ts";
import * as Repo from "../Repo.ts";
import * as RepoError from "../RepoError.ts";

/**
 * The CLI as the `bin` runs it: over the real toolchain and Node. Loaded by
 * `bin.ts` once the compile cache is on.
 */

/** The repo over the real toolchain. */
const MainLive = Repo.layer.pipe(Layer.provide(Toolchain.layer));

CliKit.run({
  command: rk,
  // The `rk` task, then the root command: how this repo starts repokit.
  invocation: "vpr rk",
  version: packageJson.version,
  args: process.argv.slice(2),
  layer: MainLive,
}).pipe(
  // Node, and the Repo root: the repo loads from it, and paths are shown relative to it.
  Effect.provide(
    Layer.provideMerge(CliKit.layerRoot({ marker: RepoError.ROOT_MARKER }), NodeServices.layer),
  ),
  NodeRuntime.runMain,
);
