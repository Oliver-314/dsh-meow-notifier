# Contributing

Thanks for considering a contribution. This is a small plugin, so the process
is short.

## Development setup

There is no build step and no dependency to install. Clone the repository and
run the tests with Node 22 or newer:

```bash
git clone https://github.com/Oliver-314/dsh-meow-notifier.git
cd dsh-meow-notifier
npm test
```

`npm test` runs six standalone Node scripts:

| Script | Covers |
|---|---|
| `test/host.test.mjs` | Agent events, message composition, rate limiting, send queue |
| `test/style.test.mjs` | The three message formats and their length budget |
| `test/channels.test.mjs` | Multi-channel fan-out, priorities, and failure aggregation |
| `test/client.test.mjs` | Settings page render smoke test with a React stand-in |
| `test/periodic.test.mjs` | Periodic timer lifecycle, activity summaries, and only-new mode |
| `test/toggles.test.mjs` | Real settings-route integration for subagent and periodic toggles |

## Trying a change inside DSH

Install the checkout as a linked plugin and restart Harness after Host changes:

```bash
dsh plugin add /absolute/path/to/dsh-meow-notifier
```

The browser half is a `window.__ModuleLoader__` bundle; the client module
system reloads it when the file changes. The Host half (`host.js`) is a plain
ESM module cached by Node, so edits to it require a Harness restart.

## Layout

| File | Responsibility |
|---|---|
| `host.js` | Host half: agent events, channel delivery, settings routes |
| `client.js` | Browser half: the settings form on the bundle page |
| `cordis.patch.yml` | Bundle row that mounts `host.js` |
| `locale/*.json` | Plugin list title and description |
| `test/*.mjs` | Behaviour and render tests |
| `scripts/build-npm-package.mjs` | Produces the publishable `npm/` copy |

## Pull requests

- Keep the change focused; one behaviour per pull request.
- Add or update a test when the change is testable without a browser.
- Describe what you changed and how you verified it.
- Update `CHANGELOG.md` under `## [Unreleased]` for user-visible changes.

Commit messages in the imperative mood are enough (`Add status-only format`);
Conventional Commits are welcome but not required.

## Code style

- Plain ESM, no TypeScript and no bundler.
- Comments explain why, not what.
- User-visible copy goes through the client locale dictionary (`zh` and `en`
  must stay in sync).
- Do not add a runtime dependency unless it is unavoidable.

## Reporting bugs

Use the issue template and include the DSH version, the plugin version, your OS,
and the "last notification" line from the plugin settings page. Security issues
belong in a private advisory, see [SECURITY.md](SECURITY.md).
