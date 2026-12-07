/**
 * The command a failure suggests running instead, built from the run itself
 * so no command spells out its own usage.
 */

/**
 * The invocation in place of the root command's name, the rest of the command
 * path, `next` (such as a `<command>` placeholder), then the arguments as
 * given with the path's words taken out, so `--json` and `--no-input` carry
 * over wherever they were typed.
 *
 * The path's words are taken out in order, each at its first match before a
 * bare `--`. A flag value equal to a later path word, typed before that word,
 * would be taken in its place; no command here has such a value.
 */
export const make = (options: {
  readonly invocation: string;
  /** The command path as Effect reports it, root name first. */
  readonly commandPath: ReadonlyArray<string>;
  readonly args: ReadonlyArray<string>;
  readonly next?: ReadonlyArray<string>;
}): string => {
  const path = options.commandPath.slice(1);
  const end = options.args.indexOf("--");
  const rest: Array<string> = [];
  let matched = 0;
  for (const [index, arg] of options.args.entries()) {
    if ((end === -1 || index < end) && arg === path[matched]) {
      matched += 1;
    } else {
      rest.push(arg);
    }
  }
  return [options.invocation, ...path, ...(options.next ?? []), ...rest].join(" ");
};
