/**
 * 임무 카드별 규칙 (9.2, 임무 카드). 마커 활성화(보급품 투하), 4분면(분할 정복), 수확(자원 채취),
 * 파괴 공작(하늘에서 내리는 불), 유물 운반(유물 사냥).
 */
import { engineRng } from './rng'
import { isStructure } from './abilities'
import type { Rule } from '../types'
import { CONTROL_RANGE, addLog, currentSupply, getUnit, other, resolveMarkers } from './game'
import { alive, isEngaged, engagedWith, wholeInZone } from './geometry'
import { markerColor, colorOf } from './scoring'
import { blocksMove, pointInPoly, terrainOf } from './terrain'
import type { Game, Rng, Side, Unit } from './types'

export interface MissionState {
  /** 보급품 투하: 마커가 활성화된 라운드 */
  activated?: Record<number, number>
  /** 하늘에서 내리는 불: 파괴 공작 수준 (1–3) */
  sabotage?: Record<number, number>
  /** 유물 사냥: 마커를 나르는 유닛과 집어 들 때의 인구수 */
  carried?: Record<number, { uid: string; supply: number }>
  /** 유물 사냥: 떨어뜨린 마커를 상대(by)가 아직 옮길 수 있다. near = 그 유닛(마지막 모형) 자리, r = 베이스 반지름 */
  dropped?: { n: number; by: Side; near: { x: number; y: number }; r: number }[]
  /** 라운드 중에 얻은 승점 (수확) */
  bonus?: { side: Side; ko: string; en: string; vp: number }[]
}

const idOf = (g: Game) => g.config.mission.id ?? ''
const isStandard = (g: Game) => g.config.mission.side.supply >= 5

/** 점령 판정에 쓰는 마커인지 (비활성·운반 중인 마커는 빼고) */
export function markerLive(g: Game, n: number): boolean {
  const ms = g.mission
  if (idOf(g) === 'supply-drop') return !!ms?.activated && ms.activated[n] !== undefined
  if (ms?.carried?.[n]) return false
  return true
}

/** 유물 사냥에서 이 유닛이 마커를 들고 있는지 */
export const carriesRelic = (g: Game, uid: string) => idOf(g) === 'relic-hunt' && Object.values(g.mission?.carried ?? {}).some((c) => c.uid === uid)

/** 게임 시작 시 */
export function initMission(g: Game): Game {
  const id = idOf(g)
  if (id === 'supply-drop') return { ...g, mission: { activated: {} } }
  if (id === 'fire-from-the-sky') return { ...g, mission: { sabotage: Object.fromEntries(g.config.markers.map((m) => [m.n, 1])) } }
  if (id === 'relic-hunt') return { ...g, mission: { carried: {} } }
  return g
}

/** 라운드 시작 시 (보급품 투하: 비활성 마커 하나를 무작위로 활성화) */
export function missionRoundStart(g: Game, rng: Rng = engineRng): Game {
  if (idOf(g) !== 'supply-drop') return g
  const ms = g.mission ?? { activated: {} }
  const act = { ...(ms.activated ?? {}) }
  const standard = isStandard(g)
  const pool = standard ? [1, 2, 3, 4] : [1, 2, 5]
  let pick: number | null = null
  if (standard && g.round === 5) pick = 5
  else if ((standard && g.round <= 4) || (!standard && g.round >= 2 && g.round <= 4)) {
    const left = pool.filter((n) => act[n] === undefined && g.config.markers.some((m) => m.n === n))
    if (left.length) pick = left[Math.floor(rng() * left.length)]
  }
  if (pick === null || !g.config.markers.some((m) => m.n === pick)) return g
  act[pick] = g.round
  return addLog({ ...g, mission: { ...ms, activated: act } }, null, `보급품 투하: 마커 ${pick} 활성화`, `Supply Drop: Marker ${pick} Activated`)
}

/* ───────── 임무 행동 (공세 단계, 일반 행동 대신) ───────── */

