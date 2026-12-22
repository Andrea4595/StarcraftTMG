/**
 * 화염 벽 (화염방사병 화염 증폭기)·역장 방벽 (태사다르) 놓을 자리 고르기.
 *
 * 생각: 상대 유닛마다 "이번 라운드에 가고 싶은 길"(근접형은 가까운 우리 유닛으로 돌격, 그 밖은 아직 갖지 못한 마커)을
 * 곧은 선으로 잡고, 토큰이 그 길을 얼마나 확실히 가로막는지 본다. 길을 옆으로 조금씩 옮겨 봐서 다 막히면 확실하다
 * (그래서 긴 변이 길에 직각일수록, 길목일수록 점수가 높다). 우리 유닛 길을 막으면 깎는다.
 * - 화염 벽: 지나가거나 1″ 안에 끝나면 명중 5(1). 값 = 그 유닛이 받을 기대 피해 + 길을 바꾸게 하는 값 (돌격이면 충격도 잃는다)
 * - 역장 방벽: 크기 2 이하는 못 지나간다. 두 토큰을 이어 약 8″ 벽. 값 = 막은 길의 값 × 돌아가야 하는 정도 (실제 길 찾기로 잰다)
 */
import { parseTarget } from '../roster/combatCalc'
import { damageValue, expectedMeleeIfEngaged, prefersRanged } from './ai'
import { CONTROL_RANGE, weaponsFor } from './game'
import { alive, entryEdges, immobile, isFlying, nearestOnSeg, speedOf } from './geometry'
import { markerLive } from './missions'
import { boundR } from './shape'
import { blocksMove, modelBlockers, pathLength, pointInPoly, polyDist, terrainOf } from './terrain'
import { LONG_TOKEN, longOutline, longDist, segTokenDist, tokenEdgeDist } from './tokenShape'
import { lightningWorth } from './protoss'
import type { Game, Side, Token, Unit } from './types'

type Pt = { x: number; y: number }

const pAtLeast = (t: number) => (t >= 7 ? 0 : t <= 1 ? 1 : (7 - t) / 6)

/** 상대가 가고 싶은 길 하나 */
interface Lane {
  unit: Unit
  from: Pt
  /** 멈출 곳 (닿기 전 베이스 끝) */
  to: Pt
  /** 이 길로 가서 얻는 값 (근접: 기대 피해 가치, 마커: 2~4) */
  value: number
  melee: boolean
}

/**
 * movers가 이번 라운드에 가려는 길 (foes = 그들의 적).
 * ahead: 남아 있는 토큰(화염 벽)용. 근접형은 다음 라운드까지 닿을 거리(속도 2번 + 돌격)를 보고,
 * 예비대의 근접형도 진입 경계에서 나와 돌격할 길로 본다 (화염 벽을 돌격해 올 적 앞에 미리 깐다)
 */
