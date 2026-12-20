/**
 * 자동 포탑 놓을 자리 (밤까마귀 자동 포탑 전개).
 *
 * 사용자 (2026-12-19): 노바 둘레 1″에 자동 포탑을 둘러 돌격을 막았다. 사격 유닛을 지키거나 공성 전차에게 다가오는
 * 저글링을 막는 데도 쓸 만하다.
 *
 * 규칙: 돌격하는 유닛은 대상이 아닌 적 유닛의 교전 범위 안에 끝날 수 없고, 모형을 지나갈 수 없다 (8.7.7).
 * 그래서 지킬 유닛 옆에 포탑을 두면 그쪽으로는 붙지 못하고, 길목에 두면 돌아가야 한다.
 *
 * 값: 이번 라운드에 돌격해 올 근접형 적마다 "가장 아픈 돌격"(닿을 확률 × 근접 피해 가치, 사격형이 붙들리면 ×1.5,
 * attackWeight의 돌격 위협과 비슷한 계산, 붙들린 사격형은 화력 일부도 잃는 것으로 친다)을 포탑을 놓기 전과 뒤로 재서, 줄어든 만큼이 그 자리의 값이다.
 * 적이 다른 유닛으로 돌격을 바꾸는 것까지 친다 (대상마다 최댓값). 포탑에 돌격하는 것은 우리 손해로 치지 않는다.
 */
import { damageValue, expectedMeleeIfEngaged, firepower, prefersRanged } from './ai'
import { chargeOdds, chargeRuleProblem } from './attack'
import { weaponsFor } from './game'
import { alive, baseRadius, isEngaged, speedOf, unitDist } from './geometry'
import { boundR } from './shape'
import type { Game, Unit } from './types'
import { pickProblem, summonUnit, isStructure, neverEngaged, cardById, type SummonPick } from './abilities'

type Pt = { x: number; y: number }

const TURRET = 'Auto-Turret'

const cache = new WeakMap<Game, Map<string, { at: Pt; gain: number } | null>>()

/** 점 p와 선분 a→b 사이 거리 */
function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const l2 = dx * dx + dy * dy
  const k = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0
  return Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y)
}

/** 돌격해 올 수 있는 근접형 적 */
function chargers(g: Game, side: Unit['side']): { e: Unit; melee: NonNullable<ReturnType<typeof weaponsFor>[number]> }[] {
  const out: {
    e: Unit
    melee: NonNullable<ReturnType<typeof weaponsFor>[number]>
  }[] = []
  for (const e of g.units) {
    if (e.side === side || !e.onField || !alive(e) || isStructure(e) || neverEngaged(e)) continue
    const melee = weaponsFor(e, 'Combat')[0]
    if (!melee || prefersRanged(e) || isEngaged(g, e)) continue
    out.push({ e, melee })
  }
  return out
}

/**
 * 한 수 앞 보기는 비슷한 판을 수십 번 만든다: 돌격 길 찾기(chargeOdds, 한 번에 수십 ms)를 판이 달라도
 * 길에 영향을 주는 것(돌격하는 유닛 주변 유닛의 자리, 역장, 속도·돌격 효과, 지형)이 같으면 다시 쓴다 (AI 생각 시간, 2026-12-20)
 */
const oddsCache = new WeakMap<object, Map<string, { p: number; need: number; speed: number }>>()
function oddsNear(g: Game, e: Unit, w: Unit): { p: number; need: number; speed: number } {
  const speed = speedOf(e, g)
  const reach = speed + 6 + 2 + 6
  const near = g.units.filter((o) => o.onField && alive(o) && (o.uid === w.uid || o.models.some((n) => e.models.some((m) => Math.hypot(m.x - n.x, m.y - n.y) <= reach))))
  const key = [
    e.uid,
    w.uid,
    speed,
    (e.flags ?? []).filter((f) => f === 'Leap' || f === 'Metabolic Boost' || f === 'Charge').join(','),
    ...near.map((o) => `${o.uid}:${o.side}:${o.models.map((m) => `${m.x},${m.y},${m.rot ?? 0}`).join(';')}`),
    ...(g.tokens ?? []).filter((t) => t.kind === 'forceField').map((t) => JSON.stringify(t)),
  ].join('|')
  const terr = g.config.terrain ?? g.config
  let m = oddsCache.get(terr)
  if (!m) oddsCache.set(terr, (m = new Map()))
  const hit = m.get(key)
  if (hit) return hit
  const o = chargeOdds(g, e, w)
  const r = { p: o.p, need: o.need, speed: o.speed }
  if (m.size > 4000) m.clear()
  m.set(key, r)
  return r
}

