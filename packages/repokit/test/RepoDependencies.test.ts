import { describe, expect, it } from "@effect/vitest";
import { Effect, Path, Schema } from "effect";
import * as Manifest from "@camocado/repokit/Manifest";
import type * as Snapshot from "@camocado/repokit/Snapshot";
import * as RepoDependencies from "#src/internal/repo-dependencies";

/** A Repo at `/repo` with a member per manifest, keyed by its directory. */
const repo = (manifests: Record<string, Manifest.JsonObject>): Snapshot.Snapshot => ({
  root: "/repo",
  members: [["", { name: "monorepo", private: true }] as const, ...Object.entries(manifests)].map(
    ([dir, json]) => ({
      dir: dir === "" ? "/repo" : `/repo/${dir}`,
      kind:
        dir === ""
          ? "root"
          : dir.startsWith("packages/repokit/templates/")
            ? "template"
            : "package",
      json,
      manifest: Schema.decodeSync(Manifest.Manifest)(json),
      buildConfig: undefined,
    }),
  ),
  fragments: { buildConfig: "{}", manifest: {} },
});

const snapshot = repo({
  "packages/a": { name: "@repo/a", devDependencies: { "@repo/b": "workspace:*", zod: "^4.0.0" } },
  "packages/b": { name: "@repo/b" },
  "packages/c": { name: "@repo/c" },
  "apps/web": { name: "@repo/web", dependencies: { "@repo/gone": "workspace:*" } },
  "packages/repokit/templates/pkg-effect": { name: "@repo/pkg-effect" },
  scratchpad: { name: "scratchpad" },
});

/** Run `f` with the path service, as the planners are. */
const withPath = <A, E>(f: (path: Path.Path) => Effect.Effect<A, E>) =>
  Effect.flatMap(Path.Path, f).pipe(Effect.provide(Path.layer));
const choices = <A, E>(effect: Effect.Effect<A, E>) => Effect.runSync(effect);
const failure = <A, E>(effect: Effect.Effect<A, E>) => Effect.runSync(Effect.flip(effect));

describe("the names each side of a Repo dependency offers", () => {
  it("targets are the packages in apps/ and packages/, sorted; never a template or the root", () => {
    const names = choices(
      withPath((p) =>
        Effect.succeed(
          RepoDependencies.namedOn({ snapshot, path: p, side: "target" }).map(({ name }) => name),
        ),
      ),
    );
    expect(names).toEqual(["@repo/a", "@repo/b", "@repo/c", "@repo/web"]);
  });

  it("dep add offers packages/ but the target and what is already in the field", () => {
    const add = (target: string, field: "dependencies" | "devDependencies") =>
      choices(withPath((p) => RepoDependencies.addChoices({ snapshot, path: p, target, field })));
    expect(add("@repo/a", "devDependencies")).toEqual(["@repo/c"]);
    expect(add("@repo/a", "dependencies")).toEqual(["@repo/b", "@repo/c"]);
    expect(add("@repo/web", "dependencies")).toEqual(["@repo/a", "@repo/b", "@repo/c"]);
  });

  it("dep rm offers the target's Repo dependencies, those no package has included", () => {
    const rm = (target: string) =>
      choices(withPath((p) => RepoDependencies.removeChoices({ snapshot, path: p, target })));
    expect(rm("@repo/a")).toEqual(["@repo/b"]);
    expect(rm("@repo/web")).toEqual(["@repo/gone"]);
  });

  it("an unknown target fails before anything is offered", () => {
    const error = failure(
      withPath((p) =>
        RepoDependencies.removeChoices({ snapshot, path: p, target: "@repo/pkg-effect" }),
      ),
    );
    expect(error).toMatchObject({ _tag: "UnknownPackage", packageName: "@repo/pkg-effect" });
  });
});
