# Sports run UI plugin

This independent repository contains an optional web-ui extension for the
school-owned running page. Develop and package it on Linux or WSL.
Use Node.js 22+, a Linux Chromium browser and PowerShell 7.

## Validation

Run the checks relevant to the change:

```sh
node --check sports-run-ui.js
node --test tests/browser-check.mjs
node tests/sports-run-controls-check.mjs
pwsh -NoProfile -File tests/package-check.ps1
```

Browser tests use synthetic pages with intercepted requests. They do not verify
real location acquisition, school writes or scoring.
See CONTRIBUTING.md for the PR process and external review setup.

## Code Review Rules

### School behavior and privacy

- Preserve school-owned start, pause, resume, finish, location collection and
  scoring. The extension may style existing controls and move the map camera;
  it must not automatically start a run or infer scoring eligibility from
  incomplete rules. Reminder storage must exclude accounts, tokens and full
  school configuration.

### Compatibility and lifecycle

- A location SDK failure must restore available school location controls while
  preserving unrelated enhancements. Unknown page structure must restore the
  school UI. Check that page exits, map replacement and stale asynchronous
  callbacks cannot leak listeners, change a later visit or leave modified map
  settings behind. Never change gesture options without a restorable snapshot.

### Packages and CI

- Updates must retain the signing identity and advance the package version;
  generating a replacement release key requires an explicit user request.
  Never commit or upload private keys, account material or real school captures.
  CI must use disposable test keys and Linux runners, and must not publish or
  merge PRs. Findings should identify consequential bugs with concrete evidence;
  leave formatting checks to CI.
