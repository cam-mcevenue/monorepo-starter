/**
 * `jsdoc typecheck`, for the JSDoc comments in each package's `src/`.
 */
import { Command } from "effect/cli";
import { typecheck } from "./jsdoc/typecheck.ts";
import * as Options from "./options.ts";

/** @internal */
export const jsdoc = Command.make("jsdoc").pipe(
  Command.withDescription("Check the JSDoc comments in each package's src/"),
  Options.examples([
    {
      args: "typecheck -- effect-tsgo tsrs",
      description: "Typecheck the ts examples in JSDoc comments with the Repo's compiler",
    },
    {
      args: "typecheck --json",
      description: "The packages checked, as JSON; failures still go to stderr",
    },
  ]),
  Command.withSubcommands([typecheck]),
);
