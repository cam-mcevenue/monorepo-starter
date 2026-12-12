/**
 * Effect's own formatter, with two changes for a CliKit CLI. Help examples a
 * CLI writes from the command path start with the invocation in place of the
 * root command's name, so each runs as printed; an example that starts with
 * anything else prints as written. Error messages show paths relative to
 * the root: Effect prints an error's `userMessage` through
 * `formatError`, as the cause of a `UserError`, and the root's prefix is
 * stripped from that message, so a path outside the root stays absolute.
 * `MissingInput` and `CheckFailed` print the command they suggest with the
 * arguments as given.
 */
import { Effect, Layer, Path, Schema } from "effect";
import { CliError, CliOutput, type HelpDoc, TerminalCapabilities } from "effect/cli";
import { CheckFailed, MissingInput } from "../CliKitError.ts";

const isMissingInput = Schema.is(MissingInput);
const isCheckFailed = Schema.is(CheckFailed);

/** `error`'s message with `prefix` stripped, except from a command it suggests. */
const withoutRoot = (error: CliError.UserError, prefix: string) => {
  const strip = (text: string) => text.replaceAll(prefix, "");
  const command = isCheckFailed(error.cause) ? error.cause.fixCommand : undefined;
  return command === undefined
    ? strip(error.message)
    : error.message.split(command).map(strip).join(command);
};

const withInvocation = (doc: HelpDoc.HelpDoc, invocation: string): HelpDoc.HelpDoc => {
  const root = doc.commandPath?.[0];
  if (doc.examples === undefined || root === undefined || root === invocation) {
    return doc;
  }
  return {
    ...doc,
    examples: doc.examples.map((example) =>
      example.command === root || example.command.startsWith(`${root} `)
        ? { ...example, command: `${invocation}${example.command.slice(root.length)}` }
        : example,
    ),
  };
};

/** @internal */
export const layer = (options: { readonly invocation: string; readonly root: string }) =>
  Layer.effect(
    CliOutput.Formatter,
    Effect.gen(function* () {
      const { canColor } = yield* TerminalCapabilities.TerminalCapabilities;
      const base = CliOutput.defaultFormatter({ colors: canColor });
      const prefix = `${options.root}${(yield* Path.Path).sep}`;
      return {
        ...base,
        formatHelpDoc: (doc) => base.formatHelpDoc(withInvocation(doc, options.invocation)),
        formatError: (error) =>
          error._tag === "UserError" && !isMissingInput(error.cause)
            ? base.formatError(
                new CliError.UserError({
                  cause: error.cause,
                  userMessage: withoutRoot(error, prefix),
                }),
              )
            : base.formatError(error),
      };
    }),
  );
