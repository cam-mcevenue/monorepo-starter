import { describe, expect, it } from "@effect/vitest";
import { Predicate, Runtime, Schema } from "effect";
import { CliError } from "effect/cli";
import * as CliKitError from "@repo/cli/CliKitError";
import * as RepoCliError from "@repo/cli/RepoCliError";

/**
 * The error module is the contract for every failure the CLI reports: each
 * class is in the union `Failure.error` is decoded with, and each says which
 * exit code it ends the run with.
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

const errorClasses = Object.entries(RepoCliError).flatMap(([name, value]) =>
  Predicate.isFunction(value) && value.prototype instanceof Error ? [{ name, value }] : [],
);

describe("RepoCliError", () => {
  it("exports the CLI's error classes", () => {
    expect(errorClasses.map(({ name }) => name)).toContain("PackageNotFound");
  });

  it.each(errorClasses)("$name is in the RepoCliError union", ({ value }) => {
    expect(Object.values(RepoCliError.RepoCliError.cases)).toContain(value);
  });

  it.each(errorClasses)("$name takes its exit code from a CliKit wrapper", ({ value }) => {
    expect(CliKitError.isCliKitError(value.prototype)).toBe(true);
  });

  it.each(errorClasses)("$name declares exit code 1, 2, 3 or 130", ({ value }) => {
    expect([1, 2, 3, 130]).toContain(Runtime.getErrorExitCode(value.prototype));
  });

  it.each([
    { name: "PackageNotFound", code: 1 },
    { name: "UnknownTemplate", code: 1 },
    { name: "ScopeMismatch", code: 1 },
    { name: "NoWorkspaceRoot", code: 1 },
    { name: "OutOfSync", code: 1 },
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
  const samples: Record<string, RepoCliError.RepoCliError> = {
    InvalidUsage: new RepoCliError.InvalidUsage({
      errors: [new CliError.UnrecognizedOption({ option: "--bogus", suggestions: [] })],
    }),
    InvalidName: new RepoCliError.InvalidName({ input: "Bad_Name" }),
    InvalidScope: new RepoCliError.InvalidScope({ input: "Bad" }),
    MissingInput: new RepoCliError.MissingInput({
      flags: ["--yes"],
      usage: "vpr cli pkg rm x --yes",
    }),
    MissingSubcommand: new RepoCliError.MissingSubcommand({
      usage: "vpr cli pkg <command>",
      available: ["add"],
    }),
    NoWorkspaceRoot: new RepoCliError.NoWorkspaceRoot({ start: "/tmp" }),
    UnknownTemplate: new RepoCliError.UnknownTemplate({
      template: "nope",
      available: ["pkg-effect"],
    }),
    NothingToChoose: new RepoCliError.NothingToChoose({ what: "templates" }),
    PackageNotFound: new RepoCliError.PackageNotFound({ dir: "/repo/packages/x" }),
    AlreadyExists: new RepoCliError.AlreadyExists({ dir: "/repo/packages/x" }),
    ProtectedPackage: new RepoCliError.ProtectedPackage({ dir: "/repo/packages/cli" }),
    HasDependents: new RepoCliError.HasDependents({
      packageName: "@repo/x",
      dependents: [{ path: "/repo/packages/y/package.json", field: "dependencies" }],
    }),
    ScopeUnset: new RepoCliError.ScopeUnset(),
    ScopeMismatch: new RepoCliError.ScopeMismatch({ configured: "@a", given: "@b" }),
    RefusedAlreadyPublic: new RepoCliError.RefusedAlreadyPublic({ dir: "/repo/packages/x" }),
    DependsOnPrivate: new RepoCliError.DependsOnPrivate({
      dir: "/repo/packages/x",
      dependencies: ["@repo/y"],
    }),
    MissingName: new RepoCliError.MissingName({ path: "/repo/packages/x/package.json" }),
    InvalidManifest: new RepoCliError.InvalidManifest({ path: "/repo/package.json", issue: "bad" }),
    OutOfSync: new RepoCliError.OutOfSync({
      findings: [{ path: "/repo/packages/x/package.json", problem: "out of sync", fixable: true }],
      changes: [],
    }),
    FileSystemFailed: new RepoCliError.FileSystemFailed({
      operation: "read",
      path: "/repo/x",
      cause: new Error("denied"),
    }),
    ProcessNotStarted: new RepoCliError.ProcessNotStarted({
      command: "vp install",
      cause: new Error("ENOENT"),
    }),
    ProcessExited: new RepoCliError.ProcessExited({ command: "vp install", exitCode: 1 }),
    Cancelled: new RepoCliError.Cancelled(),
    UnexpectedOutput: new RepoCliError.UnexpectedOutput({ command: "pnpm ls", output: "?" }),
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
