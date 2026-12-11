/**
 * The capability to ask the person running the CLI for something, and the
 * only way a command prompts (ADR-0001).
 *
 * Commands ask through this and never check the terminal themselves.
 * `CliKit.layer` provides the interactive implementation when someone can
 * answer. Otherwise it provides one that fails every question with
 * `MissingInput`, naming the flag that answers it and the whole command to
 * run instead.
 *
 * Asking needs the CLI's `CommandTree`, which `CliKit.withRunMode` provides:
 * a command that asks doesn't compile until the root command has it.
 *
 * Every question names the one flag or argument that answers it: the
 * `Flag` or `Argument` the command declares, as `param`. A refusal spells it
 * `--tag` or `<name>`. Mark the parameters a command may ask for with
 * `CliKit.prompted`, so a refusal names every one still missing. A quit at a
 * prompt (Ctrl-C, or the end of input) interrupts the run, which exits 130.
 *
 * @since 1.0.0
 */
import { Context, Effect, Option } from "effect";
import { type Command, type Param, Prompt } from "effect/cli";
import * as CliKitError from "./CliKitError.ts";

/**
 * The root command, with the run mode's flags, as `CliKit.withRunMode` gives
 * it to every handler.
 *
 * **Details**
 *
 * Effect hands a handler only its own input, so the command to run instead is
 * read from the whole tree. A command never reads it itself: `Interaction`
 * does, when nobody can answer a question.
 *
 * @category services
 * @since 1.0.0
 */
export class CommandTree extends Context.Service<CommandTree, Command.Command.Any>()(
  "@camocado/clikit/Interaction/CommandTree",
) {}

/**
 * How a question is asked, whatever its prompt.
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
 * The shape of the `Interaction` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Ask `prompt` when someone can answer; otherwise fail with `MissingInput`. */
  readonly ask: <A, R = never>(
    prompt: Prompt.Prompt<A>,
    asking: Asking<R>,
  ) => Effect.Effect<A, CliKitError.MissingInput, R | CommandTree>;
}

/**
 * Asks the person running the CLI for a value.
 *
 * **When to use**
 *
 * Use `orAsk`, `orChoose` and `orChooseMany` for a parameter that wasn't given. Use `ask`
 * directly only for a prompt they don't cover.
 *
 * **Example** (Asking for confirmation)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Flag, Prompt } from "effect/cli"
 * import * as CliKit from "@camocado/clikit/CliKit"
 * import * as Interaction from "@camocado/clikit/Interaction"
 *
 * const yes = Flag.Boolean("yes").pipe(Flag.withDefault(false), CliKit.prompted)
 *
 * const confirm = Effect.gen(function* () {
 *   const interaction = yield* Interaction.Interaction
 *   return yield* interaction.ask(Prompt.Confirm({ message: "Remove it?" }), { param: yes })
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Interaction extends Context.Service<Interaction, Service>()(
  "@camocado/clikit/Interaction",
) {}

/**
 * A question for a text parameter, as `orAsk` asks it.
 *
 * @category models
 * @since 1.0.0
 */
export interface Question<R = never> {
  /** The question shown at the prompt. */
  readonly message: string;
  /** The optional text flag or argument that answers it, as the command declares it. */
  readonly param: Param.Param<Param.ParamKind, Option.Option<string>>;
  /** Fails with the sentence to show, and the question is asked again. */
  readonly validate?: (value: string) => Effect.Effect<string, string>;
  /** Runs before the question, and only when it is asked. */
  readonly intro?: Effect.Effect<void, never, R>;
}

/**
 * Returns a text parameter's value when it was given, and otherwise asks
 * `question`.
 *
 * **When to use**
 *
 * Use for an optional text flag or argument the command can't run without.
 *
 * **Details**
 *
 * When nobody can answer, it fails with `MissingInput`. A `validate` failure
 * shows its sentence and asks again.
 *
 * **Example** (Asking for a missing name)
 *
 * ```ts
 * import { Option } from "effect"
 * import { Argument } from "effect/cli"
 * import * as CliKit from "@camocado/clikit/CliKit"
 * import * as Interaction from "@camocado/clikit/Interaction"
 *
 * const nameArgument = Argument.String("name").pipe(Argument.optional, CliKit.prompted)
 *
 * declare const given: Option.Option<string>
 *
 * const name = Interaction.orAsk(given, { message: "Package name?", param: nameArgument })
 * ```
 *
 * @category utils
 * @since 1.0.0
 */
export const orAsk = Effect.fn("Interaction.orAsk")(function* <R = never>(
  value: Option.Option<string>,
  question: Question<R>,
) {
  if (Option.isSome(value)) {
    return value.value;
  }
  const interaction = yield* Interaction;
  return yield* interaction.ask(
    Prompt.String({
      message: question.message,
      ...(question.validate === undefined ? {} : { validate: question.validate }),
    }),
    {
      param: question.param,
      ...(question.intro === undefined ? {} : { intro: question.intro }),
    },
  );
});

/**
 * One of the values `orChoose` offers, shown as `title` and given back as `value`.
 *
 * @category models
 * @since 1.0.0
 */
export interface Choice {
  /** What the prompt and the list of choices show. */
  readonly title: string;
  /** What picking it returns. */
  readonly value: string;
}