function lanes(g: Game, movers: Unit[], foes: Unit[], ahead = false): Lane[] {
  const out: Lane[] = []
  const markers = g.config.markers.filter((m) => markerLive(g, m.n))
  for (const e of movers) {
    if (!alive(e) || immobile(e) || !e.models.length) continue
    const spd = speedOf(e, g)
    const r = boundR(e.base)
    const melee = weaponsFor(e, 'Combat')[0]
    const meleeType = !!melee && !prefersRanged(e)
    if (!e.onField) {
      if (!ahead || !meleeType || isFlying(e)) continue
      // 예비대 근접형: 진입 경계에서 가장 가까운 우리 유닛으로 (전개 이동 + 돌격)
      let best: { t: Unit; p: Pt; from: Pt; d: number } | null = null
      for (const t of foes) {
        if (!t.onField || !alive(t) || isFlying(t)) continue
        for (const m of t.models)
          for (const sg of entryEdges(g, e.side)) {
            const q = nearestOnSeg(m, sg)
            const d = Math.hypot(m.x - q.x, m.y - q.y) - boundR(t.base)
            if (d <= spd + 8 && (!best || d < best.d)) best = { t, p: m, from: q, d }
          }
      }
      if (best && best.d > 0.5) {
        const k = Math.max(0, best.d) / (best.d + boundR(best.t.base))
        const to = { x: best.from.x + (best.p.x - best.from.x) * k, y: best.from.y + (best.p.y - best.from.y) * k }
        out.push({ unit: e, from: best.from, to, value: 0.6 * Math.max(0.5, damageValue(best.t, expectedMeleeIfEngaged(e, best.t, melee, g))), melee: true })
      }
      continue
    }
    const lead = e.models[0]
    if (meleeType) {
      // 근접형: 이동 + 돌격(평균 7″)으로 닿을 만한 가장 가까운 우리 유닛 (ahead면 다음 라운드까지)
      const reach = ahead ? 2 * spd + 8 : spd + 8
      let best: { t: Unit; p: Pt; d: number } | null = null
      for (const t of foes) {
        if (!t.onField || !alive(t) || (isFlying(t) && !isFlying(e))) continue
        for (const m of t.models) {
          const d = Math.hypot(m.x - lead.x, m.y - lead.y) - r - boundR(t.base)
          if (d <= reach && (!best || d < best.d)) best = { t, p: m, d }
        }
      }
      if (best && best.d > 0.5) {
        const k = Math.max(0, best.d) / (best.d + r + boundR(best.t.base))
        const to = { x: lead.x + (best.p.x - lead.x) * k, y: lead.y + (best.p.y - lead.y) * k }
        out.push({ unit: e, from: lead, to, value: Math.max(0.5, damageValue(best.t, expectedMeleeIfEngaged(e, best.t, melee, g))), melee: true })
        continue
      }
    }
    // 그 밖: 아직 갖지 못한 가장 가까운 마커
    const mk = markers
      .filter((m) => g.markerControl[m.n] !== e.side)
      .map((m) => ({ m, d: Math.hypot(m.x - lead.x, m.y - lead.y) }))
      .sort((a, b) => a.d - b.d)[0]
    if (!mk || mk.d > spd + CONTROL_RANGE + 6 || mk.d < CONTROL_RANGE + r) continue
    const k = (mk.d - CONTROL_RANGE - r * 0.5) / mk.d
    out.push({ unit: e, from: lead, to: { x: lead.x + (mk.m.x - lead.x) * k, y: lead.y + (mk.m.y - lead.y) * k }, value: g.markerControl[mk.m.n] ? 4 : 2, melee: false })
  }
  return out
}

/** 길을 옆으로 offs만큼 옮겨 가며 토큰들에 막히는 비율 (토큰과 베이스가 gap 안이면 막힘) */
function blockedFrac(l: Lane, toks: Token[], offs: number[], gap: number): number {
  const dx = l.to.x - l.from.x
  const dy = l.to.y - l.from.y
  const d = Math.hypot(dx, dy) || 1
  const nx = -dy / d
  const ny = dx / d
  const r = boundR(l.unit.base)
  let n = 0
  for (const o of offs) {
    const a = { x: l.from.x + nx * o, y: l.from.y + ny * o }
    const b = { x: l.to.x + nx * o, y: l.to.y + ny * o }
    if (toks.some((t) => segTokenDist(t, a, b) < r + gap)) n++
  }
  return n / offs.length
}

/** 화염 벽 명중 5(1)로 그 유닛이 받을 피해의 가치 */
function fireWallHurt(u: Unit): number {
  const fail = 1 - pAtLeast(parseTarget(u.card.stat.arm) ?? 7)
  return damageValue(u, 5 * fail)
}

/** 긴 토큰을 놓을 수 없는 까닭: 판 밖, 모형과 겹침, 다른 토큰과 겹침, 지나갈 수 없는 지형 위. 놓을 수 있으면 null */
export function longProblem(g: Game, tk: Token, others: Token[] = []): 'board' | 'model' | 'token' | 'terrain' | null {
  const { w, h } = g.config.board
  const cs = longOutline(tk)
  if (cs.some((c) => c.x < 0 || c.y < 0 || c.x > w || c.y > h)) return 'board'
  for (const o of g.units) if (o.onField && o.models.some((m) => longDist(tk, m) < boundR(o.base))) return 'model'
  for (const o of [...(g.tokens ?? []), ...others]) if (tokenEdgeDist(o, tk) < LONG_TOKEN.w / 2 + 0.1 || cs.some((c) => tokenEdgeDist(o, c) < 0.02)) return 'token'
  // 건물·벽처럼 지나갈 수 없는 지형 위에는 놓지 않는다 (아무도 지나가지 않아 쓸모없다)
  const pts = [tk, ...cs]
  for (const t of terrainOf(g)) if (blocksMove(t) && pts.some((p) => pointInPoly(p, t.poly))) return 'terrain'
  return null
}

