/**
 * Asking the person running the CLI for a value, the only way a command
 * prompts (ADR-0001).
 *
 * Each question runs one of Effect's prompts and is named for it:
 * `Ask.String`, `Ask.Select`, `Ask.MultiSelect` and `Ask.Confirm`, with
 * `Ask.Prompt` for any other. A value given on the command line is returned
 * without asking. Otherwise the question is asked when someone can answer,
 * and when nobody can, it fails with `MissingInput`, naming the parameter
 * that answers it and the whole command to run instead.
 *
 * Every question names that parameter as `param`: the `Flag` or `Argument`
 * the command declares, spelled `--tag` or `<name>` in a refusal. Mark the
 * parameters a command may ask for with `CliKit.canAsk`, so a refusal names
 * every one still missing. A quit at a prompt (Ctrl-C, or the end of input)
 * interrupts the run, which exits 130.
 *
 * Asking needs the CLI's `CommandTree`, which `CliKit.withRunMode` provides:
 * a command that asks doesn't compile until the root command has it.
 *
 * @since 1.0.0
 */
import { Context, Effect, Option } from "effect";
import { type Command, type Param, Prompt as EffectPrompt } from "effect/cli";
import * as CliKitError from "./CliKitError.ts";

/**
 * The root command, with the run mode's flags, as `CliKit.withRunMode` gives
 * it to every handler.
 *
 * **Details**
 *
 * Effect hands a handler only its own input, so the command to run instead is
 * read from the whole tree. A command never reads it itself: the `Asker`
 * does, when nobody can answer a question.
 *
 * @category services
 * @since 1.0.0
 */
export class CommandTree extends Context.Service<CommandTree, Command.Command.Any>()(
  "@camocado/clikit/Ask/CommandTree",
) {}

/**
 * How a prompt is asked, whatever the prompt.
 *
 * @category models
 * @since 1.0.0
 */
export interface Asking<R = never> {
  /**
   * The flag or argument that answers it, as the command declares it. It has
   * one name, and the command being run has it: either failing is a defect.
   */
  readonly param: Param.Any;
  /** The values to list when nobody can answer, for a choice. */
  readonly available?: ReadonlyArray<string>;
  /** Runs before the prompt, and only when it is asked, such as an explainer on stderr. */
  readonly intro?: Effect.Effect<void, never, R>;
}

/**
 * The shape of the `Asker` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Ask `prompt` when someone can answer; otherwise fail with `MissingInput`. */
  readonly ask: <A, R = never>(
    prompt: EffectPrompt.Prompt<A>,
    asking: Asking<R>,
  ) => Effect.Effect<A, CliKitError.MissingInput, R | CommandTree>;
}

/**
 * What asks: at a terminal, or by failing with `MissingInput` when nobody can
 * answer. `CliKit.layer` provides the one that fits the run.
 *
 * **When to use**
 *
 * Ask through `Ask.String`, `Ask.Select`, `Ask.MultiSelect`, `Ask.Confirm`
 * and `Ask.Prompt`; a command never reads the service itself. A test can
 * provide its own.
 *
 * @category services
 * @since 1.0.0
 */
export class Asker extends Context.Service<Asker, Service>()("@camocado/clikit/Ask/Asker") {}

/**
 * Asks any Effect prompt, answered by `param`.
 *
 * **When to use**
 *
 * Use for a prompt the other questions don't cover, or for a value the
 * command has already looked for itself.
 *
 * **Example** (Asking at a toggle)
 *
 * ```ts
 * import { Flag, Prompt } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const watch = Flag.Boolean("watch").pipe(Flag.withDefault(false), CliKit.canAsk)
 *
 * const watching = Ask.Prompt(Prompt.Toggle({ message: "Watch for changes?" }), { param: watch })
 * ```
 *
 * @category questions
 * @since 1.0.0
 */
export const Prompt = Effect.fn("Ask.Prompt")(function* <A, R = never>(
  prompt: EffectPrompt.Prompt<A>,
  asking: Asking<R>,
) {
  const asker = yield* Asker;
  return yield* asker.ask(prompt, asking);
});

/**
 * What every question but `Ask.Prompt` takes: the parameter that answers it,
 * and what that parameter parsed as an `A`.
 *
 * @category models
 * @since 1.0.0
 */
export interface Answering<A, R = never> {
  /** The flag or argument that answers it, as the command declares it. */
  readonly param: Param.Param<Param.ParamKind, A>;
  /** What `param` parsed from the command line, given or not. */
  readonly provided: A;
  /** Runs before the prompt, and only when it is asked, such as an explainer on stderr. */
  readonly intro?: Effect.Effect<void, never, R>;
}

