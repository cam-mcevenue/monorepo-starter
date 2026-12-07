---
name: tdd
description: "Test-driven development, an agreed test list and then one red-green-refactor slice at a time."
disable-model-invocation: true
---

# Test-Driven Development

TDD is a feedback loop: list the behaviours, then turn them into tests one at a time, each going **red**, then **green**, then refactored. This skill is the steps of that loop and the reference that makes it produce tests worth keeping. Consult the reference before and during the loop, not after.

When exploring the codebase, read the glossaries in `ai-docs/` so test names and interface vocabulary match the project's domain language, and respect ADRs in the area you're touching.

## What a good test is

Tests verify behavior through public interfaces, not implementation details. Code can change entirely; tests shouldn't. A good test reads like a specification: "user can checkout with valid cart" tells you exactly what capability exists, and it survives refactors because it doesn't care about internal structure.

See [tests.md](tests.md) for examples and [mocking.md](mocking.md) for mocking guidelines.

## Seams: where tests go

A **seam** is the public boundary you test at: the interface where you observe behavior without reaching inside. Tests live at seams, never against internals. You can't test everything, so agreeing the seams up front is how testing effort lands on the critical paths and complex logic instead of every edge case.

When the shape of that interface is itself in question (how deep the module is, where the seam belongs, what the interface should expose), read [[architect]] for the vocabulary. It is the shared source of the module, interface, depth, seam, adapter, leverage and locality terms: consult its glossary and principles, without running its design steps.

## Steps

**Under a spec**, its user stories and implementation decisions are the agreed seams, test list and interface: derive steps 1 and 2 from it and carry on to step 3 without stopping for the operator.

1. **Agree the seams.** Ask: "What's the public interface, and which seams should we test?" Give each proposed seam a one-line note on what it catches and what it misses. Done when the operator has confirmed every seam a test will sit at.
2. **Write the test list**, before the first test. Each item is one observable behaviour at an agreed seam: how it's called, and what it returns or how it fails, as a signature sketch, not test code. An item you can't phrase as an observable behaviour means you're designing too early: rephrase it as what a caller sees, or drop it. Done when the operator has agreed the list and the interface it implies.
3. **Run the loop** for each item on the list:
   1. Turn exactly one item into a runnable test. It goes **red**, failing for the reason the item names.
   2. Make it **green** with only enough code to pass it and every earlier test. A scenario you discover goes on the list, not into a test yet.
   3. **Refactor**, when the code this cycle touched can be clearer: behaviour unchanged, every test green throughout. Count the tests that broke: the count is zero. A test that broke describes the implementation: rewrite it at the seam.

   Done when the list is empty and every test is green.

**When the agreed interface must change** to make an item green, stop and re-agree it with the operator (under a spec, report it instead of changing it). The list and the interface move together.

## Rules

- **A hard test is a design signal.** When a test is hard to write, change the design before you reach for a mock. Hard-to-supply inputs usually mean logic and I/O are tangled: separate them, so the logic takes plain values. Mocks belong only at system boundaries ([mocking.md](mocking.md)).
- **A test per behaviour.** Add a test when you add a behaviour. Extracting a class or module while refactoring adds no test file: its behaviour is already covered at the seam.
- **TDD is for feedback.** When the loop isn't telling you anything for a piece of work, such as pure wiring or a mechanical move, build that piece without it, and name the piece and the reason in your report. The technique is a way of getting feedback, not a measure of professionalism.

## Anti-patterns

- **Implementation-coupled**: mocks internal collaborators, tests private methods, or verifies through a side channel (querying the database instead of using the interface). The tell: the test breaks when you refactor but behavior hasn't changed, which the refactor count in step 3 catches.
- **Tautological**: the assertion recomputes the expected value the way the code does (`expect(add(a, b)).toBe(a + b)`, a snapshot derived by hand the same way, a constant asserted equal to itself), so it passes by construction and can never disagree with the code. Expected values must come from an independent source of truth: a known-good literal, a worked example, the spec.
- **Horizontal slicing**: writing all the tests first, then all the implementation. Bulk tests verify _imagined_ behavior: you test the _shape_ of things rather than user-facing behavior, the tests go insensitive to real changes, and you commit to test structure before understanding the implementation. The test list is behaviours, not tests: each becomes a test only when its turn comes, a **tracer bullet** that responds to what the last cycle taught you.
