/**
 * 밤 점검: 실제 게임 기록(engine-logs)을 지금 엔진으로 다시 돌리고, 어긋난 판은 그 판을 둔 커밋으로도 돌려 본다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/replay-nightly.ts LOGS_DIR --out DIR [--since ISO]
 *
 * - 지금 엔진에서 같음: 문제없음
 * - 지금은 어긋나지만 그 커밋에서는 같음: 그 뒤 규칙·자동 선택이 바뀐 판 (고친 것이 맞는지 사람이 볼 목록)
 * - 그 커밋에서도 어긋남: 기록이나 다시 돌리기가 틀렸다 (버그)
 * - 커밋을 모름: 2026-12-19 전 기록 (app.commit 없음)
 *
 * 요약에는 기록 id와 어긋난 곳만 적는다 (사용자 id·로스터 이름은 적지 않는다).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const opt = (k: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : ''
}
const logs = resolve(process.argv[2])
const out = resolve(opt('out') || 'out/replay')
const since = opt('since')
mkdirSync(out, { recursive: true })

type Result = { id: string; file: string; commit?: string; exact: boolean; ok: boolean; err?: string; line?: number; diff?: string }

const root = process.cwd()
const tsx = (cwd: string, args: string[]) => {
  try {
    execFileSync('npx', ['tsx', '--import', './scripts/ignore-css.mjs', 'scripts/replay-logs.ts', ...args], { cwd, stdio: ['ignore', 'ignore', 'inherit'], timeout: 30 * 60_000 })
  } catch (e) {
    console.error(`replay failed in ${cwd}: ${(e as Error).message}`)
  }
}

const nowJson = join(out, 'now.json')
tsx(root, [logs, '--json', nowJson, ...(since ? ['--since', since] : [])])
const now = JSON.parse(readFileSync(nowJson, 'utf8')) as Result[]
const bad = now.filter((r) => r.exact && !r.ok)

// 어긋난 판: 그 판의 커밋으로 다시 (커밋마다 한 번)
const atCommit = new Map<string, Result>()
const byCommit = new Map<string, Result[]>()
for (const r of bad) if (r.commit) byCommit.set(r.commit, [...(byCommit.get(r.commit) ?? []), r])
for (const [commit, rs] of byCommit) {
  const wt = join(root, '.replay-wt', commit.slice(0, 12))
  try {
    rmSync(wt, { recursive: true, force: true })
    execFileSync('git', ['worktree', 'add', '-f', '--detach', wt, commit], { cwd: root, stdio: 'ignore' })
  } catch {
    console.error(`no commit ${commit}`)
    continue
  }
  if (!existsSync(join(wt, 'node_modules'))) symlinkSync(join(root, 'node_modules'), join(wt, 'node_modules'))
  // 다시 돌리기 스크립트는 지금 것을 쓴다 (엔진은 그 커밋 것)
  copyFileSync(join(root, 'scripts/replay-logs.ts'), join(wt, 'scripts/replay-logs.ts'))
  const dir = join(out, 'at', commit.slice(0, 12))
  mkdirSync(dir, { recursive: true })
  for (const r of rs) copyFileSync(r.file, join(dir, `${r.id}.json`))
  const res = join(out, `at-${commit.slice(0, 12)}.json`)
  tsx(wt, [dir, '--json', res])
  if (existsSync(res)) for (const r of JSON.parse(readFileSync(res, 'utf8')) as Result[]) atCommit.set(r.id, r)
  execFileSync('git', ['worktree', 'remove', '-f', wt], { cwd: root, stdio: 'ignore' })
}

const where = (r: Result) => (r.err ? `오류: ${r.err}` : `줄 ${r.line}: ${r.diff?.replace(/^줄 \d+: /, '')}`).replace(/\|/g, '/').slice(0, 220)
const changed = bad.filter((r) => atCommit.get(r.id)?.ok)
const broken = bad.filter((r) => r.commit && atCommit.has(r.id) && !atCommit.get(r.id)!.ok)
const unknown = bad.filter((r) => !r.commit || !atCommit.has(r.id))
const exact = now.filter((r) => r.exact)
const lines = [
  `# 실제 기록 다시 돌리기 (${new Date().toISOString().slice(0, 10)})`,
  '',
  `정확히 만든 기록 ${exact.length}판 중 지금 엔진과 같음 ${exact.length - bad.length}, 규칙·선택이 바뀐 판 ${changed.length}, **버그 의심 ${broken.length}**, 커밋 모름 ${unknown.length}. (로스터 없는 옛 기록 ${now.length - exact.length}판은 근사라 뺌)`,
  '',
]
const table = (title: string, rs: Result[], f: (r: Result) => string) => {
  if (!rs.length) return
  lines.push(`## ${title}`, '', '| 기록 | 커밋 | 어긋난 곳 |', '|---|---|---|', ...rs.map((r) => `| ${r.id} | ${r.commit?.slice(0, 7) ?? '-'} | ${f(r)} |`), '')
}
table('버그 의심: 그 판의 커밋으로도 어긋남', broken, (r) => where(atCommit.get(r.id)!))
table('그 뒤 바뀐 판: 그 커밋에서는 같음, 지금은 어긋남', changed, where)
table('커밋 모름', unknown, where)
writeFileSync(join(out, 'summary.md'), lines.join('\n'))
writeFileSync(join(out, 'summary.json'), JSON.stringify({ total: exact.length, same: exact.length - bad.length, changed: changed.map((r) => r.id), broken: broken.map((r) => r.id), unknown: unknown.map((r) => r.id) }, null, 1))
console.log(lines.join('\n'))
if (broken.length) process.exitCode = 1
