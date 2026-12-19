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

/*
 * 행동 차이 학습 (--pairs): 판 중간 장면에서 두 후보 행동을 같은 주사위로 각각 둔 뒤(상대 응수 한 번까지),
 * 그 라운드 끝까지 둘 다 이어서 돌린다. 한 수 앞 보기가 보는 장면의 특징 차이로 라운드 끝 판세(승점 + 배운 판세) 차이를 맞힌다.
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-value.ts --pairs --from 0 --to 50 --out /tmp/val/d0.jsonl
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-value.ts --fitdiff /tmp/val/d*.jsonl --write src/engine/evalDiffWeights.ts
 */
if (process.argv.includes('--pairs')) {
  const { aiActivation, playGame, seeded, setAiParams, setEngineRng, setDecisionRng } = await import('../src/engine')
  const { learnedEval } = await import('../src/engine/evalFeatures')
  const { EVAL_WEIGHTS } = await import('../src/engine/evalWeights')
  type G = import('../src/engine').Game
  type O = import('../src/engine').AiOption
  const from = Number(arg('from', '0'))
  const to = Number(arg('to', '10'))
  const out = arg('out', '/tmp/ai-value-diff.jsonl')
  const SEEDS = 2
  for (let k = from; k < to; k++) {
    const seed = 200000 + k
    const rng = seededRng(seed * 31)
    const snaps: { g: G; side: 'A' | 'B'; a: O; b: O }[] = []
    await runBattle({ ...matchupFor(seed), aiParams: { A: { look: 0 }, B: { look: 0 } } }, seed, `d${seed}`, {
      onDecision: (g, side, _plan, options) => {
        if ((g.phase !== 'movement' && g.phase !== 'assault') || options.length < 2 || rng() > 0.08) return
        const sorted = [...options].sort((x, y) => y.weight - x.weight)
        const pool = sorted.slice(1, 6)
        snaps.push({ g, side, a: sorted[0], b: pool[Math.floor(rng() * pool.length)] })
      },
    })
    setAiParams({ A: { look: 0 }, B: { look: 0 } })
    const rows: string[] = []
    for (const s of snaps.slice(0, 5)) {
      const res: { f: number[]; t: number }[] = []
      for (const o of [s.a, s.b]) {
        let f = new Array<number>(EVAL_FEATURES.length).fill(0)
        let t = 0
        for (let i = 0; i < SEEDS; i++) {
          setEngineRng(seeded(seed * 100 + i))
          setDecisionRng(seeded(seed * 100 + 50 + i))
          let x = await aiActivation({}, s.g, s.side, o.plan)
          if (x.phase === s.g.phase && x.turn !== s.side && !x.passed.includes(x.turn)) x = await aiActivation({}, x, x.turn)
          f = f.map((v, j) => v + evalFeatures(x, s.side)[j] / SEEDS)
          const r0 = s.g.round
          const end = await playGame({}, x, 4000, (y) => y.round > r0)
          t += learnedEval(end, s.side, EVAL_WEIGHTS) / SEEDS
        }
        res.push({ f, t })
      }
      rows.push(JSON.stringify({ seed, r: s.g.round, p: s.g.phase, df: res[0].f.map((v, j) => Math.round((v - res[1].f[j]) * 1000) / 1000), dt: Math.round((res[0].t - res[1].t) * 1000) / 1000 }))
    }
    if (rows.length) appendFileSync(out, rows.join('\n') + '\n')
    console.log(`seed ${seed} pairs ${rows.length}`)
  }
}

const fitDiff = process.argv.indexOf('--fitdiff')
if (fitDiff >= 0) {
  const files = process.argv.slice(fitDiff + 1).filter((a) => a.endsWith('.jsonl'))
  const rows = files.flatMap((f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { seed: number; r: number; df: number[]; dt: number }))
  const both = rows.flatMap((x) => [x, { ...x, dt: -x.dt, df: x.df.map((v) => -v) }])
  const isTest = (s: number) => s % 10 < 2
  const train = both.filter((x) => !isTest(x.seed))
  const test = both.filter((x) => isTest(x.seed))
  const w = ridge(train.map((x) => x.df), train.map((x) => x.dt), Number(arg('lambda', '20')))
  const lin = (f: number[], ww: readonly number[]) => f.reduce((s, v, i) => s + v * (ww[i] ?? 0), 0)
  const hand = (f: number[]) => f[0] + f[1] + 2 * f[6] + 3 * f[8]
  // 순위 맞힘: 두 후보 중 라운드 끝에 더 나은 쪽을 고르는 비율 (결과 차이가 없거나 장면 특징이 같은 쌍은 뺀다)
  const acc = (set: typeof both, pred: (f: number[]) => number) => {
    const s = set.filter((x) => Math.abs(x.dt) > 0.05 && x.df.some((v) => v !== 0))
    return s.filter((x) => Math.sign(pred(x.df)) === Math.sign(x.dt)).length / Math.max(1, s.length)
  }
  const { EVAL_WEIGHTS } = await import('../src/engine/evalWeights')
  console.log(`pairs ${rows.length} (train ${train.length / 2}, test ${test.length / 2})`)
  console.log('weights', Object.fromEntries(EVAL_FEATURES.map((n, i) => [n, Math.round(w[i] * 1000) / 1000])))
  console.log(`pick-better accuracy test: diff-learned ${acc(test, (f) => lin(f, w)).toFixed(3)}, outcome-learned ${acc(test, (f) => lin(f, EVAL_WEIGHTS)).toFixed(3)}, hand ${acc(test, hand).toFixed(3)}`)
  const out = arg('write')
  if (out)
    writeFileSync(
      out,
      `/** scripts/ai-value.ts --fitdiff가 만든 판세 가중치 (행동 차이 학습, EVAL_FEATURES 순서). ${rows.length}쌍, 검증 순위 맞힘 ${acc(test, (f) => lin(f, w)).toFixed(3)} */\n` +
        `export const EVAL_DIFF_WEIGHTS: readonly number[] = ${JSON.stringify(w.map((x) => Math.round(x * 10000) / 10000))}\n`,
    )
}
