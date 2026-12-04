import { Effect, Option, Path, Schema, Stdio } from "effect";
import { Argument, Command, Flag, Prompt } from "effect/cli";
import * as Message from "../message.ts";
import * as Model from "../../Model.ts";
import * as PackageError from "../../PackageError.ts";
import * as Plan from "../../Plan.ts";
import * as Workspace from "../../Workspace.ts";

/**
 * `pkg add`, `make-public`, `sync` and `rm`. Each builds a plan through the
 * workspace, then either prints it (`--dry-run`) or applies it. Anything not
 * given as an argument is asked for, unless stdin is not a terminal: then
 * the command fails naming the flag to pass, since a prompt nobody can answer
 * would only print and exit.
 */

const nameArgument = Argument.String("name").pipe(
  Argument.withDescription("Package name, without the scope (prompts when omitted)"),
  Argument.optional,
);

const dryRunFlag = Flag.Boolean("dry-run").pipe(
  Flag.withDescription("Print what would change, and change nothing"),
  Flag.withDefault(false),
);

const installFlag = Flag.Boolean("install").pipe(
  Flag.withDescription(
    "Run `vp install` afterwards to relink the workspace (on by default; `--no-install` skips it)",
  ),
  Flag.withDefault(true),
);

const npmScopeFlag = Flag.String("npm-scope").pipe(
  Flag.withDescription(
    "npm scope for public packages, recorded in the root package.json when the repo has none yet",
  ),
  Flag.optional,
);

/** How people and agents run the CLI: the repo's `cli` task, then the command path. */
const examples = (list: ReadonlyArray<{ readonly args: string; readonly description: string }>) =>
  Command.withExamples(({ commandPath }) =>
    list.map(({ args, description }) => ({
      command: ["vpr", ...commandPath, args].filter((part) => part !== "").join(" "),
      description,
    })),
  );

/**
 * `vpr cli pkg <command>` and its parts, skipping the ones not given. Error
 * messages build the whole command to run from it, so an agent can copy it.
 */
const invocation = (command: string, parts: ReadonlyArray<string | undefined>) =>
  ["vpr cli pkg", command, ...parts.filter((part) => part !== undefined)].join(" ");

/** `--dry-run` and `--no-install`, as given to a command that applies a plan. */
const applyFlags = (options: { readonly dryRun: boolean; readonly install: boolean }) => [
  options.dryRun ? "--dry-run" : undefined,
  options.install ? undefined : "--no-install",
];

/** `--npm-scope` as given, or as a placeholder when the command needs one and it wasn't. */
const scopeFlag = (options: {
  readonly provided: Option.Option<string>;
  readonly needsScope: boolean;
}) =>
  Option.match(options.provided, {
    onNone: () => (options.needsScope ? "--npm-scope <scope>" : undefined),
    onSome: (scope) => `--npm-scope ${scope}`,
  });

/**
 * On a `PackageNotFound` for a directory in `packages/`, fail again listing
 * the packages the command could act on. Matched with `catchIf`: `catchTag`
 * can't narrow the caller's error type, which this leaves open.
 */
const listingAvailable =
  (choices: Effect.Effect<ReadonlyArray<string>, Workspace.LoadError>) =>
  <A, E, R>(effect: Effect.Effect<A, E | PackageError.PackageNotFound, R>) =>
    effect.pipe(
      Effect.catchIf(Schema.is(PackageError.PackageNotFound), (error) =>
        Effect.gen(function* () {
          const path = yield* Path.Path;
          if (path.dirname(error.dir) !== Plan.PACKAGES_DIR) {
            return yield* error;
          }
          const available = yield* choices;
          return yield* new PackageError.PackageNotFound({ dir: error.dir, available });
        }),
      ),
    );

/** A prompt nobody can answer, as `MissingInput` reports it. */
type Unanswerable = ConstructorParameters<typeof PackageError.MissingInput>[0];

/** Prompt, or fail with the flags and the command to run when nobody is there to answer. */
const ask = Effect.fnUntraced(function* <A, E, R>(
  unanswerable: Unanswerable,
  prompt: Effect.Effect<A, E, R>,
) {
  const stdio = yield* Stdio.Stdio;
  if (!(yield* stdio.stdinIsTerminal)) {
    return yield* new PackageError.MissingInput(unanswerable);
  }
  return yield* prompt;
});

const resolveName = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  readonly usage: string;
}) {
  const input = Option.isSome(options.provided)
    ? options.provided.value
    : yield* ask(
        { flags: ["<name>"], usage: options.usage },
        Prompt.run(
          Prompt.String({
            message: "Package name?",
            validate: (value) =>
              Model.decodePackageName(value).pipe(
                Effect.mapError(() =>
                  Message.plain(Message.msg`Invalid name — ${PackageError.nameHint}`),
                ),
              ),
          }),
        ),
      );
  return yield* Model.decodePackageName(input);
});

