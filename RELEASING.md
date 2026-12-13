# Releasing

This repository publishes to npm as `dsh-meow-notifier`. Releases are cut from
the repository; the sibling `npm/` folder is a generated, publish-ready copy.

## One-time setup

```bash
npm login          # once per machine
npm whoami         # confirms the account
```

If two-factor authentication is enabled, npm asks for the one-time code during
publish.

## Cut a release

1. Update the version and the changelog:

   ```bash
   npm version patch   # or minor / major; creates the commit and tag
   ```

   Move the entries under `## [Unreleased]` in `CHANGELOG.md` into the new
   version section.

2. Run the tests:

   ```bash
   npm test
   ```

3. Regenerate the publish copy:

   ```bash
   npm run build:npm
   ```

   This rewrites the sibling `npm/` folder from the repository using the
   `files` whitelist. It never copies tests, CI configuration, or scripts.

4. Publish:

   ```bash
   cd ../npm
   npm publish
   ```

   `npm publish` from the repository root produces the same tarball because
   `files` already excludes development files; the `npm/` folder exists so the
   publishable content can be inspected before it goes out.

5. Push the commit and tag, then create the GitHub release:

   ```bash
   git push --follow-tags
   ```

   Paste the changelog section into the release notes.

## Verify

```bash
npm view dsh-meow-notifier version
npm view dsh-meow-notifier dist.tarball
```

Install the published package into a scratch Harness profile to confirm the
bundle still mounts:

```bash
dsh plugin add dsh-meow-notifier
```

## Notes

- The package name and the GitHub repository are both lowercase:
  `dsh-meow-notifier`.
- Never publish from a dirty worktree: the generated `npm/` folder should match
  the tagged commit.
- `engines.dsh` is `>=0.2.0 <0.4.0-0`: it admits both the 0.2 and the 0.3 Harness
  lines (prereleases included). When a release drops support for an older line,
  tighten the range and the manifest check in `test/host.test.mjs` together.