export interface MissionAction {
  id: string
  label: Rule
  /** 자동 상대 가중치 */
  weight: number
  apply: (g: Game) => Game
  /** 임무 행동이 아닌 일반 행동 대신 하는 것 (잔해 부수기) 이름. 없으면 '임무 행동' */
  title?: Rule
  /** 대상 지형 id (잔해 부수기): 화면이 강조한다 */
  terrain?: string
}

const near = (u: Unit, m: { x: number; y: number }) => u.models.some((p) => Math.hypot(p.x - m.x, p.y - m.y) - u.r <= CONTROL_RANGE + 1e-6)
const kindFor = (n: number, side: Side) => {
  const c = markerColor(n)
  return c === 'neutral' ? 'neutral' : c === colorOf(side) ? 'own' : 'opp'
}

export function missionActions(g: Game, u: Unit): MissionAction[] {
  if (g.phase !== 'assault' || !u.onField || !alive(u) || isEngaged(g, u)) return []
  const id = idOf(g)
  const out: MissionAction[] = []
  for (const m of g.config.markers) {
    if (g.markerControl[m.n] !== u.side || !near(u, m)) continue
    const k = kindFor(m.n, u.side)
    if (id === 'gather-resources' && k !== 'own')
      out.push({
        id: `harvest:${m.n}`,
        label: { ko: `수확 (마커 ${m.n}): 승점 1`, en: `Harvest (Marker ${m.n}): 1 VP` },
        weight: 1.6,
        apply: (g0) => addLog({ ...g0, mission: { ...g0.mission, bonus: [...(g0.mission?.bonus ?? []), { side: u.side, ko: `수확 (마커 ${m.n})`, en: `Harvest (Marker ${m.n})`, vp: 1 }] } }, u.side, `${u.card.name.ko} 수확: 승점 1`, `${u.card.name.en} harvests: 1 VP`),
      })
    if (id === 'fire-from-the-sky') {
      const lv = g.mission?.sabotage?.[m.n] ?? 1
      const set = (d: number) => (g0: Game) => {
        const sab = { ...(g0.mission?.sabotage ?? {}), [m.n]: Math.max(1, Math.min(3, lv + d)) }
        return addLog({ ...g0, mission: { ...g0.mission, sabotage: sab } }, u.side, `${u.card.name.ko} 파괴 공작: 마커 ${m.n} 수준 ${sab[m.n]}`, `${u.card.name.en} Sabotage: Marker ${m.n} level ${sab[m.n]}`)
      }
      // 내가 점수를 얻는 마커(중립·상대 색)는 올리고, 내 색 마커는 상대가 빼앗으면 상대 점수라 내린다
      if (lv < 3) out.push({ id: `sab+:${m.n}`, label: { ko: `파괴 공작: 마커 ${m.n} 수준 ${lv} → ${lv + 1}`, en: `Sabotage: Marker ${m.n} level ${lv} → ${lv + 1}` }, weight: k === 'own' ? 0 : 1.3, apply: set(1) })
      if (lv > 1) out.push({ id: `sab-:${m.n}`, label: { ko: `파괴 공작: 마커 ${m.n} 수준 ${lv} → ${lv - 1}`, en: `Sabotage: Marker ${m.n} level ${lv} → ${lv - 1}` }, weight: k === 'own' ? 0.9 : 0, apply: set(-1) })
    }
  }
  return out
}

/* ───────── 득점 ───────── */

export interface MissionLine {
  side: Side
  ko: string
  en: string
  vp: number
}