/** Pick one of a list, failing when it is empty or nobody can pick. */
const resolveChoice = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  readonly flag: string;
  readonly message: string;
  readonly choices: Effect.Effect<ReadonlyArray<string>, Workspace.LoadError>;
  readonly what: string;
  readonly usage: string;
}) {
  if (Option.isSome(options.provided)) {
    return options.provided.value;
  }
  const available = yield* options.choices;
  if (available.length === 0) {
    return yield* new PackageError.NothingToChoose({ what: options.what });
  }
  return yield* ask(
    { flags: [options.flag], usage: options.usage, available },
    Prompt.run(
      Prompt.Select({
        message: options.message,
        choices: available.map((choice) => ({ title: choice, value: choice })),
      }),
    ),
  );
});

/** `--public`, `--private`, or a prompt when neither is given. */
const resolveVisibility = Effect.fnUntraced(function* (options: {
  readonly isPublic: boolean;
  readonly isPrivate: boolean;
  readonly usage: string;
}) {
  const { isPublic, isPrivate } = options;
  if (isPublic && isPrivate) {
    return yield* new PackageError.ConflictingFlags({ flags: ["--public", "--private"] });
  }
  if (isPublic || isPrivate) {
    return isPublic ? "public" : "private";
  }
  return yield* ask(
    { flags: ["--public", "--private"], usage: options.usage },
    Prompt.run(
      Prompt.Select<Model.Visibility>({
        message: "Package type?",
        choices: [
          { title: "private (stays in the workspace)", value: "private" },
          { title: "public (published to npm)", value: "public" },
        ],
      }),
    ),
  );
});

const SCOPE_EXPLAINER = Message.msg`Public packages publish to npm under a scope, such as ${Message.code("@your-org")}.
This repo has none set yet, so pkg will add
  ${Message.code('"monorepoSettings": { "npmScope": "<your answer>" }')}
to the root ${Message.code("package.json")}, and name every public package ${Message.code("<scope>/<name>")}.`;

/**
 * The scope to record for a repo that has none: `--npm-scope`, or a prompt
 * that first says what the answer will change. `undefined` when the repo
 * already has one, so the planner uses that.
 */
const resolveScope = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  readonly usage: string;
}) {
  if (Option.isSome(options.provided)) {
    return yield* Model.decodeNpmScope(options.provided.value);
  }
  const workspace = yield* Workspace.Workspace;
  if ((yield* workspace.npmScope) !== undefined) {
    return undefined;
  }
  const answer = yield* ask(
    { flags: ["--npm-scope"], usage: options.usage },
    Message.log(SCOPE_EXPLAINER).pipe(
      Effect.andThen(
        Prompt.run(
          Prompt.String({
            message: "npm scope?",
            validate: (value) =>
              Model.decodeNpmScope(value).pipe(Effect.mapError((error) => error.message)),
          }),
        ),
      ),
    ),
  );
  return yield* Model.decodeNpmScope(answer);
});

/**
 * Plans carry absolute paths; people read them relative to the repo root. This
 * is the edge where one becomes the other.
 */
const shownFromRoot = Effect.gen(function* () {
  const workspace = yield* Workspace.Workspace;
  const path = yield* Path.Path;
  return (target: string) => path.relative(workspace.root, target);
});

/** One line per step. */
const printPlan = Effect.fnUntraced(function* (plan: Plan.Plan) {
  const shown = yield* shownFromRoot;
  yield* Message.log(Message.msg`${Message.tag("Dry run", "caution")} nothing written. Would:`);
  for (const step of plan.steps) {
    yield* Message.log(
      Plan.Step.$match(step, {
        Copy: ({ from, to }) =>
          Message.msg`  copy   ${Message.code(shown(from))} -> ${Message.code(shown(to))}`,
        Remove: ({ path: target }) =>
          Message.msg`  ${Message.styled("remove", "danger")} ${Message.code(shown(target))}`,
        Write: ({ path: target }) => Message.msg`  write  ${Message.code(shown(target))}`,
      }),
    );
  }
});

/** Apply the plan and relink, or explain what is left to do; or, under `--dry-run`, print it. */
const carryOut = Effect.fnUntraced(function* (
  plan: Plan.Plan,
  options: { readonly dryRun: boolean; readonly install: boolean },
  done: Effect.Effect<void>,
) {
  if (options.dryRun) {
    return yield* printPlan(plan);
  }
  const workspace = yield* Workspace.Workspace;
  yield* workspace.apply(plan);
  yield* done;
  if (options.install) {
    yield* workspace.install;
  } else {
    yield* Message.log(
      Message.msg`${Message.tag("Next", "info")} run ${Message.code("vp install")} to relink the workspace`,
    );
  }
});

