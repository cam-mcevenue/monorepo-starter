# GLOSSARY.md Format

## Structure

```md
# {Name of the docs folder's scope}

## Language

**Order**:
{A one or two sentence description of the term}
_Avoid_: Purchase, transaction

**Invoice**:
A request for payment sent to a customer after delivery.
_Avoid_: Bill, payment request

**Customer**:
A person or organization that places orders.
_Avoid_: Client, buyer, account
```

## Rules

- **Be opinionated.** When multiple words exist for the same concept, pick the best one and list the others under `_Avoid_`.
- **Keep definitions tight.** One or two sentences max. Define what it IS, not what it does.
- **Only include terms specific to this project.** General programming concepts (timeouts, error types, utility patterns) don't belong even if the project uses them extensively. Before adding a term, ask: is this a concept unique to this project, or a general concept? Only the former belongs.
- **Group terms under subheadings** when natural clusters emerge. If all terms belong to a single cohesive topic, a flat list is fine.
- **Link with relative Markdown links** (`[Invoice](../../finance/_ai-docs/GLOSSARY.md)`), never bare paths, so a link checker can verify them.

## Which glossary

A term lives in exactly one glossary: the one in the docs folder whose work uses it. A term that means the same thing across several docs folders goes in the shared glossary that covers them, when one exists; otherwise one docs folder defines it and the others link to it. A word that means different things in each folder is defined in each, and left out of the shared glossary.
