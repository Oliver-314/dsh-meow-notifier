# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Nothing yet.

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
