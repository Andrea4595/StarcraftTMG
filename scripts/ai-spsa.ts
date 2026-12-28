/**
 * SPSA로 AI 손잡이 여러 개를 한꺼번에 조정한다 (체스 엔진 조정에 흔히 쓰는 방식).
 *
 * 세대마다 손잡이 전부를 동시에 ±c만큼 무작위 방향(Δ)으로 흔든 두 후보 θ+ = θ + cΔ, θ− = θ − cΔ를
 * 같은 매치업에서 진영을 바꿔 맞붙인다. 평균 VP 차 m이 그 방향의 기울기 어림이라 θ ← θ + lr·m·Δ.
 * 한 세대의 판 수가 적어 잡음이 커도, 세대를 많이 쌓으면 잡음은 상쇄되고 실제 기울기만 남는다
 * (지금의 1+1 야간 학습은 32판에 채택/기각을 정해 운으로 고른 값이 남기 쉬웠다).
 * 최종 값은 뒤 절반 세대의 평균 (Polyak 평균).
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-spsa.ts --gens 100 --pairs 16 --jobs 4 --minutes 300 --out /tmp/spsa
 *   --gens N     최대 세대 수          --pairs N  세대마다 매치업 수 (판 수 = 2N)
 *   --c X        흔드는 폭 (기본 0.25)  --lr X     학습률 (VP 1당 이동, 기본 0.03)
 *   --minutes M  이 시간이 지나면 멈춘다 (Actions 시간 제한)
 *   --seed N     매치업 시드
 *   --start f    시작 값 (JSON, 지난 실행의 best.json에서 잇기)
 * 결과: out/state.json (θ, 평균, 세대 기록), out/summary.md, out/best.json (평균 값)
 * 한 수 앞 보기는 느려서 학습 중에는 끈다 (look 0). 채택 전 확인은 ai-bench(기본 켬)로.
 *   --pick       손잡이 대신 학습한 고르기 가중치(pickWeights.ts, 특징 32개)를 판 결과로 조정한다 (양쪽 pick 1).
 *                best.json = { pick: 1, pickW: [...] } 라 그대로 ai-bench --cand 로 쓴다
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_AI, type AiParams } from '../src/engine/aiParams'
import { seededRng } from '../src/autobattle/rng'
import { PICK_FEATURES } from '../src/engine/pickFeatures'
import { PICK_WEIGHTS } from '../src/engine/pickWeights'

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}

/** 연속값 손잡이만 (켬/끔 스위치와 느린 한 수 앞 보기 손잡이는 뺀다) */
const KNOB_KEYS = ['marker', 'exposure', 'chargeThreat', 'spend', 'partner', 'rangedPos', 'meleePos', 'charge', 'tempo', 'combo', 'comboPos', 'supportPos', 'tankPos', 'skirmPos', 'artilleryPos'] as const satisfies readonly (keyof AiParams)[]
const pickMode = process.argv.includes('--pick')
export const SPSA_KEYS: readonly string[] = pickMode ? PICK_FEATURES : KNOB_KEYS
type Key = string

const gens = Number(arg('gens', '100'))
const pairs = Number(arg('pairs', '16'))
const jobs = Number(arg('jobs', '4'))
const c = Number(arg('c', '0.25'))
const lr = Number(arg('lr', '0.03'))
const minutes = Number(arg('minutes', '1e9'))
const seed0 = Number(arg('seed', '1'))
const out = arg('out', 'ai-spsa-out')
mkdirSync(out, { recursive: true })
const rng = seededRng(seed0 * 104729)
const clamp = (x: number) => (pickMode ? Math.min(5, Math.max(-5, x)) : Math.min(3, Math.max(0, x)))

const startFile = arg('start', '')
const start: Partial<Record<Key, number>> = startFile && existsSync(startFile) ? JSON.parse(readFileSync(startFile, 'utf8')) : {}
const startW = (start as { pickW?: number[] }).pickW
const theta: Record<Key, number> = Object.fromEntries(SPSA_KEYS.map((k, i) => [k, pickMode ? (startW?.[i] ?? PICK_WEIGHTS[i] ?? 0) : (start[k] ?? DEFAULT_AI[k as keyof AiParams])])) as Record<Key, number>
const history: { gen: number; margin: number; wins: number; losses: number; theta: Record<Key, number>; sec: number }[] = []

const pickW = (t: Record<Key, number>) => SPSA_KEYS.map((k) => Math.round(t[k] * 1e4) / 1e4)
function params(t: Record<Key, number>): AiParams {
  return pickMode ? ({ ...DEFAULT_AI, look: 0, pick: 1, pickW: pickW(t) } as AiParams) : { ...DEFAULT_AI, ...t, look: 0 }
}

