/**
 * Host verification matrix — run the plugin's build + test suite against
 * every pinned dsh-tui host version in an isolated copy of the workspace
 * (the compatibility gate for the multi-version strategy; see
 * docs/decisions/2026-09-12-dual-version-compat-strategy.md).
 *
 * Why an isolated copy instead of swapping in place: the workspace tree
 * keeps a known-good node_modules (the `@deepseek-ai/dsh-commands` tree
 * cannot be installed outside the host monorepo, and a bad `workspace:*`
 * ref anywhere in the resolution tree poisons later `npm i` runs), so each
 * verification starts from that baseline rather than a fresh install.
 *
 * How the host package is swapped: `swapHost` extracts the published
 * tarball over node_modules/@deepseek-harness-tui/dsh-tui, then
 * materializes the host's declared runtime dependencies with an INNER
 * install — npm runs inside the host package directory (`--no-save
 * --omit=dev --legacy-peer-deps`), never at the root, where an install
 * would reify the whole tree and prune the host-monorepo orphans the
 * known-good baseline depends on. The tarball declares its dependencies
 * but ships none of their files, so a bare extraction alone would leave
 * the host's own imports (`react-reconciler`, …) unresolved — hence the
 * inner install. Before that first install, stray `workspace:*` refs in
 * the extracted host package (the EUNSUPPORTEDPROTOCOL trap HANDOFF.md
 * documents) are patched to `*` — inside that directory only, never
 * across node_modules. Should the inner install fail, the recovery is
 * narrow: drop the host directory's own package-lock.json and retry once.
 *
 * Usage:
 *   node scripts/verify-host-matrix.mjs                 # every pinned host
 *   node scripts/verify-host-matrix.mjs --host 0.16.1   # replace the default legs
 *   node scripts/verify-host-matrix.mjs --keep          # keep the copies
 *
 * Exit code is non-zero if any host fails (pack, build or test); each
 * host's output streams through live.
 */

import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

const PACKAGE = '@deepseek-harness-tui/dsh-tui'
/** The compatibility matrix, pinned to the SUPPORTED floor and the current
 *  release line (peer `>=0.13.0` since 2026-10-20 — see
 *  docs/decisions/2026-10-20-host-baseline-0-13.md):
 *
 *  - `0.13.0` — the oldest supported host. It introduced the sidebar,
 *    `ctx.tuiPanels` and the panel-entry wiring the plugin depends on, and it
 *    is the leg that compiles and RUNS the plugin against a supported host's
 *    real declarations (the devDependency stays on 0.9.3 because that is the
 *    last published tarball npm can install — see the decision).
 *  - `0.20.1` — the gate leg since 2026-11-15. `0.20.2` (published
 *    2026-11-19) has not been adopted as a leg; run `--host 0.20.2` once
 *    before moving this pin. It carries everything the
 *    0.18.0 leg did (the paged `/settings` screen from 0.17.0 — upstream #1619,
 *    a plugin card declares its own `page`, validated at register time — the
 *    native caret from 0.15.0, the panel-identity split #1683/#1695, and the
 *    side-panel paste routing #1767/#1785) PLUS the one addition the plugin
 *    actually branches on: `ctx.tuiMentions` (upstream #1716), the composer's
 *    `@` completion seam. That is why this leg is the default and 0.18.0 is
 *    not (REVIEW R-229): with 0.18.0 pinned, `HOST_SUPPORTS_MENTIONS` was false
 *    on every leg and CI never executed the admission test's mention branch.
 *    Its DSH line is 0.2.2-rc.3.
 *
 *  - `0.22.1` — bundled renderer (0.21+), including the adapter imports
 *    that provide the panel cursor and host string width.
 *
 *  Pre-0.13 hosts are no longer supported and no longer pinned: peer 下限抬到
 *  `>=0.13.0` 之后，0.9.3/0.10.1/0.12.0 的软探测 no-op 路径不再是对外承诺。
 *  The pins are samples, not a proof that the versions between them are
 *  identical: 0.15.0's native caret and 0.16.x's panel-enable merge (#1441,
 *  unlike 0.17.0's exact-set semantics) are real intermediate differences, so
 *  add `--host 0.15.0` when touching the cursor hook and `--host 0.16.1` when
 *  touching panel registration / persisted panel choices. The paged screen
 *  exists on 0.17.0+; the floor leg keeps the page-less shape
 *  honest (the extra field must stay inert there). Add `--host 0.18.0` /
 *  `--host 0.20.0` when touching the `@` provider: those legs predate
 *  `ctx.tuiMentions` and are the only place the structural soft probe's
 *  no-op posture is exercised against a real 0.19/0.20-shaped host. */
