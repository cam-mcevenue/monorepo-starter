/**
 * CliKit, the base a command-line tool is built on: how a run starts, prints,
 * prompts and fails, whatever its commands do. Each module is also importable
 * on its own, as `@camocado/clikit/<Module>`. `Testing` is only there, as
 * Effect keeps `effect/testing` out of its root.
 */
export * as CliKit from "./CliKit.ts";
export * as CliKitError from "./CliKitError.ts";
export * as Interaction from "./Interaction.ts";
export * as Message from "./Message.ts";
export * as Output from "./Output.ts";
export * as Process from "./Process.ts";
export * as RunMode from "./RunMode.ts";
