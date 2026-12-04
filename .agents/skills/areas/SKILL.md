---
name: areas
description: What an area is, and how work/ and each area in it are laid out.
disable-model-invocation: true
user-invocable: false
---

# Areas

An **area** is a self-contained part of the work outside the code, such as `finance` or `prose`, in `work/<area>/`. `/area-create` adds them. A mode that works in an area names it.

An area's `_ai-docs/` is the docs folder, its `_tmp/` the temp folder and its `_outbox/` the outbox of the mode that works in it. `work/` itself holds what every area shares: `work/GLOSSARY.md` for terms that mean the same thing in every area, and `work/_adrs/` for decisions that hold across areas. Read `work/GLOSSARY.md`, then start at the area's `_ai-docs/ROUTER.md`.

```text
work/
├── ROUTER.md          the shared glossary, and each area
├── GLOSSARY.md        terms that mean the same thing in every area
├── _adrs/             decisions that hold across areas, from the first one
└── <area>/
    ├── _ai-docs/      what agents know about the area
    ├── _inbox/        where the operator drops files without sorting them
    ├── _outbox/       the area's outbox
    ├── _tmp/          the area's temp folder
    └── …              what agents produce for the area, as its mode lays out
```

Everything in `_inbox/`, `_outbox/` and `_tmp/` is gitignored, except a `.gitkeep` in each.

The inbox rules below, and the temp folder's and outbox's in [[mode-base]], are the base for every area. A mode's `DIRECTORY-LAYOUT.md` can narrow or change what goes in one of these folders; where it does, the mode wins.

## The inbox

When the operator points you at an inbox, propose where each file belongs (a folder in the area, a place in its `_ai-docs/`, or wherever a skill keeps it) and move it once they confirm. A file you can't place stays, and you ask about it.