/**
 * The options of `Ask.String`: Effect's `Prompt.String` options, answered by
 * an optional text parameter.
 *
 * @category models
 * @since 1.0.0
 */
export interface StringOptions<R = never>
  extends Answering<Option.Option<string>, R>, EffectPrompt.TextOptions {}

/** `intro`, when there is one, for `Asking`. */
const introOf = <R>(intro: Effect.Effect<void, never, R> | undefined) =>
  intro === undefined ? {} : { intro };

/**
 * Returns a text parameter's value when it was given, and otherwise asks for
 * it at Effect's `Prompt.String`.
 *
 * **Details**
 *
 * A `validate` failure shows its sentence and asks again. When nobody can
 * answer, it fails with `MissingInput`.
 *
 * **Example** (Asking for a missing name)
 *
 * ```ts
 * import { Option } from "effect"
 * import { Argument } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const nameArgument = Argument.String("name").pipe(Argument.optional, CliKit.canAsk)
 *
 * declare const given: Option.Option<string>
 *
 * const name = Ask.String({ param: nameArgument, provided: given, message: "Package name?" })
 * ```
 *
 * @category questions
 * @since 1.0.0
 */
export const String = Effect.fn("Ask.String")(function* <R = never>(options: StringOptions<R>) {
  const { param, provided, intro, ...text } = options;
  if (Option.isSome(provided)) {
    return provided.value;
  }
  return yield* Prompt(EffectPrompt.String(text), { param, ...introOf(intro) });
});

/**
 * What `Ask.Select` and `Ask.MultiSelect` take beyond Effect's own select
 * options, whose `choices` are read when the question is asked.
 *
 * @category models
 * @since 1.0.0
 */
export interface Choosing<A, E, R>
  extends Answering<A, R>, Omit<EffectPrompt.SelectOptions<string>, "choices"> {
  /** The values to pick from, read only when no value was given. */
  readonly choices: Effect.Effect<ReadonlyArray<string | EffectPrompt.SelectChoice<string>>, E, R>;
  /** What the choices are, such as `templates`, for `EmptyChoices`. */
  readonly what: string;
}

/**
 * The options of `Ask.Select`, answered by an optional text parameter.
 *
 * @category models
 * @since 1.0.0
 */
export interface SelectOptions<E = never, R = never> extends Choosing<
  Option.Option<string>,
  E,
  R
> {}

/**
 * The options of `Ask.MultiSelect`, answered by a repeatable flag or a
 * variadic argument, with Effect's `Prompt.MultiSelect` options.
 *
 * @category models
 * @since 1.0.0
 */
export interface MultiSelectOptions<E = never, R = never>
  extends Choosing<ReadonlyArray<string>, E, R>, EffectPrompt.MultiSelectOptions {}

/** Effect's own select options, out of a question's. */
const selectOptions = <
  T extends {
    readonly param: unknown;
    readonly provided: unknown;
    readonly intro?: unknown;
    readonly what: string;
    readonly choices: unknown;
  },
>(
  options: T,
) => {
  const {
    param: _param,
    provided: _provided,
    intro: _intro,
    what: _what,
    choices: _choices,
    ...select
  } = options;
  return select;
};

/**
 * The choices `options` offers, each as a `SelectChoice`, and how they are
 * listed when nobody can pick; failing with `EmptyChoices` when there are none.
 */
const offered = Effect.fnUntraced(function* <A, E, R>(options: Choosing<A, E, R>) {
  const choices = (yield* options.choices).map((choice): EffectPrompt.SelectChoice<string> =>
    typeof choice === "string" ? { title: choice, value: choice } : choice,
  );
  if (choices.length === 0) {
    return yield* new CliKitError.EmptyChoices({ what: options.what });
  }
  const asking: Asking<R> = {
    param: options.param,
    available: choices.map((choice) => choice.title),
    ...introOf(options.intro),
  };
  return { choices, asking };
});

