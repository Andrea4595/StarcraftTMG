/**
 * 판세 학습 (AI 개선 3번): 자동 대전 장면의 판세 특징(src/engine/evalFeatures.ts)과 그 판의 최종 승점 차를 모아
 * 최종 승점 차를 예측하는 선형 가중치를 배운다. 한 수 앞 보기가 후보를 비교할 때 이 판세를 쓴다.
 *
 *   장면 모으기: npx tsx --import ./scripts/ignore-css.mjs scripts/ai-value.ts --collect --from 0 --to 50 --out /tmp/val/a.jsonl
 *   배우기:      npx tsx --import ./scripts/ignore-css.mjs scripts/ai-value.ts --fit /tmp/val/*.jsonl --write src/engine/evalWeights.ts
 *
 * 시험지(scripts/bench/v1.json)와 겹치지 않게 시드 100000부터 쓴다. 장면은 한 수 앞 보기를 끈 AI끼리 (빠르게).
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { BATTLEFIELD_CARDS, MISSION_CARDS, scaleForMineralCap } from '../src/data/scenario'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { pick, seededRng } from '../src/autobattle/rng'
import { runBattle, type Matchup } from '../src/autobattle/runner'
import { EVAL_FEATURES, evalFeatures } from '../src/engine/evalFeatures'

const arg = (k: string, d = '') => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}

function matchupFor(seed: number): Matchup {
  const rng = seededRng(seed * 104729)
  const i = Math.floor(rng() * RACE_DATA.length)
  const j = Math.floor(rng() * RACE_DATA.length)
  return {
    rosters: { A: randomRoster(RACE_DATA[i], rng, { mineralCap: 1000 }), B: randomRoster(RACE_DATA[j], rng, { mineralCap: 1000 }) },
    missionId: pick(rng, MISSION_CARDS).id,
    deploymentId: pick(rng, BATTLEFIELD_CARDS).id,
    scale: scaleForMineralCap(1000),
    terrainSeed: Math.floor(rng() * 2 ** 31),
  }
}

if (process.argv.includes('--collect')) {
  const from = Number(arg('from', '0'))
  const to = Number(arg('to', '10'))
  const out = arg('out', '/tmp/ai-value.jsonl')
  for (let k = from; k < to; k++) {
    const seed = 100000 + k
    const rows: { r: number; p: string; f: number[] }[] = []
    let n = 0
    const t = await runBattle({ ...matchupFor(seed), aiParams: { A: { look: 0 }, B: { look: 0 } } }, seed, `v${seed}`, {
      onDecision: (g) => {
        if (g.phase !== 'movement' && g.phase !== 'assault' && g.phase !== 'combat') return
        if (n++ % 2) return
        rows.push({ r: g.round, p: g.phase, f: evalFeatures(g, 'A').map((x) => Math.round(x * 1000) / 1000) })
      },
    })
    const margin = (t.vp.A ?? 0) - (t.vp.B ?? 0)
    appendFileSync(out, rows.map((x) => JSON.stringify({ seed, margin, ...x })).join('\n') + '\n')
    console.log(`seed ${seed} margin ${margin} states ${rows.length}`)
  }
}

/** 능선 회귀 (가중치 작게): (XᵀX + λI) w = Xᵀy, 가우스 소거 */
function ridge(X: number[][], y: number[], lambda: number): number[] {
  const d = X[0].length
  const A = Array.from({ length: d }, (_, i) => Array.from({ length: d + 1 }, (_, j) => (j === d ? 0 : i === j ? lambda : 0)))
  X.forEach((x, n) => {
    for (let i = 0; i < d; i++) {
      for (let j = 0; j < d; j++) A[i][j] += x[i] * x[j]
      A[i][d] += x[i] * y[n]
    }
  })
  for (let c = 0; c < d; c++) {
    let p = c
    for (let r = c + 1; r < d; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    ;[A[c], A[p]] = [A[p], A[c]]
    for (let r = 0; r < d; r++) {
      if (r === c || !A[c][c]) continue
      const k = A[r][c] / A[c][c]
      for (let j = c; j <= d; j++) A[r][j] -= k * A[c][j]
    }
  }
  return A.map((row, i) => (row[i] ? row[d] / row[i] : 0))
}

const fitIdx = process.argv.indexOf('--fit')
if (fitIdx >= 0) {
  const files = process.argv.slice(fitIdx + 1).filter((a) => !a.startsWith('--') && a.endsWith('.jsonl'))
  const rows = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { seed: number; margin: number; r: number; f: number[] }))
  // 두 쪽에서 본 장면 모두 (부호만 바뀜): 대칭이라 절편이 없다
  const both = rows.flatMap((x) => [x, { ...x, margin: -x.margin, f: x.f.map((v) => -v) }])
  // 판 단위로 나눠 검증: 시드 끝자리 0~1은 검증용
  const isTest = (s: number) => s % 10 < 2
  const train = both.filter((x) => !isTest(x.seed))
  const test = both.filter((x) => isTest(x.seed))
  // 장면 수가 많은 판이 무게를 더 갖지 않게 판마다 같은 무게로 (장면 수로 나눈 만큼 뽑는 대신 λ로만 다듬는다)
  const w = ridge(train.map((x) => x.f), train.map((x) => x.margin), Number(arg('lambda', '50')))
  const r2 = (set: typeof both, pred: (f: number[]) => number) => {
    const m = set.reduce((s, x) => s + x.margin, 0) / set.length
    const ss = set.reduce((s, x) => s + (x.margin - m) ** 2, 0)
    const res = set.reduce((s, x) => s + (x.margin - pred(x.f)) ** 2, 0)
    return 1 - res / ss
  }
  const lin = (f: number[]) => f.reduce((s, v, i) => s + v * w[i], 0)
  // 손으로 만든 판세 (boardEval: 유닛 가치 + 마커 2 + 승점 3)를 같은 잣대로: 최적 배율 하나만 맞춰서
  const hand = (f: number[]) => f[0] + f[1] + 2 * f[6] + 3 * f[8]
  const k = ridge(train.map((x) => [hand(x.f)]), train.map((x) => x.margin), 1)[0]
  const games = new Set(rows.map((x) => x.seed)).size
  console.log(`games ${games}, states ${rows.length} (train ${train.length / 2}, test ${test.length / 2})`)
  console.log('weights', Object.fromEntries(EVAL_FEATURES.map((n, i) => [n, Math.round(w[i] * 1000) / 1000])))
  console.log(`R² test: learned ${r2(test, lin).toFixed(3)}, hand ${r2(test, (f) => k * hand(f)).toFixed(3)}`)
  // 라운드별 (초반일수록 맞히기 어렵다)
  for (const r of [1, 2, 3, 4, 5]) {
    const s = test.filter((x) => x.r === r)
    if (s.length > 20) console.log(`  round ${r}: learned ${r2(s, lin).toFixed(3)}, hand ${r2(s, (f) => k * hand(f)).toFixed(3)} (${s.length / 2})`)
  }
  const out = arg('write')
  if (out)
    writeFileSync(
      out,
      `/** scripts/ai-value.ts가 만든 판세 가중치 (EVAL_FEATURES 순서). 자동 대전 ${games}판 ${rows.length}장면, 검증 R² ${r2(test, lin).toFixed(3)} */\n` +
        `export const EVAL_WEIGHTS: readonly number[] = ${JSON.stringify(w.map((x) => Math.round(x * 10000) / 10000))}\n`,
    )
}
