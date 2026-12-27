/**
 * `src/vendor/host-package.ts`: how the plugin finds the installed host package
 * and one of its internal modules, across the two package layouts.
 *
 * The root route is tested with an INJECTED fake `node_modules` tree, not with
 * whatever this checkout happens to have installed: the failure this module
 * exists for only shows up on a host whose entry moved (`lib/types/index.js`
 * → `lib/bundle/index.js`), and the workspace's dev host is the old layout.
 * The "installed host" block then describes the checkout's own host without
 * hard-coding a version, so it keeps telling the truth on every matrix leg.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import {
  HOST_PACKAGE,
  loadAdapterChunk,
  loadHostModule,
  resolveHostPackageRoot,
} from '../src/vendor/host-package.js'

const scratch = mkdtempSync(join(tmpdir(), 'dsh-tui-find-host-layout-'))
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true })
})

function writeFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/** One fake package at `<scratch>/<name>/node_modules/<pkg>`; returns its root
 *  and the module URL a resolution should start from. */
function install(
  name: string,
  manifest: Record<string, unknown>,
  files: Record<string, string>,
): { root: string; from: string } {
  const root = join(scratch, name, 'node_modules', ...HOST_PACKAGE.split('/'))
  writeFile(join(root, 'package.json'), JSON.stringify(manifest))
  for (const [relative, content] of Object.entries(files)) {
    writeFile(join(root, ...relative.split('/')), content)
  }
  return { root, from: pathToFileURL(join(scratch, name, 'probe.mjs')).href }
}

const PACKAGE_JSON_EXPORT = { './package.json': './package.json' }

/** A host that ships per-module ESM under `lib/types/**` (≤0.20.x). */
const LEGACY = install(
  'legacy',
  {
    name: HOST_PACKAGE,
    type: 'module',
    exports: { '.': './lib/types/index.js', ...PACKAGE_JSON_EXPORT },
  },
  {
    'lib/types/index.js': 'export const marker = "legacy"\n',
    'lib/types/ink/stringWidth.js': 'export function stringWidth(text) { return text.length }\n',
  },
)

/** A host whose runtime is bundled and whose `lib/types` holds declarations
 *  only (0.21.0+). The name carries a space and non-ASCII characters on
 *  purpose: the bridge must not care about the install path. */
const BUNDLED = install(
  'bundled 空格 库',
  {
    name: HOST_PACKAGE,
    type: 'module',
    exports: { '.': './lib/bundle/index.js', ...PACKAGE_JSON_EXPORT },
  },
  {
    'lib/types/index.d.ts': 'export {}\n',
    'lib/bundle/index.js': 'export const marker = "bundled"\n',
  },
)

/** No `./package.json` export entry at all. */
const NO_MANIFEST_EXPORT = install(
  'no-manifest-export',
  { name: HOST_PACKAGE, type: 'module', exports: { '.': './lib/types/index.js' } },
  { 'lib/types/index.js': 'export const marker = "no-manifest-export"\n' },
)

/** `./package.json` repointed at a directory whose manifest says another
 *  package: the route succeeds and must still be rejected. */
const HIJACKED = install(
  'hijacked',
  {
    name: HOST_PACKAGE,
    type: 'module',
    exports: { '.': './lib/types/index.js', './package.json': './lib/package.json' },
  },
  {
    'lib/package.json': JSON.stringify({ name: 'someone-else' }),
    'lib/types/index.js': 'export const marker = "hijacked"\n',
  },
)

/** A per-module host whose target file is unreadable. */
const BROKEN = install(
  'broken',
  { name: HOST_PACKAGE, type: 'module', exports: PACKAGE_JSON_EXPORT },
  { 'lib/types/ink/stringWidth.js': 'export function stringWidth( {\n' },
)

describe('resolveHostPackageRoot', () => {
  it('resolves a per-module host through its ./package.json export', () => {
    expect(resolveHostPackageRoot(LEGACY.from)).toBe(LEGACY.root)
  })

  it('resolves a bundled host through the same route (0.21.0 layout)', () => {
    // The regression that started this: the entry moved to lib/bundle, and an
    // entry-derived root pointed at the entry file, not the package.
    expect(resolveHostPackageRoot(BUNDLED.from)).toBe(BUNDLED.root)
  })

  it('answers undefined when the host publishes no ./package.json export', () => {
    expect(resolveHostPackageRoot(NO_MANIFEST_EXPORT.from)).toBeUndefined()
  })

  it('rejects a ./package.json repointed at another package', () => {
    // A subpath pattern ("./*": "./lib/*") or an explicit re-export can make
    // require.resolve succeed at a directory that is not the package root; a
    // name check turns that into "unknown", never a wrong root.
    expect(resolveHostPackageRoot(HIJACKED.from)).toBeUndefined()
  })

  it('answers undefined for a module URL outside any installed package', () => {
    expect(resolveHostPackageRoot(pathToFileURL(join(scratch, 'nowhere', 'probe.mjs')).href)).toBeUndefined()
  })
})

