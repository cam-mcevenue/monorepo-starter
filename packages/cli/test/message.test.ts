import { describe, expect, it } from "@effect/vitest";
import * as Message from "@repo/cli/internal/message";

describe("message", () => {
  it("keeps emphasised parts apart, flattening nested messages and lists", () => {
    const names = Message.join(["a", "b"].map(Message.code), ", ");
    const message = Message.msg`pass ${Message.code("--yes")}, ${3} of ${names}`;
    expect(message.parts).toEqual([
      "pass ",
      { text: "--yes", style: "code" },
      ", ",
      "3",
      " of ",
      { text: "a", style: "code" },
      ", ",
      { text: "b", style: "code" },
    ]);
    expect(Message.plain(message)).toBe("pass --yes, 3 of a, b");
  });

  it("renders emphasis in cyan only when the terminal can colour", () => {
    const message = Message.msg`${Message.code("@acme/foo")} already exists`;
    expect(Message.render(message, { colors: false })).toBe("@acme/foo already exists");
    expect(Message.render(message, { colors: true })).toBe(
      "\x1b[36m@acme/foo\x1b[39m already exists",
    );
  });

  it("styles a status Message.tag's word, not its brackets, and a finding's file in yellow", () => {
    expect(
      Message.render(Message.msg`${Message.tag("Created", "success")} x`, { colors: true }),
    ).toBe("[\x1b[1m\x1b[32mCreated\x1b[39m\x1b[22m] x");
    expect(
      Message.render(Message.msg`[${Message.styled("a/package.json", "label")}]: y`, {
        colors: true,
      }),
    ).toBe("[\x1b[33ma/package.json\x1b[39m]: y");
    expect(
      Message.render(Message.msg`${Message.tag("Created", "success")} x`, { colors: false }),
    ).toBe("[Created] x");
  });

  it("escapes control characters from input, so a name cannot drive the terminal", () => {
    expect(Message.render(Message.msg`${Message.code("bad\x1b[2Jname")}`, { colors: true })).toBe(
      "\x1b[36mbad\\x1b[2Jname\x1b[39m",
    );
  });
});

describe("paths", () => {
  const message = Message.msg`${Message.path("/repo/packages/foo")} already exists`;

  it("keeps a path absolute until it is rendered relative to the root", () => {
    expect(Message.plain(message)).toBe("/repo/packages/foo already exists");
    expect(Message.plain(message, (path) => path.replace("/repo/", ""))).toBe(
      "packages/foo already exists",
    );
    expect(
      Message.render(message, { colors: true, relative: (path) => path.replace("/repo/", "") }),
    ).toBe("\x1b[36mpackages/foo\x1b[39m already exists");
  });
});
