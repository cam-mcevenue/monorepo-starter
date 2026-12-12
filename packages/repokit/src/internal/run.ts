/**
 * The CLI as the `bin` runs it: over the real toolchain and Node. Loaded by
 * `bin.ts` once the compile cache is on.
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { Command } from "effect/cli";
import packageJson from "../../package.json" with { type: "json" };
import * as CliKit from "@camocado/clikit/CliKit";
import * as DraftDisk from "@camocado/clikit-fs/DraftDisk";
import { rk } from "../index.ts";
import * as Toolchain from "../Toolchain.ts";
import * as Repo from "../Repo.ts";

const MainLive = Layer.merge(Repo.layer.pipe(Layer.provide(Toolchain.layer)), DraftDisk.layer);

Command.run(rk.pipe(Command.provide(MainLive), CliKit.withRunMode), {
  version: packageJson.version,
}).pipe(
  Effect.provide(
    CliKit.layer({
      // How this repo starts repokit: the `rk` task, then the root command.
      // Every command repokit suggests starts with it, help examples included.
      invocation: "vpr rk",
      rootMarker: Repo.ROOT_MARKER,
    }).pipe(Layer.provideMerge(NodeServices.layer)),
  ),
  NodeRuntime.runMain,
);