describe('loadHostModule', () => {
  it('loads the module from the per-module layout', () => {
    // An ESM module loads as its namespace object, not as the default export.
    const width = loadHostModule<{ stringWidth?: (text: string) => number }>(LEGACY.root, [
      'lib/types/ink/stringWidth.js',
    ])
    expect(typeof width?.stringWidth).toBe('function')
    expect(width?.stringWidth?.('abcd')).toBe(4)
  })

  it('answers undefined on the bundled layout instead of throwing', () => {
    const width = loadHostModule(BUNDLED.root, ['lib/types/ink/stringWidth.js'])
    expect(width).toBeUndefined()
  })

  it('skips a candidate that fails to load and returns the next one', () => {
    const loaded = loadHostModule<{ marker?: string }>(LEGACY.root, [
      'lib/types/ink/not-there.js',
      'lib/types/index.js',
    ])
    // Asserting the SECOND candidate's content, not merely "something loaded".
    expect(loaded?.marker).toBe('legacy')
  })

  it('answers undefined when every candidate is broken or absent', () => {
    expect(loadHostModule(BROKEN.root, ['lib/types/ink/stringWidth.js'])).toBeUndefined()
    expect(loadHostModule(join(scratch, 'no-such-package'), ['lib/types/index.js'])).toBeUndefined()
    expect(loadHostModule(LEGACY.root, [])).toBeUndefined()
  })
})

describe('installed host', () => {
  function installedRoot(): string {
    const root = resolveHostPackageRoot()
    if (root === undefined) throw new Error('resolveHostPackageRoot() answered undefined')
    return root
  }

  it('resolves the real package root through package.json', () => {
    const root = installedRoot()
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      name?: string
    }
    expect(manifest.name).toBe(HOST_PACKAGE)
  })

  it('names the layout this host ships and never throws on the other one', () => {
    const root = installedRoot()
    const perModule = existsSync(join(root, 'lib', 'types', 'ink', 'stringWidth.js'))
    const width = loadHostModule<{ stringWidth?: (text: string) => number }>(root, [
      'lib/types/ink/stringWidth.js',
    ])
    // ≤0.20.x: the module exists and loads. 0.21.0+: it does not exist and the
    // bridge answers undefined. Mismatches are what a regression looks like.
    expect(width === undefined).toBe(!perModule)
    if (width !== undefined) expect(width.stringWidth?.('abcd')).toBe(4)
  })
})

describe('bundled adapter imports', () => {
  function bundle(name: string, prelude: string): string {
    return install(name, { name: HOST_PACKAGE, type: 'module' }, {
      'lib/bundle/dsh-adapter/plugin.js': prelude,
      'lib/bundle/chunks/chunk-A1.js': 'export const ui_exports = { marker: "ui" }',
      'lib/bundle/chunks/chunk-B2.js': 'export const stringWidth = () => 2',
    }).root
  }

  it('follows named imports across different hashes and ignores side effects', () => {
    const root = bundle('中文 adapter', [
      'import "../chunks/chunk-IGNORED.js";',
      'import {\n  other, ui_exports\n} from "../chunks/chunk-A1.js";',
      'import { stringWidth as width } from "../chunks/chunk-B2.js";',
    ].join('\r\n'))
    expect(loadAdapterChunk(root, 'ui_exports')).toMatchObject({ ui_exports: { marker: 'ui' } })
    expect(loadAdapterChunk(root, 'stringWidth')).toMatchObject({ stringWidth: expect.any(Function) })
  })

  let fixtureId = 0
  it.each([
    'import { other as ui_exports } from "../chunks/chunk-A1.js";',
    'import { ui_exports } from "../chunks/../chunks/chunk-A1.js";',
    'import { ui_exports } from "../chunks/chunk-MISSING.js";',
    '/*\nimport { ui_exports } from "../chunks/chunk-A1.js";\n*/',
    'import { ui_exports } from "../chunks/chunk-A1.js";\n'.repeat(2),
  ])('falls back on missing or unsupported bindings %#', prelude => {
    const root = bundle('invalid-' + fixtureId++, prelude)
    expect(loadAdapterChunk(root, 'ui_exports')).toBeUndefined()
  })
})
