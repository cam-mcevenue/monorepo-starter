import { createRequire } from "node:module";
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  type PlatformError,
  Schema,
  Stream,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/**
 * A Repo that installs this Repo's Public packages the way another Repo
 * would: built, packed with pnpm, and installed from the tarballs into a
 * throwaway Repo outside this Repo, laid out as repokit expects. Inside
 * this Repo every package runs from source through workspace links; only here
 * do they run from `node_modules`, where Node won't strip types.
 *
 * The throwaway Repo and the tarballs live in temporary directories that go
 * when the layer's scope closes.
 */

/** How a process run in the throwaway Repo ended. */
export interface Ran {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface Service {
  /** The throwaway Repo's root. */
  readonly root: string;
  /** The names of the Public packages it installed. */
  readonly packages: ReadonlyArray<string>;
  /** Run the installed `rk` in the throwaway Repo, as a separate process. */
  readonly rk: (args: ReadonlyArray<string>) => Effect.Effect<Ran, StepFailed>;
}

export class Consumer extends Context.Service<Consumer, Service>()(
  "@repo/release-check/Consumer",
) {}

/** A step of setting up the consumer that couldn't run or exited non-zero. */
export class StepFailed extends Schema.TaggedError<StepFailed, { readonly brand: unique symbol }>()(
  "StepFailed",
  {
    step: Schema.String,
    exitCode: Schema.optional(Schema.Int),
    output: Schema.String,
  },
) {
  override get message() {
    const how = this.exitCode === undefined ? "couldn't run" : `exited ${this.exitCode}`;
    return `${this.step} ${how}\n${this.output}`;
  }
}

/** The private scope the throwaway Repo names its own packages under. */
const CONSUMER_SCOPE = "@acme";

/** The fields of a member's manifest this reads. */
const Manifest = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  private: Schema.optional(Schema.Boolean),
});
const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest));

/** A Public package of this Repo. */
interface Public {
  readonly name: string;
  readonly dir: string;
}

const collect = (stream: Stream.Stream<Uint8Array, PlatformError.PlatformError>) =>
  stream.pipe(Stream.decodeText(), Stream.mkString);

/** A process to run in `cwd`. */
interface Invocation {
  readonly cwd: string;
  readonly command: string;
  readonly args: ReadonlyArray<string>;
}

const labelOf = (invocation: Invocation) => [invocation.command, ...invocation.args].join(" ");

/** Run a process to its end, collecting its output whatever its exit code. */
const ran = Effect.fnUntraced(function* (invocation: Invocation) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const step = labelOf(invocation);
  const command = ChildProcess.make(invocation.command, invocation.args, { cwd: invocation.cwd });
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(command);
      const [stdout, stderr, exitCode] = yield* Effect.all(
        [collect(handle.stdout), collect(handle.stderr), handle.exitCode],
        { concurrency: 3 },
      );
      return { exitCode, stdout, stderr } satisfies Ran;
    }),
  ).pipe(Effect.mapError((cause) => new StepFailed({ step, output: String(cause) })));
});

/** Run one setup step, failing with its output when it exits non-zero. */
const run = Effect.fnUntraced(function* (invocation: Invocation) {
  const result = yield* ran(invocation);
  if (result.exitCode !== 0) {
    return yield* new StepFailed({
      step: labelOf(invocation),
      exitCode: result.exitCode,
      output: `${result.stdout}${result.stderr}`,
    });
  }
  return result;
});

/** Every package in `packages/` that isn't private. */
const publicPackages = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const packagesDir = path.join(root, "packages");
  const found: Array<Public> = [];
  for (const entry of (yield* fs.readDirectory(packagesDir)).toSorted()) {
    const dir = path.join(packagesDir, entry);
    const file = path.join(dir, "package.json");
    if (!(yield* fs.exists(file))) {
      continue;
    }
    const manifest = yield* decodeManifest(yield* fs.readFileString(file));
    if (manifest.private !== true) {
      found.push({ name: manifest.name, dir });
    }
  }
  return found;
});

