# Setting up the issue tracker

Run once per repo, when `ai-docs/ISSUE-TRACKER.md` is missing. As a worker, don't set up: stop and report that the repo needs it.

If `ai-docs/` doesn't exist yet, create it first, as your mode says.

## 1. Explore

**The target repo**: `gh repo view --json nameWithOwner,isFork`. If it fails, stop and tell the operator what's missing (a GitHub remote, or `gh` access).

**The labels**: `gh label list`, against the table in `SKILL.md`.

## 2. Present and confirm

Show the operator the target repo and the draft of `ai-docs/ISSUE-TRACKER.md` from step 3. When `isFork` is true, say so: `gh` can target the upstream parent, so the operator confirms which repo issues go to.

Show each label from the table that doesn't exist yet on the target repo, with its description, for its own approval: creating them changes the repo on GitHub.

Done when the operator has approved the target repo, the file and the labels.

## 3. Write

**`ai-docs/ISSUE-TRACKER.md`**, with the confirmed target repo and whether it's a fork:

```md
# Issue tracker

Context for `use-issue-tracker` in this repo. The skill defines the workflow; this file adds what's specific to this repo.

**Repo:** <owner/name>
**Fork:** <yes|no>

## Notes
```

**`ai-docs/ROUTER.md`** gets a line for it:

```md
- [ISSUE-TRACKER.md](./ISSUE-TRACKER.md): this repo's context for `use-issue-tracker`. Read before touching issues.
```

**The GitHub labels** the operator approved, each with its meaning as the description: `gh label create <name> --description "<meaning>"`. A label that already exists stays as it is.

## 4. Done

Report the file and the labels created, then go back to the step that sent you here.
