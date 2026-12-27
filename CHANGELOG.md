# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Nothing yet.

## [1.5.2] - 2026-12-27

### Changed

- Raise the MeoW full-message limit from 260 to 1490 characters and let
  compact notifications use the remaining 180-character bar budget (including
  the notification title), keeping as much of the reply as fits instead of
  stopping at the first sentence; truncated bodies end with `…`.
- Render full messages per channel: ntfy uses an independent 4096-byte UTF-8
  budget and enables Markdown via `markdown: true`, while MeoW keeps its
  1490-character ceiling and Bark keeps its existing limits.
- Bump the package version to 1.5.2 and cover the new length limits and
  per-channel composition in the style and channel tests.

## [1.5.1] - 2026-12-26

### Added

- Add a subagent completion switch, off by default. Enabling it notifies when a
  delegated child agent completes a task; child approvals and questions keep
  following their own switches, and child periodic status notifications are
  skipped while this switch is off.
- Add opt-in periodic status notifications for long-running tasks. The default
  interval is 30 minutes; presets offer 15/30/60/120 minutes and custom values
  accept 5–1440 integer minutes. Timing starts when the task begins running,
  pauses while an approval or question waits, resumes with the remaining time,
  stops on completion, and can send only when new activity appears.
- Periodic summaries combine the first sentence of the latest assistant reply
  with the latest tool call; `进行中` joins the status words and the
  `hourglass` tag marks periodic pushes.

### Changed

- Bump the package version to 1.5.1 and extend the test suite with periodic
  lifecycle/summary tests and a real settings-route integration test for the
  new switches.

## [1.5.0] - 2026-12-26

### Changed

- Support the DeepSeek Harness 0.4 line: `engines.dsh` now allows
  `>=0.2.0 <0.5.0-0`, so the bundle installs and activates on 0.4 clients while
  older 0.2 and 0.3 installs keep working; the `-0` upper bound also excludes
  0.5.0 prereleases under DSH's `includePrerelease` range check.
- Treat only sessions with `origin: 'subagent'` or a positive `delegationDepth`
  as delegated children. Side conversations and rewind children may carry
  `parentSession` metadata but still belong to the user, so they now notify.
- Notify for question requests that have no bound agent, using the generic
  session label instead of dropping the request.
- Follow DSH 0.4's `LocaleSnapshot.active` field in the browser-half fallback
  translator, while keeping the old `id` field as a compatibility fallback.

## [1.4.0] - 2026-12-13

### Changed

- Support the DeepSeek Harness 0.3 line: `engines.dsh` now allows
  `>=0.2.0 <0.4.0-0`, so the bundle installs and activates on 0.3 clients while
  older 0.2 installs keep working; the `-0` upper bound also excludes 0.4.0
  prereleases under DSH's `includePrerelease` range check.
- No code change was needed for 0.3: the plugin does not use `rewind`,
  `sessionActivities`, `exec-host`, or any other API removed or renamed since
  0.2.0. The browser half stays on `plugins.bundle.config`, React from the
  browser module table, and the `--dsw-alias-*` theme tokens, which 0.3 keeps.
- `Host` still checks the `connection` service before serving the settings
  routes, so the new client's authentication applies unchanged.

## [1.3.2] - 2026-12-01

### Added

- `engines.dsh` in `package.json` declares the supported DeepSeek Harness
  client range (`>=0.2.0 <0.3.0`), so DSH refuses to install or activate the
  bundle on an incompatible client instead of failing at runtime.

## [1.3.1] - 2026-11-28

### Changed

- The three push platforms are now tabs on the settings page instead of three
  stacked cards, so only the selected platform's fields are shown. The page
  opens on the first platform that already has a value.
- MeoW is labelled “MeoW（鸿蒙）” / “MeoW (HarmonyOS)”.

## [1.3.0] - 2026-11-28

### Added

- Bark (iOS) and ntfy (Android / cross-platform) push channels alongside MeoW.
  Every channel the user fills in receives each notification.
- Per-channel settings: Bark device key with an optional server, ntfy topic with
  an optional server and access token. Pasted Bark push URLs and ntfy topic URLs
  are recognized automatically.
- Channel cards on the settings page with a "configured / empty" badge, and a
  per-channel result in the last-notification line.
- Approvals and questions go to ntfy with priority 4 and a warning tag, and to
  Bark with the `timeSensitive` level.

### Changed

- The settings page groups fields by channel; MeoW is optional as long as
  another channel is configured.
- A failing channel no longer blocks the others: the notification counts as
  delivered when at least one channel accepted it.

## [1.1.0] - 2026-11-15

### Added

- Message format setting with three choices: full, compact (default), and
  status only. Compact bodies stay within the roughly 180 characters a phone
  client shows and keep one sentence of the reply.
- Daily sending cap (1000) alongside the hourly limit.

### Changed

- The full format now keeps line breaks instead of collapsing the message into
  one line.
- Success requires both `status=200` and `data=true` in the MeoW response, as
  the API reference specifies.

## [1.0.1] - 2026-11-07

### Fixed

- Completion notifications were never delivered: the delayed reminder used the
  Cordis `ctx.timeout()` helper, whose timer did not fire in the deployed
  Harness. Delays now use a plugin-owned Node timer that is cleared on unload.

## [1.0.0] - 2026-11-07

### Added

- Initial release: MeoW push on task completion, pending approvals, and pending
  questions, plus a settings page for the nickname, category, and per-event
  toggles.
