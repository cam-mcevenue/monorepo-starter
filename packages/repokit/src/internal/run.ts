import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { Command } from "effect/cli";
import packageJson from "../../package.json" with { type: "json" };
import * as CliKit from "@camocado/clikit/CliKit";
import { rk } from "../index.ts";
import * as Toolchain from "../Toolchain.ts";
import * as Repo from "../Repo.ts";
import * as RepoError from "../RepoError.ts";
import { INVOCATION } from "./commands/pkg/options.ts";

/**
 * The CLI as the `bin` runs it: over the real toolchain and Node. Loaded by
 * `bin.ts` once the compile cache is on.
 */

/** The repo over the real toolchain. */
const MainLive = Repo.layer.pipe(Layer.provide(Toolchain.layer));

Command.run(rk.pipe(Command.provide(MainLive), CliKit.withGlobalFlags), {
  version: packageJson.version,
}).pipe(
  Effect.provide(
    CliKit.layer({
      invocation: INVOCATION,
      rootMarker: RepoError.ROOT_MARKER,
    }).pipe(Layer.provideMerge(NodeServices.layer)),
  ),
  NodeRuntime.runMain,
);
