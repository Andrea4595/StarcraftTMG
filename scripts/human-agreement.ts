/**
 * 사람 수 일치율 (2026-12-25): 사람 대 AI 실제 기록(engine-logs JSON)을 한 명령씩 다시 돌리며, 사람 쪽 공세 단계 활성화 첫 명령마다
 * 그 유닛에 대한 AI 최선(aiOptions focus)을 손잡이 묶음별로 구해 사람 수와 나란히 적는다.
 * hk = 활성화 첫 명령 종류, hm = 그 활성화의 주 행동(능력이 아닌 첫 명령: shoot·dash·charge·hold), ai[i].bw = 행동 종류별 최고 가중치.
 * 주 행동 일치율은 ai[i].bw에서 ability를 뺀 최고 종류와 hm을 비교한다 (/mnt/project-files/human-wins/score4.py).
 * AI끼리는 서로의 약점을 벌하지 않으니, 사람이 이긴 판의 수와 얼마나 같은지로 손잡이를 맞춘다 (일부 판은 따로 빼서 확인).
 *
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/human-agreement.ts RECORD.json OUT.json CONFIGS.json
 *   CONFIGS.json: 손잡이 묶음 배열, 예 [{}, {"assaultMarker":1,"markerHold":0}]
 *
 * 지금 엔진과 어긋나는 곳(규칙이 바뀐 뒤)에서 멈추고, 거기까지만 적는다. 기록의 사용자 id는 적지 않는다.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { seekerTargetsOf } from '../src/engine/ai'
import { unitDist } from '../src/engine/geometry'
import { newGame, seeded, setDecisionRng, setEngineRng, applyCommand, aiOptions, getUnit, exposure, type ChoiceEntry, type Game, type Side, type UnitSetup, type FlowHooks } from '../src/engine'
import { setAiParams } from '../src/engine/aiParams'
import { findReaction } from '../src/engine/commands'
import { importRoster } from '../src/simulator/rosterImport'
import { terrainLayout } from '../src/engine/terrain'
import type { Roster, TacticalCard } from '../src/types'

const file = process.argv[2], out = process.argv[3]
const CONFIGS = JSON.parse(readFileSync(process.argv[4], 'utf8')) as Record<string, number>[]
const rec = JSON.parse(readFileSync(file, 'utf8'))
const ai = rec.setup.ai as Record<Side, boolean>
const human: Side = ai.A ? 'B' : 'A'
const rp = rec.setup.replay
const units: UnitSetup[] = []; const cards: Partial<Record<Side, TacticalCard[]>> = {}
for (const side of rp.order.length ? rp.order : ['A', 'B']) { const imp = importRoster(JSON.parse(rp.rosters[side]) as Roster, side as Side); if (!imp) throw new Error('roster'); units.push(...imp.units); cards[side as Side] = imp.cards }
function startConfig() {
  if (rec.initialConfig || !rec.config.terrain?.length) return rec.config
  const c = rec.config; const lay = terrainLayout(c.board, c.markers, rec.setup.terrainSeed, c.terrainTheme, c.zones)
  const key = (t: any) => `${t.id}|${t.kind}|${t.size}`; const made = new Set(lay.terrain.map(key))
  return c.terrain.every((t: any) => made.has(key(t))) ? { ...c, terrain: lay.terrain } : c
}
const entries = rec.choices.entries as ChoiceEntry[]
setEngineRng(seeded(rec.choices.seed))
setDecisionRng(() => { throw new Error('AI decision used during replay') })
let i = 0
const hooks: FlowHooks = {
  ask: (side, _t, options) => { const e = entries[i++] as any; if (!e || !('r' in e)) throw new Error('reaction@' + (i - 1)); return findReaction(options, e.r) },
  placeCharge: () => { const e = entries[i] as any; if (e && 'p' in e) { i++; return e.p.models } return null },
  pickCasualties: () => { const e = entries[i] as any; if (e && 'k' in e) { i++; return e.k.ids } return null },
}
const rows: any[] = []
const desc = (p: any) => p.kind === 'ability' ? `ability:${p.option.id.split(':').slice(0, 2).join(':')}` : `${p.kind}:${p.unit ?? ''}${p.target ? '>' + p.target : ''}`
function matchW(opts: any[], c: any, g: Game): { w: number; opt?: any } {
  const pick = (f: (o: any) => boolean) => { const m = opts.filter((o) => f(o.plan)); return m.length ? m.reduce((a, b) => (b.weight > a.weight ? b : a)) : undefined }
  let o: any
  if (c.t === 'attack') o = pick((p) => (p.kind === 'shoot' || p.kind === 'melee') && p.unit === c.unit && p.target === c.target)
  else if (c.t === 'charge') o = pick((p) => p.kind === 'charge' && p.unit === c.unit && p.target === c.target)
  else if (c.t === 'move' || c.t === 'deploy') {
    const m = opts.filter((x) => x.plan.kind === (c.t === 'deploy' ? 'deploy' : 'move') && x.plan.unit === c.unit)
    if (m.length) { const d = (x: any) => Math.hypot(x.plan.models[0].x - c.models[0].x, x.plan.models[0].y - c.models[0].y); o = m.reduce((a, b) => (d(b) < d(a) ? b : a)); if (d(o) > 3) return { w: 0, opt: o } }
  } else if (c.t === 'ability') o = pick((p) => p.kind === 'ability' && p.option.id === c.id) ?? pick((p) => p.kind === 'ability' && p.option.id.split(':')[1] === c.id.split(':')[1])
  else if (c.t === 'hold') o = pick((p) => p.kind === 'hold' && p.unit === c.unit)
  return { w: o?.weight ?? 0, opt: o }
}
async function main() {
  let g: Game = newGame(startConfig(), units, cards)
  let prev: any = null
  while (i < entries.length) {
    const e = entries[i++] as any
    if (!('c' in e)) throw new Error('cmd@' + (i - 1))
    const c = e.c
    if (c.side === human && (g.phase === 'movement' || g.phase === 'assault' || g.phase === 'combat') && g.turn === human && c.t !== 'end' && c.t !== 'place' && c.t !== 'pileIn') {
      const u = c.unit ? g.units.find((x) => x.uid === c.unit) : undefined
      const start = !prev || prev.side !== human || prev.t === 'end' || prev.t === 'pass' || (prev.unit !== c.unit && c.t !== 'ability') || prev.phase !== g.phase
      if (c.t === 'pass' || (u && !u.activated && start)) {
        if (g.phase === 'assault' && c.t !== 'pass' && u) {
          const pe = setEngineRng(Math.random), pd = setDecisionRng(seeded(7))
          const kindOf = (x: any) => (x.t === 'attack' ? (x.kind === 'ranged' ? 'shoot' : 'melee') : x.t === 'move' ? 'dash' : x.t)
          const hk = kindOf(c)
          // 이 활성화의 주 행동: 같은 유닛의 첫 능력 아닌 명령
          let main: any = c.t === 'ability' ? undefined : c
          for (let j = i; !main && j < entries.length; j++) {
            const x = (entries[j] as any).c
            if (!x) continue
            if (x.side !== human || x.t === 'end' || x.t === 'pass' || (x.unit && x.unit !== c.unit && x.t !== 'ability')) break
            if (x.t !== 'ability' && x.unit === c.unit) main = x
          }
          const hm = main ? kindOf(main) : 'ability'
          const hmt = main?.target ? g.units.find((z) => z.uid === main.target)?.card.id : undefined
          const ai: any[] = []
          for (const k of CONFIGS) {
            setAiParams({ [human]: k } as any)
            let o: any[] = []
            try { o = aiOptions(g, human, c.unit).filter((x) => x.weight > 0) } catch {}
            const top = o.length ? o.reduce((a, b) => (b.weight > a.weight ? b : a)) : undefined
            const p: any = top?.plan
            let exp: number | undefined
            try { if (p?.kind === 'move') exp = +exposure(g, u, p.models, false, true, true).toFixed(3) } catch {}
            const kk = (q: any) => (q.kind === 'move' ? 'dash' : q.kind)
            const bw: Record<string, number> = {}
            const bt: Record<string, string | undefined> = {}
            for (const x of o) { const kx = kk(x.plan); if (!(kx in bw) || x.weight > bw[kx]) { bw[kx] = +x.weight.toFixed(4); bt[kx] = (x.plan as any).target ? g.units.find((z) => z.uid === (x.plan as any).target)?.card.id : undefined } }
            ai.push({ k: p ? kk(p) : 'none', t: p?.target ? getUnit(g, p.target).card.id : undefined, exp, bw, bt })
          }
          setAiParams({})
          let hexp: number | undefined
          try { if (c.t === 'move') hexp = +exposure(g, u, c.models, false, true, true).toFixed(3) } catch {}
          setEngineRng(pe); setDecisionRng(pd)
          const mm = main?.t === 'move' ? main.models : undefined
          const after = mm ? { ...u, models: mm } : undefined
          const foes = g.units.filter((z) => z.side !== human && z.onField && z.models.length)
          const near = (x: any) => (foes.length ? +Math.min(...foes.map((z) => unitDist(x, z))).toFixed(1) : undefined)
          const seek = seekerTargetsOf(g, u.uid).map((t) => [+unitDist(u, t).toFixed(1), after ? +unitDist(after as any, t).toFixed(1) : undefined])
          const extra = { seek, nearNow: near(u), nearAfter: after ? near(after) : undefined, mkNow: g.units.length }
          rows.push({ ...extra, id: rec.id, round: g.round, unit: u.card.id, hm, hmt, prefersRanged: undefined, hk, ht: c.target ? getUnit(g, c.target).card.id : undefined, hexp, ai })
        }
      }
    }
    const ph = g.phase
    g = await applyCommand(hooks, g, c)
    prev = { ...c, phase: ph }
  }
  writeFileSync(out, JSON.stringify(rows))
  console.error(rec.id, rows.length)
}
main().catch((e) => { writeFileSync(out, JSON.stringify(rows)); console.error(rec.id, 'ERR', e.message, rows.length) })