/** ai-tune.ts 일꾼: cand가 양쪽 진영을 한 번씩 맡은 판의 VP 차 */
function evaluate(cand: AiParams, base: AiParams, seeds: number[]): Promise<{ margin: number; win: number }[]> {
  const chunks: number[][] = Array.from({ length: jobs }, () => [])
  seeds.forEach((s, i) => chunks[i % jobs].push(s))
  return Promise.all(
    chunks
      .filter((x) => x.length)
      .map(
        (x) =>
          new Promise<{ margin: number; win: number }[]>((res, rej) => {
            const p = spawn('npx', ['tsx', '--import', './scripts/ignore-css.mjs', 'scripts/ai-tune.ts', '--worker', '--job', JSON.stringify({ seeds: x, cand, base })], { stdio: ['ignore', 'pipe', 'inherit'] })
            let buf = ''
            p.stdout.on('data', (d) => (buf += d))
            p.on('close', () => {
              const line = buf.split('\n').find((l) => l.startsWith('RESULT '))
              if (!line) return rej(new Error('worker failed'))
              res(JSON.parse(line.slice(7)))
            })
          }),
      ),
  ).then((r) => r.flat())
}

function average(): Record<Key, number> {
  const tail = history.slice(Math.floor(history.length / 2))
  if (!tail.length) return { ...theta }
  return Object.fromEntries(SPSA_KEYS.map((k) => [k, Math.round((tail.reduce((n, h) => n + h.theta[k], 0) / tail.length) * 1000) / 1000])) as Record<Key, number>
}

function save() {
  const avg = average()
  writeFileSync(join(out, 'state.json'), JSON.stringify({ theta, average: avg, c, lr, pairs, history }, null, 1))
  writeFileSync(join(out, 'best.json'), JSON.stringify(pickMode ? { pick: 1, pickW: pickW(avg) } : avg, null, 2))
  const games = history.length * pairs * 2
  const rows = SPSA_KEYS.map((k, i) => `| ${k} | ${pickMode ? PICK_WEIGHTS[i] : DEFAULT_AI[k as keyof AiParams]} | ${avg[k]} | ${Math.round(theta[k] * 1000) / 1000} |`).join('\n')
  writeFileSync(
    join(out, 'summary.md'),
    `# SPSA 손잡이 조정: ${history.length}세대, ${games}판 (흔드는 폭 ${c}, 학습률 ${lr})\n\n| 손잡이 | 기본 | 뒤 절반 평균 | 마지막 |\n|---|---|---|---|\n${rows}\n\n세대별 VP 차(θ+ − θ−): ${history.map((h) => h.margin).join(', ')}\n`,
  )
}

const t0 = Date.now()
for (let g = 0; g < gens; g++) {
  if ((Date.now() - t0) / 60000 > minutes) break
  const delta = Object.fromEntries(SPSA_KEYS.map((k) => [k, rng() < 0.5 ? -1 : 1])) as Record<Key, number>
  const plus = Object.fromEntries(SPSA_KEYS.map((k) => [k, clamp(theta[k] + c * delta[k])])) as Record<Key, number>
  const minus = Object.fromEntries(SPSA_KEYS.map((k) => [k, clamp(theta[k] - c * delta[k])])) as Record<Key, number>
  const seeds = Array.from({ length: pairs }, (_, k) => seed0 * 1_000_000 + g * 1000 + k)
  const tg = Date.now()
  const r = await evaluate(params(plus), params(minus), seeds)
  const margin = r.reduce((n, x) => n + x.margin, 0) / r.length
  // 기울기 어림: m / (2c) 방향 Δ. 학습률은 VP 1당 이동 폭으로 둔다 (c로 나누지 않음: 폭을 바꿔도 같은 속도)
  for (const k of SPSA_KEYS) {
    // 0에 막힌 손잡이는 실제로 흔든 폭만큼만 믿는다
    const span = (plus[k] - minus[k]) / (2 * c)
    theta[k] = clamp(theta[k] + lr * margin * delta[k] * Math.abs(span))
  }
  history.push({
    gen: g,
    margin: Math.round(margin * 100) / 100,
    wins: r.filter((x) => x.win > 0).length,
    losses: r.filter((x) => x.win < 0).length,
    theta: { ...theta },
    sec: Math.round((Date.now() - tg) / 1000),
  })
  save()
  console.log(`#${g} VP차 ${margin.toFixed(2)} (${history[history.length - 1].sec}s) ${JSON.stringify(theta)}`)
}
save()
console.log('average', JSON.stringify(average()))
