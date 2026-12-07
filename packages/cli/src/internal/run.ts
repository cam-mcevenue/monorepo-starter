import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import packageJson from "../../package.json" with { type: "json" };
import * as CliKit from "../clikit/CliKit.ts";
import { cli } from "../index.ts";
import * as Toolchain from "../Toolchain.ts";
import * as Workspace from "../Workspace.ts";

/**
 * The CLI as the `bin` runs it: over the real toolchain and Node. Loaded by
 * `bin.ts` once the compile cache is on.
 */

/** The workspace over the real toolchain. */
const MainLive = Workspace.layer.pipe(Layer.provide(Toolchain.layer));

CliKit.run({
  command: cli,
  invocation: "vpr cli",
  version: packageJson.version,
  args: process.argv.slice(2),
  layer: MainLive,
}).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