/** 토큰을 놓을 수 있는 자리인지: 판 안, 모형·다른 토큰과 겹치지 않음, 지나갈 수 없는 지형 위가 아님 */
const freeLong = (g: Game, tk: Token, others: Token[] = []): boolean => !longProblem(g, tk, others)

/** 사람이 고른 자리·방향의 긴 토큰 (화염 벽·역장 방벽) */
export function longToken(kind: 'fireWall' | 'forceWall', side: Side, owner: string, p: { x: number; y: number; rot?: number }): Token {
  return kind === 'forceWall' ? { kind: 'forceField', wall: true, side, x: p.x, y: p.y, rot: p.rot ?? 0, owner } : { kind: 'fireWall', side, x: p.x, y: p.y, rot: p.rot ?? 0, owner }
}

/**
 * 긴 토큰을 사람이 놓을 때 자리 조건: within″ 안 (wholly면 통째로, 아니면 토큰 어디든), 판 안, 모형·토큰·막는 지형과 겹치지 않음.
 * 맞으면 null, 아니면 까닭
 */
export function longPickProblem(g: Game, tk: Token, near: { units: string[]; within: number; wholly?: boolean } | undefined): { ko: string; en: string } | null {
  if (near) {
    const ok = near.units.some((uid) => {
      const u = g.units.find((x) => x.uid === uid)
      if (!u?.onField) return false
      const r = boundR(u.base)
      return near.wholly
        ? longOutline(tk).every((c) => u.models.some((m) => Math.hypot(c.x - m.x, c.y - m.y) - r <= near.within + 1e-6))
        : u.models.some((m) => longDist(tk, m) - r <= near.within + 1e-6)
    })
    if (!ok) return near.wholly ? { ko: `토큰 전체가 ${near.within}″ 안에 들어와야 해요.`, en: `The whole token must be within ${near.within}″.` } : { ko: `${near.within}″ 안에 놓아야 해요.`, en: `Must be set within ${near.within}″.` }
  }
  switch (longProblem(g, tk)) {
    case 'board':
      return { ko: '토큰 전체가 판 안에 들어와야 해요.', en: 'The whole token must be on the table.' }
    case 'model':
      return { ko: '모형 베이스와 겹치게 놓을 수 없어요 (빈 공간에).', en: "Can't overlap a model's base (unoccupied space)." }
    case 'token':
      return { ko: '다른 토큰과 겹치게 놓을 수 없어요.', en: "Can't overlap another token." }
    case 'terrain':
      return { ko: '지나갈 수 없는 지형 위에는 놓을 수 없어요.', en: "Can't be set on impassable terrain." }
  }
  return null
}

const ROTS = Array.from({ length: 12 }, (_, k) => (k * Math.PI) / 12)

/** 유닛 모형에서 가장 가까운 토큰 거리 (베이스 가장자리부터) */
const unitTokenDist = (u: Unit, tk: Token) => Math.min(...u.models.map((m) => longDist(tk, m) - boundR(u.base)))

const fireCache = new WeakMap<Game, Map<string, { tk: Token; score: number } | null>>()

