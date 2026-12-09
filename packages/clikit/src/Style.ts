import { Context, Effect, Layer } from "effect";
import { TerminalCapabilities } from "effect/cli";

/**
 * Styling a command's Result text by meaning, not colour. One meaning per
 * function, so a skimming eye learns it once:
 *
 * | Function  | Marks                                        | On a terminal |
 * | --------- | -------------------------------------------- | ------------- |
 * | `code`    | a name, path, flag or setting in a sentence  | cyan          |
 * | `label`   | the file a finding is about                  | yellow        |
 * | `success` | a status tag for a change made               | bold green    |
 * | `caution` | a status tag for nothing done, or a warning  | bold yellow   |
 * | `info`    | a status tag for what to do next             | bold cyan     |
 * | `danger`  | a destructive step                           | red           |
 *
 * Colour is decided once, from Effect's `TerminalCapabilities.canColor`;
 * with colour off, every function returns its input unchanged, so no escape
 * code reaches a pipe, a file or JSON. Errors don't use it: their messages
 * are plain text.
 */

export type Meaning = "code" | "label" | "success" | "caution" | "info" | "danger";

export type Service = { readonly [M in Meaning]: (text: string) => string };

export class Style extends Context.Service<Style, Service>()("@camocado/clikit/Style") {}

const ESC = "\x1b[";
const SGR: Record<Meaning, readonly [open: string, close: string]> = {
  code: [`${ESC}36m`, `${ESC}39m`],
  label: [`${ESC}33m`, `${ESC}39m`],
  success: [`${ESC}1m${ESC}32m`, `${ESC}39m${ESC}22m`],
  caution: [`${ESC}1m${ESC}33m`, `${ESC}39m${ESC}22m`],
  info: [`${ESC}1m${ESC}36m`, `${ESC}39m${ESC}22m`],
  danger: [`${ESC}31m`, `${ESC}39m`],
};

/** `text` in `meaning`'s colour, or unchanged when colour is off. */
const paint =
  (meaning: Meaning, colors: boolean) =>
  (text: string): string => {
    if (!colors) {
      return text;
    }
    const [open, close] = SGR[meaning];
    return `${open}${text}${close}`;
  };

/** The style for a terminal that can colour, or one that can't. */
const make = ({ colors }: { readonly colors: boolean }): Service =>
  Style.of({
    code: paint("code", colors),
    label: paint("label", colors),
    success: paint("success", colors),
    caution: paint("caution", colors),
    info: paint("info", colors),
    danger: paint("danger", colors),
  });

/** The style for this run, coloured when `TerminalCapabilities.canColor` says so. */
export const layer = Layer.effect(
  Style,
  Effect.map(TerminalCapabilities.TerminalCapabilities, ({ canColor }) =>
    make({ colors: canColor }),
  ),
);
