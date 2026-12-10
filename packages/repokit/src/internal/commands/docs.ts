/**
 * `docs check`, for the API docs: the doc comments in each package's `src/`.
 * Not `ai-docs/`, what agents read about the Repo.
 */
import { Command } from "effect/cli";
import { check } from "./docs/check.ts";
import * as Options from "./options.ts";

/** @internal */
export const docs = Command.make("docs").pipe(
  Command.withDescription(
    "The API docs: the doc comments in each package's src/, not ai-docs/, which agents read",
  ),
  Options.examples([
    {
      args: "check -- effect-tsgo tsrs",
      description: "Typecheck every ts example in a doc comment with the Repo's compiler",
    },
    {
      args: "check --json",
      description: "The packages checked, as JSON; failures still go to stderr",
    },
  ]),
  Command.withSubcommands([check]),
);
