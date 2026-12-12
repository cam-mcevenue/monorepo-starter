/**
 * A Repo that installs this Repo's Public packages the way another Repo would:
 * built, packed with pnpm, and installed from the tarballs into a throwaway Repo
 * outside this Repo, laid out as repokit expects.
 *
 * Inside this Repo every package runs from source through workspace links. Only
 * here do they run from `node_modules`, where Node won't strip types.
 *
 * The throwaway Repo and the tarballs live in temporary directories that go when
 * the layer's scope closes.
 *
 * @since 1.0.0
 */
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
 * How a process run in the throwaway Repo ended.
 *
 * @category models
 * @since 1.0.0
 */
export interface Ran {
  /** The code it exited with. */
  readonly exitCode: number;
  /** Everything it printed on stdout. */
  readonly stdout: string;
  /** Everything it printed on stderr. */
  readonly stderr: string;
}

/**
 * The shape of the `Consumer` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** The throwaway Repo's root. */
  readonly root: string;
  /** The names of the Public packages it installed. */
  readonly packages: ReadonlyArray<string>;
  /** Run the installed `rk` in the throwaway Repo, as a separate process. */
  readonly rk: (args: ReadonlyArray<string>) => Effect.Effect<Ran, StepFailed>;
  /**
   * Run `node` in the throwaway Repo, as a separate process: a script there
   * imports the Public packages as a CLI built on them does, with `effect`
   * and `@effect/platform-node` beside them.
   */
  readonly node: (args: ReadonlyArray<string>) => Effect.Effect<Ran, StepFailed>;
}

/**
 * The throwaway Repo, with the Public packages installed.
 *
 * **Example** (Running the installed `rk`)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Consumer from "@repo/release-check/Consumer"
 *
 * const help = Effect.gen(function* () {
 *   const consumer = yield* Consumer.Consumer
 *   const ran = yield* consumer.rk(["--help"])
 *   return ran.exitCode === 0
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Consumer extends Context.Service<Consumer, Service>()(
  "@repo/release-check/Consumer",
) {}

/**
 * A step of setting up the consumer that couldn't run or exited non-zero.
 *
 * @category errors
 * @since 1.0.0
 */
export class StepFailed extends Schema.TaggedError<StepFailed, { readonly brand: unique symbol }>()(
  "StepFailed",
  {
    /** The command line of the step, as typed. */
    step: Schema.String,
    /** The code it exited with, or none when it couldn't run. */
    exitCode: Schema.optional(Schema.Int),
    /** What it printed, or why it couldn't run. */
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

const Manifest = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  private: Schema.optional(Schema.Boolean),
});
const decodeManifest = Schema.decodeUnknownEffect(Schema.fromJsonString(Manifest));

interface Public {
  readonly name: string;
  readonly dir: string;
}

const collect = (stream: Stream.Stream<Uint8Array, PlatformError.PlatformError>) =>
  stream.pipe(Stream.decodeText(), Stream.mkString);

const labelOf = (command: ChildProcess.StandardCommand) =>
  [command.command, ...command.args.map(String)].join(" ");

/** Run a command to its end, collecting its output whatever its exit code. */
const ran = Effect.fnUntraced(function* (command: ChildProcess.StandardCommand) {
  return yield* Effect.scoped(
    Effect.gen(function* () {
      // A command is an effect: yielding it spawns the process.
      const handle = yield* command;
      const [stdout, stderr, exitCode] = yield* Effect.all(
        [collect(handle.stdout), collect(handle.stderr), handle.exitCode],
        { concurrency: 3 },
      );
      return { exitCode, stdout, stderr } satisfies Ran;
    }),
  ).pipe(
    Effect.mapError((cause) => new StepFailed({ step: labelOf(command), output: String(cause) })),
  );
});

/** Run one setup step, failing with its output when it exits non-zero. */
const run = Effect.fnUntraced(function* (command: ChildProcess.StandardCommand) {
  const result = yield* ran(command);
  if (result.exitCode !== 0) {
    return yield* new StepFailed({
      step: labelOf(command),
      exitCode: result.exitCode,
      output: `${result.stdout}${result.stderr}`,
    });
  }
  return result;
});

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
    yield* run(
      ChildProcess.make("pnpm", ["pack", "--pack-destination", destination], { cwd: pkg.dir }),
    );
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
 * tarball too, not to npm. `effect` and `@effect/platform-node` are
 * dependencies too, as they are of a CLI built on the Public packages.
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
        devDependencies: {
          ...byTarball,
          effect: "catalog:effect",
          "@effect/platform-node": "catalog:effect",
        },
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
      `    "@effect/platform-node": ${yaml(options.effectVersion)}`,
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

/**
 * Sets up the throwaway Repo: builds and packs the Public packages, lays out
 * the Repo, and installs them from the tarballs.
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = repoRoot(path);

  const packages = yield* publicPackages(root);
  const filters = packages.flatMap((pkg) => ["--filter", pkg.name]);
  yield* run(ChildProcess.make("pnpm", [...filters, "run", "build"], { cwd: root }));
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
  yield* run(ChildProcess.make("pnpm", ["install", "--prefer-offline"], { cwd: consumer }));

  const bin = path.join(consumer, "node_modules/.bin/rk");
  const inConsumer = (command: ChildProcess.StandardCommand) =>
    ran(command).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner));
  return Consumer.of({
    root: consumer,
    packages: packages.map((pkg) => pkg.name),
    rk: Effect.fn("Consumer.rk")(function* (args: ReadonlyArray<string>) {
      return yield* inConsumer(ChildProcess.make(bin, args, { cwd: consumer }));
    }),
    node: Effect.fn("Consumer.node")(function* (args: ReadonlyArray<string>) {
      return yield* inConsumer(ChildProcess.make("node", args, { cwd: consumer }));
    }),
  });
});

/**
 * The consumer, set up once and removed when the layer's scope closes.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.effect(Consumer, make);
