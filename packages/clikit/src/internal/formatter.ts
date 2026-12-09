import { Effect, Layer, Path } from "effect";
import { CliError, CliOutput, type HelpDoc, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "../CliKitError.ts";

/**
 * Effect's own formatter, with two changes for a CliKit CLI. Help examples a
 * CLI writes from the command path start with the invocation in place of the
 * root command's name, so each runs as printed; an example that starts with
 * anything else prints as written. With a root, error messages show paths
 * relative to it: Effect prints an error's `userMessage` through
 * `formatError`, as the cause of a `UserError`, and the root's prefix is
 * stripped from that message, so a path outside the root stays absolute.
 * CliKit's own errors print as they are: their message is a command to run,
 * with the arguments as given.
 */

/** `doc` with the invocation in place of the root command's name at the start of each example. */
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

export const layer = (options: { readonly invocation: string; readonly root?: string }) =>
  Layer.effect(
    CliOutput.Formatter,
    Effect.gen(function* () {
      const { canColor } = yield* TerminalCapabilities.TerminalCapabilities;
      const base = CliOutput.defaultFormatter({ colors: canColor });
      const prefix =
        options.root === undefined ? undefined : `${options.root}${(yield* Path.Path).sep}`;
      return {
        ...base,
        formatHelpDoc: (doc) => base.formatHelpDoc(withInvocation(doc, options.invocation)),
        formatError: (error) =>
          prefix !== undefined &&
          error._tag === "UserError" &&
          !CliKitError.isCliKitError(error.cause)
            ? base.formatError(
                new CliError.UserError({
                  cause: error.cause,
                  userMessage: error.message.replaceAll(prefix, ""),
                }),
              )
            : base.formatError(error),
      };
    }),
  );
