import { describe, expect, it } from "@effect/vitest";
import { Runtime } from "effect";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Testing from "@camocado/clikit/Testing";
import * as RepoError from "@camocado/repokit/RepoError";

/**
 * repokit's own errors are the contract for every failure about the repo:
 * each takes its exit code from a CliKit wrapper, and says its sentence.
 */

const errorClasses = Testing.errorClassesOf(RepoError);

describe("repokit's errors", () => {
  it("exports the repo's error classes", () => {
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
    { name: "NoRepoRoot", code: 1 },
    { name: "InvalidName", code: 2 },
    { name: "FileSystemFailed", code: 3 },
    { name: "ProcessNotStarted", code: 3 },
    { name: "ProcessExited", code: 3 },
    { name: "UnexpectedOutput", code: 3 },
  ])("$name exits with $code", ({ name, code }) => {
    const found = errorClasses.find((error) => error.name === name);
    expect(found && Runtime.getErrorExitCode(found.value.prototype)).toBe(code);
  });

  /** One instance of every error, so each one's sentence is rendered at least once. */
  const samples: Record<string, CliKitError.Wrapped> = {
    InvalidName: new RepoError.InvalidName({ input: "Bad_Name" }),
    InvalidScope: new RepoError.InvalidScope({ input: "Bad" }),
    NoRepoRoot: new RepoError.NoRepoRoot({ start: "/tmp" }),
    UnknownTemplate: new RepoError.UnknownTemplate({
      template: "nope",
      available: ["pkg-effect"],
    }),
    PackageNotFound: new RepoError.PackageNotFound({ dir: "/repo/packages/x" }),
    AlreadyExists: new RepoError.AlreadyExists({ dir: "/repo/packages/x" }),
    ProtectedPackage: new RepoError.ProtectedPackage({ dir: "/repo/packages/repokit" }),
    HasDependents: new RepoError.HasDependents({
      packageName: "@repo/x",
      dependents: [{ path: "/repo/packages/y/package.json", field: "dependencies" }],
    }),
    ScopeUnset: new RepoError.ScopeUnset(),
    ScopeMismatch: new RepoError.ScopeMismatch({ configured: "@a", given: "@b" }),
    RefusedAlreadyPublic: new RepoError.RefusedAlreadyPublic({ dir: "/repo/packages/x" }),
    DependsOnPrivate: new RepoError.DependsOnPrivate({
      dir: "/repo/packages/x",
      dependencies: ["@repo/y"],
    }),
    MissingName: new RepoError.MissingName({ path: "/repo/packages/x/package.json" }),
    InvalidManifest: new RepoError.InvalidManifest({
      path: "/repo/package.json",
      issue: "bad",
    }),
    FileSystemFailed: new RepoError.FileSystemFailed({
      operation: "read",
      path: "/repo/x",
      cause: new Error("denied"),
    }),
    ProcessNotStarted: new RepoError.ProcessNotStarted({
      command: "vp install",
      cause: new Error("ENOENT"),
    }),
    ProcessExited: new RepoError.ProcessExited({ command: "vp install", exitCode: 1 }),
    UnexpectedOutput: new RepoError.UnexpectedOutput({ command: "pnpm ls", output: "?" }),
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
