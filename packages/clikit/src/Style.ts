/**
 * Styling a command's Result text by meaning, not colour.
 *
 * One meaning per function, so a skimming eye learns it once:
 *
 * | Function     | Marks                                       | On a terminal |
 * | ------------ | ------------------------------------------- | ------------- |
 * | `code`       | a name, path, flag or setting in a sentence | cyan          |
 * | `label`      | the file a finding is about                 | yellow        |
 * | `success`    | a status tag for a change made              | bold green    |
 * | `caution`    | a status tag for nothing done, or a warning | bold orange   |
 * | `info`       | a status tag for what to do next            | bold cyan     |
 * | `addition`   | a step that only adds                       | green         |
 * | `alteration` | a step that changes what is there           | yellow        |
 * | `danger`     | a destructive step                          | red           |
 *
 * Status tags are bold; steps are not. A step's colour says how much it
 * risks: green adds, yellow changes, red destroys. Orange keeps a warning
 * apart from a change. It is a 256-colour code, which current terminals all
 * show.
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
export type Meaning =
  | "code"
  | "label"
  | "success"
  | "caution"
  | "info"
  | "addition"
  | "alteration"
  | "danger";

/**
 * One function per `Meaning`, each returning its text styled for that meaning.
 *
 * @category models
 * @since 1.0.0
 */
export type Service = { readonly [M in Meaning]: (text: string) => string };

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
 *   Effect.map(Style.Style, (style) => `${style.success("Created")} ${style.code(name)}`)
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
  success: [`${ESC}1m${ESC}32m`, `${ESC}39m${ESC}22m`],
  caution: [`${ESC}1m${ESC}38;5;208m`, `${ESC}39m${ESC}22m`],
  info: [`${ESC}1m${ESC}36m`, `${ESC}39m${ESC}22m`],
  addition: [`${ESC}32m`, `${ESC}39m`],
  alteration: [`${ESC}33m`, `${ESC}39m`],
  danger: [`${ESC}31m`, `${ESC}39m`],
};

const paint =
  (meaning: Meaning, colors: boolean) =>
  (text: string): string => {
    if (!colors) {
      return text;
    }
    const [open, close] = SGR[meaning];
    return `${open}${text}${close}`;
  };

const make = ({ colors }: { readonly colors: boolean }): Service =>
  Style.of({
    code: paint("code", colors),
    label: paint("label", colors),
    success: paint("success", colors),
    caution: paint("caution", colors),
    info: paint("info", colors),
    addition: paint("addition", colors),
    alteration: paint("alteration", colors),
    danger: paint("danger", colors),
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
