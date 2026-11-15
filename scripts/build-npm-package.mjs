/**
 * Build the publishable copy of this package.
 *
 * The repository is the source of truth; the npm folder is regenerated from it
 * using the `files` whitelist so tests, CI configuration, and scripts never
 * reach the published tarball.
 *
 * Usage:
 *   node scripts/build-npm-package.mjs [target]
 *
 * `target` defaults to `../npm` (a sibling of the repository).
 */
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const targetArgument = process.argv[2] ?? '../npm'
const target = isAbsolute(targetArgument) ? targetArgument : resolve(repoRoot, targetArgument)

const insideRepo = relative(repoRoot, target)
if (insideRepo === '' || !insideRepo.startsWith('..')) {
  console.error(`refusing to build into the repository itself: ${target}`)
  process.exit(1)
}

/** Runtime files copied verbatim. */
const FILES = ['host.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'LICENSE', 'README.md']
/** Runtime directories copied recursively. */
const DIRECTORIES = ['locale']

/** Keep only the fields a published package needs. */
function publishManifest(source) {
  const keep = [
    'name', 'version', 'description', 'type', 'main', 'exports', 'files',
    'keywords', 'author', 'license', 'repository', 'homepage', 'bugs',
    'engines', 'dsh',
  ]
  const manifest = {}
  for (const key of keep) {
    if (source[key] !== undefined) manifest[key] = source[key]
  }
  return manifest
}

const source = JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8'))

await rm(target, { recursive: true, force: true })
await mkdir(target, { recursive: true })

const written = []
for (const file of FILES) {
  await cp(join(repoRoot, file), join(target, file))
  written.push(file)
}
for (const directory of DIRECTORIES) {
  await cp(join(repoRoot, directory), join(target, directory), { recursive: true })
  for (const entry of await readdir(join(repoRoot, directory))) {
    written.push(`${directory}/${entry}`)
  }
}

const manifest = publishManifest(source)
await writeFile(join(target, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
written.push('package.json')

console.log(`built ${manifest.name}@${manifest.version} in ${target}`)
for (const file of written.sort()) console.log(`  ${file}`)
