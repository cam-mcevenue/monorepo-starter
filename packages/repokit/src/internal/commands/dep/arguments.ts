import { Argument, Flag } from "effect/cli";
import * as CliKit from "@camocado/clikit/CliKit";

/** @internal */
export const targetArgument = Argument.String("target").pipe(
  Argument.withDescription(
    "The package whose dependencies change: its package.json name, or its folder name (prompts when omitted)",
  ),
  Argument.optional,
  CliKit.prompted,
);

/** @internal */
export const dependencyArgument = Argument.String("dependency").pipe(
  Argument.withDescription(
    "The package it depends on: its package.json name, or its folder name (prompts when omitted)",
  ),
  Argument.optional,
  CliKit.prompted,
);

/** @internal */
export const devFlag = Flag.Boolean("dev").pipe(
  Flag.withDescription("List it in devDependencies: for tests and tools only, never built against"),
  Flag.withDefault(false),
);

/** @internal */
export const peerFlag = Flag.Boolean("peer").pipe(
  Flag.withDescription("List it in peerDependencies: a package the consumer provides and shares"),
  Flag.withDefault(false),
);
