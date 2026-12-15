# Contributing to CareerSync

Use fictional companies, contacts and messages in issues, tests, screenshots and pull requests. Do not attach real recruitment records, credentials, private logs or infrastructure details.

For a bug report, include the browser, viewport and reproduction steps. For a change, keep the scope small, explain the behavior it changes and add a regression test when practical. Run the [frontend checks](README.md#run-the-checks) before opening a pull request.

Keep app composition in `web/src/applications/`, feature workflows in `web/src/features/` and data access behind `web/src/repositories/`. Use the existing workspace cache rather than introducing a second store for the same records. Discuss changes to persistence, authentication, provider access or the approved visual baseline before implementing them.

## Git workflow

- Start new features on dedicated `feat/*` branches from current `main` and open pull requests targeting `main`.
- Preserve meaningful Conventional Commits. Use the maintainer's verified GitHub noreply address for author and committer metadata in publishable history.
- Before merging, verify successful hosted frontend, backend, and applicable integration checks against the exact PR head. Recheck if the head changes.
- Obtain the maintainer's explicit approval for every PR merge. Use GitHub's **Create a merge commit** method by default to preserve the reviewed commits. Verify the resulting history and noreply merge metadata. Never force-push `main`.

For a suspected security issue, contact the maintainer privately rather than putting details in a public issue. Do not test against real accounts or data.
