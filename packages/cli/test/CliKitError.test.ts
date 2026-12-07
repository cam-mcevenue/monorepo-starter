import { describe, expect, it } from "@effect/vitest";
import { Runtime, Schema } from "effect";
import * as CliKitError from "@repo/cli/CliKitError";
import * as Message from "@repo/cli/Message";

/**
 * CliKit's wrappers: one per exit kind, over Effect's own error class. An
 * error made with one exits with its kind's code, says which kind it is, and
 * has its styled `text` as its plain `message`.
 */

class Refused extends CliKitError.refused(
  Schema.TaggedError<Refused, { readonly brand: unique symbol }>()("Refused", {
    dir: Schema.String,
  }),
) {
  get text() {
    return Message.msg`${Message.path(this.dir)} already exists`;
  }
}

class Usage extends CliKitError.usage(
  Schema.TaggedError<Usage, { readonly brand: unique symbol }>()("Usage", {}),
) {
  get text() {
    return Message.msg`bad command line`;
  }
}

class Broken extends CliKitError.broken(
  Schema.TaggedError<Broken, { readonly brand: unique symbol }>()("Broken", {}),
) {
  get text() {
    return Message.msg`something underneath failed`;
  }
}

class Cancelled extends CliKitError.cancelled(
  Schema.TaggedError<Cancelled, { readonly brand: unique symbol }>()("Cancelled", {}),
) {
  get text() {
    return Message.msg`Cancelled.`;
  }
}

// @ts-expect-error a wrapped error must say its sentence, as `text`
class Silent extends CliKitError.refused(
  Schema.TaggedError<Silent, { readonly brand: unique symbol }>()("Silent", {}),
) {}
export type SilentIsRefused = Silent;

describe("CliKitError", () => {
  it.each([
    { error: new Usage(), kind: "usage", code: 2 },
    { error: new Refused({ dir: "/repo/x" }), kind: "refused", code: 1 },
    { error: new Broken(), kind: "broken", code: 3 },
    { error: new Cancelled(), kind: "cancelled", code: 130 },
  ])("a $kind error exits with $code and says its kind", ({ error, kind, code }) => {
    expect(error.kind).toBe(kind);
    expect(Runtime.getErrorExitCode(error)).toBe(code);
  });

  it("an error's message is its text, plain, with paths absolute", () => {
    expect(new Refused({ dir: "/repo/x" }).message).toBe("/repo/x already exists");
  });

  it("a wrapped error is still its own tagged class", () => {
    const error = new Refused({ dir: "/repo/x" });
    expect(error._tag).toBe("Refused");
    expect(error).toBeInstanceOf(Refused);
    expect(Schema.is(Refused)(error)).toBe(true);
  });

  it("tells a wrapped error from any other", () => {
    expect(CliKitError.isCliKitError(new Usage())).toBe(true);
    expect(CliKitError.isCliKitError(new Error("plain"))).toBe(false);
  });
});
