import { describe, expect, it } from "@effect/vitest";
import { Predicate, Runtime } from "effect";
import { CliError } from "effect/cli";
import * as CliKitError from "@camocado/clikit/CliKitError";

/** CliKit's own errors are part of its contract, shaped like Effect's `CliError`s. */

/**
 * Guards the package boundary: CliKit's `internal` must stay unreachable from
 * outside. If the `exports` map ever stops blocking it, this suppression
 * becomes unused and `vpr check` fails. Type-only, so nothing resolves at runtime.
 */
// @ts-expect-error internals are not importable across the package boundary
export type BoundaryGuard = typeof import("@camocado/clikit/internal/arguments");

const missingInput = new CliKitError.MissingInput({
  param: "template",
  kind: "flag",
  usage: "tool add x --template <template>",
  available: ["a", "b"],
});
const emptyChoices = new CliKitError.EmptyChoices({ what: "templates" });

describe("CliKit's own errors", () => {
  it("are exactly MissingInput and EmptyChoices", () => {
    const errors = Object.entries(CliKitError).flatMap(([name, value]) =>
      Predicate.isFunction(value) && value.prototype instanceof Error ? [name] : [],
    );
    expect(errors.sort()).toEqual(["EmptyChoices", "MissingInput"]);
  });

  it.each([missingInput, emptyChoices])("$_tag is recognised by isCliKitError", (error) => {
    expect(CliKitError.isCliKitError(error)).toBe(true);
  });

  it("isCliKitError rejects any other error", () => {
    expect(CliKitError.isCliKitError(new Error("no"))).toBe(false);
  });

  it.each([missingInput, emptyChoices])("$_tag exits 1", (error) => {
    expect(Runtime.getErrorExitCode(error)).toBe(1);
  });

  it.each([missingInput, emptyChoices])("$_tag gives its message to Effect to print", (error) => {
    expect(CliError.getUserMessage(error)).toBe(error.message);
  });

  it("MissingInput names the flag, the values to choose from and the command to run", () => {
    expect(missingInput.message).toBe(
      "no prompt can be answered here, so pass --template. Available: a, b\n  tool add x --template <template>",
    );
  });

  it("EmptyChoices names what was looked for", () => {
    expect(emptyChoices.message).toBe("No templates found");
  });
});
