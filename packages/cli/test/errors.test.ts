import { describe, expect, it } from "@effect/vitest";
import { Predicate, Runtime, Schema } from "effect";
import { CliError } from "effect/cli";
import * as CliKitError from "@repo/cli/clikit/CliKitError";
import * as WorkspaceError from "@repo/cli/WorkspaceError";

/**
 * The error modules are the contract for every failure the CLI reports:
 * each class takes its exit code from a CliKit wrapper, and says its sentence.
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

const classesOf = (module: object) =>
  Object.entries(module).flatMap(([name, value]) =>
    Predicate.isFunction(value) && value.prototype instanceof Error ? [{ name, value }] : [],
  );

const ownErrors = classesOf(CliKitError);
const errorClasses = [...ownErrors, ...classesOf(WorkspaceError)];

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
});

describe("error classes", () => {
  it("exports the CLI's error classes", () => {
    expect(errorClasses.map(({ name }) => name)).toContain("PackageNotFound");
  });

  it.each(errorClasses)("$name takes its exit code from a CliKit wrapper", ({ value }) => {
    expect(CliKitError.isWrapped(value.prototype)).toBe(true);
  });

  it.each(errorClasses)("$name declares exit code 1, 2, 3 or 130", ({ value }) => {
    expect([1, 2, 3, 130]).toContain(Runtime.getErrorExitCode(value.prototype));
  });

  it.each([
    { name: "PackageNotFound", code: 1 },
    { name: "UnknownTemplate", code: 1 },
    { name: "ScopeMismatch", code: 1 },
    { name: "NoWorkspaceRoot", code: 1 },
    { name: "MissingInput", code: 2 },
    { name: "MissingSubcommand", code: 2 },
    { name: "InvalidName", code: 2 },
    { name: "InvalidUsage", code: 2 },
    { name: "FileSystemFailed", code: 3 },
    { name: "ProcessNotStarted", code: 3 },
    { name: "ProcessExited", code: 3 },
    { name: "Cancelled", code: 130 },
  ])("$name exits with $code", ({ name, code }) => {
    const found = errorClasses.find((error) => error.name === name);
    expect(found && Runtime.getErrorExitCode(found.value.prototype)).toBe(code);
  });

  /** One instance of every error, so each one's sentence is rendered at least once. */
  const samples: Record<string, CliKitError.Wrapped> = {
    InvalidUsage: new CliKitError.InvalidUsage({
      errors: [new CliError.UnrecognizedOption({ option: "--bogus", suggestions: [] })],
    }),
    InvalidName: new WorkspaceError.InvalidName({ input: "Bad_Name" }),
    InvalidScope: new WorkspaceError.InvalidScope({ input: "Bad" }),
    MissingInput: new CliKitError.MissingInput({
      flags: ["--yes"],
      usage: "vpr cli pkg rm x --yes",
    }),
    MissingSubcommand: new CliKitError.MissingSubcommand({
      usage: "vpr cli pkg <command>",
      available: ["add"],
    }),
    NoWorkspaceRoot: new WorkspaceError.NoWorkspaceRoot({ start: "/tmp" }),
    UnknownTemplate: new WorkspaceError.UnknownTemplate({
      template: "nope",
      available: ["pkg-effect"],
    }),
    NothingToChoose: new CliKitError.NothingToChoose({ what: "templates" }),
    PackageNotFound: new WorkspaceError.PackageNotFound({ dir: "/repo/packages/x" }),
    AlreadyExists: new WorkspaceError.AlreadyExists({ dir: "/repo/packages/x" }),
    ProtectedPackage: new WorkspaceError.ProtectedPackage({ dir: "/repo/packages/cli" }),
    HasDependents: new WorkspaceError.HasDependents({
      packageName: "@repo/x",
      dependents: [{ path: "/repo/packages/y/package.json", field: "dependencies" }],
    }),
    ScopeUnset: new WorkspaceError.ScopeUnset(),
    ScopeMismatch: new WorkspaceError.ScopeMismatch({ configured: "@a", given: "@b" }),
    RefusedAlreadyPublic: new WorkspaceError.RefusedAlreadyPublic({ dir: "/repo/packages/x" }),
    DependsOnPrivate: new WorkspaceError.DependsOnPrivate({
      dir: "/repo/packages/x",
      dependencies: ["@repo/y"],
    }),
    MissingName: new WorkspaceError.MissingName({ path: "/repo/packages/x/package.json" }),
    InvalidManifest: new WorkspaceError.InvalidManifest({
      path: "/repo/package.json",
      issue: "bad",
    }),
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
    expect(Object.keys(samples).sort()).toEqual(errorClasses.map(({ name }) => name).sort());
  });

  it.each(Object.entries(samples))(
    "%s renders a sentence, and its message is that sentence",
    (_name, error) => {
      expect(error.message).not.toBe("");
      expect(error.message).not.toMatch(/\bthis\./);
    },
  );
});
