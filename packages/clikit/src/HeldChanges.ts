/**
 * A run's held changes: what every Draft layer shares.
 *
 * A layer supplies only its `Files`: how it reads the files as they are, and
 * how it applies one change to them. `make` builds the rest of the Draft on
 * top, the same for every layer: the ordered list of held changes, reads that
 * see them, a rewrite of a file merged into its earlier write while nothing in
 * between touches it, the after-commit actions, and `commit`, which applies
 * the changes in order and removes the directories it copied when one fails.
 *
 * `layerMemory` is the layer whose files are held in memory, for tests.
 *
 * @since 1.0.0
 */
import { Cause, Data, Effect, Layer, Option, PlatformError, Ref } from "effect";
import type * as Change from "./Change.ts";
import * as Draft from "./Draft.ts";
import { DryRun } from "./DryRun.ts";

/**
 * One change a Draft holds, as a layer applies it. Every path is absolute.
 *
 * @category models
 * @since 1.0.0
 */
export type HeldChange = Data.TaggedEnum<{
  /** Write `contents` to the file at `path`, making the directories it needs. */
  Write: {
    readonly path: string;
    readonly contents: string;
    /** Whether the file wasn't there before the command, so the write creates it. */
    readonly created: boolean;
  };
  /**
   * Copy the file or directory at `from` to `to`, making the directories it
   * needs. Onto a directory, it merges into it, replacing files of the same name.
   */
  Copy: {
    readonly from: string;
    readonly to: string;
    /** Whether nothing was at `to` before the command, so a failed commit removes it. */
    readonly created: boolean;
  };
  /** Remove the file or directory at `path`, and all it holds, if it is there. */
  Remove: { readonly path: string };
}>;

/**
 * Constructors and matching for `HeldChange`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const HeldChange = Data.taggedEnum<HeldChange>();

/**
 * What a Draft layer supplies: how it reads the files as they are, outside the
 * Draft, and how it applies one held change to them. Reads fail as Effect's
 * `FileSystem` does, with a `NotFound` reason for nothing there; a directory
 * stays when what it held is removed, as on a disk.
 *
 * @category models
 * @since 1.0.0
 */
export interface Files {
  /** A file's text. */
  readonly readFileString: (path: string) => Effect.Effect<string, PlatformError.PlatformError>;
  /** Whether a file or directory is there. */
  readonly exists: (path: string) => Effect.Effect<boolean, PlatformError.PlatformError>;
  /** The names in a directory, in any order. */
  readonly readDirectory: (
    path: string,
  ) => Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError>;
  /** Applies one held change. */
  readonly apply: (change: HeldChange) => Effect.Effect<void, PlatformError.PlatformError>;
}

/** The reading half of `Files`: what the files look like at one point in the run. */
type Reads = Omit<Files, "apply">;

const isSeparator = (char: string | undefined) => char === "/" || char === "\\";

/** `path` is inside `dir`. */
const inside = (dir: string, path: string) =>
  path.length > dir.length && path.startsWith(dir) && isSeparator(path[dir.length]);

/** `path` is `dir` or inside it. */
const within = (dir: string, path: string) => path === dir || inside(dir, path);

/** The name in `dir` that leads to `path`, which is inside it: `a` for `dir/a/b/c`. */
const nameIn = (dir: string, path: string) => {
  const relative = path.slice(dir.length + 1);
  const end = relative.search(/[/\\]/);
  return end === -1 ? relative : relative.slice(0, end);
};

const withoutTrailingSeparator = (path: string) =>
  path.length > 1 && isSeparator(path.at(-1)) ? path.slice(0, -1) : path;

const notFound = (method: string, path: string) =>
  PlatformError.systemError({
    _tag: "NotFound",
    module: "Draft",
    method,
    pathOrDescriptor: path,
  });

/** A directory's names, or none when nothing is there. */
const listing = (reads: Reads, dir: string) =>
  reads.readDirectory(dir).pipe(
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
  );

/** A directory's names with `name` among them, the directory made when it isn't there. */
const listingWith = (reads: Reads, dir: string, name: string) =>
  Effect.map(listing(reads, dir), (names) => [...Option.getOrElse(names, () => []), name]);