/** 화염 벽: 4″ 안에서 가장 값진 자리와 방향. 값이 없으면 null */
export function fireWallSpot(g: Game, u: Unit, within: number): { tk: Token; score: number } | null {
  const memo = fireCache.get(g) ?? new Map()
  fireCache.set(g, memo)
  if (memo.has(u.uid)) return memo.get(u.uid)!
  const mine = g.units.filter((x) => x.side === u.side && x.onField && alive(x))
  const foes = g.units.filter((x) => x.side !== u.side && x.onField && alive(x))
  // 예비대에서 나올 근접형도 본다 (화염 벽은 밟힐 때까지 남는다)
  const theirs = lanes(g, g.units.filter((x) => x.side !== u.side && alive(x)), mine, true)
  const ours = lanes(g, mine, foes)
  const offs = [-1, 0, 1]
  const lead = u.models[0]
  const R = within + LONG_TOKEN.l / 2 + boundR(u.base)
  let best: { tk: Token; score: number } | null = null
  for (let dx = -R; dx <= R + 1e-6; dx += 1)
    for (let dy = -R; dy <= R + 1e-6; dy += 1)
      for (const rot of ROTS) {
        const tk: Token = { kind: 'fireWall', side: u.side, x: lead.x + dx, y: lead.y + dy, rot, owner: u.uid }
        if (unitTokenDist(u, tk) > within + 1e-6 || !freeLong(g, tk)) continue
        let s = 0
        for (const l of theirs) {
          const f = blockedFrac(l, [tk], offs, 0) || (longDist(tk, l.to) <= 1 + boundR(l.unit.base) ? 1 : 0)
          if (f) s += f * (fireWallHurt(l.unit) + (l.melee ? 0.5 : 0.3) * l.value)
        }
        for (const l of ours) {
          const f = blockedFrac(l, [tk], offs, 0)
          if (f) s -= f * (fireWallHurt(l.unit) + 0.3 * l.value)
        }
        // 우리 모형 바로 옆이면 조금만 움직여도 밟는다. 다만 우리 AI는 화염 벽을 돌아가고, 지킬 아군 바로 앞이 막는 자리이니 조금만 깎는다
        for (const o of mine) if (unitTokenDist(o, tk) < 1.2) s -= (o.uid === u.uid ? 0.1 : 0.2) * fireWallHurt(o)
        // 상대가 밟을 만한 길이 있어야 쓴다
        if (s >= 1 && (!best || s > best.score)) best = { tk, score: s }
      }
  memo.set(u.uid, best)
  return best
}

/** 역장 방벽 두 개: 가운데 c, 긴 축 rot로 끝을 이어 붙인다 */
function wallPair(side: Side, owner: string, c: Pt, rot: number): Token[] {
  const k = LONG_TOKEN.l / 2 + 0.05
  return [-1, 1].map((s) => ({ kind: 'forceField' as const, wall: true, side, owner, rot, x: c.x + Math.cos(rot) * k * s, y: c.y + Math.sin(rot) * k * s }))
}

/** 벽 끝이 지형·판 가장자리·다른 역장에 붙어 옆으로 돌아갈 틈이 없으면 (길목을 막으면) 더 값지다 */
function sealBonus(g: Game, toks: Token[], rot: number): number {
  const ux = Math.cos(rot)
  const uy = Math.sin(rot)
  const c = { x: (toks[0].x + toks[toks.length - 1].x) / 2, y: (toks[0].y + toks[toks.length - 1].y) / 2 }
  const half = (LONG_TOKEN.l * toks.length) / 2
  const { w, h } = g.config.board
  let sealed = 0
  for (const s of [-1, 1]) {
    const p = { x: c.x + ux * half * s, y: c.y + uy * half * s }
    let d = Math.min(p.x, p.y, w - p.x, h - p.y)
    for (const t of terrainOf(g)) if (blocksMove(t)) d = Math.min(d, polyDist(p, t.poly))
    for (const o of g.tokens ?? []) if (o.kind === 'forceField' && !toks.includes(o)) d = Math.min(d, tokenEdgeDist(o, p))
    if (d < 1.2) sealed++
  }
  return sealed === 2 ? 1.6 : sealed === 1 ? 1.25 : 1
}

