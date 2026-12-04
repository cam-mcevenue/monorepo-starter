import { describe, expect, it } from "@effect/vitest";
import { Predicate, Runtime } from "effect";
import * as RepoCliError from "@repo/cli/RepoCliError";

/**
 * The error module is the contract for every failure the CLI reports: each
 * class is in the union `Failure.error` is decoded with, and each says which
 * exit code it ends the run with.
 */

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

  it.each(errorClasses)("$name declares exit code 1, 2 or 3", ({ value }) => {
    expect([1, 2, 3]).toContain(Runtime.getErrorExitCode(value.prototype));
  });

  it.each([
    { name: "PackageNotFound", code: 1 },
    { name: "UnknownTemplate", code: 1 },
    { name: "ScopeMismatch", code: 1 },
    { name: "NoWorkspaceRoot", code: 1 },
    { name: "OutOfSync", code: 1 },
    { name: "MissingInput", code: 2 },
    { name: "InvalidName", code: 2 },
    { name: "ConflictingFlags", code: 2 },
    { name: "UsageError", code: 2 },
    { name: "FileSystemFailure", code: 3 },
    { name: "ProcessFailure", code: 3 },
  ])("$name exits with $code", ({ name, code }) => {
    const found = errorClasses.find((error) => error.name === name);
    expect(found && Runtime.getErrorExitCode(found.value.prototype)).toBe(code);
  });
});
