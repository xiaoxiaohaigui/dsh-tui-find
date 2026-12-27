/**
 * Where dsh-tui keeps its runtime modules, and how the plugin reaches the few
 * internals its bridges need.
 *
 * Two package layouts exist:
 *
 * - **≤0.20.x**: per-module ESM files under `lib/types/**`; the package entry
 *   is `lib/types/index.js`, and internals such as `ink/stringWidth.js` and
 *   `ink/hooks/use-declared-cursor.js` can be loaded directly.
 * - **0.21.0+** (upstream #2200): the runtime moved to the bundled
 *   `lib/bundle/**`; `lib/types/**` keeps declarations plus six forwarding
 *   shells (`index.js`, `update.js`, `dsh-adapter/host-entry.js`,
 *   `dsh-adapter/invariant.js`, `dsh-adapter/migrate/{cli,entry}.js`), and the
 *   per-module internals are gone. Resolve only the two named imports
 *   of the host adapter. Never enumerate or execute arbitrary chunks.
 *
 * The package root comes from the package's own `./package.json` export: that
 * entry is stable across entry moves, and every published host (0.9.3 through
 * 0.21.0) declares it. The entry URL is NOT used as an oracle — it was
 * `lib/types/index.js` before and is `lib/bundle/index.js` now, so an
 * entry-derived root silently became the entry file itself on 0.21.0 (every
 * later path then missed). The resolved directory is checked against the
 * manifest name, so a subpath pattern or a repointed `./package.json` cannot
 * hand back a plausible-looking wrong root.
 *
 * Everything here is defensive: a missing export, a mismatched manifest or an
 * unloadable module answers `undefined` rather than throwing. The callers are
 * module-scope bridges whose only job is to decide whether a host capability
 * exists; a failed resolution reads as "this host does not expose it".
 *
 * @module dsh-tui-find/vendor/host-package
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

/** The host package the plugin is a peer of. */
export const HOST_PACKAGE = '@deepseek-harness-tui/dsh-tui'

/** The manifest name at `root`, or undefined when unreadable. */
function packageNameAt(root: string): string | undefined {
  try {
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      name?: unknown
    }
    return typeof manifest.name === 'string' ? manifest.name : undefined
  } catch {
    return undefined
  }
}

/**
 * Load one of `relativePaths` from `root`, in order.
 *
 * Callers pass the per-module paths or the adapter’s validated chunk paths
 * as forward-slash strings so the list reads like the package layout, and the
 * join is platform-correct here.
 * @param root - the package directory (`resolveHostPackageRoot`'s answer).
 * @param relativePaths - candidate module paths.
 * @returns the loaded module, or `undefined` when none of them loads.
 */
export function loadHostModule<T>(root: string, relativePaths: readonly string[]): T | undefined {
  const require = createRequire(import.meta.url)
  for (const relative of relativePaths) {
    try {
      return require(join(root, ...relative.split('/'))) as T
    } catch {
      // A bundled host has no such file; a host mid-upgrade may have a broken
      // one. Neither may take the plugin down with it.
    }
  }
  return undefined
}

/**
 * The installed host package's root directory.
 *
 * `require.resolve` of the package's own `./package.json` export is the only
 * route: the `exports` map owns that entry, so it survives entry moves, and
 * every published host declares it. The directory is validated against the
 * manifest name — without that check a subpath pattern or a repointed
 * `./package.json` would answer a plausible-looking wrong directory, which the
 * callers cannot tell apart from "this host has no such module".
 * @param from - the module URL the resolution starts from (tests inject a fake
 *   tree; production uses this module's own location).
 * @returns the package directory, or `undefined` when it cannot be proved.
 */
export function resolveHostPackageRoot(from: string = import.meta.url): string | undefined {
  const require = createRequire(from)
  let root: string
  try {
    root = dirname(require.resolve(`${HOST_PACKAGE}/package.json`))
  } catch {
    // No such export entry (or no installed host at all).
    return undefined
  }
  return packageNameAt(root) === HOST_PACKAGE ? root : undefined
}

type AdapterImport = 'ui_exports' | 'stringWidth'
type AdapterPaths = Partial<Record<AdapterImport, string>>
let cachedAdapter: { root: string; paths: AdapterPaths } | undefined

/** Only accept the leading static imports emitted by the host bundler.
 * Ignore the adapter body (including comments and template strings). */
function adapterPaths(root: string): AdapterPaths {
  if (cachedAdapter?.root === root) return cachedAdapter.paths
  const paths: AdapterPaths = {}
  try {
    const adapter = readFileSync(join(root, 'lib/bundle/dsh-adapter/plugin.js'), 'utf8')
    const imports = /\s*import\s+(?:\{([^{}]*)\}\s+from\s+)?"\.\.\/chunks\/(chunk-[A-Z0-9]+\.js)";/gy
    for (const match of adapter.matchAll(imports)) {
      for (const binding of match[1]?.split(',') ?? []) {
        const name = binding.trim().split(/\s+as\s+/)[0]
        if (name !== 'ui_exports' && name !== 'stringWidth') continue
        if (name in paths) return {} // ambiguous adapter
        paths[name] = 'lib/bundle/chunks/' + match[2]
      }
    }
  } catch {
    // Old host, missing adapter or an incomplete upgrade.
  }
  cachedAdapter = { root, paths }
  return paths
}

export function loadAdapterChunk<T>(root: string, symbol: AdapterImport): T | undefined {
  const file = adapterPaths(root)[symbol]
  return file === undefined ? undefined : loadHostModule<T>(root, [file])
}