/** 마커만 세는 기본 임무 밖의 득점 줄. 처리하지 않는 임무면 null */
export function missionScore(g: Game, side: Side): MissionLine[] | null {
  const id = idOf(g)
  const round = g.round
  const lines: MissionLine[] = []
  const held = g.config.markers.filter((m) => g.markerControl[m.n] === side && markerLive(g, m.n))
  for (const b of g.mission?.bonus ?? []) if (b.side === side) lines.push({ side, ko: b.ko, en: b.en, vp: b.vp })
  if (id === 'gather-resources') {
    if (round >= 2) for (const m of held) if (kindFor(m.n, side) === 'opp') lines.push({ side, ko: `마커 ${m.n}(상대 색)`, en: `Marker ${m.n} (opponent colour)`, vp: 2 })
    return lines
  }
  if (id === 'supply-drop') {
    const from = isStandard(g) ? 1 : 2
    if (round >= from)
      for (const m of held) {
        const r = g.mission?.activated?.[m.n]
        if (r !== undefined) lines.push({ side, ko: `마커 ${m.n} (${r}라운드에 활성화) · 점령 후 제거`, en: `Marker ${m.n} (activated in round ${r}), then removed`, vp: r })
      }
    return lines
  }
  if (id === 'fire-from-the-sky') {
    if (round >= 2)
      for (const m of held) if (kindFor(m.n, side) !== 'own') lines.push({ side, ko: `마커 ${m.n} 파괴 공작 수준 ${g.mission?.sabotage?.[m.n] ?? 1}`, en: `Marker ${m.n} Sabotage Level ${g.mission?.sabotage?.[m.n] ?? 1}`, vp: g.mission?.sabotage?.[m.n] ?? 1 })
    return lines
  }
  if (id === 'divide-and-conquer') {
    for (const q of quarterTally(g)) {
      const mine = q.total[side]
      const theirs = q.total[other(side)]
      if (mine > theirs) lines.push({ side, ko: `${q.name.ko} 4분면 ${mine} > ${theirs}`, en: `Quarter ${q.name.en}: supply ${mine} > ${theirs}`, vp: 1 })
    }
    if (held.some((m) => m.n === 5)) lines.push({ side, ko: '마커 5 점령', en: 'Controls Marker 5', vp: 2 })
    return lines
  }
  if (id === 'relic-hunt') {
    if (round < g.config.mission.side.length) return lines
    const big = isStandard(g)
    for (const [n, c] of Object.entries(g.mission?.carried ?? {})) {
      const u = g.units.find((x) => x.uid === c.uid)
      if (u && u.side === side && u.onField && u.models.every((m) => wholeInZone(g, side, m, u.base)))
        lines.push({ side, ko: `마커 ${n}을 들고 자기 영향권 안`, en: `Carries Marker ${n} inside own Zone of Influence`, vp: big ? 4 : 3 })
    }
    for (const m of g.config.markers) {
      if (kindFor(m.n, side) !== 'own') continue
      const c = g.mission?.carried?.[m.n]
      const byEnemy = c && g.units.find((x) => x.uid === c.uid)?.side !== side
      if (!byEnemy) lines.push({ side, ko: `자기 색 마커 ${m.n}을 상대가 들고 있지 않음`, en: `Own-colour Marker ${m.n} not carried by the enemy`, vp: big ? 2 : 1 })
    }
    return lines
  }
  return null
}

/* ───────── 분할 정복: 4분면 ───────── */

export interface QuarterUnit {
  unit: Unit
  /** 현재 인구수 */
  supply: number
  /** 마커를 점령하고 있어 +1 */
  marker: number | null
}
export interface Quarter {
  i: number
  name: Rule
  rect: { x0: number; y0: number; x1: number; y1: number }
  total: Record<Side, number>
  units: QuarterUnit[]
  /** 더 높은 쪽 (같으면 null) */
  lead: Side | null
}

export const isDivide = (g: Game) => idOf(g) === 'divide-and-conquer'
const QUARTER_NAMES: Rule[] = [
  { ko: '왼쪽 위', en: 'top left' },
  { ko: '오른쪽 위', en: 'top right' },
  { ko: '왼쪽 아래', en: 'bottom left' },
  { ko: '오른쪽 아래', en: 'bottom right' },
]

/** 분할 정복의 4분면 (전장을 가운데 선 둘로 나눈다) */
export function quarterRects(board: { w: number; h: number }) {
  const { w, h } = board
  return [
    { x0: 0, y0: 0, x1: w / 2, y1: h / 2 },
    { x0: w / 2, y0: 0, x1: w, y1: h / 2 },
    { x0: 0, y0: h / 2, x1: w / 2, y1: h },
    { x0: w / 2, y0: h / 2, x1: w, y1: h },
  ]
}

