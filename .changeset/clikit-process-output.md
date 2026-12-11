---
"@camocado/clikit": minor
"@camocado/repokit": minor
---

Add CliKit's `Process` module to stream tool progress to stderr or capture stdout for a caller. The shared `ProcessNotStarted` and `ProcessExited` errors now live in `CliKitError`. repokit uses them for its toolchain, including compiler exits without diagnostics.
