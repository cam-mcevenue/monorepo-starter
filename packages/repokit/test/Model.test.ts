import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import * as Model from "@camocado/repokit/Model";

describe("Model.decodePackageName", () => {
  it.effect("rejects a name that is not kebab-case, keeping the input as given", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(Model.decodePackageName("My_Package"));
      expect(error._tag).toBe("InvalidName");
      expect(error.input).toBe("My_Package");
    }),
  );

  it.effect("trims before validating, the same for an argument as for a prompt answer", () =>
    Effect.gen(function* () {
      expect(yield* Model.decodePackageName("  my-package \n")).toBe("my-package");
    }),
  );
});

describe("Model.decodeScope", () => {
  it.effect("adds the @ when it was left off, and trims", () =>
    Effect.gen(function* () {
      expect(yield* Model.decodeScope(" acme ")).toBe("@acme");
      expect(yield* Model.decodeScope("@acme-labs")).toBe("@acme-labs");
    }),
  );

  it.effect("rejects a scope npm would not accept", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(Model.decodeScope("@Acme Labs"));
      expect(error).toMatchObject({ _tag: "InvalidScope", input: "@Acme Labs" });
    }),
  );
});

describe("Model.decodeNewPackageName", () => {
  it.effect("splits a package.json name into its scope and its directory name, trimming it", () =>
    Effect.gen(function* () {
      expect(yield* Model.decodeNewPackageName(" @acme/widget ")).toEqual({
        scope: "@acme",
        name: "widget",
      });
    }),
  );

  it.effect("rejects a name without a scope, or with a bad one, keeping the input as given", () =>
    Effect.gen(function* () {
      for (const input of ["widget", "@Acme/widget", "@acme/My_Widget", "@acme/", "acme/widget"]) {
        const error = yield* Effect.flip(Model.decodeNewPackageName(input));
        expect(error).toMatchObject({ _tag: "InvalidName", input });
      }
    }),
  );
});

describe("Model.decodePackageRef", () => {
  it.effect("trims a package.json name, and rejects one with nothing left", () =>
    Effect.gen(function* () {
      expect(yield* Model.decodePackageRef(" @acme/widget ")).toBe("@acme/widget");
      const error = yield* Effect.flip(Model.decodePackageRef("   "));
      expect(error).toMatchObject({ _tag: "InvalidName", input: "   " });
    }),
  );
});
