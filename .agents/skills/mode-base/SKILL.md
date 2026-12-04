---
name: mode-base
description: "What every mode builds on: the operator, where skills and docs live, and the core triggers and principles. Read first by every mode and its workers."
disable-model-invocation: true
user-invocable: false
---

# Mode base

Every mode, and every agent a mode starts, reads this first. Skills run only under a mode.

The **operator** is the person running this session: they decide, approve and answer questions.

Bundled skills named in double brackets, like [[tdd]], are files: read `../<name>/SKILL.md` from this file's folder with the file-read tool. A skill of the same name in the skill listing is a different copy. When a trigger or step names a skill, here or in another skill, read it in full before acting, then work by it. A skill already read this session stays in force: work from that copy rather than reading it again.

A skill missing from disk isn't installed. In the main session, tell the operator once and ask: install it and retry, or carry on without it. As a worker, carry on and name the missing skill in your report.

## Docs

Your **docs folder** holds what agents know about your work: the one your mode names. Start at its `ROUTER.md`. Its docs override a skill where the two conflict.

Assume your environment is ephemeral: the next agent to work in this repo may start on another machine, with none of this one's state. Save nothing to your agent's memory or anywhere outside the repo. What should outlast the session goes in your docs folder.

Your **temp folder** is the `_tmp/` your mode names: throwaway files for this session, such as intermediate output, one-off scripts and drafts. Nothing in it is knowledge or a result, and it can be cleared at any time; anything worth keeping moves to the docs folder or a work folder.

Your **outbox** is the `_outbox/` your mode names: finished artifacts that leave the workflow for a person, the operator or someone they pass it to. The test: will a person take this file out of the workflow to act on it (key it in, send it, sign it, have someone fill it in)? Yes → the outbox. Files the workflow's own steps read or keep stay where your mode puts them, even when the operator reads them too. A file that comes back, such as a filled-in questionnaire, comes back through the inbox, where your mode has one. Draft in the temp folder and move the file once it's finished. Whenever you put a file in the outbox, name its path in your reply. The operator deletes it once acted on; agents leave the outbox to them.

Where your mode says more about what goes in either folder, your mode wins. No router lists them. If one doesn't exist, create it with an empty `.gitkeep`, and add `<folder>/*` and `!<folder>/.gitkeep` to `.gitignore` if they're missing.

## Triggers

- Domain terms, a glossary, an ADR, or a docs folder added, renamed or removed → [[domain-modeling]]
- A question that needs primary sources, or reading to delegate → [[research]]
- Writing or editing a skill, `AGENTS.md` or `CLAUDE.md` → [[writing-for-agents]]

## Principles

Each entry names when it applies. Each is the **principle-<title>** skill, with the title in kebab case, hyphens kept and other punctuation dropped. Read a principle in full before you apply it. A mode can list more.

In your final report, name each principle that shaped a decision and the choice it changed. Cite only principles you read this session.

- **Prove It Works.** Before you declare a task done.
- **Encode Lessons in Structure.** You're writing the same instruction a second time, or the operator corrects the same mistake again.
- **Guard the Context Window.** Context is filling: large outputs, long files, repeated reads, fan-out planning.
