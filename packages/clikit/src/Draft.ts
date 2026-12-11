/**
 * The Draft: the changes a command has made to files but not yet written.
 *
 * A command reads, writes, copies and removes through it. Reads see the run's
 * earlier changes, falling through to the files as they are otherwise; the
 * changes themselves are held until `commit`, which applies them in order and
 * then runs the after-commit actions, or under a dry run applies nothing and
 * reports what it would have done. Either way it returns the same Result,
 * `Committed`, which `text` and `advice` print.
 *
 * CliKit defines the Draft and an in-memory layer for tests, and does no I/O
 * of its own here: a CLI provides a layer that works on the disk (ADR-0006).
 * The service has no default, so a program that requires it without
 * providing a layer doesn't compile.
 *
 * @since 1.0.0
 */
import {
  Cause,
  Context,
  Data,
  Effect,
  Function,
  Layer,
  Path,
  PlatformError,
  Ref,
  Schema,
} from "effect";
import * as Change from "./Change.ts";
import * as CliKit from "./CliKit.ts";
import { DryRun } from "./DryRun.ts";
import * as Style from "./Style.ts";

/**
 * What committing a Draft did, or under a dry run what it would have done:
 * one shape for both, so a program reading `--json` parses one.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Committed = Schema.Struct({
  /** Whether this was a dry run, which wrote nothing and ran nothing. */
  dryRun: Schema.Boolean,
  /** The changes, in the order they apply. */
  changes: Schema.Array(Change.Change),
  /** The after-commit actions that ran, or under a dry run would run, in order. */
  runs: Schema.Array(Schema.String),
  /** The after-commit actions left for the person to run, in order. */
  userRuns: Schema.Array(Schema.String),
});
/**
 * What committing a Draft did, or under a dry run what it would have done.
 *
 * @category models
 * @since 1.0.0
 */
export interface Committed extends Schema.Schema.Type<typeof Committed> {}

/**
 * What a Draft offers a command. Every path is absolute.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** A file's text as this run has left it. */
  readonly readFileString: (path: string) => Effect.Effect<string, PlatformError.PlatformError>;
  /** Whether a file or directory is there, as this run has left it. */
  readonly exists: (path: string) => Effect.Effect<boolean, PlatformError.PlatformError>;
  /** The names in a directory as this run has left it, sorted. */
  readonly readDirectory: (
    path: string,
  ) => Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError>;
  /**
   * Holds a write of `contents` to `path`, unless the file already holds them.
   * A second write to a file nothing has touched since replaces the first.
   */
  readonly writeFileString: (path: string, contents: string) => Effect.Effect<void>;
  /** Holds a copy of a file or directory, which must be there. */
  readonly copy: (from: string, to: string) => Effect.Effect<void, PlatformError.PlatformError>;
  /** Holds the removal of a file or directory, if it is there. */
  readonly remove: (path: string) => Effect.Effect<void>;
  /**
   * Queues an after-commit action: `commit` runs it once the changes are
   * applied, after those queued before it, and a dry run lists it by `label`.
   * Its requirements are taken from where it is queued.
   */
  readonly afterCommitAction: <E extends Cause.YieldableError, R>(
    label: string,
    action: Effect.Effect<void, E, R>,
  ) => Effect.Effect<void, never, R>;
  /**
   * Queues an after-commit action left for the person to run, such as an
   * install a flag turned off: the Result names it, and `advice` tells the
   * person to run it.
   */
  readonly adviseAfterCommit: (label: string) => Effect.Effect<void>;
  /**
   * Applies the held changes in order, then runs the after-commit actions in
   * order. Under a dry run, applies and runs nothing. Either way it reports
   * them and empties the Draft. A command that needs no action when nothing
   * changed queues none.
   */
  readonly commit: Effect.Effect<
    Committed,
    PlatformError.PlatformError | Cause.YieldableError,
    DryRun
  >;
}

/**
 * The run's Draft.
 *
 * **Example** (Writing a file a command read)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Draft from "@camocado/clikit/Draft"
 *
 * const bump = Effect.gen(function* () {
 *   const draft = yield* Draft.Draft
 *   const version = yield* draft.readFileString("/repo/VERSION")
 *   yield* draft.writeFileString("/repo/VERSION", `${Number(version) + 1}`)
 *   return yield* draft.commit
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Draft extends Context.Service<Draft, Service>()("@camocado/clikit/Draft") {}

type Held = Data.TaggedEnum<{
  Write: { readonly path: string; readonly contents: string; readonly created: boolean };
  Copy: { readonly from: string; readonly to: string };
  Remove: { readonly path: string };
}>;
const Held = Data.taggedEnum<Held>();

type Action = Data.TaggedEnum<{
  /** One `commit` runs. */
  Run: { readonly label: string; readonly run: Effect.Effect<void, Cause.YieldableError> };
  /** One left for the person to run. */
  Advise: { readonly label: string };
}>;
const Action = Data.taggedEnum<Action>();

type Files = ReadonlyMap<string, string>;

/** `path` is inside `dir`. */
const inside = (dir: string, path: string) => path.startsWith(`${dir}/`);