/** 유닛의 모든 모형(베이스 포함)이 완전히 들어가 있는 4분면 번호. 선에 걸치면 -1 */
export function quarterOf(board: { w: number; h: number }, models: { x: number; y: number }[], r: number): number {
  if (!models.length) return -1
  return quarterRects(board).findIndex((q) => models.every((m) => m.x - r >= q.x0 - 1e-6 && m.x + r <= q.x1 + 1e-6 && m.y - r >= q.y0 - 1e-6 && m.y + r <= q.y1 + 1e-6))
}

/**
 * 마커를 점령하고 있는 유닛 (분할 정복 +1): 그 마커를 경합할 수 있는 자리(8.9.1)에 있고, 그 마커를 자기 쪽이 점령하고 있다.
 * control을 주면 그 점령 상태로 본다 (득점 1단계에서 판정 뒤를 미리 볼 때).
 */
export function markerHolders(g: Game, control: Record<number, Side | null> = g.markerControl): Map<string, number> {
  const out = new Map<string, number>()
  for (const r of resolveMarkers(g))
    for (const c of r.contest) if (control[r.n] === c.unit.side && !out.has(c.unit.uid)) out.set(c.unit.uid, r.n)
  return out
}

/**
 * 분할 정복 (임무 카드): 4분면마다 완전히 들어가 있는 유닛의 현재 인구수 합. 마커를 점령한 유닛은 +1.
 * 공중 유닛도 인구수는 센다 (구역 판정은 점령과 달리 '완전히 들어간 유닛'만 본다).
 */
export function quarterTally(g: Game, control: Record<number, Side | null> = g.markerControl): Quarter[] {
  const holders = markerHolders(g, control)
  const qs: Quarter[] = quarterRects(g.config.board).map((rect, i) => ({ i, name: QUARTER_NAMES[i], rect, total: { A: 0, B: 0 }, units: [], lead: null }))
  for (const u of g.units) {
    if (!u.onField || !alive(u)) continue
    const qi = quarterOf(g.config.board, u.models, u.r)
    if (qi < 0) continue
    const marker = holders.get(u.uid) ?? null
    const supply = currentSupply(u)
    qs[qi].units.push({ unit: u, supply, marker })
    qs[qi].total[u.side] += supply + (marker !== null ? 1 : 0)
  }
  for (const q of qs) q.lead = q.total.A > q.total.B ? 'A' : q.total.B > q.total.A ? 'B' : null
  return qs
}

/** 주격 조사: 받침이 있으면 '이', 없으면 '가' */
const subj = (w: string) => {
  const c = w.trim().replace(/[)\]]+$/, '').slice(-1).charCodeAt(0) - 0xac00
  return c >= 0 && c < 11172 && c % 28 ? '이' : '가'
}

/** 유물 사냥에서 집을 유닛 고르기: 마커 번호 → 유닛 uid, null이면 들지 않음. 없는 마커는 자동 */
export type RelicPicks = Record<number, string | null>

/**
 * 유물 사냥: 지금 집어 들 수 있는 마커와 그 3″ 안 유닛 (2라운드부터, 점령한 중립·상대 색 마커, 아직 아무도 안 든 것).
 * 유닛은 인구수 큰 순서 (자동으로 고를 때 맨 앞). 이미 다른 마커를 든 유닛과 구조물(사용자 결정 2026-12-22)은 뺀다
 */
export function relicPickups(g: Game): { n: number; side: Side; units: Unit[] }[] {
  if (idOf(g) !== 'relic-hunt' || g.round < 2) return []
  const carried = g.mission?.carried ?? {}
  const busy = new Set(Object.values(carried).map((c) => c.uid))
  const out: { n: number; side: Side; units: Unit[] }[] = []
  for (const m of g.config.markers) {
    const ctrl = g.markerControl[m.n]
    if (!ctrl || carried[m.n] || kindFor(m.n, ctrl) === 'own') continue
    const units = g.units
      .filter((v) => v.side === ctrl && v.onField && alive(v) && !busy.has(v.uid) && !isStructure(v) && near(v, m))
      .sort((a, b) => currentSupply(b) - currentSupply(a))
    if (units.length) out.push({ n: m.n, side: ctrl, units })
  }
  return out
}