/** 역장 방벽이 막는 값: 크기 2 이하 지상 유닛의 길 (상대는 +, 우리는 -) */
function wallScore(g: Game, toks: Token[], theirs: Lane[], ours: Lane[], rot: number, psi: boolean): number {
  const offs = [-2, -1, 0, 1, 2]
  const seal = sealBonus(g, toks, rot)
  let s = 0
  for (const l of theirs) s += blockedFrac(l, toks, offs, 0) * l.value * seal
  for (const l of ours) s -= blockedFrac(l, toks, offs, 0) * l.value * 0.8
  // 사이오닉 번개 (사용자 2026-12-18: 방벽을 적에게 붙여 깔고 번개): 벽 2″ 안 유닛마다 피해 1의 값어치 (우리 유닛은 깎는다)
  if (psi)
    for (const e of g.units)
      if (e.onField && alive(e) && e.models.some((m) => toks.some((t) => longDist(t, m) - boundR(e.base) <= 2))) s += (e.side !== toks[0].side ? 1.5 : -1.5) * lightningWorth(e)
  return s
}

const blockable = (u: Unit) => !isFlying(u) && (u.card.stat.siz ?? 1) <= 2

/** 실제 길 찾기로 막힌 정도를 다시 잰다: 돌아가는 거리 3″ 이상이거나 못 가면 다 막힘 */
function refine(g: Game, toks: Token[], theirs: Lane[], ours: Lane[], base: Map<Lane, number>): number {
  const g1: Game = { ...g, tokens: [...(g.tokens ?? []), ...toks] }
  let s = 0
  for (const [list, sign] of [
    [theirs, 1],
    [ours, -0.8],
  ] as const)
    for (const l of list) {
      const b = base.get(l) ?? Infinity
      if (!Number.isFinite(b)) continue
      const w = pathLength(g1, l.unit, l.from, l.to, b + 6, modelBlockers(g1, l.unit, l.from))
      s += sign * l.value * Math.min(1, Math.max(0, (w - b) / 3))
    }
  return s
}

/** 역장 방벽 (태사다르): 8″ 안에 완전히 들어오는 두 토큰. 값이 없으면 null */
const wallCache = new WeakMap<Game, Map<string, { toks: Token[]; score: number } | null>>()

export function forceWallSpot(g: Game, u: Unit, range: number): { toks: Token[]; score: number } | null {
  const memo = wallCache.get(g) ?? new Map()
  wallCache.set(g, memo)
  if (!memo.has(u.uid)) memo.set(u.uid, forceWallSpotRaw(g, u, range))
  return memo.get(u.uid)!
}

function forceWallSpotRaw(g: Game, u: Unit, range: number): { toks: Token[]; score: number } | null {
  const mine = g.units.filter((x) => x.side === u.side && x.onField && alive(x))
  const foes = g.units.filter((x) => x.side !== u.side && x.onField && alive(x))
  return bestWall(g, u, lanes(g, foes.filter(blockable), mine), lanes(g, mine.filter(blockable), foes), (c, rot) => {
    const toks = wallPair(u.side, u.uid, c, rot)
    // 완전히 8″ 안
    return toks.every((t) => longOutline(t).every((p) => u.models.some((m) => Math.hypot(p.x - m.x, p.y - m.y) - boundR(u.base) <= range + 1e-6))) ? toks : null
  }, u.models[0], range)
}

/** 염동력 밀치기: 지금 벽을 6″ 안 새 자리로. 지금보다 나을 때만 */
export function pushWallSpot(g: Game, u: Unit, range: number): { toks: Token[]; score: number } | null {
  const memo = pushCache.get(g) ?? new Map()
  pushCache.set(g, memo)
  if (!memo.has(u.uid)) memo.set(u.uid, pushWallSpotRaw(g, u, range))
  return memo.get(u.uid)!
}
const pushCache = new WeakMap<Game, Map<string, { toks: Token[]; score: number } | null>>()

/**
 * 염동력 밀치기를 사람이 고를 때: 방벽 가운데를 c로 옮긴 토큰들 (돌림은 그대로). 각 토큰이 원래 자리에서
 * range″ 안에 통째로 들어오고, 모형·지형·다른 토큰과 겹치지 않아야 한다. 안 되면 null
 */