/** e가 w에 돌격했을 때의 아픈 값 (닿을 확률 × 피해 가치). 돌격할 수 없으면 0 */
function chargeHurt(g: Game, e: Unit, melee: NonNullable<ReturnType<typeof weaponsFor>[number]>, w0: Unit): number {
  const w = g.units.find((x) => x.uid === w0.uid)
  if (!w || !w.onField || !alive(w)) return 0
  if (unitDist(e, w) > speedOf(e, g) + 6 + 2) return 0
  // chargeProblem과 같은 판정이지만 길 찾기(가장 무거운 계산)는 chargeOdds 한 번으로 (속도 + 6 안에 닿는 길이 없으면 0)
  if (chargeRuleProblem(g, e, w)) return 0
  const odds = oddsNear(g, e, w)
  if (odds.p <= 0 || odds.need > odds.speed + 6) return 0
  // 사격형이 붙들리면 근접 피해에 더해 사격까지 잃는다 (공성 전차·노바)
  const pinned = prefersRanged(w) ? 1.5 * damageValue(w, expectedMeleeIfEngaged(e, w, melee, g)) + 0.3 * firepower(w, 'Assault') : damageValue(w, expectedMeleeIfEngaged(e, w, melee, g))
  return odds.p * pinned
}

/** 밤까마귀 raven이 within″ 안에 자동 포탑을 놓아 돌격을 가장 많이 막는 자리. 막을 돌격이 없으면 null */
export function turretSpot(g: Game, raven: Unit, within = 6): { at: Pt; gain: number } | null {
  let m = cache.get(g)
  if (!m) cache.set(g, (m = new Map()))
  const key = `${raven.uid}:${within}`
  if (m.has(key)) return m.get(key)!
  const r = turretSpotRaw(g, raven, within)
  m.set(key, r)
  return r
}

function turretSpotRaw(g: Game, raven: Unit, within: number): { at: Pt; gain: number } | null {
  if (!raven.onField || !cardById(TURRET)) return null
  const wards = g.units.filter((f) => f.side === raven.side && f.onField && alive(f) && !isStructure(f) && !neverEngaged(f))
  const foes = chargers(g, raven.side)
  if (!wards.length || !foes.length) return null
  // 적마다 지킬 유닛별 아픈 값 (큰 순). 가장 아픈 것이 그 적의 값
  const before = foes
    .map(({ e, melee }) => {
      const pairs = wards.map((w) => ({ w, v: chargeHurt(g, e, melee, w) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v)
      return { e, melee, pairs, v: pairs[0]?.v ?? 0, ward: pairs[0]?.w ?? null }
    })
    .filter((x) => x.v > 0.05)
  if (!before.length) return null
  const total0 = before.reduce((s, x) => s + x.v, 0)

  // 후보 자리: 위협받는 유닛 바로 옆 (교전 범위로 막는 자리)과 돌격해 올 길 위
  const pick: SummonPick = { cardId: TURRET, near: { units: [raven.uid], within }, apply: (h) => h }
  const tr = baseRadius(cardById(TURRET)!)
  const cands: Pt[] = []
  const add = (p: Pt) => {
    if (cands.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 0.35)) return
    if (pickProblem(g, raven.side, pick, { x: p.x, y: p.y })) return
    cands.push(p)
  }
  const top = [...before].sort((a, b) => b.v - a.v).slice(0, 4)
  for (const { e, ward } of top) {
    if (!ward) continue
    const lead = e.models[0]
    for (const wm of ward.models.slice(0, 4)) {
      const R0 = boundR(ward.base) + tr
      const toward = Math.atan2(lead.y - wm.y, lead.x - wm.x)
      // 적 쪽 반원을 촘촘히, 둘레에 한 겹 더
      for (const gap of [0.1, 0.8])
        for (let k = -4; k <= 4; k++) {
          const a = toward + (k * Math.PI) / 8
          add({
            x: wm.x + Math.cos(a) * (R0 + gap),
            y: wm.y + Math.sin(a) * (R0 + gap),
          })
        }
      // 길목: 적과 지킬 모형 사이
      for (const f of [0.35, 0.55, 0.75])
        add({
          x: lead.x + (wm.x - lead.x) * f,
          y: lead.y + (wm.y - lead.y) * f,
        })
    }
  }
  if (!cands.length) return null

  let best: { at: Pt; gain: number } | null = null
  for (const c of cands.slice(0, 60)) {
    // 이 자리와 상관 있는 돌격만 다시 잰다 (길 근처이거나 지킬 유닛 옆)
    const g1 = summonUnit(g, TURRET, raven.side, c, 0, raven.uid)
    if (g1 === g) continue
    let total1 = 0
    for (const b of before) {
      // 이 자리와 상관 있는 돌격(길 근처이거나 지킬 유닛 옆)만 다시 잰다. 포탑은 돌격을 막기만 하므로 다시 잰 값은 전보다 크지 않다:
      // 큰 순으로 보며 지금까지의 최댓값보다 전 값이 작으면 더 볼 필요가 없다 (AI 생각 시간, 2026-12-20)
      const near = (w: Unit) => w.models.some((wm) => segDist(c, b.e.models[0], wm) <= 3 || Math.hypot(c.x - wm.x, c.y - wm.y) <= 3)
      if (!b.ward || !near(b.ward)) {
        total1 += b.v
        continue
      }
      let worst = 0
      for (const { w, v } of b.pairs) {
        if (v <= worst) break
        worst = Math.max(worst, near(w) ? chargeHurt(g1, b.e, b.melee, w) : v)
      }
      total1 += worst
    }
    const gain = total0 - total1
    if (gain > 0.05 && (!best || gain > best.gain + 1e-9)) best = { at: c, gain }
  }
  return best
}
