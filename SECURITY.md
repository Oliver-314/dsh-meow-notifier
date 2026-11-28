# Security Policy

## Supported versions

The latest 1.x release receives fixes. Older versions are not maintained.

## Reporting a vulnerability

Please report security issues privately through GitHub:

<https://github.com/Oliver-314/dsh-meow-notifier/security/advisories/new>

Do not open a public issue for a vulnerability. Include:

- the affected version,
- a description of the issue and its impact,
- reproduction steps or a proof of concept,
- any suggested fix.

You can expect an initial reply within a week. Once a fix is available, the
advisory is published together with the release notes.

## What this plugin handles

- The MeoW nickname, Bark device key, ntfy topic, optional servers, and the ntfy
  access token are stored locally in `$DSH_HOME/meow-notify/state.json`.
- Notification bodies contain the session title, the project folder name, and a
  short excerpt of the last assistant reply. They are sent over HTTPS to the
  channels the user configured: `api.chuckfang.com`, the Bark server (default
  `api.day.app`), and the ntfy server (default `ntfy.sh`). Nothing is sent to a
  channel that was left empty.
- Device keys and topics are credentials: anyone holding them can push to the
  device or read the topic. They are never logged and never leave the local
  settings file except in the request to that channel.
- The settings routes under `/meow-notify/api/` reuse the Host's own connection
  gate: they require the same browser session as the rest of the Web UI and
  refuse untrusted origins. They are not a separate public API.
- The plugin requests no credentials and reads no files outside its own state
  directory.