export function pushWallTo(g: Game, uid: string, c: Pt, range: number): Token[] | null {
  const walls = (g.tokens ?? []).filter((t) => t.kind === 'forceField' && t.wall && t.owner === uid)
  if (!walls.length) return null
  const c0 = { x: walls.reduce((n, t) => n + t.x, 0) / walls.length, y: walls.reduce((n, t) => n + t.y, 0) / walls.length }
  const toks = walls.map((t) => ({ ...t, x: t.x + c.x - c0.x, y: t.y + c.y - c0.y }))
  if (!toks.every((t, i) => longOutline(t).every((p) => longDist(walls[i], p) <= range + 1e-6))) return null
  const g0: Game = { ...g, tokens: (g.tokens ?? []).filter((t) => !walls.includes(t)) }
  return toks.every((t, i) => freeLong(g0, t, toks.slice(0, i))) ? toks : null
}

function pushWallSpotRaw(g: Game, u: Unit, range: number): { toks: Token[]; score: number } | null {
  const walls = (g.tokens ?? []).filter((t) => t.kind === 'forceField' && t.wall && t.owner === u.uid)
  if (!walls.length) return null
  const g0: Game = { ...g, tokens: (g.tokens ?? []).filter((t) => !walls.includes(t)) }
  const mine = g.units.filter((x) => x.side === u.side && x.onField && alive(x))
  // 공세 단계: 아직 활성화하지 않은 상대만 움직인다
  const foes = g.units.filter((x) => x.side !== u.side && x.onField && alive(x))
  const theirs = lanes(g0, foes.filter((f) => blockable(f) && !f.activated), mine)
  const ours = lanes(g0, mine.filter((f) => blockable(f) && !f.activated), foes)
  const psi = u.card.abilities.some((a) => a.id === 'Psi Lightning')
  const now = wallScore(g0, walls, theirs, ours, walls[0].rot ?? 0, psi)
  const c0 = { x: walls.reduce((n, t) => n + t.x, 0) / walls.length, y: walls.reduce((n, t) => n + t.y, 0) / walls.length }
  const best = bestWall(g0, u, theirs, ours, (c, rot) => {
    const toks = walls.length === 2 ? wallPair(u.side, u.uid, c, rot) : [{ ...walls[0], x: c.x, y: c.y, rot }]
    // 각 토큰이 원래 자리에서 6″ 안에 완전히 (원래 토큰 가장자리부터 잰다)
    return toks.every((t, i) => longOutline(t).every((p) => longDist(walls[Math.min(i, walls.length - 1)], p) <= range + 1e-6)) ? toks : null
  }, c0, range + LONG_TOKEN.l, psi)
  return best && best.score > now + 0.5 ? { toks: best.toks, score: best.score - now } : null
}

function bestWall(g: Game, u: Unit, theirs: Lane[], ours: Lane[], make: (c: Pt, rot: number) => Token[] | null, center: Pt, R: number, psi = u.card.abilities.some((a) => a.id === 'Psi Lightning')): { toks: Token[]; score: number } | null {
  if (!theirs.length && !psi) return null
  const cands: { toks: Token[]; score: number }[] = []
  for (let dx = -R; dx <= R + 1e-6; dx += 1)
    for (let dy = -R; dy <= R + 1e-6; dy += 1)
      for (const rot of ROTS) {
        const toks = make({ x: center.x + dx, y: center.y + dy }, rot)
        if (!toks || !toks.every((t, i) => freeLong(g, t, toks.slice(0, i)))) continue
        const s = wallScore(g, toks, theirs, ours, rot, psi)
        if (s > 0) cands.push({ toks, score: s })
      }
  if (!cands.length) return null
  cands.sort((a, b) => b.score - a.score)
  // 위의 몇 개만 실제 길 찾기로 다시 잰다 (곧은 선으로는 막혀도 옆으로 쉽게 돌아갈 수 있다)
  const base = new Map<Lane, number>()
  for (const l of [...theirs, ...ours]) base.set(l, pathLength(g, l.unit, l.from, l.to, speedOf(l.unit, g) + 14, modelBlockers(g, l.unit, l.from)))
  let best: { toks: Token[]; score: number } | null = null
  for (const c of cands.slice(0, 6)) {
    let s = refine(g, c.toks, theirs, ours, base)
    if (psi) s += wallScore(g, c.toks, [], [], c.toks[0].rot ?? 0, true)
    // 막는 길이나 번개 값이 어느 정도는 있어야 쓴다
    if (s >= 0.5 && (!best || s > best.score)) best = { toks: c.toks, score: s }
  }
  return best
}