/** `path` is `dir` or inside it. */
const within = (dir: string, path: string) => path === dir || inside(dir, path);

/** Whether a file, or a directory holding one, is at `path`. */
const isThere = (files: Files, path: string) =>
  files.has(path) || [...files.keys()].some((file) => inside(path, file));

const withoutTrailingSlash = (path: string) =>
  path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;

const applyTo = (files: Files, held: Held): Files => {
  const next = new Map(files);
  Held.$match(held, {
    Write: ({ path, contents }) => next.set(path, contents),
    Remove: ({ path }) => {
      for (const file of files.keys()) {
        if (within(path, file)) next.delete(file);
      }
    },
    Copy: ({ from, to }) => {
      for (const [file, contents] of files) {
        if (within(from, file)) next.set(`${to}${file.slice(from.length)}`, contents);
      }
    },
  });
  return next;
};

/** Whether a held change reads or changes `path`, so a later write can't move before it. */
const touches = (held: Held, path: string) =>
  Held.$match(held, {
    Write: (write) => write.path === path,
    Remove: (remove) => within(remove.path, path),
    Copy: ({ from, to }) => within(from, path) || within(to, path),
  });

/**
 * `log` with `held` added: last, or for a rewrite of a file nothing has
 * touched since its last write, in that write's place.
 */
const placed = (log: ReadonlyArray<Held>, held: Held): ReadonlyArray<Held> => {
  if (held._tag !== "Write") return [...log, held];
  const last = log.findLastIndex((earlier) => touches(earlier, held.path));
  return log[last]?._tag === "Write" ? log.with(last, held) : [...log, held];
};

/** The first name of a path relative to a directory: `a` of `a/b/c`. */
const firstName = (relative: string) => {
  const slash = relative.indexOf("/");
  return slash === -1 ? relative : relative.slice(0, slash);
};

const changeOf = Held.$match({
  Write: ({ path, created }): Change.Change => ({ _tag: created ? "Create" : "Update", path }),
  Copy: ({ from, to }): Change.Change => ({ _tag: "Copy", from, to }),
  Remove: ({ path }): Change.Change => ({ _tag: "Remove", path }),
});

const notFound = (method: string, path: string) =>
  PlatformError.systemError({
    _tag: "NotFound",
    module: "Draft",
    method,
    pathOrDescriptor: path,
  });

interface State {
  /** The files as they are, outside the Draft. */
  readonly disk: Files;
  /** The files as this run has left them: `disk` with `held` applied. */
  readonly view: Files;
  readonly held: ReadonlyArray<Held>;
  readonly actions: ReadonlyArray<Action>;
}

const makeMemory = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const disk: Files = new Map(Object.entries(files));
  const state = yield* Ref.make<State>({ disk, view: disk, held: [], actions: [] });
  const view = Effect.map(Ref.get(state), (s) => s.view);

  const hold = (held: Held) =>
    Ref.update(state, (s) => ({ ...s, view: applyTo(s.view, held), held: placed(s.held, held) }));

  const queue = (action: Action) =>
    Ref.update(state, (s) => ({ ...s, actions: [...s.actions, action] }));

  return Draft.of({
    readFileString: Effect.fn("Draft.readFileString")(function* (path: string) {
      const contents = (yield* view).get(withoutTrailingSlash(path));
      return contents ?? (yield* notFound("readFileString", path));
    }),
    exists: Effect.fn("Draft.exists")(function* (path: string) {
      return isThere(yield* view, withoutTrailingSlash(path));
    }),
    readDirectory: Effect.fn("Draft.readDirectory")(function* (path: string) {
      const dir = withoutTrailingSlash(path);
      const files = yield* view;
      const names = new Set(
        [...files.keys()]
          .filter((file) => inside(dir, file))
          .map((file) => firstName(file.slice(dir.length + 1))),
      );
      return names.size === 0 ? yield* notFound("readDirectory", path) : [...names].sort();
    }),
    writeFileString: Effect.fn("Draft.writeFileString")(function* (path: string, contents: string) {
      const file = withoutTrailingSlash(path);
      const { disk, view } = yield* Ref.get(state);
      if (view.get(file) !== contents) {
        yield* hold(Held.Write({ path: file, contents, created: !disk.has(file) }));
      }
    }),
    copy: Effect.fn("Draft.copy")(function* (from: string, to: string) {
      const source = withoutTrailingSlash(from);
      if (!isThere(yield* view, source)) {
        return yield* notFound("copy", from);
      }
      yield* hold(Held.Copy({ from: source, to: withoutTrailingSlash(to) }));
    }),
    remove: Effect.fn("Draft.remove")(function* (path: string) {
      const target = withoutTrailingSlash(path);
      if (isThere(yield* view, target)) {
        yield* hold(Held.Remove({ path: target }));
      }
    }),
    afterCommitAction: Effect.fn("Draft.afterCommitAction")(function* <
      E extends Cause.YieldableError,
      R,
    >(label: string, action: Effect.Effect<void, E, R>) {
      const context = yield* Effect.context<R>();
      yield* queue(Action.Run({ label, run: Effect.provideContext(action, context) }));
    }),
    adviseAfterCommit: Effect.fn("Draft.adviseAfterCommit")(function* (label: string) {
      yield* queue(Action.Advise({ label }));
    }),
    commit: Effect.gen(function* () {
      const dryRun = yield* DryRun;
      const { disk, held, actions } = yield* Ref.get(state);
      const applied = dryRun ? disk : held.reduce(applyTo, disk);
      yield* Ref.set(state, { disk: applied, view: applied, held: [], actions: [] });
      const runs = actions.filter(Action.$is("Run"));
      if (!dryRun) {
        yield* Effect.forEach(runs, (action) => action.run, { discard: true });
      }
      return {
        dryRun,
        changes: held.map(changeOf),
        runs: runs.map((action) => action.label),
        userRuns: actions.filter(Action.$is("Advise")).map((action) => action.label),
      } satisfies Committed;
    }).pipe(Effect.withSpan("Draft.commit")),
  });
});

