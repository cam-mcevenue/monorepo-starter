import { Console, Effect } from "effect";
import { CliConfig, CliOutput, GlobalFlag, type HelpDoc, TerminalCapabilities } from "effect/cli";

/**
 * Effect's own help and version output, routed by the stdout rule, and the
 * built-in flags that ask for them.
 */

/**
 * Help with the invocation in place of the root command's name at the start
 * of each example, so a CLI writes its examples from the command path and
 * they print runnable. An example that starts with anything else is kept.
 */
const withInvocation = (
  helpDoc: HelpDoc.HelpDoc,
  options: { readonly root: string; readonly invocation: string },
): HelpDoc.HelpDoc => {
  const { root, invocation } = options;
  if (helpDoc.examples === undefined || root === invocation) return helpDoc;
  return {
    ...helpDoc,
    examples: helpDoc.examples.map((example) =>
      example.command === root || example.command.startsWith(`${root} `)
        ? { ...example, command: `${invocation}${example.command.slice(root.length)}` }
        : example,
    ),
  };
};

/**
 * Effect's CLI output, routed by the stdout rule: help a person asked for,
 * by `--help` or by running a group without a subcommand, and `--version`
 * are the answer, so stdout; help for a command line that doesn't parse is
 * commentary on a failure, so it goes to stderr with the errors, under
 * `--json` too.
 */
export const presenter = (options: {
  /** The root command's name, which examples start with. */
  readonly root: string;
  readonly invocation: string;
}) =>
  CliOutput.layerPresenter({
    present: (event) => {
      if (event._tag === "Version") {
        return CliOutput.defaultPresenter.present(event);
      }
      const helpDoc = withInvocation(event.helpDoc, options);
      if (event._tag === "Help") {
        return CliOutput.defaultPresenter.present({ ...event, helpDoc });
      }
      return Effect.gen(function* () {
        const { canColor } = yield* TerminalCapabilities.TerminalCapabilities;
        const formatter = CliOutput.defaultFormatter({ colors: canColor });
        yield* Console.error(formatter.formatHelpDoc(helpDoc));
        yield* Console.error(formatter.formatErrors(event.errors));
      });
    },
  });

/** Effect's built-in global flags this CLI offers: no `--wizard`, no `--log-level`. */
export const builtInFlags = [GlobalFlag.Help, GlobalFlag.Version, GlobalFlag.Completions];

/** Configures Effect with `builtInFlags`. */
export const builtIns = CliConfig.layer({ builtIns: builtInFlags });