const add = Command.make(
  "add",
  {
    name: nameArgument,
    template: Flag.String("template").pipe(
      Flag.withDescription("Template name (prompts when omitted)"),
      Flag.optional,
    ),
    public: Flag.Boolean("public").pipe(
      Flag.withDescription("Publishable to npm, in the repo's npm scope"),
      Flag.withDefault(false),
    ),
    private: Flag.Boolean("private").pipe(
      Flag.withDescription("Workspace-only (the type prompts when neither flag is given)"),
      Flag.withDefault(false),
    ),
    dryRun: dryRunFlag,
    npmScope: npmScopeFlag,
    install: installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const workspace = yield* Workspace.Workspace;
      const shown = yield* shownFromRoot;
      /** Everything given, with placeholders for what is missing; `private` when neither type was. */
      const usage = ({ needsScope }: { readonly needsScope: boolean }) =>
        invocation("add", [
          Option.getOrElse(options.name, () => "<name>"),
          `--template ${Option.getOrElse(options.template, () => "<template>")}`,
          options.public ? "--public" : "--private",
          scopeFlag({ provided: options.npmScope, needsScope }),
          ...applyFlags(options),
        ]);
      const templateName = yield* resolveChoice({
        provided: options.template,
        flag: "--template",
        message: "Which template?",
        choices: workspace.templates,
        what: "templates",
        usage: usage({ needsScope: false }),
      });
      // Load it now, so an unknown template is refused before the other prompts.
      const template = yield* workspace.template(templateName);
      const name = yield* resolveName({
        provided: options.name,
        usage: usage({ needsScope: false }),
      });
      const visibility = yield* resolveVisibility({
        isPublic: options.public,
        isPrivate: options.private,
        usage: usage({ needsScope: false }),
      });

      const scope =
        visibility === "public"
          ? yield* resolveScope({ provided: options.npmScope, usage: usage({ needsScope: true }) })
          : undefined;

      const plan = yield* workspace.planCreate(template, name, visibility, scope);
      yield* carryOut(
        plan,
        options,
        Message.log(
          Message.msg`${Message.tag("Created", "success")} ${visibility} package ${Message.code(plan.packageName)} at ${Message.code(shown(plan.packagePath))} from the template -> ${Message.code(shown(template.dir))}`,
        ),
      );
    }),
).pipe(
  Command.withDescription("Stub a new package in packages/ from a template"),
  examples([
    {
      args: "widget --template pkg-effect --private",
      description: "Add a workspace-only package",
    },
    {
      args: "widget --template pkg-effect --public --npm-scope @acme",
      description: "Add a package published to npm, setting the repo's scope if it has none",
    },
    {
      args: "widget --template pkg-effect --private --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);

const makePublic = Command.make(
  "make-public",
  { name: nameArgument, npmScope: npmScopeFlag, dryRun: dryRunFlag, install: installFlag },
  (options) =>
    Effect.gen(function* () {
      const workspace = yield* Workspace.Workspace;
      const usage = ({ needsScope }: { readonly needsScope: boolean }) =>
        invocation("make-public", [
          Option.getOrElse(options.name, () => "<name>"),
          scopeFlag({ provided: options.npmScope, needsScope }),
          ...applyFlags(options),
        ]);
      const name = yield* Model.decodePackageName(
        yield* resolveChoice({
          provided: options.name,
          flag: "<name>",
          message: "Which package?",
          choices: workspace.privatePackages,
          what: "private packages in packages/",
          usage: usage({ needsScope: false }),
        }),
      );
      // Plan before asking for a scope, so an unknown or already public package
      // is reported first; ask only when the planner says the repo needs one.
      const given = Option.isSome(options.npmScope)
        ? yield* Model.decodeNpmScope(options.npmScope.value)
        : undefined;
      // Already public is where a retry lands after a success, so it is done, not a failure.
      const planned = yield* workspace.planMakePublic(name, given).pipe(
        Effect.catchTag("ScopeUnset", () =>
          resolveScope({ provided: options.npmScope, usage: usage({ needsScope: true }) }).pipe(
            Effect.flatMap((scope) => workspace.planMakePublic(name, scope)),
          ),
        ),
        listingAvailable(workspace.privatePackages),
        Effect.asSome,
        Effect.catchTag("AlreadyPublic", ({ dir }) =>
          Message.log(
            Message.msg`${Message.tag("Already public", "info")} ${Message.code(dir)}; nothing to change`,
          ).pipe(Effect.as(Option.none())),
        ),
      );
      if (Option.isNone(planned)) {
        return;
      }
      const plan = planned.value;
      yield* carryOut(
        plan,
        options,
        Message.log(
          Message.msg`${Message.tag("Made public", "success")} ${Message.code(plan.from)} is now ${Message.code(plan.to)}`,
        ),
      );
    }),
).pipe(
  Command.withDescription("Make a private package in packages/ publishable to npm"),
  examples([
    { args: "widget", description: "Publish under the repo's npm scope" },
    {
      args: "widget --npm-scope @acme",
      description: "Publish, setting the repo's scope if it has none",
    },
    { args: "widget --dry-run", description: "Show what would change, and change nothing" },
  ]),
);

/** `[file]: problem`, the ones sync can repair first, each pointing at the command that does. */
const printFindings = Effect.fnUntraced(function* (findings: ReadonlyArray<Plan.Finding>) {
  const shown = yield* shownFromRoot;
  const line = (finding: Plan.Finding) =>
    Message.msg`[${Message.styled(shown(finding.path), "label")}]: ${finding.problem}`;
  for (const finding of findings.filter((f) => f.fixable)) {
    yield* Message.logError(
      Message.msg`${line(finding)} (run ${Message.code("vpr cli pkg sync")})`,
    );
  }
  for (const finding of findings.filter((f) => !f.fixable)) {
    yield* Message.logError(line(finding));
  }
});

const sync = Command.make(
  "sync",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDescription("Write nothing; exit non-zero if anything is out of sync"),
      Flag.withDefault(false),
    ),
  },
  ({ check }) =>
    Effect.gen(function* () {
      const workspace = yield* Workspace.Workspace;
      const plan = yield* workspace.planSync;
      // Applied, what sync repaired is no longer a finding; what needs a decision still is.
      const findings = check ? plan.findings : plan.findings.filter((f) => !f.fixable);
      if (!check) {
        const shown = yield* shownFromRoot;
        for (const file of yield* workspace.apply(plan)) {
          yield* Message.log(
            Message.msg`${Message.tag("Wrote", "success")} ${Message.code(shown(file))}`,
          );
        }
      }
      yield* printFindings(findings);
      if (findings.length > 0) {
        return yield* new PackageError.OutOfSync({ count: findings.length });
      }
    }),
).pipe(
  Command.withDescription(
    "Derive build configs, references and publish fields for every public package",
  ),
  examples([
    { args: "", description: "Repair what is out of sync, and report what needs a decision" },
    { args: "--check", description: "Write nothing; exit 1 if anything is out of sync (CI)" },
  ]),
);

const rm = Command.make(
  "rm",
  {
    name: nameArgument,
    yes: Flag.Boolean("yes").pipe(
      Flag.withDescription("Skip the confirmation prompt"),
      Flag.withAlias("y"),
      Flag.withDefault(false),
    ),
    dryRun: dryRunFlag,
    install: installFlag,
  },
  (options) =>
    Effect.gen(function* () {
      const workspace = yield* Workspace.Workspace;
      const usage = invocation("rm", [
        Option.getOrElse(options.name, () => "<name>"),
        "--yes",
        ...applyFlags(options),
      ]);
      const name = yield* Model.decodePackageName(
        yield* resolveChoice({
          provided: options.name,
          flag: "<name>",
          message: "Which package?",
          choices: workspace.removablePackages,
          what: "removable packages in packages/",
          usage,
        }),
      );

      // Planned before asking, so a "yes" is never followed by a refusal.
      const plan = yield* workspace
        .planRemove(name)
        .pipe(listingAvailable(workspace.removablePackages));
      const shown = yield* shownFromRoot;
      if (!options.yes && !options.dryRun) {
        const confirmed = yield* ask(
          { flags: ["--yes"], usage },
          Prompt.run(
            Prompt.Confirm({
              message: `Delete ${plan.packageName} (${shown(plan.packagePath)})?`,
              initial: false,
            }),
          ),
        );
        if (!confirmed) {
          return yield* Message.log(
            Message.msg`${Message.tag("Aborted", "caution")} nothing deleted`,
          );
        }
      }

      yield* carryOut(
        plan,
        options,
        Effect.gen(function* () {
          yield* Message.log(
            Message.msg`${Message.tag("Removed", "success")} ${Message.code(plan.packageName)} at ${Message.code(shown(plan.packagePath))}`,
          );
          if (plan.wasPublic) {
            yield* Message.log(
              Message.msg`${Message.tag("Note", "caution")} any release already on npm is untouched; deprecate it there if needed`,
            );
          }
        }),
      );
    }),
).pipe(
  Command.withDescription("Delete a package in packages/ that nothing depends on"),
  examples([
    { args: "widget --yes", description: "Delete without the confirmation prompt" },
    { args: "widget --dry-run", description: "Show what would be removed, and remove nothing" },
  ]),
);

export const pkg = Command.make("pkg").pipe(
  Command.withDescription("Manage packages in packages/"),
  examples([
    { args: "add --help", description: "How to stub a new package" },
    { args: "sync --check", description: "Check every public package is in sync" },
  ]),
  Command.withSubcommands([add, makePublic, sync, rm]),
);
