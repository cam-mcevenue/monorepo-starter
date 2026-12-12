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
 * `TestDraft.layer`, in `@camocado/clikit/testing`, is the layer whose files
 * are held in memory.
 *
 * @since 1.0.0
 */
import { Cause, Data, Effect, Option, PlatformError, Ref } from "effect";
import type * as Change from "./Change.ts";
import * as Draft from "./Draft.ts";
import { DryRun } from "./DryRun.ts";
import {
  isChild,
  isInside,
  isWithin,
  nameIn,
  notFound,
  parentsOf,
  withoutTrailingSeparator,
} from "./internal/paths.ts";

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
  Copy: { readonly from: string; readonly to: string };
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

/** Recovers from nothing being there with `orElse`; any other failure passes through. */
const ifNotFound =
  <B, E2, R2>(orElse: () => Effect.Effect<B, E2, R2>) =>
  <A, R>(self: Effect.Effect<A, PlatformError.PlatformError, R>) =>
    Effect.catchReason(self, "PlatformError", "NotFound", orElse);

/** A directory's names, or none when nothing is there. */
const listing = (reads: Reads, dir: string) =>
  reads.readDirectory(dir).pipe(
    Effect.asSome,
    ifNotFound(() => Effect.succeedNone),
  );

/** A directory's names with `name` among them, the directory made when it isn't there. */
const listingWith = (options: {
  readonly reads: Reads;
  readonly dir: string;
  readonly name: string;
}) =>
  Effect.map(listing(options.reads, options.dir), (names) => [
    ...Option.getOrElse(names, () => []),
    options.name,
  ]);

/** The files as `earlier` reads them, with `change` applied. */
const overlay = (earlier: Reads, change: HeldChange): Reads =>
  HeldChange.$match(change, {
    Write: ({ path, contents }): Reads => ({
      readFileString: (p) => (p === path ? Effect.succeed(contents) : earlier.readFileString(p)),
      exists: (p) => (isWithin({ dir: p, path }) ? Effect.succeed(true) : earlier.exists(p)),
      readDirectory: (p) =>
        isInside({ dir: p, path })
          ? listingWith({ reads: earlier, dir: p, name: nameIn({ dir: p, path }) })
          : earlier.readDirectory(p),
    }),
    Remove: ({ path }): Reads => ({
      readFileString: (p) =>
        isWithin({ dir: path, path: p })
          ? notFound({ method: "readFileString", path: p })
          : earlier.readFileString(p),
      exists: (p) => (isWithin({ dir: path, path: p }) ? Effect.succeed(false) : earlier.exists(p)),
      readDirectory: (p) =>
        isWithin({ dir: path, path: p })
          ? notFound({ method: "readDirectory", path: p })
          : isChild({ dir: p, path })
            ? Effect.map(earlier.readDirectory(p), (names) =>
                names.filter((name) => name !== nameIn({ dir: p, path })),
              )
            : earlier.readDirectory(p),
    }),
    Copy: ({ from, to }): Reads => {
      /** Where a path inside the copy comes from. */
      const source = (p: string) => `${from}${p.slice(to.length)}`;
      const isCopied = (p: string) => isWithin({ dir: to, path: p });
      return {
        readFileString: (p) =>
          isCopied(p)
            ? earlier.readFileString(source(p)).pipe(ifNotFound(() => earlier.readFileString(p)))
            : earlier.readFileString(p),
        exists: (p) =>
          isCopied(p)
            ? Effect.flatMap(earlier.exists(source(p)), (copied) =>
                copied ? Effect.succeed(true) : earlier.exists(p),
              )
            : isInside({ dir: p, path: to })
              ? Effect.succeed(true)
              : earlier.exists(p),
        readDirectory: (p) =>
          isCopied(p)
            ? Effect.flatMap(
                Effect.all([listing(earlier, source(p)), listing(earlier, p)]),
                ([copied, there]) =>
                  Option.isNone(copied) && Option.isNone(there)
                    ? notFound({ method: "readDirectory", path: p })
                    : Effect.succeed([
                        ...Option.getOrElse(copied, () => []),
                        ...Option.getOrElse(there, () => []),
                      ]),
              )
            : isInside({ dir: p, path: to })
              ? listingWith({ reads: earlier, dir: p, name: nameIn({ dir: p, path: to }) })
              : earlier.readDirectory(p),
      };
    },
  });

/** Whether a held change reads or changes `path`, so a later write can't move before it. */
const touches = (change: HeldChange, path: string) =>
  HeldChange.$match(change, {
    Write: (write) => write.path === path,
    Remove: (remove) => isWithin({ dir: remove.path, path }),
    Copy: ({ from, to }) => isWithin({ dir: from, path }) || isWithin({ dir: to, path }),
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

  /**
   * The outermost directory a copy to `to` makes: `to` itself or the highest
   * missing directory above it, read just before the copy applies; none when
   * `to` is there already.
   */
  const madeByCopyTo = Effect.fnUntraced(function* (to: string) {
    let made: string | undefined;
    for (const dir of [to, ...parentsOf(to)]) {
      if (yield* files.exists(dir)) break;
      made = dir;
    }
    return made;
  });

  /** Applies `held` in order; when one fails, removes the directories its copies made. */
  const apply = Effect.fnUntraced(function* (held: ReadonlyArray<HeldChange>) {
    const made = yield* Ref.make<ReadonlyArray<string>>([]);
    const undoCopies = Effect.flatMap(Ref.get(made), (dirs) =>
      Effect.forEach(
        dirs.toReversed(),
        (path) => files.apply(HeldChange.Remove({ path })).pipe(Effect.ignore),
        { discard: true },
      ),
    );
    const applyOne = Effect.fnUntraced(function* (change: HeldChange) {
      if (HeldChange.$is("Copy")(change)) {
        const dir = yield* madeByCopyTo(change.to);
        if (dir !== undefined) yield* Ref.update(made, (dirs) => [...dirs, dir]);
      }
      yield* files.apply(change);
    });
    yield* Effect.forEach(held, applyOne, { discard: true }).pipe(Effect.onError(() => undoCopies));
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
        .pipe(ifNotFound(() => Effect.undefined));
      if (now !== contents) {
        const created = !(yield* files.exists(file));
        yield* hold(HeldChange.Write({ path: file, contents, created }));
      }
    }),
    copy: Effect.fn("Draft.copy")(function* (from: string, to: string) {
      const source = withoutTrailingSeparator(from);
      if (!(yield* (yield* view).exists(source))) {
        return yield* notFound({ method: "copy", path: from });
      }
      yield* hold(HeldChange.Copy({ from: source, to: withoutTrailingSeparator(to) }));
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