const DEFAULT_HOSTS = ['0.13.0', '0.20.1', '0.22.1']

function parseArgs(argv) {
  const hosts = []
  let keep = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--host') {
      if (argv[i + 1] === undefined) throw new Error('--host needs a version argument')
      hosts.push(argv[++i])
    } else if (argv[i] === '--keep') {
      keep = true
    } else {
      throw new Error(`unknown option: ${argv[i]}`)
    }
  }
  return { hosts: hosts.length > 0 ? hosts : DEFAULT_HOSTS, keep }
}

/** Quote one argument for a cmd.exe command line (Windows): no argv array
 *  crosses a shell there, so the line is quoted by hand. */
function quoteWin32Argument(arg) {
  return `"${arg.replaceAll('"', '""')}"`
}

/** Spawn with live output; returns the exit code. npm/tar need a shell on
 *  Windows (npm resolves through npm.cmd there), where the command line is
 *  built by hand — an args array under `shell: true` trips Node's DEP0190
 *  deprecation. POSIX spawns directly: no shell, no quoting, so the args
 *  must stay quote-free (they are literals and pack output names). */
function run(command, args, cwd) {
  const result =
    process.platform === 'win32'
      ? spawnSync(`${command} ${args.map(quoteWin32Argument).join(' ')}`, {
          cwd,
          stdio: 'inherit',
          shell: true,
        })
      : spawnSync(command, args, { cwd, stdio: 'inherit' })
  if (result.error) throw result.error
  return result.status ?? 1
}

/** Rewrite `"workspace:<range>"` refs to `"*"` in every package.json under
 *  `dir` (depth-first, all subdirectories), so the tree never carries the
 *  protocol npm cannot install outside the host monorepo. */
function patchWorkspaceRefs(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) patchWorkspaceRefs(path)
    else if (entry.name === 'package.json') {
      const before = readFileSync(path, 'utf8')
      const after = before.replaceAll(/"workspace:([^"]*)"/g, '"*"')
      if (after !== before) writeFileSync(path, after)
    }
  }
}

const WORKSPACE = process.cwd()

/** Copy the workspace into `parent/repo`, leaving behind everything the
 *  verification does not need: git history, build output, generated
 *  fixtures (pretest regenerates them) and the packed tarballs. node_modules
 *  IS copied — it is the known-good dependency baseline the swap starts from. */
function makeCopy(parent) {
  const target = join(parent, 'repo')
  cpSync(WORKSPACE, target, {
    recursive: true,
    filter: source => {
      const relative = source.slice(WORKSPACE.length + 1)
      if (relative === '') return true
      if (relative === '.review-artifacts' || relative === '.git' || relative === 'dist' || relative === '.rmtest-sessions' || relative === '.zcode') {
        return false
      }
      if (relative === join('test', 'fixtures', 'generated')) return false
      if (/^dsh-tui-find-.*\.tgz$/.test(relative)) return false
      return true
    },
  })
  return target
}

/** Download and extract the target host package's published tarball into
 *  `hostDir`, replacing whatever the copy's node_modules holds there. */
function extractTarball(version, hostDir) {
  const packDir = mkdtempSync(join(tmpdir(), `dsh-tui-find-pack-${version}-`))
  try {
    if (run('npm', ['pack', `${PACKAGE}@${version}`, '--pack-destination', '.'], packDir) !== 0) {
      throw new Error(`npm pack ${PACKAGE}@${version} failed`)
    }
    const [tarball] = readdirSync(packDir).filter(name => name.endsWith('.tgz'))
    if (tarball === undefined) throw new Error(`npm pack produced no tarball for ${version}`)
    mkdirSync(join(packDir, 'x'))
    // Relative paths only: GNU tar reads a leading drive letter as a remote
    // host, so the extraction must run inside the pack directory.
    if (run('tar', ['-xzf', tarball, '-C', 'x'], packDir) !== 0) {
      throw new Error(`tar extract failed for ${version}`)
    }
    renameSync(join(packDir, 'x', 'package'), hostDir)
  } finally {
    rmSync(packDir, { recursive: true, force: true })
  }
}