/** The files as `earlier` reads them, with `change` applied. */
const overlay = (earlier: Reads, change: HeldChange): Reads =>
  HeldChange.$match(change, {
    Write: ({ path, contents }): Reads => ({
      readFileString: (p) => (p === path ? Effect.succeed(contents) : earlier.readFileString(p)),
      exists: (p) => (within(p, path) ? Effect.succeed(true) : earlier.exists(p)),
      readDirectory: (p) =>
        inside(p, path) ? listingWith(earlier, p, nameIn(p, path)) : earlier.readDirectory(p),
    }),
    Remove: ({ path }): Reads => ({
      readFileString: (p) =>
        within(path, p) ? notFound("readFileString", p) : earlier.readFileString(p),
      exists: (p) => (within(path, p) ? Effect.succeed(false) : earlier.exists(p)),
      readDirectory: (p) =>
        within(path, p)
          ? notFound("readDirectory", p)
          : inside(p, path) && nameIn(p, path) === path.slice(p.length + 1)
            ? Effect.map(earlier.readDirectory(p), (names) =>
                names.filter((name) => name !== nameIn(p, path)),
              )
            : earlier.readDirectory(p),
    }),
    Copy: ({ from, to }): Reads => {
      /** Where a path inside the copy comes from. */
      const source = (p: string) => `${from}${p.slice(to.length)}`;
      return {
        readFileString: (p) =>
          within(to, p)
            ? earlier
                .readFileString(source(p))
                .pipe(
                  Effect.catchReason("PlatformError", "NotFound", () => earlier.readFileString(p)),
                )
            : earlier.readFileString(p),
        exists: (p) =>
          within(to, p)
            ? Effect.flatMap(earlier.exists(source(p)), (copied) =>
                copied ? Effect.succeed(true) : earlier.exists(p),
              )
            : inside(p, to)
              ? Effect.succeed(true)
              : earlier.exists(p),
        readDirectory: (p) =>
          within(to, p)
            ? Effect.flatMap(
                Effect.all([listing(earlier, source(p)), listing(earlier, p)]),
                ([copied, there]) =>
                  Option.isNone(copied) && Option.isNone(there)
                    ? notFound("readDirectory", p)
                    : Effect.succeed([
                        ...Option.getOrElse(copied, () => []),
                        ...Option.getOrElse(there, () => []),
                      ]),
              )
            : inside(p, to)
              ? listingWith(earlier, p, nameIn(p, to))
              : earlier.readDirectory(p),
      };
    },
  });

/** Whether a held change reads or changes `path`, so a later write can't move before it. */
const touches = (change: HeldChange, path: string) =>
  HeldChange.$match(change, {
    Write: (write) => write.path === path,
    Remove: (remove) => within(remove.path, path),
    Copy: ({ from, to }) => within(from, path) || within(to, path),
  });

/**
 * `held` with `change` added: last, or for a rewrite of a file nothing has
 * touched since its last write, in that write's place.
 */
const placed = (held: ReadonlyArray<HeldChange>, change: HeldChange): ReadonlyArray<HeldChange> => {
  if (change._tag !== "Write") return [...held, change];
  const last = held.findLastIndex((earlier) => touches(earlier, change.path));
  return held[last]?._tag === "Write" ? held.with(last, change) : [...held, change];
};

const changeOf = HeldChange.$match({
  Write: ({ path, created }): Change.Change => ({ _tag: created ? "Create" : "Update", path }),
  Copy: ({ from, to }): Change.Change => ({ _tag: "Copy", from, to }),
  Remove: ({ path }): Change.Change => ({ _tag: "Remove", path }),
});

type Action = Data.TaggedEnum<{
  /** One `commit` runs. */
  Run: { readonly label: string; readonly run: Effect.Effect<void, Cause.YieldableError> };
  /** One left for the user to run. */
  LeftToUser: { readonly label: string };
}>;
const Action = Data.taggedEnum<Action>();

