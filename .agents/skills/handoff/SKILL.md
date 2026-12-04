---
name: handoff
description: Write the conversation into a handoff document for a fresh session, and optionally start that session in the background.
argument-hint: "What will the next session be used for? Ask to start it now to launch it in the background."
disable-model-invocation: true
---

Write a handoff document summarising the current conversation so a fresh agent can continue the work. Save it to `handoff-<slug>.md` in your temp folder, with the slug from the next session's focus.

Open the document with the skills the next agent should read: the first line is `Read <path> before anything else.`, with `<path>` the absolute path of this session's mode's `SKILL.md`. Then name the suggested skills in double brackets, like [[tdd]]: the mode tells the next agent where they live.

Do not duplicate content already captured in other artifacts (specs, plans, ADRs, issues, commits, diffs). Reference them by path or URL instead.

Redact any sensitive information, such as API keys, passwords, or personally identifiable information, since the document may become an agent's prompt.

If the operator passed arguments, treat them as a description of what the next session will focus on and tailor the doc accordingly.

## Starting the next session

Only when the arguments ask for the next session to start now: read `references/<harness>.md` from this skill's folder for the harness you are running in (`claude.md` for Claude Code), and follow it. With no file for your harness, say so and give the operator the document's path.
