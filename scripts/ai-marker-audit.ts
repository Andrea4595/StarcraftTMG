/**
 * AI 마커 운영 감사 (2026-12-20): 라운드 끝 점령 판정마다
 *   1. 놓친 마커: 한쪽이 마커를 못 가졌거나 잃었는데, 그쪽에 마커 밖에서 교전도 안 하고 있던 유닛이 있어
 *      그 유닛 인구수면 이기거나 비길 수 있었고, 라운드 시작 자리에서 속도 × 2(이동 + 달리기) 안에 마커가 있었던 경우
 *   2. 노는 인구수: 전장에 있고 마커를 경합할 수 있는데 어느 마커에도, 교전에도 없는 유닛의 인구수 비율
 * 라운드 시작 자리는 첫 활성화 직전 판으로 잡는다. 거리는 직선이라 실제로는 지형에 막혔을 수도 있다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-marker-audit.ts --n 8 [--from 0] [--look 3] --json OUT.json
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-marker-audit.ts --report A.json,B.json --out FILE.md
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { runBattle, type Matchup } from '../src/autobattle/runner'
import { alive, baseDist, contestsMarkers, controlSupply, currentSupply, CONTROL_RANGE, isBurrowed, isEngaged, MARKER_BASE, resolveMarkers, speedOf, type Game, type Side, type Unit } from '../src/engine'

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`)
  return i >= 0 ? process.argv[i + 1] : d
}

type Miss = { game: string; round: number; side: Side; marker: number; need: number; unit: string; card: string; supply: number; startDist: number; reach: number }
type Idle = { game: string; round: number; side: Side; total: number; idle: number; cards: string[] }
type Out = { misses: Miss[]; idle: Idle[]; markersRounds: number }

const distToMarker = (u: Unit, mk: { x: number; y: number }) => Math.min(...u.models.map((m) => baseDist(m, u.base, { id: -1, x: mk.x, y: mk.y }, MARKER_BASE)))

async function collect() {
  const suite = JSON.parse(readFileSync(arg('suite', 'scripts/bench/v1.json'), 'utf8')) as { matchups: { seed: number; matchup: Matchup }[] }
  const from = Number(arg('from', '0'))
  const n = Number(arg('n', '8'))
  const look = Number(arg('look', '3'))
  // --set k=v,k2=v2: 두 쪽 AI 손잡이 (예: markerPivot=0으로 예전 판단과 견주기)
  const set = Object.fromEntries(arg('set', '').split(',').filter(Boolean).map((kv) => [kv.split('=')[0], Number(kv.split('=')[1])]))
  const out: Out = { misses: [], idle: [], markersRounds: 0 }
  let done = 0
  for (const { seed, matchup } of suite.matchups.slice(from, from + n)) {
    const id = `m${seed}`
    const m: Matchup = { ...matchup, aiParams: { A: { ...matchup.aiParams?.A, look, ...set }, B: { ...matchup.aiParams?.B, look, ...set } } }
    let startRound = -1
    let start: Game | null = null
    let scored = -1
    await runBattle(m, seed * 2, id, {
      onGame: (g: Game) => {
        // 라운드 시작 자리: 그 라운드에 처음 본 이동 단계 판 (아직 아무도 활성화 안 함)
        if (g.round !== startRound && g.phase === 'movement' && !g.units.some((u) => u.activated)) {
          startRound = g.round
          start = g
        }
        if (g.phase !== 'vp' || scored === g.round || !start) return
        scored = g.round
        const res = resolveMarkers(g)
        out.markersRounds += res.length
        for (const side of ['A', 'B'] as Side[]) {
          const mine = g.units.filter((u) => u.side === side && u.onField && alive(u) && contestsMarkers(u) && !isBurrowed(u))
          const onSome = (u: Unit) => g.config.markers.some((mk) => distToMarker(u, mk) <= CONTROL_RANGE + 1e-6)
          const idle = mine.filter((u) => !onSome(u) && !isEngaged(g, u))
          const sup = (u: Unit) => controlSupply(g, u, currentSupply(u))
          out.idle.push({ game: id, round: g.round, side, total: mine.reduce((s, u) => s + sup(u), 0), idle: idle.reduce((s, u) => s + sup(u), 0), cards: idle.map((u) => u.card.name.en) })
          for (const r of res) {
            if (r.after === side) continue
            const other: Side = side === 'A' ? 'B' : 'A'
            // 이기려면 상대보다 1 많게, 원래 내 마커면 비기기만 해도 지킨다
            const need = r.totals[other] - r.totals[side] + (r.before === side ? 0 : 1)
            if (need <= 0) continue
            const mk = g.config.markers.find((x) => x.n === r.n)!
            for (const u of idle) {
              const s = sup(u)
              if (s < need) continue
              const u0 = start.units.find((x) => x.uid === u.uid)
              if (!u0?.onField) continue
              const reach = 2 * (speedOf(u0, start) ?? 0)
              const d = distToMarker(u0, mk) - CONTROL_RANGE
              if (d > reach) continue
              out.misses.push({ game: id, round: g.round, side, marker: r.n, need, unit: u.uid, card: u.card.name.en, supply: s, startDist: Math.round(d * 10) / 10, reach })
            }
          }
        }
      },
    })
    console.error(`${++done}/${n} misses ${out.misses.length}`)
  }
  const f = arg('json', '')
  if (f) writeFileSync(f, JSON.stringify(out))
}

function report() {
  const all = arg('report', '')
    .split(',')
    .filter((f) => existsSync(f))
    .map((f) => JSON.parse(readFileSync(f, 'utf8')) as Out)
  const misses = all.flatMap((o) => o.misses)
  const idle = all.flatMap((o) => o.idle)
  const games = new Set(idle.map((i) => i.game)).size
  // 한 마커 판정에 유닛 여럿이 걸려도 놓친 마커는 하나로 센다
  const missKeys = new Set(misses.map((x) => `${x.game}:${x.round}:${x.side}:${x.marker}`))
  const byCard = new Map<string, number>()
  for (const x of misses) byCard.set(x.card, (byCard.get(x.card) ?? 0) + 1)
  const idleCard = new Map<string, number>()
  for (const i of idle) for (const c of i.cards) idleCard.set(c, (idleCard.get(c) ?? 0) + 1)
  const byRound = new Map<number, { t: number; i: number }>()
  for (const i of idle) {
    const r = byRound.get(i.round) ?? { t: 0, i: 0 }
    r.t += i.total
    r.i += i.idle
    byRound.set(i.round, r)
  }
  const pct = (a: number, b: number) => `${Math.round((100 * a) / Math.max(1, b))}%`
  const lines = [
    `# AI 마커 운영 감사 (${games}판)`,
    '',
    `놓친 마커 ${missKeys.size}번 (라운드 끝 판정 ${all.reduce((s, o) => s + o.markersRounds, 0)}번 중): 마커 밖에서 교전 없이 있던 우리 유닛 하나만 들어왔어도 이기거나 지켰고, 라운드 시작 자리에서 속도 × 2 안이었다.`,
    '',
    '## 라운드별 노는 인구수 (마커에도 교전에도 없는 경합 가능 유닛의 인구수 비율)',
    '',
    '| 라운드 | 노는 비율 |',
    '|---|---|',
    ...[...byRound].sort((a, b) => a[0] - b[0]).map(([r, v]) => `| ${r} | ${pct(v.i, v.t)} |`),
    '',
    '## 놓친 마커에 걸린 유닛 (그 유닛이 들어왔으면 됐다)',
    '',
    '| 유닛 | 횟수 |',
    '|---|---|',
    ...[...byCard].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([c, k]) => `| ${c} | ${k} |`),
    '',
    '## 라운드 끝에 자주 노는 유닛',
    '',
    '| 유닛 | 라운드 수 |',
    '|---|---|',
    ...[...idleCard].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([c, k]) => `| ${c} | ${k} |`),
    '',
    '## 예시',
    '',
    ...misses.slice(0, 20).map((x) => `- ${x.game} R${x.round} ${x.side} 마커 ${x.marker}: 필요 ${x.need}, ${x.unit} (인구수 ${x.supply}, 시작 거리 ${x.startDist}″, 닿는 거리 ${x.reach}″)`),
  ]
  const out = arg('out', '')
  if (out) writeFileSync(out, lines.join('\n') + '\n')
  console.log(lines.join('\n'))
}

if (arg('report', '')) report()
else void collect()
