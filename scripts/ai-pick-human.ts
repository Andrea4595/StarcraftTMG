/**
 * 작은 학습 시험의 사람 교재 (2026-12-28): 사람 대 AI 실제 기록(engine-logs JSON)을 한 명령씩 다시 돌리며,
 * 사람 쪽 이동·공세 단계 활성화 첫 명령마다 그때 AI가 낼 후보(한 수 앞 보기 묶음, flow.ts lookCandidates)와 특징을 적고
 * 사람이 고른 후보 번호를 chosen으로 남긴다 (scripts/ai-pick.ts와 같은 줄 형식). 사람 수가 묶음 밖이면 전체 후보에서 찾아 덧붙이고,
 * 전체 후보에도 없으면 (예: 이동 자리가 3″ 넘게 다름) 적지 않는다.
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/ai-pick-human.ts RECORD.json OUT.jsonl
 *
 * 지금 엔진과 어긋나는 곳(규칙이 바뀐 뒤)에서 멈추고, 거기까지만 적는다. 기록의 사용자 id는 적지 않는다 (판 id만).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { newGame, seeded, setDecisionRng, setEngineRng, applyCommand, aiOptions, type ChoiceEntry, type Game, type Side, type UnitSetup, type FlowHooks, type AiOption } from '../src/engine'
import { findReaction } from '../src/engine/commands'
import { lookCandidates } from '../src/engine/flow'
import { pickFeatures } from '../src/engine/pickFeatures'
import { importRoster } from '../src/simulator/rosterImport'
import { terrainLayout } from '../src/engine/terrain'
import type { Roster, TacticalCard } from '../src/types'

const file = process.argv[2]
const out = process.argv[3]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
const rec = JSON.parse(readFileSync(file, 'utf8'))
const ai = rec.setup.ai as Record<Side, boolean>
if (ai.A === ai.B) process.exit(0)
const human: Side = ai.A ? 'B' : 'A'
const rp = rec.setup.replay
const units: UnitSetup[] = []
const cards: Partial<Record<Side, TacticalCard[]>> = {}
for (const side of rp.order.length ? rp.order : ['A', 'B']) {
  const imp = importRoster(JSON.parse(rp.rosters[side]) as Roster, side as Side)
  if (!imp) throw new Error('roster')
  units.push(...imp.units)
  cards[side as Side] = imp.cards
}
function startConfig() {
  if (rec.initialConfig || !rec.config.terrain?.length) return rec.config
  const c = rec.config
  const lay = terrainLayout(c.board, c.markers, rec.setup.terrainSeed, c.terrainTheme, c.zones)
  const key = (t: Any) => `${t.id}|${t.kind}|${t.size}`
  const made = new Set(lay.terrain.map(key))
  return c.terrain.every((t: Any) => made.has(key(t))) ? { ...c, terrain: lay.terrain } : c
}
const entries = rec.choices.entries as ChoiceEntry[]
setEngineRng(seeded(rec.choices.seed))
setDecisionRng(() => {
  throw new Error('AI decision used during replay')
})
let i = 0
const hooks: FlowHooks = {
  ask: (_side, _t, options) => {
    const e = entries[i++] as Any
    if (!e || !('r' in e)) throw new Error('reaction@' + (i - 1))
    return findReaction(options, e.r)
  },
  placeCharge: () => {
    const e = entries[i] as Any
    if (e && 'p' in e) {
      i++
      return e.p.models
    }
    return null
  },
  pickCasualties: () => {
    const e = entries[i] as Any
    if (e && 'k' in e) {
      i++
      return e.k.ids
    }
    return null
  },
}

/** 사람 명령에 맞는 후보 (human-agreement.ts matchW와 같은 기준) */
function match(opts: AiOption[], c: Any): AiOption | undefined {
  const best = (f: (p: Any) => boolean) => {
    const m = opts.filter((o) => f(o.plan))
    return m.length ? m.reduce((a, b) => (b.weight > a.weight ? b : a)) : undefined
  }
  if (c.t === 'attack') return best((p) => (p.kind === 'shoot' || p.kind === 'melee') && p.unit === c.unit && p.target === c.target)
  if (c.t === 'charge') return best((p) => p.kind === 'charge' && p.unit === c.unit && p.target === c.target)
  if (c.t === 'move' || c.t === 'deploy') {
    const m = opts.filter((x) => x.plan.kind === (c.t === 'deploy' ? 'deploy' : 'move') && (x.plan as Any).unit === c.unit)
    if (!m.length) return undefined
    const d = (x: Any) => Math.hypot(x.plan.models[0].x - c.models[0].x, x.plan.models[0].y - c.models[0].y)
    const o = m.reduce((a, b) => (d(b) < d(a) ? b : a))
    return d(o) <= 3 ? o : undefined
  }
  if (c.t === 'ability') return best((p) => p.kind === 'ability' && p.option.id === c.id) ?? best((p) => p.kind === 'ability' && p.option.id.split(':')[1] === c.id.split(':')[1])
  if (c.t === 'hold') return best((p) => p.kind === 'hold' && p.unit === c.unit)
  if (c.t === 'mission') return best((p) => p.kind === 'mission' && p.unit === c.unit)
  return undefined
}

const rows: Any[] = []
async function main() {
  let g: Game = newGame(startConfig(), units, cards)
  let prev: Any = null
  while (i < entries.length) {
    const e = entries[i++] as Any
    if (!('c' in e)) throw new Error('cmd@' + (i - 1))
    const c = e.c
    if (c.side === human && (g.phase === 'movement' || g.phase === 'assault') && g.turn === human && c.t !== 'end' && c.t !== 'place' && c.t !== 'pileIn' && c.t !== 'pass') {
      const u = c.unit ? g.units.find((x) => x.uid === c.unit) : undefined
      const start = !prev || prev.side !== human || prev.t === 'end' || prev.t === 'pass' || (prev.unit !== c.unit && c.t !== 'ability') || prev.phase !== g.phase
      if (u && !u.activated && start) {
        const pe = setEngineRng(Math.random)
        const pd = setDecisionRng(seeded(7))
        try {
          const opts = aiOptions(g, human).filter((x) => x.weight > 0)
          const cands = lookCandidates(opts, human, 3)
          let hit = match(cands, c)
          if (!hit) {
            hit = match(opts, c)
            if (hit) cands.push(hit)
          }
          if (hit && cands.length >= 2)
            rows.push({ game: rec.id, round: g.round, phase: g.phase, side: human, kinds: cands.map((o) => o.plan.kind), feats: pickFeatures(g, human, cands).map((f) => f.map((x) => Math.round(x * 1e4) / 1e4)), chosen: cands.indexOf(hit), scores: [] })
        } catch {
          // 후보 만들기가 실패한 장면은 건너뛴다
        }
        setEngineRng(pe)
        setDecisionRng(pd)
      }
    }
    const ph = g.phase
    g = await applyCommand(hooks, g, c)
    prev = { ...c, phase: ph }
  }
}
main()
  .catch((e) => console.error(rec.id, 'ERR', String(e?.message ?? e).slice(0, 80)))
  .finally(() => {
    writeFileSync(out, rows.map((r) => JSON.stringify(r) + '\n').join(''))
    console.error(rec.id, rows.length)
    process.exit(0)
  })
