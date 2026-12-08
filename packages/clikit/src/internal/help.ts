import { Console, Effect, Option, Ref } from "effect";
import { CliConfig, type CliError, CliOutput, GlobalFlag, type HelpDoc } from "effect/cli";
import * as Print from "./print.ts";

/**
 * Effect's own help and version output, routed by the stdout rule, and the
 * built-in flags that ask for them.
 */

/**
 * Help Effect showed without being asked, held until `CliKit.run` knows why:
 * Effect shows the same implicit help for a command line that doesn't parse
 * and for a command chosen without a handler.
 */
export type HeldHelp = Ref.Ref<Option.Option<HelpDoc.HelpDoc>>;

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

/** A command's help, and any parse errors, on stderr: commentary on a failure. */
const printHelp = Effect.fnUntraced(function* (options: {
  readonly helpDoc: HelpDoc.HelpDoc;
  readonly errors: ReadonlyArray<CliError.NonShowHelpErrors>;
}) {
  const stderrColor = yield* Print.colorOnStderr;
  const formatter = CliOutput.defaultFormatter({ colors: stderrColor });
  yield* Console.error(formatter.formatHelpDoc(options.helpDoc));
  if (options.errors.length > 0) {
    yield* Console.error(formatter.formatErrors(options.errors));
  }
});

/**
 * Effect's CLI output, routed by the stdout rule: a requested `--help` or
 * `--version` is the answer, so stdout; any other help is commentary, so
 * stderr, and under `--json` nothing, since the error printed as JSON
 * carries the failure. Implicit help is held rather than printed, for
 * `printHeldHelp`.
 */
export const presenter = (options: {
  readonly json: boolean;
  readonly heldHelp: HeldHelp;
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
      return event._tag === "Help" && event.reason === "Requested"
        ? CliOutput.defaultPresenter.present({ ...event, helpDoc })
        : options.json
          ? Effect.void
          : event._tag === "Help"
            ? Ref.set(options.heldHelp, Option.some(helpDoc))
            : printHelp({ helpDoc, errors: event.errors });
    },
  });

/** The held help on stderr, for a command line that didn't parse: it shows what's accepted. */
export const printHeldHelp = (heldHelp: HeldHelp) =>
  Ref.get(heldHelp).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.void,
        onSome: (helpDoc) => printHelp({ helpDoc, errors: [] }),
      }),
    ),
  );

/** Effect's built-in global flags this CLI offers: no `--wizard`, no `--log-level`. */
export const builtInFlags = [GlobalFlag.Help, GlobalFlag.Version, GlobalFlag.Completions];

/** Configures Effect with `builtInFlags`. */
export const builtIns = CliConfig.layer({ builtIns: builtInFlags });