/** Swap the copy's installed host package for the target version: extract
 *  its tarball, then materialize its declared runtime dependencies INSIDE
 *  the host package directory (the tarball ships only its bundled deps —
 *  `react-reconciler` and friends are declared but absent). The root tree
 *  is never reified: a root `npm install` prunes undeclared host-monorepo
 *  orphans (e.g. `@deepseek-ai/dsh-timeout`, imported by dsh-llm) that the
 *  workspace's known-good tree depends on, and cannot rebuild them outside
 *  the monorepo. Peer conflicts inside the host's own graph resolve the way
 *  the baseline tree was installed: legacy peer resolution. */
function swapHost(copyRoot, version) {
  const hostDir = join(copyRoot, 'node_modules', '@deepseek-harness-tui', 'dsh-tui')
  rmSync(hostDir, { recursive: true, force: true })
  extractTarball(version, hostDir)
  patchWorkspaceRefs(hostDir)
  const innerInstall = () =>
    run(
      'npm',
      ['install', '--omit=dev', '--no-save', '--no-audit', '--no-fund', '--legacy-peer-deps', '--ignore-scripts'],
      hostDir,
    )
  let status = innerInstall()
  if (status !== 0) {
    rmSync(join(hostDir, 'package-lock.json'), { force: true })
    status = innerInstall()
  }
  if (status !== 0) throw new Error(`host dependency install failed for ${version}`)
  dedupeReactInstance(copyRoot, hostDir)
}

/** The inner install is isolated from the root tree, so it nests `react`
 *  even when the baseline tree dedupes it to the root copy — and two React
 *  instances break the injected hooks (dispatcher null). Drop the inner
 *  copy when the root's version satisfies the host's declared range; Node
 *  then resolves the host's import by walking up to the single root
 *  instance. Only caret/plain ranges are evaluated; anything exotic keeps
 *  the inner copy (fail-safe toward the known-good baseline layout). */
function dedupeReactInstance(copyRoot, hostDir) {
  const manifest = JSON.parse(readFileSync(join(hostDir, 'package.json'), 'utf8'))
  const range = manifest.dependencies?.['react']
  const inner = join(hostDir, 'node_modules', 'react')
  const rootManifest = join(copyRoot, 'node_modules', 'react', 'package.json')
  if (typeof range !== 'string' || !existsSync(inner) || !existsSync(rootManifest)) return
  const rootVersion = JSON.parse(readFileSync(rootManifest, 'utf8')).version ?? ''
  if (satisfiesCaret(rootVersion, range)) rmSync(inner, { recursive: true, force: true })
}

/** Minimal semver satisfaction for `^x.y.z` and exact `x.y.z` ranges. */
function satisfiesCaret(version, range) {
  const wanted = /^(\^)?(\d+)\.(\d+)\.(\d+)(?:[-+][\w.-]+)?$/.exec(range.trim())
  const have = /^(\d+)\.(\d+)\.(\d+)(?:[-+][\w.-]+)?$/.exec(version.trim())
  if (wanted === null || have === null) return false
  const [, caret, major, minor, patch] = wanted
  if (caret !== '^') return major === have[1] && minor === have[2] && patch === have[3]
  if (Number(major) !== Number(have[1])) return false
  if (Number(major) > 0) return true
  if (Number(minor) !== Number(have[2])) return false
  if (Number(minor) > 0) return true
  return Number(patch) === Number(have[3])
}

const { hosts, keep } = parseArgs(process.argv.slice(2))
const results = []
for (const version of hosts) {
  console.log(`\n=== dsh-tui ${version} ====================================`)
  const parent = mkdtempSync(join(tmpdir(), 'dsh-tui-find-matrix-'))
  try {
    const copyRoot = makeCopy(parent)
    swapHost(copyRoot, version)
    const status = run('npm', ['test'], copyRoot)
    results.push({ version, status })
  } catch (error) {
    console.error(`dsh-tui ${version}: ${error instanceof Error ? error.message : String(error)}`)
    results.push({ version, status: 1 })
  } finally {
    if (keep) console.log(`copy kept at ${parent}`)
    else rmSync(parent, { recursive: true, force: true })
  }
}

console.log('\n=== matrix summary ===')
for (const { version, status } of results) {
  console.log(`  dsh-tui ${version}: ${status === 0 ? 'PASS' : 'FAIL'}`)
}
if (results.some(result => result.status !== 0)) process.exitCode = 1
