/** Use the installed renderer and its own cursor state on both package layouts. */
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { loadAdapterChunk } from '../src/vendor/host-package.js'

type Ui = typeof import('../node_modules/@deepseek-harness-tui/dsh-tui/lib/types/ui.js')
type Renderer = {
  cursorDeclaration: { relativeX: number; relativeY: number; node: unknown; visible?: boolean } | null
}
type Instances = Map<object, Renderer>
const require = createRequire(import.meta.url)
const root = dirname(require.resolve('@deepseek-harness-tui/dsh-tui/package.json'))
const legacyUi = join(root, 'lib/types/ui.js')
const runtime = existsSync(legacyUi)
  ? {
      ui_exports: require(legacyUi) as Ui,
      instances_default: require(join(root, 'lib/types/ink/instances.js')).default as Instances,
    }
  : loadAdapterChunk<{ ui_exports: Ui; instances_default: Instances }>(root, 'ui_exports')
if (!runtime?.ui_exports?.render || !runtime.instances_default) throw new Error('Missing host renderer')

export const hostUi = runtime.ui_exports
export function readCursor(stdout: object): Renderer['cursorDeclaration'] {
  const renderer = runtime.instances_default.get(stdout)
  if (!renderer) throw new Error('Missing mounted renderer')
  return renderer.cursorDeclaration
}
