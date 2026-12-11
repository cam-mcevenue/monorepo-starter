# Commands prompt through CliKit's Ask, not Effect's fallback prompts

Commands built on CliKit ask for missing input through CliKit's `Ask` questions and mark each parameter they ask for with when: `Ask.ifMissing` or `Ask.conditionally`. When nobody can answer, CliKit builds the command to run instead from Effect's `CommandSpec`. Effect has its own prompting (`Flag.withFallbackPrompt`, `Argument.withFallbackPrompt`), which would be less of our own code. We didn't use it because it can't do what real commands need: offer choices read at run time (`pkg add`'s templates come from disk), ask a question only when an earlier answer calls for it (the public scope, only for public packages), or reject an invalid answer before the next question (Effect runs every fallback while parsing, before the handler). Mixing the two would mean two ways to prompt, so CliKit keeps one.

## Consequences

- The questions are named for what they do, `Ask`, not `Fallback`: that is Effect's word for the mechanism this decision passes over.
- Effect reports a missing fallback-prompted parameter as a parse error; CliKit reports an unanswerable question as `MissingInput` with the whole command to run. A command that uses Effect's fallback prompts anyway gets the former.
- Revisit if Effect's prompts gain run-time choices and handler-time ordering.