/**
 * A Draft over files held in memory, for tests: `files` maps each absolute
 * path to its text, and a directory is there while a file inside it is.
 *
 * **Details**
 *
 * A commit applies the changes to those files, so later reads see them. Paths
 * are joined with `/`.
 *
 * **Example** (A test's Draft)
 *
 * ```ts
 * import * as Draft from "@camocado/clikit/Draft"
 *
 * const layer = Draft.layerMemory({ files: { "/repo/README.md": "# Repo" } })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layerMemory = (options: {
  /** Each absolute path, mapped to the file's text. */
  readonly files: Readonly<Record<string, string>>;
}) => Layer.effect(Draft, makeMemory(options.files));

const LABEL_WIDTH = "remove".length;

const show = Effect.gen(function* () {
  const style = yield* Style.Style;
  const root = yield* CliKit.Root;
  const path = yield* Path.Path;
  return {
    style,
    path: (absolute: string) => style.code(path.relative(root, absolute)),
    tag: (word: string, paint: (text: string) => string) => `[${style.tag(paint(word))}]`,
    label: (word: string, paint: (text: string) => string) =>
      `${paint(word)}${" ".repeat(LABEL_WIDTH - word.length)}`,
  };
});

/**
 * A Draft's Result as text, paths relative to `CliKit.Root`. A dry run lists
 * what it would change and the actions it would run; a real run has a
 * `[Created]`, `[Updated]` or `[Removed]` line per change.
 *
 * **Example** (Printing a commit)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Draft, Output } from "@camocado/clikit"
 *
 * const handler = Effect.flatMap(Draft.Draft, (draft) => draft.commit).pipe(
 *   Output.command({ result: Draft.Committed, text: Draft.text, advice: Draft.advice })
 * )
 * ```
 *
 * @category formatting
 * @since 1.0.0
 */
export const text = (result: Committed) =>
  Effect.map(show, (s): ReadonlyArray<string> =>
    result.dryRun
      ? [
          `${s.tag("Dry run", s.style.caution)} nothing written. Would:`,
          ...result.changes.map(
            Change.Change.match({
              Copy: ({ from, to }) =>
                `  ${s.label("copy", s.style.addition)} ${s.path(from)} -> ${s.path(to)}`,
              Create: ({ path }) => `  ${s.label("create", s.style.addition)} ${s.path(path)}`,
              Update: ({ path }) => `  ${s.label("update", s.style.alteration)} ${s.path(path)}`,
              Remove: ({ path }) => `  ${s.label("remove", s.style.danger)} ${s.path(path)}`,
            }),
          ),
          ...result.runs.map(
            (label) => `  ${s.label("run", Function.identity)} ${s.style.code(label)}`,
          ),
        ]
      : result.changes.flatMap(
          Change.Change.match({
            Copy: () => [],
            Create: ({ path }) => [`${s.tag("Created", s.style.addition)} ${s.path(path)}`],
            Update: ({ path }) => [`${s.tag("Updated", s.style.alteration)} ${s.path(path)}`],
            Remove: ({ path }) => [`${s.tag("Removed", s.style.danger)} ${s.path(path)}`],
          }),
        ),
  );

/**
 * The advice after a Draft's Result: the after-commit actions left for the
 * person, in order, as one instruction, the same under a dry run. `purpose`
 * says why to run one, such as `to relink the repo's packages`.
 *
 * @category formatting
 * @since 1.0.0
 */
export const advice = (
  result: Pick<Committed, "userRuns">,
  options: {
    /** Why to run an action, such as `to format what it wrote`; nothing when `undefined`. */
    readonly purpose?: (label: string) => string | undefined;
  } = {},
) =>
  Effect.map(show, (s): ReadonlyArray<string> =>
    result.userRuns.length === 0
      ? []
      : [
          `${s.tag("Next", s.style.info)} run ${result.userRuns
            .map((label) => {
              const purpose = options.purpose?.(label);
              return purpose === undefined
                ? s.style.code(label)
                : `${s.style.code(label)} ${purpose}`;
            })
            .join(", then ")}`,
        ],
  );
