/**
 * Defensive bridge to the host's `stringWidth` — the measurement the host lays
 * its OWN rows out with, and therefore the only one that may be used where a
 * plugin tells the host where something is. The panel's IME cursor declaration
 * is exactly such a place: the host parks the terminal cursor at the column the
 * panel names, while the row it names it for is painted by the host's renderer
 * with the host's width model (R-172). The repo's own table (`src/width.ts`) is
 * a close approximation — it is what the list's truncation budgets are built on
 * — but it disagrees with the host on combining marks and emoji (measured:
 * `a\u0301` host 1 / repo 2, `⭐` host 2 / repo 1, `🏳️‍🌈` host 2 / repo 6), and
 * one column is the difference between a candidate window at the caret and one
 * cell off it.
 *
 * Loaded ONCE at module scope, through the host package's internal file layout
 * (`stringWidth` is not part of the plugin-facing kit, and the package's
 * `exports` map carries no subpath for it) — the `host-cursor.ts` precedent.
 * Bundled hosts share the adapter's width function via a named import.
 *
 * @module dsh-tui-find/vendor/host-width
 */
import { loadAdapterChunk, loadHostModule, resolveHostPackageRoot } from './host-package.js'

function loadHostStringWidth(): ((text: string) => number) | undefined {
  const packageRoot = resolveHostPackageRoot()
  if (packageRoot === undefined) return undefined
  // The host's `exports` map carries only import conditions, so the module is
  // loaded through a plain require, which Node reads synchronously even for an
  // ESM file.
  type WidthModule = {
    stringWidth?: (text: string) => number
    default?: { stringWidth?: (text: string) => number }
  }
  const module = loadHostModule<WidthModule>(packageRoot, ['lib/types/ink/stringWidth.js'])
    ?? loadAdapterChunk<WidthModule>(packageRoot, 'stringWidth')
  const width = module?.stringWidth ?? module?.default?.stringWidth
  return typeof width === 'function' ? width : undefined
}

/** The host's width function when reachable, undefined otherwise (permanent
 *  degrade to `src/width.ts`'s table at the call sites). */
export const hostStringWidth: ((text: string) => number) | undefined = loadHostStringWidth()