/**
 * Returns a choice's value when it was given, and otherwise one picked at
 * Effect's `Prompt.Select`.
 *
 * **When to use**
 *
 * Use for an optional flag or argument whose values are only known when the
 * command runs, such as the templates or packages in the repo.
 *
 * **Details**
 *
 * `choices` runs only when no value was given. A choice is its value, or a
 * `SelectChoice` shown by a title of its own, such as a name with its path
 * beside it. When it comes up empty, this fails with `EmptyChoices`, naming
 * `what` was looked for, whether or not anyone could pick. When nobody can
 * pick, it fails with `MissingInput`, listing the choices as they are shown.
 *
 * **Example** (Choosing a template)
 *
 * ```ts
 * import { Effect, Option } from "effect"
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const templateFlag = Flag.String("template").pipe(Flag.optional, CliKit.canAsk)
 *
 * declare const given: Option.Option<string>
 *
 * const template = Ask.Select({
 *   param: templateFlag,
 *   provided: given,
 *   message: "Which template?",
 *   choices: Effect.succeed(["pkg-effect"]),
 *   what: "templates"
 * })
 * ```
 *
 * @category questions
 * @since 1.0.0
 */
export const Select = Effect.fn("Ask.Select")(function* <E = never, R = never>(
  options: SelectOptions<E, R>,
) {
  if (Option.isSome(options.provided)) {
    return options.provided.value;
  }
  const { choices, asking } = yield* offered(options);
  return yield* Prompt(EffectPrompt.Select({ ...selectOptions(options), choices }), asking);
});

/**
 * Returns the values given when there are any, and otherwise several picked
 * at Effect's `Prompt.MultiSelect`.
 *
 * **When to use**
 *
 * Use for a repeatable flag or a variadic argument whose values are only
 * known when the command runs, such as the packages to act on.
 *
 * **Details**
 *
 * `choices` runs only when no value was given, and is shown as `Ask.Select`
 * shows it, failing the same way with `EmptyChoices` when it comes up empty.
 * The picks come back in the order `choices` lists them.
 *
 * `min` and `max` are Effect's: the prompt won't submit fewer or more. With a
 * `min` of 1 or more, nobody to pick fails with `MissingInput`, listing the
 * choices; without one, it gives an empty list.
 *
 * **Example** (Choosing at least one package)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const packageFlag = Flag.String("package").pipe(Flag.atLeast(0), CliKit.canAsk)
 *
 * declare const given: ReadonlyArray<string>
 *
 * const packages = Ask.MultiSelect({
 *   param: packageFlag,
 *   provided: given,
 *   message: "Which packages?",
 *   choices: Effect.succeed(["clikit", "repokit"]),
 *   what: "packages",
 *   min: 1
 * })
 * ```
 *
 * @category questions
 * @since 1.0.0
 */
export const MultiSelect = Effect.fn("Ask.MultiSelect")(function* <E = never, R = never>(
  options: MultiSelectOptions<E, R>,
) {
  if (options.provided.length > 0) {
    return options.provided;
  }
  const { choices, asking } = yield* offered(options);
  const picked = Prompt(EffectPrompt.MultiSelect({ ...selectOptions(options), choices }), asking);
  return yield* (options.min ?? 0) > 0
    ? picked
    : Effect.catchTag(picked, "MissingInput", () => Effect.succeed([]));
});

/**
 * The options of `Ask.Confirm`: Effect's `Prompt.Confirm` options, answered
 * by a boolean flag such as `--yes`.
 *
 * @category models
 * @since 1.0.0
 */
export interface ConfirmOptions<R = never>
  extends Answering<boolean, R>, EffectPrompt.ConfirmOptions {}

/**
 * Returns `true` when the flag was given, and otherwise asks at Effect's
 * `Prompt.Confirm`, defaulting to no unless `initial` says otherwise.
 *
 * **When to use**
 *
 * Use to confirm before acting, with a flag such as `--yes` to skip it.
 * Give `provided` as `true` for anything else that skips it too, such as a
 * dry run.
 *
 * **Details**
 *
 * When nobody can answer, it fails with `MissingInput` naming the flag.
 *
 * **Example** (Confirming a removal)
 *
 * ```ts
 * import { Flag } from "effect/cli"
 * import * as Ask from "@camocado/clikit/Ask"
 * import * as CliKit from "@camocado/clikit/CliKit"
 *
 * const yes = Flag.Boolean("yes").pipe(Flag.withDefault(false), CliKit.canAsk)
 *
 * declare const given: boolean
 *
 * const confirmed = Ask.Confirm({ param: yes, provided: given, message: "Remove it?" })
 * ```
 *
 * @category questions
 * @since 1.0.0
 */
export const Confirm = Effect.fn("Ask.Confirm")(function* <R = never>(options: ConfirmOptions<R>) {
  const { param, provided, intro, ...confirm } = options;
  if (provided) {
    return true;
  }
  return yield* Prompt(EffectPrompt.Confirm({ initial: false, ...confirm }), {
    param,
    ...introOf(intro),
  });
});
