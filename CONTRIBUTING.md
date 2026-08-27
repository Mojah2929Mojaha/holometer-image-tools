# Contributing

Keep engines independent from analytics, advertising, site navigation and server APIs. Process user-selected media locally unless a change explicitly documents and tests a network boundary.

Before opening a pull request:

1. Run `npm test`.
2. Open the affected demo through a local HTTP server.
3. Test one valid file, one invalid file and a narrow mobile viewport.
4. Do not add photographs, fonts or other assets without an explicit redistributable license.

When changing a format-specific rule, cite the current primary specification in the pull request and add a regression test for the assumption.