/** Pack each package with pnpm, which applies `publishConfig` and rewrites ranges. */
const pack = Effect.fnUntraced(function* (packages: ReadonlyArray<Public>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const packs = yield* fs.makeTempDirectoryScoped({ prefix: "release-check-packs-" });
  const tarballs = new Map<string, string>();
  for (const [index, pkg] of packages.entries()) {
    // One directory per package, so its tarball is the only file there.
    const destination = path.join(packs, String(index));
    yield* fs.makeDirectory(destination);
    yield* run({
      cwd: pkg.dir,
      command: "pnpm",
      args: ["pack", "--pack-destination", destination],
    });
    const [tarball] = yield* fs.readDirectory(destination);
    if (tarball === undefined) {
      return yield* new StepFailed({ step: `pnpm pack in ${pkg.dir}`, output: "no tarball" });
    }
    tarballs.set(pkg.name, path.join(destination, tarball));
  }
  return tarballs;
});

/**
 * The files of a Repo in the layout repokit expects: `packages/*`, a root
 * `tsconfig.base.json`, the `effect` and `tooling` catalogs, and the
 * `"repokit"` settings block. Each Public package is a dependency, and an
 * override, by its tarball, so one depending on another resolves to the
 * tarball too, not to npm.
 */
const layoutFiles = (options: {
  readonly tarballs: ReadonlyMap<string, string>;
  readonly effectVersion: string;
}): Record<string, string> => {
  const byTarball = Object.fromEntries(
    [...options.tarballs].map(([name, file]) => [name, `file:${file}`]),
  );
  // JSON is YAML, so every value is written as JSON.
  const yaml = (value: unknown) => JSON.stringify(value);
  return {
    "package.json": `${JSON.stringify(
      {
        name: "consumer",
        version: "0.0.0",
        private: true,
        type: "module",
        devDependencies: byTarball,
        repokit: { privateScope: CONSUMER_SCOPE },
      },
      null,
      2,
    )}\n`,
    "pnpm-workspace.yaml": [
      "packages:",
      `  - ${yaml("packages/*")}`,
      "catalogs:",
      "  effect:",
      `    effect: ${yaml(options.effectVersion)}`,
      `    "@effect/vitest": ${yaml(options.effectVersion)}`,
      "  tooling: {}",
      `overrides: ${yaml(byTarball)}`,
      "",
    ].join("\n"),
    "tsconfig.base.json": `${JSON.stringify({ compilerOptions: { strict: true } }, null, 2)}\n`,
    "packages/.gitkeep": "",
  };
};

/** This Repo's root: this module is at `packages/release-check/src`. */
const repoRoot = (path: Path.Path) => path.resolve(import.meta.dirname, "../../..");

export const make = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = repoRoot(path);

  const packages = yield* publicPackages(root);
  yield* run({
    cwd: root,
    command: "pnpm",
    args: [...packages.flatMap((pkg) => ["--filter", pkg.name]), "run", "build"],
  });
  const tarballs = yield* pack(packages);

  // The throwaway Repo's catalog pins the effect this Repo runs on.
  const effectManifest = createRequire(import.meta.url).resolve("effect/package.json");
  const effectVersion = (yield* decodeManifest(yield* fs.readFileString(effectManifest))).version;

  const consumer = yield* fs.makeTempDirectoryScoped({ prefix: "release-check-repo-" });
  for (const [file, contents] of Object.entries(layoutFiles({ tarballs, effectVersion }))) {
    const full = path.join(consumer, file);
    yield* fs.makeDirectory(path.dirname(full), { recursive: true });
    yield* fs.writeFileString(full, contents);
  }
  yield* run({ cwd: consumer, command: "pnpm", args: ["install", "--prefer-offline"] });

  const bin = path.join(consumer, "node_modules/.bin/rk");
  return Consumer.of({
    root: consumer,
    packages: packages.map((pkg) => pkg.name),
    rk: Effect.fn("Consumer.rk")(function* (args: ReadonlyArray<string>) {
      return yield* ran({ cwd: consumer, command: bin, args }).pipe(
        Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      );
    }),
  });
});

/** The consumer, set up once and removed when the layer's scope closes. */
export const layer = Layer.effect(Consumer, make);