/**
 * What `orChoose` and `orChooseMany` need beyond the values given, which
 * `param` parses as an `A`.
 *
 * @category models
 * @since 1.0.0
 */
export interface Choosing<A, E, R> {
  /** The flag or argument that answers this, as the command declares it. */
  readonly param: Param.Param<Param.ParamKind, A>;
  /** The question shown at the prompt. */
  readonly message: string;
  /** The values to pick from, read only when no value was given. */
  readonly choices: Effect.Effect<ReadonlyArray<string | Choice>, E, R>;
  /** What the choices are, such as `templates`, for `EmptyChoices`. */
  readonly what: string;
}

/**
 * The choices `options` offers, each as a `Choice`, and how `ask` lists them
 * when nobody can pick; failing with `EmptyChoices` when there are none.
 */
const offered = Effect.fnUntraced(function* <A, E, R>(options: Choosing<A, E, R>) {
  const choices = (yield* options.choices).map((choice): Choice =>
    typeof choice === "string" ? { title: choice, value: choice } : choice,
  );
  if (choices.length === 0) {
    return yield* new CliKitError.EmptyChoices({ what: options.what });
  }
  const asking: Asking = {
    param: options.param,
    available: choices.map((choice) => choice.title),
  };
  return { choices, asking };
});

/**
 * Returns a choice's value when it was given, and otherwise one picked from
 * `choices`.
 *
 * **When to use**
 *
 * Use for an optional flag whose values are only known when the command runs,
 * such as the templates or packages in the repo.
 *
 * **Details**
 *
 * `choices` runs only when no value was given. A choice is its value, or a
 * `Choice` shown by a title of its own, such as a name with its path beside
 * it. When it comes up empty, this fails with `EmptyChoices`, naming `what`
 * was looked for, whether or not anyone could pick. When nobody can pick, it
 * fails with `MissingInput`, listing the choices as they are shown.
 *
 * **Example** (Choosing a template)
 *
 * ```ts
 * import { Effect, Option } from "effect"
 * import { Flag } from "effect/cli"
 * import * as CliKit from "@camocado/clikit/CliKit"
 * import * as Interaction from "@camocado/clikit/Interaction"
 *
 * const templateFlag = Flag.String("template").pipe(Flag.optional, CliKit.prompted)
 *
 * declare const given: Option.Option<string>
 *
 * const template = Interaction.orChoose({
 *   provided: given,
 *   param: templateFlag,
 *   message: "Which template?",
 *   choices: Effect.succeed(["pkg-effect"]),
 *   what: "templates"
 * })
 * ```
 *
 * @category utils
 * @since 1.0.0
 */
export const orChoose = Effect.fn("Interaction.orChoose")(function* <E, R>(
  options: Choosing<Option.Option<string>, E, R> & {
    /** The value given on the command line, if any. */
    readonly provided: Option.Option<string>;
  },
) {
  if (Option.isSome(options.provided)) {
    return options.provided.value;
  }
  const { choices, asking } = yield* offered(options);
  const interaction = yield* Interaction;
  return yield* interaction.ask(Prompt.Select({ message: options.message, choices }), asking);
});

/**
 * Returns the values given when there are any, and otherwise several picked
 * from `choices`.
 *
 * **When to use**
 *
 * Use for a repeatable flag or a variadic argument whose values are only
 * known when the command runs, such as the packages to act on.
 *
 * **Details**
 *
 * `choices` runs only when no value was given, and is shown as `orChoose`
 * shows it, failing the same way with `EmptyChoices` when it comes up empty.
 * The picks come back in the order `choices` lists them.
 *
 * `required`, `true` unless set, means at least one must be picked: the
 * prompt won't submit nothing, and when nobody can pick, this fails with
 * `MissingInput`, listing the choices. Not required, nothing picked, or
 * nobody to pick, gives an empty list.
 *
 * **Example** (Choosing packages)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Flag } from "effect/cli"
 * import * as CliKit from "@camocado/clikit/CliKit"
 * import * as Interaction from "@camocado/clikit/Interaction"
 *
 * const packageFlag = Flag.String("package").pipe(Flag.atLeast(0), CliKit.prompted)
 *
 * declare const given: ReadonlyArray<string>
 *
 * const packages = Interaction.orChooseMany({
 *   provided: given,
 *   param: packageFlag,
 *   message: "Which packages?",
 *   choices: Effect.succeed(["clikit", "repokit"]),
 *   what: "packages"
 * })
 * ```
 *
 * @category utils
 * @since 1.0.0
 */
export const orChooseMany = Effect.fn("Interaction.orChooseMany")(function* <E, R>(
  options: Choosing<ReadonlyArray<string>, E, R> & {
    /** The values given on the command line, if any. */
    readonly provided: ReadonlyArray<string>;
    /** Whether at least one must be picked; `true` unless set. */
    readonly required?: boolean;
  },
) {
  if (options.provided.length > 0) {
    return options.provided;
  }
  const required = options.required ?? true;
  const { choices, asking } = yield* offered(options);
  const interaction = yield* Interaction;
  const picked = interaction.ask(
    Prompt.MultiSelect({ message: options.message, choices, ...(required ? { min: 1 } : {}) }),
    asking,
  );
  return yield* required
    ? picked
    : Effect.catchTag(picked, "MissingInput", () => Effect.succeed([]));
});
