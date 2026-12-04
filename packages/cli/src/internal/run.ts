import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { main } from "../index.ts";
import * as Toolchain from "../Toolchain.ts";
import * as Workspace from "../Workspace.ts";

/**
 * The CLI as the `bin` runs it: over the real toolchain and Node. Loaded by
 * `bin.ts` once the compile cache is on.
 */

/** The workspace over the real toolchain. */
const MainLive = Workspace.layer.pipe(Layer.provide(Toolchain.layer));

main({ args: process.argv.slice(2), layer: MainLive }).pipe(
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
