import { describe, expect, it } from "@effect/vitest";
import plugin, { recommended } from "@camocado/oxlint";

const RULES = ["no-extraneous-dependencies", "no-private-imports", "no-relative-package-imports"];

describe("the repokit plugin", () => {
  it("is named repokit and carries every rule", () => {
    expect(plugin.meta?.name).toBe("repokit");
    expect(Object.keys(plugin.rules).sort()).toEqual(RULES);
  });

  it("recommended loads this package as repokit and turns every rule on", () => {
    // An empty list, so extending it never changes which built-in plugins a Repo has on.
    expect(recommended.plugins).toEqual([]);
    expect(recommended.jsPlugins).toEqual([{ name: "repokit", specifier: "@camocado/oxlint" }]);
    expect(recommended.rules).toEqual(
      Object.fromEntries(RULES.map((rule) => [`repokit/${rule}`, "error"])),
    );
  });
});

/**
 * Guards the package boundary: `src/internal` must stay unreachable from
 * outside. If the `exports` map ever stops blocking it, this suppression
 * becomes unused and `vpr check` fails. Type-only, so nothing resolves at runtime.
 */
// @ts-expect-error internals are not importable across the package boundary
export type BoundaryGuard = typeof import("@camocado/oxlint/internal/packages");