/** 승점을 얻은 뒤: 보급품 투하 마커 제거, 유물 집어 들기, 라운드 승점 비우기 */
export function afterMissionScore(g: Game, picks?: RelicPicks): Game {
  const id = idOf(g)
  let x: Game = { ...g, mission: g.mission ? { ...g.mission, bonus: undefined } : g.mission }
  if (id === 'supply-drop' && g.round >= (isStandard(g) ? 1 : 2)) {
    const gone = g.config.markers.filter((m) => g.markerControl[m.n] && markerLive(g, m.n)).map((m) => m.n)
    if (gone.length) {
      x = { ...x, config: { ...x.config, markers: x.config.markers.filter((m) => !gone.includes(m.n)) } }
      x = addLog(x, null, `보급품 투하: 점령한 마커 ${gone.join(', ')} 제거`, `Supply Drop: Controlled Marker(s) ${gone.join(', ')} removed`)
    }
  }
  if (id === 'relic-hunt' && g.round >= 2) {
    const carried = { ...(x.mission?.carried ?? {}) }
    for (const pk of relicPickups(x)) {
      const busy = new Set(Object.values(carried).map((c) => c.uid))
      const want = picks?.[pk.n]
      if (want === null) continue
      const u = want ? pk.units.find((v) => v.uid === want && !busy.has(v.uid)) : pk.units.find((v) => !busy.has(v.uid))
      if (!u) continue
      carried[pk.n] = { uid: u.uid, supply: currentSupply(u) }
      x = addLog(x, pk.side, `${u.card.name.ko}${subj(u.card.name.ko)} 마커 ${pk.n}을 집어 듦`, `${u.card.name.en} picks up Marker ${pk.n}`)
    }
    x = { ...x, mission: { ...x.mission, carried, dropped: undefined } }
  }
  return x
}

/** 떨어뜨린 마커 자리: 모형 2″ 안에서, 판 안이고 막힌 지형(크기 2+) 밖인 곳. 상대가 놓으니 상대 쪽(진입 경계)으로 */
function dropSpot(g: Game, lead: { x: number; y: number }, side: Side): { x: number; y: number } {
  const { w, h } = g.config.board
  const toward = side === 'A' ? -1 : 1 // 상대(B)는 위(y 작음)에서 들어온다
  const tries: { x: number; y: number }[] = []
  for (const r of [1.5, 1, 2])
    for (let k = 0; k < 12; k++) {
      const t = Math.PI / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6)
      tries.push({ x: lead.x + r * Math.cos(t), y: lead.y + r * Math.sin(t) * toward })
    }
  const ok = (p: { x: number; y: number }) =>
    p.x >= 1 && p.x <= w - 1 && p.y >= 1 && p.y <= h - 1 && !terrainOf(g).some((t) => blocksMove(t) && pointInPoly(p, t.poly))
  return tries.find(ok) ?? { x: Math.max(1, Math.min(w - 1, lead.x)), y: Math.max(1, Math.min(h - 1, lead.y)) }
}