interface State {
  readonly held: ReadonlyArray<HeldChange>;
  readonly actions: ReadonlyArray<Action>;
}

const empty: State = { held: [], actions: [] };

/**
 * A Draft over `files`: its reads see the run's held changes, falling through
 * to `files`, and its commit applies them through `files.apply`.
 *
 * **Example** (A Draft layer over a store of one's own)
 *
 * ```ts
 * import { Effect, Layer } from "effect"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as HeldChanges from "@camocado/clikit/HeldChanges"
 *
 * declare const files: HeldChanges.Files
 *
 * const layer = Layer.effect(Draft.Draft, HeldChanges.make(files))
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.fnUntraced(function* (files: Files) {
  const state = yield* Ref.make<State>(empty);
  /** The files as this run has left them. */
  const view = Effect.map(Ref.get(state), (s) => s.held.reduce(overlay, files));

  const hold = (change: HeldChange) =>
    Ref.update(state, (s) => ({ ...s, held: placed(s.held, change) }));

  const queue = (action: Action) =>
    Ref.update(state, (s) => ({ ...s, actions: [...s.actions, action] }));

  /** Applies `held` in order; when one fails, removes the new directories it copied. */
  const apply = Effect.fnUntraced(function* (held: ReadonlyArray<HeldChange>) {
    const copied = yield* Ref.make<ReadonlyArray<string>>([]);
    const undoCopies = Effect.flatMap(Ref.get(copied), (dirs) =>
      Effect.forEach(
        dirs.toReversed(),
        (path) => files.apply(HeldChange.Remove({ path })).pipe(Effect.ignore),
        { discard: true },
      ),
    );
    yield* Effect.forEach(
      held,
      (change) =>
        Effect.andThen(
          change._tag === "Copy" && change.created
            ? Ref.update(copied, (dirs) => [...dirs, change.to])
            : Effect.void,
          files.apply(change),
        ),
      { discard: true },
    ).pipe(Effect.onError(() => undoCopies));
  });

  return Draft.Draft.of({
    readFileString: Effect.fn("Draft.readFileString")(function* (path: string) {
      return yield* (yield* view).readFileString(withoutTrailingSeparator(path));
    }),
    exists: Effect.fn("Draft.exists")(function* (path: string) {
      return yield* (yield* view).exists(withoutTrailingSeparator(path));
    }),
    readDirectory: Effect.fn("Draft.readDirectory")(function* (path: string) {
      const names = yield* (yield* view).readDirectory(withoutTrailingSeparator(path));
      return [...new Set(names)].sort();
    }),
    writeFileString: Effect.fn("Draft.writeFileString")(function* (path: string, contents: string) {
      const file = withoutTrailingSeparator(path);
      const now = yield* (yield* view)
        .readFileString(file)
        .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.undefined));
      if (now !== contents) {
        const created = !(yield* files.exists(file));
        yield* hold(HeldChange.Write({ path: file, contents, created }));
      }
    }),
    copy: Effect.fn("Draft.copy")(function* (from: string, to: string) {
      const source = withoutTrailingSeparator(from);
      const target = withoutTrailingSeparator(to);
      if (!(yield* (yield* view).exists(source))) {
        return yield* notFound("copy", from);
      }
      const created = !(yield* files.exists(target));
      yield* hold(HeldChange.Copy({ from: source, to: target, created }));
    }),
    remove: Effect.fn("Draft.remove")(function* (path: string) {
      const target = withoutTrailingSeparator(path);
      if (yield* (yield* view).exists(target)) {
        yield* hold(HeldChange.Remove({ path: target }));
      }
    }),
    afterCommitAction: Effect.fn("Draft.afterCommitAction")(function* <
      E extends Cause.YieldableError,
      R,
    >(
      label: string,
      action: Effect.Effect<void, E, R>,
      options: { readonly leaveToUser?: boolean } = {},
    ) {
      const context = yield* Effect.context<R>();
      yield* queue(
        options.leaveToUser === true
          ? Action.LeftToUser({ label })
          : Action.Run({ label, run: Effect.provideContext(action, context) }),
      );
    }),
    commit: Effect.gen(function* () {
      const dryRun = yield* DryRun;
      const { held, actions } = yield* Ref.getAndSet(state, empty);
      const runs = actions.filter(Action.$is("Run"));
      if (!dryRun) {
        yield* apply(held);
        yield* Effect.forEach(runs, (action) => action.run, { discard: true });
      }
      return {
        dryRun,
        changes: held.map(changeOf),
        runs: runs.map((action) => action.label),
        userRuns: actions.filter(Action.$is("LeftToUser")).map((action) => action.label),
      } satisfies Draft.Committed;
    }).pipe(Effect.withSpan("Draft.commit")),
  });
});

