import { describe, expect, it } from "@effect/vitest";
import { Runtime, Schema } from "effect";
import { CliError } from "effect/cli";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Testing from "@camocado/clikit/Testing";

/**
 * CliKit's own errors are part of its contract: each takes its exit code from
 * a CliKit wrapper, and says its sentence.
 */

/**
 * Type-level: a wrapped error must say its sentence. If a wrapper ever stops
 * requiring `text`, this suppression becomes unused and `vpr check` fails.
 */
// @ts-expect-error a wrapped error must say its sentence, as `text`
class WithoutText extends CliKitError.refused(
  Schema.TaggedError<WithoutText, { readonly brand: unique symbol }>()("WithoutText", {}),
) {}
/** Exported only so the class above counts as used. */
export type WrappedWithoutText = WithoutText;

/**
 * Guards the package boundary: CliKit's `internal` must stay unreachable from
 * outside. If the `exports` map ever stops blocking it, this suppression
 * becomes unused and `vpr check` fails. Type-only, so nothing resolves at runtime.
 */
// @ts-expect-error internals are not importable across the package boundary
export type BoundaryGuard = typeof import("@camocado/clikit/internal/report");

const ownErrors = Testing.errorClassesOf(CliKitError);

describe("CliKit's own errors", () => {
  it("are exactly the ones whose kinds are CliKit's contract", () => {
    expect(ownErrors.map(({ name }) => name).sort()).toEqual(
      [
        "InvalidUsage",
        "MissingInput",
        "MissingSubcommand",
        "NothingToChoose",
        "Cancelled",
        "FileSystemFailed",
        "ProcessNotStarted",
        "ProcessExited",
        "UnexpectedOutput",
        "Unexpected",
      ].sort(),
    );
  });

  it.each(ownErrors)("$name takes its exit code from a CliKit wrapper", ({ value }) => {
    expect(CliKitError.isWrapped(value.prototype)).toBe(true);
  });

  it.each([
    { name: "MissingInput", code: 2 },
    { name: "MissingSubcommand", code: 2 },
    { name: "InvalidUsage", code: 2 },
    { name: "NothingToChoose", code: 1 },
    { name: "FileSystemFailed", code: 3 },
    { name: "ProcessNotStarted", code: 3 },
    { name: "ProcessExited", code: 3 },
    { name: "UnexpectedOutput", code: 3 },
    { name: "Unexpected", code: 3 },
    { name: "Cancelled", code: 130 },
  ])("$name exits with $code", ({ name, code }) => {
    const found = ownErrors.find((error) => error.name === name);
    expect(found && Runtime.getErrorExitCode(found.value.prototype)).toBe(code);
  });

  /** One instance of every error, so each one's sentence is rendered at least once. */
  const samples: Record<string, CliKitError.Wrapped> = {
    InvalidUsage: new CliKitError.InvalidUsage({
      errors: [new CliError.UnrecognizedOption({ option: "--bogus", suggestions: [] })],
    }),
    MissingInput: new CliKitError.MissingInput({ flags: ["--yes"], usage: "tool rm x --yes" }),
    MissingSubcommand: new CliKitError.MissingSubcommand({
      usage: "tool <command>",
      available: ["add"],
    }),
    NothingToChoose: new CliKitError.NothingToChoose({ what: "templates" }),
    FileSystemFailed: new CliKitError.FileSystemFailed({
      operation: "read",
      path: "/repo/x",
      cause: new Error("denied"),
    }),
    ProcessNotStarted: new CliKitError.ProcessNotStarted({
      command: "vp install",
      cause: new Error("ENOENT"),
    }),
    ProcessExited: new CliKitError.ProcessExited({ command: "vp install", exitCode: 1 }),
    Cancelled: new CliKitError.Cancelled(),
    UnexpectedOutput: new CliKitError.UnexpectedOutput({ command: "pnpm ls", output: "?" }),
    Unexpected: new CliKitError.Unexpected({ cause: new Error("boom") }),
  };

  it("has a sample of every error class", () => {
    expect(Object.keys(samples).sort()).toEqual(ownErrors.map(({ name }) => name).sort());
  });

  it.each(Object.entries(samples))(
    "%s renders a sentence, and its message is that sentence",
    (_name, error) => {
      expect(error.message).not.toBe("");
      expect(error.message).not.toMatch(/\bthis\./);
    },
  );
});