/** 유물 사냥: 나르는 유닛을 따라 마커를 옮기고, 조건이 되면 떨어뜨린다 (상대가 2″ 안에 놓는다) */
export function relicUpkeep(g: Game): Game {
  if (idOf(g) !== 'relic-hunt' || !g.mission?.carried) return g
  const carried = { ...g.mission.carried }
  let dropped = [...(g.mission.dropped ?? [])]
  let markers = g.config.markers
  let x = g
  for (const [ns, c] of Object.entries(carried)) {
    const n = Number(ns)
    const u = x.units.find((v) => v.uid === c.uid)
    const mk = markers.find((m) => m.n === n)
    if (!mk) continue
    const lead = u?.models[0] ?? u?.lastModels?.[0]
    const engagedBigger = u && u.onField ? engagedWith(x, u).some((e) => currentSupply(e) > currentSupply(u)) : false
    const drop = !u || !u.onField || !alive(u) || currentSupply(u) < c.supply || engagedBigger
    if (drop) {
      delete carried[n]
      const at = lead ? dropSpot(x, lead, u!.side) : mk
      markers = markers.map((m) => (m.n === n ? { ...m, x: at.x, y: at.y } : m))
      x = addLog(x, u ? other(u.side) : null, `마커 ${n}을 떨어뜨림`, `Marker ${n} dropped`)
      if (u && lead) {
        dropped = dropped.filter((d) => d.n !== n)
        dropped.push({ n, by: other(u.side), near: { x: lead.x, y: lead.y }, r: u.r })
      }
    } else if (lead) markers = markers.map((m) => (m.n === n ? { ...m, x: lead.x, y: lead.y } : m))
  }
  return { ...x, config: { ...x.config, markers }, mission: { ...x.mission, carried, dropped: dropped.length ? dropped : undefined } }
}

/** 떨어뜨린 마커를 옮길 자리 검사: 그 유닛(마지막 모형) 2″ 안, 판 안, 막힌 지형 밖. 문제가 없으면 null */
export function relicDropProblem(g: Game, d: NonNullable<MissionState['dropped']>[number], p: { x: number; y: number }): Rule | null {
  const { w, h } = g.config.board
  if (Math.hypot(p.x - d.near.x, p.y - d.near.y) - d.r > 2 + 1e-6) return { ko: '유닛에서 2″ 안에 놓아야 해요.', en: 'Must be within 2″ of the unit.' }
  if (p.x < 0.5 || p.x > w - 0.5 || p.y < 0.5 || p.y > h - 0.5) return { ko: '판 안에 놓아야 해요.', en: 'Must be on the battlefield.' }
  if (terrainOf(g).some((t) => blocksMove(t) && pointInPoly(p, t.poly))) return { ko: '지형 안에는 놓을 수 없어요.', en: "Can't go inside terrain." }
  return null
}

/** 떨어뜨린 마커를 놓을 자리: 그대로 놓을 수 있으면 그 자리, 2″ 밖이면 유닛 쪽 2″ 끝으로 당긴 자리. 그래도 안 되면 null */
export function snapRelicDrop(g: Game, d: NonNullable<MissionState['dropped']>[number], p: { x: number; y: number }): { x: number; y: number } | null {
  if (!relicDropProblem(g, d, p)) return p
  const dx = p.x - d.near.x
  const dy = p.y - d.near.y
  const len = Math.hypot(dx, dy)
  const reach = d.r + 2 - 0.01
  if (len <= reach || len < 1e-6) return null
  const q = { x: d.near.x + (dx / len) * reach, y: d.near.y + (dy / len) * reach }
  return relicDropProblem(g, d, q) ? null : q
}

/** 떨어뜨린 마커 옮기기 (at이 없으면 자동 자리 그대로 확정) */
export function placeDroppedRelic(g: Game, n: number, at?: { x: number; y: number }): Game {
  const dropped = (g.mission?.dropped ?? []).filter((d) => d.n !== n)
  const markers = at ? g.config.markers.map((m) => (m.n === n ? { ...m, x: at.x, y: at.y } : m)) : g.config.markers
  return { ...g, config: { ...g.config, markers }, mission: { ...g.mission, dropped: dropped.length ? dropped : undefined } }
}

/** 이 임무를 자동으로 계산하는지 */
export const MISSION_AUTO = new Set(['supply-drop', 'divide-and-conquer', 'relic-hunt', 'fire-from-the-sky', 'gather-resources'])
export const carrierOf = (g: Game, n: number) => {
  const c = g.mission?.carried?.[n]
  return c ? getUnit(g, c.uid) : null
}
