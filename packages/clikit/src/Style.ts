/**
 * Styling a command's Result text by meaning, not colour.
 *
 * One meaning per function, so a skimming eye learns it once:
 *
 * | Function     | Marks                                       | On a terminal  |
 * | ------------ | ------------------------------------------- | -------------- |
 * | `code`       | a name, path, flag or setting in a sentence | cyan           |
 * | `label`      | the file a finding is about                 | yellow         |
 * | `addition`   | a change that only adds                     | green          |
 * | `alteration` | a change to what is there                   | yellow         |
 * | `danger`     | a destructive change                        | red            |
 * | `caution`    | nothing done, or a warning                  | orange         |
 * | `info`       | what to do next                             | light blue     |
 *
 * `tag` makes a status tag, such as `[Created]`, bold. A tag takes the meaning
 * of what it reports, so a dry run's `remove` and a real run's `[Removed]` are
 * the same red. Colours run by risk: green adds, yellow changes, red
 * destroys; orange keeps a warning apart from a change, and light blue keeps
 * an instruction apart from a name. Orange and light blue are 256-colour
 * codes, which current terminals all show.
 *
 * Colour is decided once, from Effect's `TerminalCapabilities.canColor`. With
 * colour off, every function returns its input unchanged, so no escape code
 * reaches a pipe, a file or JSON. Errors don't use it: their messages are
 * plain text.
 *
 * @since 1.0.0
 */
import { Context, Effect, Layer } from "effect";
import { TerminalCapabilities } from "effect/cli";

/**
 * What a piece of text marks, which decides how it is styled.
 *
 * @category models
 * @since 1.0.0
 */
export type Meaning = "code" | "label" | "addition" | "alteration" | "danger" | "caution" | "info";

/**
 * One function per `Meaning`, each returning its text styled for that meaning.
 *
 * @category models
 * @since 1.0.0
 */
export type Service = { readonly [M in Meaning]: (text: string) => string } & {
  /** Makes styled text a status tag: bold. */
  readonly tag: (text: string) => string;
};

/**
 * The style for this run.
 *
 * **Example** (Styling a Result line)
 *
 * ```ts
 * import { Effect } from "effect"
 * import * as Style from "@camocado/clikit/Style"
 *
 * const line = (name: string) =>
 *   Effect.map(Style.Style, (style) => `${style.tag(style.addition("Created"))} ${style.code(name)}`)
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Style extends Context.Service<Style, Service>()("@camocado/clikit/Style") {}

const ESC = "\x1b[";
const SGR: Record<Meaning, readonly [open: string, close: string]> = {
  code: [`${ESC}36m`, `${ESC}39m`],
  label: [`${ESC}33m`, `${ESC}39m`],
  addition: [`${ESC}32m`, `${ESC}39m`],
  alteration: [`${ESC}33m`, `${ESC}39m`],
  danger: [`${ESC}31m`, `${ESC}39m`],
  caution: [`${ESC}38;5;208m`, `${ESC}39m`],
  info: [`${ESC}38;5;117m`, `${ESC}39m`],
};
const BOLD = [`${ESC}1m`, `${ESC}22m`] as const;

const wrap =
  ([open, close]: readonly [string, string], colors: boolean) =>
  (text: string): string =>
    colors ? `${open}${text}${close}` : text;

const paint = (meaning: Meaning, colors: boolean) => wrap(SGR[meaning], colors);

const make = ({ colors }: { readonly colors: boolean }): Service =>
  Style.of({
    code: paint("code", colors),
    label: paint("label", colors),
    addition: paint("addition", colors),
    alteration: paint("alteration", colors),
    danger: paint("danger", colors),
    caution: paint("caution", colors),
    info: paint("info", colors),
    tag: wrap(BOLD, colors),
  });

/**
 * The style for this run, coloured when `TerminalCapabilities.canColor` says
 * so.
 *
 * **Details**
 *
 * `CliKit.layer` provides it. Provide it directly only in a program that
 * doesn't use `CliKit.layer`, such as a test.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.effect(
  Style,
  Effect.map(TerminalCapabilities.TerminalCapabilities, ({ canColor }) =>
    make({ colors: canColor }),
  ),
);