/** Every directory above `path`, nearest first, up to the root. */
const parentsOf = (path: string): ReadonlyArray<string> => {
  const separator = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (separator === -1) return [];
  if (separator === 0) return path.length > 1 ? [path.slice(0, 1)] : [];
  const parent = path.slice(0, separator);
  return [parent, ...parentsOf(parent)];
};

interface Memory {
  readonly files: ReadonlyMap<string, string>;
  /** Every directory: those holding a file, and those a change left empty. */
  readonly dirs: ReadonlySet<string>;
}

const applyInMemory = (memory: Memory, change: HeldChange): Memory =>
  HeldChange.$match(change, {
    Write: ({ path, contents }) => ({
      files: new Map(memory.files).set(path, contents),
      dirs: new Set([...memory.dirs, ...parentsOf(path)]),
    }),
    Remove: ({ path }) => ({
      files: new Map([...memory.files].filter(([file]) => !within(path, file))),
      dirs: new Set([...memory.dirs].filter((dir) => !within(path, dir))),
    }),
    Copy: ({ from, to }) => {
      const moved = (path: string) => `${to}${path.slice(from.length)}`;
      return {
        files: new Map([
          ...memory.files,
          ...[...memory.files]
            .filter(([file]) => within(from, file))
            .map(([file, contents]): [string, string] => [moved(file), contents]),
        ]),
        dirs: new Set([
          ...memory.dirs,
          ...parentsOf(to),
          ...[...memory.dirs].filter((dir) => within(from, dir)).map(moved),
        ]),
      };
    },
  });

const makeMemory = Effect.fnUntraced(function* (initial: Readonly<Record<string, string>>) {
  const files = new Map(Object.entries(initial));
  const memory = yield* Ref.make<Memory>({
    files,
    dirs: new Set([...files.keys()].flatMap(parentsOf)),
  });
  return yield* make({
    readFileString: (path) =>
      Effect.flatMap(Ref.get(memory), ({ files }) => {
        const contents = files.get(path);
        return contents === undefined ? notFound("readFileString", path) : Effect.succeed(contents);
      }),
    exists: (path) =>
      Effect.map(Ref.get(memory), ({ files, dirs }) => files.has(path) || dirs.has(path)),
    readDirectory: (path) =>
      Effect.flatMap(Ref.get(memory), ({ files, dirs }) =>
        dirs.has(path)
          ? Effect.succeed(
              [...files.keys(), ...dirs]
                .filter((entry) => inside(path, entry))
                .map((entry) => nameIn(path, entry)),
            )
          : notFound("readDirectory", path),
      ),
    apply: (change) => Ref.update(memory, (now) => applyInMemory(now, change)),
  });
});

/**
 * A Draft over files held in memory, for tests: `files` maps each absolute
 * path to its text, and the directories holding them are there too.
 *
 * **Details**
 *
 * A commit applies the changes to those files, so later reads see them. A
 * directory stays when what it held is removed, as on a disk.
 *
 * **Example** (A test's Draft)
 *
 * ```ts
 * import * as HeldChanges from "@camocado/clikit/HeldChanges"
 *
 * const layer = HeldChanges.layerMemory({ files: { "/repo/README.md": "# Repo" } })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layerMemory = (options: {
  /** Each absolute path, mapped to the file's text. */
  readonly files: Readonly<Record<string, string>>;
}) => Layer.effect(Draft.Draft, makeMemory(options.files));
