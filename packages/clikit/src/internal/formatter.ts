import { Effect, Layer, Path } from "effect";
import { CliError, CliOutput, TerminalCapabilities } from "effect/cli";
import * as CliKitError from "../CliKitError.ts";

/**
 * Effect's own formatter, with error messages showing paths relative to
 * `root`. Effect prints an error's `userMessage` through `formatError`, as
 * the cause of a `UserError`; its root prefix is stripped from that message,
 * so a path outside the root stays absolute. CliKit's own errors are printed
 * as they are: their message is a command to run, with the arguments as
 * given. Help keeps Effect's formatting.
 */
export const layer = (root: string) =>
  Layer.effect(
    CliOutput.Formatter,
    Effect.gen(function* () {
      const { canColor } = yield* TerminalCapabilities.TerminalCapabilities;
      const base = CliOutput.defaultFormatter({ colors: canColor });
      const prefix = `${root}${(yield* Path.Path).sep}`;
      return {
        ...base,
        formatError: (error) =>
          error._tag === "UserError" && !CliKitError.isCliKitError(error.cause)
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
