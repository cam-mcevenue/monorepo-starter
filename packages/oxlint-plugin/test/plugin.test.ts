import { describe, expect, it } from "@effect/vitest";
import plugin from "@repo/oxlint-plugin";

describe("the repo plugin", () => {
  it("is named repo and carries both rules", () => {
    expect(plugin.meta?.name).toBe("repo");
    expect(Object.keys(plugin.rules).sort()).toEqual([
      "no-relative-package-imports",
      "no-undeclared-workspace-imports",
    ]);
  });
});

/**
 * Guards the package boundary: `src/internal` must stay unreachable from
 * outside. If the `exports` map ever stops blocking it, this suppression
 * becomes unused and `vpr check` fails. Type-only, so nothing resolves at runtime.
 */
// @ts-expect-error internals are not importable across the package boundary
export type BoundaryGuard = typeof import("@repo/oxlint-plugin/internal/packages");
