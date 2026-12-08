# Releases are staged by CI and approved by hand

A release is never published straight to npm. CI stages it with `npm stage publish`, authenticated by trusted publishing (OIDC), and nothing goes live until the operator approves it with 2FA. Each package's npm settings require 2FA and disallow tokens, and its trusted publisher may only stage. We chose this over CI publishing directly, the Changesets default, because it leaves no path to npm without the operator: a stolen token can't publish, and a compromised workflow or Action can only stage a version the operator then rejects. Publishing from a laptop was rejected too: it puts the npm login on the machine where every install runs other people's scripts, and gets no provenance.

## Consequences

- Changesets' Action can't publish: it runs `pnpm publish`, which can't stage. The release workflow packs with pnpm, stages each tarball with npm, then pushes one `<name>@<version>` tag per package and creates a draft GitHub Release for each. The operator publishes the drafts after approving on npm, so GitHub never shows a Release that npm doesn't have; a rejected Release's drafts and tags are deleted.
- Provenance needs the GitHub repo to be public.
- Approving is a security check, not a formality: the staged version and checksum must match a "Version Packages" merge the operator just made.
