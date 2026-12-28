/**
 * 무르기 분석: 내려받은 게임 기록(engine-logs, gameRecord.ts의 undos)에서 사람이 왜 무르는지 나눈다.
 *   npx tsx scripts/undo-report.ts <engine-logs 폴더>
 * 나누는 법 (한 번 무를 때마다):
 *  - 잘못 누름: 고른 뒤 MISTAP_MS 안에 무름
 *  - 위치 보정: 같은 유닛이 같은 명령(이동·배치·전개 등)을 다시, 모형 중심이 NUDGE″ 안에서만 바뀜
 *  - 위치 다시 고름: 같은 명령을 다시, 자리가 NUDGE″ 넘게 바뀜
 *  - 같은 선택 다시: 같은 명령을 그대로 다시 (무른 까닭이 판에 안 보임: 결과·사거리 미리 보기 확인 등)
 *  - 계획 바꿈: 다른 명령이나 다른 능력·다른 유닛을 고름 (고민)
 *  - 모름: 무른 뒤 고른 명령이 없음 (판을 떠남 등)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { GameRecord, UndoEntry } from '../src/simulator/gameRecord'
import { classify, type UndoKind } from '../src/simulator/undoKind'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f: string) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.json') ? [p] : []
  })
}

function main() {
  const dir = process.argv[2]
  if (!dir) throw new Error('usage: undo-report.ts <engine-logs dir>')
  const rows: { u: UndoEntry; who: string; kind: UndoKind; moved?: number }[] = []
  let games = 0
  let withUndo = 0
  for (const f of files(dir)) {
    let r: GameRecord
    try {
      r = JSON.parse(readFileSync(f, 'utf8'))
    } catch {
      continue
    }
    games++
    if (!r.undos?.length) continue
    withUndo++
    const who = f.split(/[\\/]/).slice(-2, -1)[0] ?? '?'
    for (const u of r.undos) rows.push({ u, who, ...classify(u) })
  }
  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '-')
  const count = <T,>(xs: T[], f: (x: T) => string): [string, number][] => {
    const m = new Map<string, number>()
    for (const x of xs) m.set(f(x), (m.get(f(x)) ?? 0) + 1)
    return [...m].sort((a, b) => b[1] - a[1])
  }
  console.log(`# 무르기 분석\n\n기록 ${games}판 중 무르기를 쓴 판 ${withUndo}판, 무르기 ${rows.length}번, 사람 ${new Set(rows.map((r) => r.who)).size}명\n`)
  console.log('## 까닭별\n')
  for (const [k, n] of count(rows, (r) => r.kind)) console.log(`- ${k}: ${n} (${pct(n, rows.length)})`)
  console.log('\n## 무른 명령별 (까닭 비율)\n')
  for (const [t, n] of count(rows, (r) => (r.u.undone.t === 'move' ? `move/${r.u.undone.how}` : r.u.undone.t))) {
    const sub = rows.filter((r) => (r.u.undone.t === 'move' ? `move/${r.u.undone.how}` : r.u.undone.t) === t)
    console.log(`- ${t}: ${n} — ${count(sub, (r) => r.kind).map(([k, m]) => `${k} ${pct(m, n)}`).join(', ')}`)
  }
  console.log('\n## 단계별\n')
  for (const [p, n] of count(rows, (r) => r.u.phase)) console.log(`- ${p}: ${n}`)
  console.log('\n## 유닛 카드별 (상위 10)\n')
  for (const [c, n] of count(rows, (r) => r.u.card).slice(0, 10)) console.log(`- ${c}: ${n}`)
  const ms = rows.map((r) => r.u.ms).sort((a, b) => a - b)
  if (ms.length) console.log(`\n고른 뒤 무르기까지: 중앙값 ${(ms[ms.length >> 1] / 1000).toFixed(1)}초`)
  const nudges = rows.filter((r) => r.kind === '위치 보정').map((r) => r.moved!).sort((a, b) => a - b)
  if (nudges.length) console.log(`위치 보정 거리: 중앙값 ${nudges[nudges.length >> 1].toFixed(2)}″`)
}

main()
