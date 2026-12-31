/**
 * 저그 능력 (점막, 잠복, 감염, 토큰, 활성·지속 능력). 카드 문장을 능력 id별로 코드로 옮긴다.
 * - 점막 (11장 ON CREEP): 점막 종양 토큰이나 점막 생성원 6″ 안의 지상 저그 유닛
 * - 잠복 (11장 BURROWED): 은신, 크기 0, 마커 점령·경합 불가, 이동·질주·이탈·위치 사수만. 이동하면 풀린다
 * - 감염 (INFESTATION): 약화로 치는 상태
 */
import { withDamageSource } from './damageLog'
import { engineRng } from './rng'
import type { Keyword, Rule, WeaponProfile } from '../types'
import { zerg } from '../data/zerg'
import { CONTROL_RANGE, MARKER_BASE, addLog, availableSupply, getUnit, squadTierIndex, travel, updateUnit, weaponsFor } from './game'
import { carriesRelic, markerLive } from './missions'
import { blocksMove, edgeDist, modelSees, polyDist, standOn, terrainOf } from './terrain'
import { alive, autoPlaceRest, baseDist, checkModelSpot, checkPlacement, hasTag, isEngaged, isFlying, speedOf, unitDist } from './geometry'
import { coordinatedSpotter, damageLogged, hitsLogged, maxRange, rangedTargetProblem } from './attack'
import { coverage } from './template'
import { canWait, stuckFactor } from './hazardAim'
import { aiParam } from './aiParams'
import {
  addBoost,
  addFlag,
  addMod,
  CONTACT_WITHIN,
  cardById,
  enemies,
  friends,
  pickEnemies,
  pickFriends,
  hasAbility,
  hasFlag,
  hasStatus,
  enemyNonLethal,
  heal,
  sizeOf,
  summonUnit,
  summonNextTo,
  threatNear,
  TOKEN_R,
  withStatus,
  within,
  seesPoint,
  type ActiveHandler,
  type SummonPick,
} from './abilities'
import type { AttackRoll, Game, Model, Side, Token, Unit } from './types'

type Pt = { x: number; y: number }
const TB = { a: TOKEN_R, b: TOKEN_R }

const ZERG_IDS = new Set(zerg.units.map((c) => c.id))
export const isZerg = (u: Unit) => ZERG_IDS.has(u.card.id)

/* ───────── 점막 ───────── */

/** 점막 위 (11장 ON CREEP): 점막 종양 토큰 또는 점막 생성원 모형 6″ 안의 아군·적 지상 저그 유닛 */
export function onCreep(game: Game, u: Unit): boolean {
  if (!u.onField || !alive(u) || isFlying(u) || !isZerg(u)) return false
  if ((game.tokens ?? []).some((t) => t.kind === 'creepTumor' && u.models.some((m) => baseDist(m, u.base, t, TB) <= 6 + 1e-6))) return true
  return game.units.some((s) => s.onField && alive(s) && hasAbility(s, 'Source of Creep') && unitDist(s, u) <= 6 + 1e-6)
}

/** 점막이 덮는 원들: 점막 종양 토큰과 점막 생성원 모형마다 6″ (토큰·받침 반지름 포함). 판 그림도 이것을 쓴다 */
export function creepCircles(game: Game, side?: Side): { x: number; y: number; r: number }[] {
  const out: { x: number; y: number; r: number }[] = []
  for (const t of game.tokens ?? []) if (t.kind === 'creepTumor' && (!side || t.side === side)) out.push({ x: t.x, y: t.y, r: 6 + TOKEN_R })
  for (const s of game.units)
    if ((!side || s.side === side) && s.onField && alive(s) && hasAbility(s, 'Source of Creep')) for (const m of s.models) out.push({ x: m.x, y: m.y, r: 6 + s.r })
  return out
}

/** 점막 위인 점 (점막 종양 6″ 안, 토큰 반지름 포함) */
export function creepAt(game: Game, p: Pt, side?: Side): boolean {
  if ((game.tokens ?? []).some((t) => t.kind === 'creepTumor' && (!side || t.side === side) && Math.hypot(p.x - t.x, p.y - t.y) <= 6 + TOKEN_R)) return true
  return game.units.some((s) => (!side || s.side === side) && s.onField && alive(s) && hasAbility(s, 'Source of Creep') && s.models.some((m) => Math.hypot(p.x - m.x, p.y - m.y) <= 6 + s.r))
}

/** 전장 중 점막이 덮은 비율 (1″ 격자) */
export function creepCoverage(game: Game, side?: Side): number {
  const { w, h } = game.config.board
  let n = 0
  let k = 0
  for (let x = 0.5; x < w; x += 1)
    for (let y = 0.5; y < h; y += 1) {
      n++
      if (creepAt(game, { x, y }, side)) k++
    }
  return n ? k / n : 0
}

/**
 * 이 자리에 점막 종양을 놓으면 새로 덮이는 넓이 (제곱인치, 2″ 격자로 어림)와 그중 앞쪽(마커·적 쪽) 가치.
 * 점막은 넓게, 그리고 싸울 곳(마커·적)으로 퍼뜨리는 게 좋다 (사용자 2026-12-17)
 */
export function creepGain(game: Game, side: Side, p: Pt): number {
  const { w, h } = game.config.board
  const marks = game.config.markers
  const foes = game.units.filter((u) => u.side !== side && u.onField && alive(u))
  let gain = 0
  for (let dx = -6; dx <= 6; dx += 2)
    for (let dy = -6; dy <= 6; dy += 2) {
      const q = { x: p.x + dx, y: p.y + dy }
      if (q.x < 0 || q.y < 0 || q.x > w || q.y > h || Math.hypot(dx, dy) > 6) continue
      if (creepAt(game, q)) continue
      // 마커·적에 가까운 칸일수록 더 쳐준다
      const dm = Math.min(99, ...marks.map((m) => Math.hypot(m.x - q.x, m.y - q.y)))
      const de = Math.min(99, ...foes.map((u) => Math.hypot(u.models[0].x - q.x, u.models[0].y - q.y)))
      gain += 4 * (1 + (dm < 6 ? 1 : 0) + (de < 12 ? 0.5 : 0))
    }
  return gain
}

/** 점막 밖에 있는 아군 저그 지상 유닛 중 p에서 r″ 안에 모형이 있는 것 (여왕이 점막을 대 줄 전열, 사용자 2026-12-18) */
export function uncreepedAllies(game: Game, side: Side, p: Pt, r: number, except?: string): Unit[] {
  return game.units.filter(
    (f) => f.side === side && f.uid !== except && f.onField && alive(f) && isZerg(f) && !isFlying(f) && !hasAbility(f, 'Structure') && !f.models.some((m) => creepAt(game, m)) && f.models.some((m) => Math.hypot(m.x - p.x, m.y - p.y) <= r),
  )
}

/** 점막 근처 (살아남은 군단을 위해!: 점막 생성원이나 점막 종양 6″ 안) — 저그가 아닌 유닛에도 잰다 */
function nearCreepSource(game: Game, u: Unit): boolean {
  if ((game.tokens ?? []).some((t) => t.kind === 'creepTumor' && u.models.some((m) => baseDist(m, u.base, t, TB) <= 6 + 1e-6))) return true
  return game.units.some((s) => s.onField && alive(s) && hasAbility(s, 'Source of Creep') && unitDist(s, u) <= 6 + 1e-6)
}

/** 점막 위에서 빨라지는 지속 능력 (점막 이동 속도: +2) */
export function creepSpeedBonus(game: Game, u: Unit): number {
  return hasAbility(u, 'Creep Speed') && onCreep(game, u) ? 2 : 0
}

/* ───────── 잠복 ───────── */

export const isBurrowed = (u: Unit) => hasStatus(u, 'BURROWED')
// UED의 잔해 (스투코프 군): 감염된 테란 기계 유닛은 잠복 못 함
// 구조물 (감염된 미사일 포탑·오메가 벌레 등)은 능력의 대상이 될 수 없어 잠복할 수 없다
export const canBurrow = (u: Unit) => !hasAbility(u, 'Structure') && !hasAbility(u, 'Biological Structure') && !hasAbility(u, 'Underdeveloped Claws') && !(hasTag(u, 'Mechanical') && hasTag(u, 'Infested'))

/** 잠복 상태를 얻거나 잃는다. 얻으면 은신도 얻고, 잃으면 은신도 잃는다 */
export function setBurrowed(game: Game, uid: string, on: boolean): Game {
  const u = getUnit(game, uid)
  if (on && !canBurrow(u)) return game
  let statuses = withStatus(u, 'BURROWED', on)
  statuses = withStatus({ ...u, statuses }, 'HIDDEN', on)
  return updateUnit(game, uid, { statuses })
}

/**
 * 잠복한 유닛이 움직였을 때: 이동·질주·이탈·대열 정비를 하면 잠복이 풀린다.
 * 굴착 발톱이 있으면 이동·질주로는 풀리지 않는다 (교전 중에 움직인 것은 이탈·대열 정비로 본다)
 */
export function burrowAfterMove(game: Game, uid: string, wasEngaged: boolean): Game {
  const u = getUnit(game, uid)
  if (!isBurrowed(u)) return game
  if (hasAbility(u, 'Tunneling Claws') && !wasEngaged) return game
  return setBurrowed(game, uid, false)
}

/* ───────── 감염 ───────── */

export const isInfested = (u: Unit) => hasStatus(u, 'INFESTATION')
export const setInfested = (game: Game, uid: string, on: boolean) => updateUnit(game, uid, { statuses: withStatus(getUnit(game, uid), 'INFESTATION', on) })

/** 파괴된 유닛도 마지막 자리에서 거리를 잰다 */
export function distFrom(a: Unit, b: Unit): number {
  const am = a.models.length ? a : { ...a, models: a.lastModels ?? [] }
  const bm = b.models.length ? b : { ...b, models: b.lastModels ?? [] }
  if (!am.models.length || !bm.models.length) return Infinity
  return unitDist(am, bm)
}

/* ───────── 토큰 ───────── */

const inBoard = (game: Game, p: Pt) => p.x >= TOKEN_R && p.y >= TOKEN_R && p.x <= game.config.board.w - TOKEN_R && p.y <= game.config.board.h - TOKEN_R
/** 토큰이 지나갈 수 없는 지형(벽·건물 옆면)에 걸치지 않는지. 지붕 위는 다 들어오면 된다 */
const offTerrain = (game: Game, p: Pt) =>
  terrainOf(game).every((t) => !blocksMove(t) || (standOn(game, p) === t ? edgeDist(p, t.poly) >= TB.a : polyDist(p, t.poly) >= TB.a))
const freeSpot = (game: Game, p: Pt) =>
  offTerrain(game, p) &&
  !game.units.some((o) => o.onField && o.models.some((m) => baseDist(m, o.base, p, TB) < 0)) && !(game.tokens ?? []).some((t) => Math.hypot(t.x - p.x, t.y - p.y) < TOKEN_R * 2)
/** 유닛 모형에서 토큰 베이스까지 */
export const tokenDist = (u: Unit, p: Pt) => Math.min(...u.models.map((m) => baseDist(m, u.base, p, TB)))

/** want에 가장 가까운 빈 자리 (ok를 만족하는) */
export function spotNear(game: Game, want: Pt, ok: (p: Pt) => boolean, maxR = 10): Pt | null {
  for (let r = 0; r <= maxR + 1e-6; r += 0.25) {
    const n = r === 0 ? 1 : Math.max(8, Math.round(r * 8))
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2
      const p = { x: want.x + Math.cos(a) * r, y: want.y + Math.sin(a) * r }
      if (inBoard(game, p) && freeSpot(game, p) && ok(p)) return p
    }
  }
  return null
}

export function addToken(game: Game, t: Token): Game {
  return { ...game, tokens: [...(game.tokens ?? []), t] }
}

/** 유닛 베이스에 닿게 놓을 자리 */
function contactSpot(game: Game, u: Unit, toward?: Pt): Pt | null {
  const m = u.models[0]
  const want = toward ?? { x: m.x, y: m.y }
  return spotNear(game, want, (p) => tokenDist(u, p) <= 0.1, 12)
}

/* ───────── 무기 ───────── */

/** 같은 이름 키워드는 숫자가 큰 쪽만 (10.1, FAQ): 카드로 받은 정밀(2)을 지속 능력의 정밀(1)이 덮어쓰지 않게 */
const kwNum = (k?: Keyword) => Number((k?.suffix ?? '').match(/\d+/)?.[0] ?? 0)
const addKw = (list: Keyword[], k: Keyword): Keyword[] => {
  const old = list.find((x) => x.name === k.name)
  return old && kwNum(old) >= kwNum(k) ? list : [...list.filter((x) => x.name !== k.name), k]
}

/** 저그 지속 능력이 무기에 주는 것 */
export function zergWeapon(game: Game, att: Unit, tgt: Unit | null, w: WeaponProfile, stat: WeaponProfile['stat'], note: (ko: string, en: string) => void): WeaponProfile['stat'] {
  let s = stat
  const ab = (id: string) => hasAbility(att, id)
  if (ab('Adrenal Glands') && (w.id === 'Claws' || w.id === 'Shredding Claws')) s = { ...s, keyword: addKw(s.keyword, { name: 'PRECISION', suffix: '(2)' }) }
  if (ab('Grooved Spines') && w.id === 'Needle Spines') s = { ...s, keyword: addKw(s.keyword, { name: 'LONG RANGE', suffix: '(16")' }) }
  if (ab('Hydriodic Bile') && w.id === 'Acid Saliva') s = { ...s, surge: [...new Set([...s.surge, 'Light' as const])], sDie: 'D3+1' }
  if (ab('Live for the Swarm!') && tgt && (w.id === 'Infested C-14 Rifle' || w.stat.rng === 'E') && (isInfested(tgt) || nearCreepSource(game, tgt))) {
    s = { ...s, keyword: addKw(s.keyword, { name: 'PRECISION', suffix: '(2)' }) }
    note('살아남은 군단을 위해!: 정밀(2)', 'Live for the Swarm!: PRECISION (2)')
  }
  // 폭격: 담즙 폭탄 토큰 3″ 안의 적은 사거리를 무시하고 노린다
  if (w.id === 'Bile Bomb' && tgt && bileBombFor(game, att, tgt)) {
    s = { ...s, rng: 999, keyword: s.keyword.filter((k) => k.name !== 'LONG RANGE') }
    note('폭격: 담즙 폭탄 토큰 3″ 안이라 사거리 무시', 'Bombard: within 3″ of the Bile Bomb token, Range ignored')
  }
  // 연계 타격: 고른 아군 모형 8″ 안의 적
  if (w.id === 'Shock Cannon' && tgt) {
    const f = coordinatedSpotter(game, att, tgt)
    if (f) {
      s = { ...s, rng: 999 }
      note(`연계 타격: ${f.card.name.ko} 8″ 안이라 사거리 무시`, `Coordinated Strike: within 8″ of ${f.card.name.en}`)
    }
  }
  return s
}

export function bileBombFor(game: Game, att: Unit, tgt: Unit): Token | undefined {
  return (game.tokens ?? []).find((t) => t.kind === 'bileBomb' && t.owner === att.uid && (t.round === undefined || t.round === game.round) && tokenDist(tgt, t) <= 3 + 1e-6)
}

/* ───────── 방어·회피 ───────── */

/** 저그 지속 능력의 강인함 (보조 갑피: 활성화마다 첫 방어 굴림, 무리 어미: 크기 3 이상) */
export function zergTough(game: Game, u: Unit): { x: number; why: Rule[] } {
  let x = 0
  const why: Rule[] = []
  if (hasAbility(u, 'Ancillary Carapace') && !hasFlag(u, `ac:${game.actSeq ?? 0}`)) {
    x += 1
    why.push({ ko: '보조 갑피: 이번 활성화 첫 방어 굴림에 강인함(1)', en: 'Ancillary Carapace: TOUGH (1) on the first Armour Roll this Activation' })
  }
  if (hasFlag(u, 'brood3') && sizeOf(u) >= 3) {
    x += 1
    why.push({ ko: '무리 어미: 강인함(1)', en: 'Broodmother: TOUGH (1)' })
  }
  return { x, why }
}

/** 회피 굴림을 주는 저그 능력. mod는 회피 굴림 보정 */
export function zergEvade(game: Game, att: Unit, tgt: Unit, kind: 'ranged' | 'melee' | 'impact'): (Rule & { mod?: number }) | null {
  if (kind === 'impact') return null
  if (isBurrowed(tgt)) return { ko: '잠복: 모든 공격에 회피 굴림을 해요.', en: 'BURROWED: may Evade every attack.' }
  if (hasFlag(tgt, `Mutating Carapace:${att.uid}`)) return { ko: '변이 갑피: 이 적의 공격에 회피 굴림 +2.', en: 'Mutating Carapace: Evade with +2 against this enemy.', mod: 2 }
  if (kind === 'ranged' && hasAbility(tgt, 'Lurking') && hasStatus(tgt, 'STATIONARY') && !hasFlag(tgt, 'lurked')) {
    const creep = onCreep(game, tgt)
    return { ko: `잠복 대기: 정지 상태라 이번 라운드 첫 원거리 공격에 회피 굴림${creep ? ' (점막 위 +1)' : ''}.`, en: `Lurking: Evade the first Ranged Attack this Round${creep ? ' (+1 on creep)' : ''}.`, mod: creep ? 1 : undefined }
  }
  return null
}

/** 충격 굴림 보정 (아드레날린 과부하, 무리 어미 크기 1) */
export function impactBonus(u: Unit): number {
  let x = 0
  if (hasFlag(u, 'Adrenal Overload')) x += 1
  if (hasFlag(u, 'brood1') && sizeOf(u) === 1) x += 1
  return x
}

/* ───────── 인구수 ───────── */

/** 마커 경합 인구수 보정: 위압적인 존재 +1, 역병 감시자 (감염된 적 6″ 안) -1 */
export function zergControl(game: Game, u: Unit, s: number): number {
  let x = s
  if (hasFlag(u, 'Domineering Presence')) x += 1
  if (isInfested(u) && game.units.some((w) => w.side !== u.side && w.onField && alive(w) && hasAbility(w, 'Plague Warden') && unitDist(w, u) <= 6 + 1e-6)) x = Math.max(0, x - 1)
  return x
}

/* ───────── 공격 뒤 ───────── */

/**
 * 공격을 처리한 뒤의 저그 지속 능력: 역병 탄약(비살상 1), 쇠약 발톱(명중 약화), 잠복 대기·보조 갑피 사용 기록.
 * debuffed: 약화를 받은 유닛 (회복 반응 시점)
 */
export function zergAfterAttack(game: Game, roll: AttackRoll): { game: Game; lines: Rule[]; debuffed: string[] } {
  let g = game
  const lines: Rule[] = []
  const debuffed: string[] = []
  const tgt = g.units.find((u) => u.uid === roll.target)
  const att = g.units.find((u) => u.uid === roll.attacker)
  if (!tgt || !att) return { game, lines, debuffed }
  if (roll.kind === 'ranged' && hasAbility(tgt, 'Lurking') && hasStatus(tgt, 'STATIONARY')) g = addFlag(g, tgt.uid, 'lurked')
  if (hasAbility(tgt, 'Ancillary Carapace') && roll.defDice.length) g = addFlag(g, tgt.uid, `ac:${g.actSeq ?? 0}`)
  const live = g.units.find((u) => u.uid === tgt.uid)!
  if (roll.totalDamage > 0 && live.onField && alive(live)) {
    if (roll.baseWeapon?.id === 'Infested C-14 Rifle' && hasAbility(att, 'Plagued Munitions')) {
      const r = enemyNonLethal(g, live.uid, 1, att.side)
      g = r.game
      lines.push({ ko: `역병 탄약: ${live.card.name.ko} 비살상 피해(${r.x})${r.note.ko}`, en: `Plagued Munitions: NON-LETHAL DAMAGE (${r.x}) on ${live.card.name.en}${r.note.en}` })
    }
    if (roll.kind === 'melee' && hasAbility(att, 'Debilitating Claws')) {
      g = addMod(g, live.uid, { stat: 'hit', x: 1, debuff: true, weapons: 'all', name: { ko: '쇠약 발톱', en: 'Debilitating Claws' } })
      debuffed.push(live.uid)
      lines.push({ ko: `쇠약 발톱: ${live.card.name.ko}의 모든 무기에 명중(1) 약화`, en: `Debilitating Claws: DEBUFF Hit (1) on ${live.card.name.en}'s weapons` })
    }
  }
  return { game: g, lines, debuffed }
}

/** 담즙 폭탄으로 공격한 뒤: 토큰을 치우고 그 자리에 점막 종양 */
export function afterBileBomb(game: Game, uid: string, w: WeaponProfile): Game {
  if (w.id !== 'Bile Bomb') return game
  const t = (game.tokens ?? []).find((x) => x.kind === 'bileBomb' && x.owner === uid)
  if (!t) return game
  return addToken({ ...game, tokens: (game.tokens ?? []).filter((x) => x !== t) }, { kind: 'creepTumor', side: t.side, x: t.x, y: t.y })
}

/* ───────── 활성화 시작 ───────── */

/** 유닛이 활성화될 때 (재생: 잠복 상태면 치유(2)). 활성화마다 한 번 */
export function beginActivation(game: Game, uid: string): Game {
  const u = game.units.find((x) => x.uid === uid)
  if (!u || !u.onField) return game
  const key = `began:${game.actSeq ?? 0}`
  if (hasFlag(u, key)) return game
  let g = addFlag(game, uid, key)
  if (hasAbility(u, 'Regeneration') && isBurrowed(u) && u.damage > 0) {
    g = heal(g, uid, 2)
    g = addLog(g, u.side, `재생력: ${u.card.name.ko} 치유(2)`, `Regeneration: HEAL (2) on ${u.card.name.en}`)
  }
  return g
}

/* ───────── 되살리기 ───────── */

/**
 * 재생성 RESPAWN (X) (11장): 파괴된 모형을 X기까지 되돌린다. 현재 인구수 칸을 넘지 않고,
 * 기존 모형과 베이스를 맞대며, 적 교전 범위 안에는 놓지 않는다.
 */
/** 지금 되돌릴 수 있는 최대 모형 수 (X, 처음 모형 수, 인구수 칸) */
export function respawnCap(game: Game, uid: string, x: number): number {
  const u = getUnit(game, uid)
  const max = u.maxModels ?? u.models.length
  const tier = u.card.squad[squadTierIndex(u.card.squad, u.models.length)]
  return Math.max(0, Math.min(x, max - u.models.length, (tier?.modelMax ?? u.models.length) - u.models.length))
}

/** 기존 모형 m과 베이스를 맞댄 자리 c에 되돌린 모형을 적법하게 놓을 수 있는지 */
function respawnSpotOk(game: Game, u: Unit, models: Model[], m: Model, c: Model): boolean {
  if (c.x < u.base.a || c.y < u.base.a || c.x > game.config.board.w - u.base.a || c.y > game.config.board.h - u.base.a) return false
  if (game.units.some((o) => o.uid !== u.uid && o.onField && o.models.some((n2) => baseDist(c, u.base, n2, o.base) < 0))) return false
  if (models.some((n2) => baseDist(c, u.base, n2, u.base) < 0)) return false
  if (game.units.some((e) => e.side !== u.side && e.onField && alive(e) && e.models.some((n2) => baseDist(c, u.base, n2, e.base) <= 1 + 1e-6))) return false
  // 지형 위·다른 높이·대형 밖에는 놓지 않는다 (8.5.3, 4.4)
  return standOn(game, c) === standOn(game, m) && checkModelSpot(game, { ...u, models }, models, c, models[0]).ok
}

function nextModelId(game: Game): number {
  return Math.max(...game.units.flatMap((v) => v.models.map((m) => m.id)), 0) + 1
}

/**
 * 사람이 누른 자리 p에 되돌릴 모형: p에 가장 가까운 기존 모형과 베이스를 맞대도록 p 쪽으로 붙인다.
 * models는 지금까지 놓은 모형까지 포함한 유닛 모형. 놓을 수 없으면 null
 */
export function respawnSpotAt(game: Game, uid: string, models: Model[], p: { x: number; y: number }): Model | null {
  const u = getUnit(game, uid)
  const d = u.base.a + u.base.a + 0.02
  const byDist = [...models].sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))
  for (const m of byDist.slice(0, 3)) {
    const a0 = Math.atan2(p.y - m.y, p.x - m.x)
    // 누른 쪽부터, 막히면 조금씩 옆으로 돌려 본다
    for (const da of [0, 0.2, -0.2, 0.4, -0.4, 0.7, -0.7]) {
      const a = a0 + da
      const c: Model = { id: nextModelId(game), x: m.x + Math.cos(a) * d, y: m.y + Math.sin(a) * d, rot: m.rot }
      if (respawnSpotOk(game, u, models, m, c)) return c
    }
  }
  return null
}

/** 사람이 고른 자리들에 되돌린다 (자리마다 respawnSpotAt, 한도까지) */
export function respawnAt(game: Game, uid: string, x: number, pts: { x: number; y: number }[]): { game: Game; n: number } {
  const cap = respawnCap(game, uid, x)
  let models = getUnit(game, uid).models
  let n = 0
  for (const p of pts.slice(0, cap)) {
    const c = respawnSpotAt(game, uid, models, p)
    if (!c) continue
    models = [...models, c]
    game = updateUnit(game, uid, { models })
    n++
  }
  return { game, n }
}

export function respawn(game: Game, uid: string, x: number): { game: Game; n: number } {
  let u = getUnit(game, uid)
  const cap = respawnCap(game, uid, x)
  let n = 0
  let nextId = nextModelId(game)
  for (let i = 0; i < cap; i++) {
    let spot: Model | null = null
    search: for (const m of u.models)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2
        const d = u.base.a + u.base.a + 0.02
        const c: Model = { id: nextId, x: m.x + Math.cos(a) * d, y: m.y + Math.sin(a) * d, rot: m.rot }
        if (!respawnSpotOk(game, u, u.models, m, c)) continue
        spot = c
        break search
      }
    if (!spot) break
    nextId++
    u = { ...u, models: [...u.models, spot] }
    game = updateUnit(game, uid, { models: u.models })
    n++
  }
  return { game, n }
}

/* ───────── 나중에 처리하는 토큰 ───────── */

/** 공세 단계 종료 시 (8.9.4 순서): 부식성 담즙 토큰마다 1″(2″) 안의 유닛에 명중 5(1). 그 뒤 토큰 제거 */
export function resolveBile(game: Game): Game {
  const bile = (game.tokens ?? []).filter((t) => t.kind === 'corrosiveBile')
  if (!bile.length) return game
  let g: Game = { ...game, tokens: (game.tokens ?? []).filter((t) => t.kind !== 'corrosiveBile') }
  for (const t of bile) {
    for (const u of g.units.filter((x) => x.onField && alive(x) && tokenDist(x, t) <= (t.aoe ?? 1) + 1e-6)) {
      let g1 = g
      // 강력한 담즙: 적 유닛은 방어 굴림 전에 방어(1) 약화
      if (t.potent && u.side !== t.side) g1 = addMod(g1, u.uid, { stat: 'arm', x: 1, debuff: true, name: { ko: '강력한 담즙', en: 'Potent Bile' } })
      g = withDamageSource(t.owner, () => hitsLogged(g1, u.uid, 5, 1, false, { ko: '부식성 담즙', en: 'Corrosive Bile' }, t.side))
    }
  }
  return g
}

/** 라운드 종료 시: 땅굴 토큰을 대표 모형 자리로 삼아 유닛을 옮긴다 (깊은 땅굴) */
export function resolveTunnels(game: Game): Game {
  let g = game
  for (const t of (game.tokens ?? []).filter((x) => (x.kind === 'ravagerBurrow' || x.kind === 'shade') && x.owner)) {
    const u = g.units.find((x) => x.uid === t.owner)
    if (!u || !u.onField || !alive(u)) continue
    // 유물을 든 사도는 사이오닉 이동으로 순간이동하지 못한다 (FAQ abilities-19)
    if (t.kind === 'shade' && carriesRelic(g, u.uid)) {
      g = { ...g, tokens: (g.tokens ?? []).filter((x) => x !== t) }
      continue
    }
    const lead = { ...u.models[0], x: t.x, y: t.y }
    const tmp = { ...g, tokens: (g.tokens ?? []).filter((x) => x !== t) }
    const models = autoPlaceRest(tmp, { ...u, models: [lead, ...u.models.slice(1)] }, [lead])
    // 사이오닉 이동은 교전 범위 안에도 놓을 수 있다 (FAQ keywords-13)
    const allow = t.kind === 'shade' ? g.units.filter((o) => o.side !== u.side && o.onField) : []
    if (models.length < u.models.length || !checkPlacement(tmp, u, models, allow).ok) {
      g = addLog(g, u.side, `${t.kind === 'shade' ? '사이오닉 전송' : '깊은 땅굴'}: ${u.card.name.ko}를 놓을 자리가 없어 그대로`, `${t.kind === 'shade' ? 'Psionic Transfer' : 'Deep Tunnel'}: no room for ${u.card.name.en}`)
      continue
    }
    g = updateUnit(tmp, u.uid, { models })
    g = addLog(g, u.side, `${t.kind === 'shade' ? '사이오닉 전송' : '깊은 땅굴'}: ${u.card.name.ko}가 토큰 자리로 이동`, `${t.kind === 'shade' ? 'Psionic Transfer' : 'Deep Tunnel'}: ${u.card.name.en} moves to the token`)
  }
  return g
}

/* ───────── 돌진 (반응: 아군이 원거리 공격을 받은 뒤 공격한 적 쪽으로 이동) ───────── */

export function lungeMove(game: Game, uid: string, toward: string | { x: number; y: number }, max?: number): Game {
  const u = getUnit(game, uid)
  // toward: 적 uid (가장 가까운 모형 쪽) 또는 판 위 한 점 (갑충탄이 두 적 사이로 갈 때)
  const e = typeof toward === 'string' ? game.units.find((x) => x.uid === toward) : null
  if ((typeof toward === 'string' && (!e || !e.onField || !alive(e))) || isEngaged(game, u)) return game
  const start = u.models[0]
  const goal = e ? [...e.models].sort((a, b) => Math.hypot(a.x - start.x, a.y - start.y) - Math.hypot(b.x - start.x, b.y - start.y))[0] : (toward as { x: number; y: number })
  const dx = goal.x - start.x
  const dy = goal.y - start.y
  const dist = Math.hypot(dx, dy) || 1
  const reach = max ?? speedOf(u, game)
  const step = Math.min(reach, dist)
  // 이동이다: 지나갈 수 없는 지형·모형은 돌아가는 길(travel)로 재고, 그 길이 이동 거리 안이어야 한다 (4.6, 8.5.3)
  const placed = (lead: Model): Model[] | null => {
    if (travel(game, u, start, lead) > reach + 1e-6) return null
    const models = u.models.length > 1 ? autoPlaceRest(game, { ...u, models: [lead, ...u.models.slice(1)] }, [lead]) : [lead]
    if (models.length < u.models.length) return null
    return checkPlacement(game, u, models).ok ? models : null
  }
  const done = (models: Model[]) => updateUnit(game, uid, { models, statuses: withStatus(u, 'STATIONARY', false) })
  const gap = (p: { x: number; y: number }) => Math.hypot(goal.x - p.x, goal.y - p.y)
  let best: { models: Model[]; d: number } | null = null
  for (let f = 1; f > 0.05; f -= 0.05) {
    const models = placed({ ...start, x: start.x + (dx / dist) * step * f, y: start.y + (dy / dist) * step * f })
    if (!models) continue
    if (f > 0.999) return done(models)
    best = { models, d: gap(models[0]) }
    break
  }
  // 곧은 길로 다 못 간다 (벽·다른 모형 등): 돌아가서 닿는 자리 중 목표에 가장 가까워지는 곳도 본다
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2
    for (const r of [1, 0.75, 0.5, 0.25]) {
      const lead = { ...start, x: start.x + Math.cos(ang) * reach * r, y: start.y + Math.sin(ang) * reach * r }
      if (best && gap(lead) >= best.d) continue
      const models = placed(lead)
      if (models) best = { models, d: gap(lead) }
    }
  }
  return best && best.d < gap(start) - 0.05 ? done(best.models) : game
}

/* ───────── 활성 능력 ───────── */

const markerNear = (g: Game, u: Unit, d: number) => g.config.markers.some((mk) => tokenDist(u, mk) <= d)
const canChargeSoon = (g: Game, u: Unit) => !isEngaged(g, u) && enemies(g, u).some((e) => hasTag(e, 'Ground') && within(u, e, speedOf(u, g) + 8))

/** 유닛이 피해를 덜 받은 정도 (가중치용) */
const fodderValue = (u: Unit) => (u.card.stat.hp + (u.card.stat.shld ?? 0)) / Math.max(1, u.models.length)

/** 모형 1기 값 (분대 등급 점수 ÷ 그 등급 최대 모형 수). 카드로 불려 온 유닛(점수 0)은 0 */
export function modelPts(u: Unit): number {
  const tier = u.card.squad.find((t) => u.models.length <= t.modelMax) ?? u.card.squad[u.card.squad.length - 1]
  return tier ? tier.pts / Math.max(1, tier.modelMax) : 0
}
/** 흡수 먹이로 아깝지 않은 모형: 모형 1기 값이 BM 1개보다 싸다 (사용자 2026-12-18: 저글링·군단충은 무조건 먹고 쓴다) */
export const CHEAP_FODDER_PTS = 20


const flagSelf = (u: Unit, f: string, summary: Rule, weight: number) => ({ summary, weight, apply: (g0: Game) => addFlag(g0, u.uid, f) })

/** 다음 행동 때 이 유닛을 노릴 수 있을 것 같은 적 수 (속도 + 사거리, 근접은 속도 + 6) */
function threatCount(g: Game, u: Unit): number {
  return enemies(g, u).filter((e) => {
    const ranged = Math.max(0, ...weaponsFor(e, 'Assault').filter((w) => w.stat.rng !== 'E').map(maxRange))
    const melee = weaponsFor(e, 'Combat').length && hasTag(e, 'Ground') ? 6 : 0
    return unitDist(u, e) <= speedOf(e, g) + Math.max(ranged, melee) + 1e-6
  }).length
}

/** 지금 사거리 안에 쏠 적이 있는지 */
const canShootNow = (g: Game, u: Unit) => weaponsFor(u, 'Assault').some((w) => w.stat.rng !== 'E' && enemies(g, u).some((e) => unitDist(u, e) <= maxRange(w) + 1e-6))

export const ZERG_ACTIVES: Record<string, ActiveHandler> = {
  // 잠복은 생존용 (사용자와 정함, 2026-12-17): 위협받고 마커 점령에 필요 없을 때 숨는다.
  // 잠복하면 마커를 점령·경합할 수 없으니 (8.9.1) 마커 위에서는 숨지 않고, 숨은 채 마커에 있으면 공세 단계에 나와서 점령한다.
  Burrow: (g, u) => {
    if (!canBurrow(u) || isEngaged(g, u)) return []
    const b = isBurrowed(u)
    const shootable = canShootNow(g, u)
    const onMarker = g.config.markers.some((mk) => markerLive(g, mk.n) && u.models.some((m) => baseDist(m, u.base, { x: mk.x, y: mk.y }, MARKER_BASE) <= CONTROL_RANGE + 1e-6))
    const threat = threatCount(g, u)
    const regen = hasAbility(u, 'Regeneration') && u.damage > 0 ? 1 : 0
    // 다친 유닛일수록 숨을 이유가 크다
    const hurt = u.damage > 0 ? 0.5 : 0
    if (b)
      return [
        {
          summary: { ko: '잠복 해제', en: 'Unburrow' },
          weight: g.phase === 'assault' ? (onMarker ? 2 : 0) + (shootable ? 1.5 : 0) + (!onMarker && !shootable ? 0.05 : 0) : g.phase === 'movement' ? (threat ? 0.05 : 0.3) : 0.1,
          apply: (g0: Game) => setBurrowed(g0, u.uid, false),
        },
      ]
    return [
      {
        summary: { ko: '잠복 (은신, 크기 0, 마커 점령 불가, 이동·질주·이탈·위치 사수만)', en: 'Burrow (HIDDEN, Size 0, no marker control; Move/Run/Disengage/Hold only)' },
        weight: onMarker ? 0.02 : threat ? regen + hurt + (shootable ? 0.5 : 1.5) + 0.3 * Math.min(3, threat - 1) : 0.02,
        apply: (g0: Game) => setBurrowed(g0, u.uid, true),
      },
    ]
  },
  'Metabolic Boost': (g, u) => (canChargeSoon(g, u) ? [flagSelf(u, 'Metabolic Boost', { ko: '돌격 거리 2D6 중 높은 값', en: 'Charge Distance: roll 2D6, use the higher' }, 1.3)] : []),
  Leap: (g, u) => (canChargeSoon(g, u) ? [flagSelf(u, 'Leap', { ko: '돌격 거리 +2', en: '+2 Charge Distance' }, 1.3)] : []),
  'Adrenal Overload': (g, u) => (canChargeSoon(g, u) ? [flagSelf(u, 'Adrenal Overload', { ko: '충격 명중 굴림 +1', en: '+1 to IMPACT Hit Rolls' }, 0.9)] : []),
  'Glial Reconstitution': (g, u, a) => {
    const x = onCreep(g, u) ? 2 : 1
    return [{ summary: { ko: `속도(${x}) 강화`, en: `BUFF Speed (${x})` }, weight: threatNear(g, u, 20) ? 0.9 : 0.4, apply: (g0: Game) => addMod(g0, u.uid, { stat: 'spd', x, debuff: false, name: a.name }) }]
  },
  'Roachling Infestation': (g, u, a) => {
    const card = cardById('Roachling')
    if (!card || u.gameUsed?.includes(a.id)) return []
    if ((card.squad[0]?.supply ?? 0) > availableSupply(g, u.side) || summonNextTo(g, 'Roachling', u.uid) === g) return []
    return [
      {
        summary: { ko: '애바퀴 소환 (게임당 1회)', en: 'SUMMON (Roachling), once per game' },
        weight: threatNear(g, u, 16) ? 1.2 : 0.4,
        apply: (g0: Game) => {
          const x = summonNextTo(g0, 'Roachling', u.uid)
          if (x === g0) return g0
          return updateUnit(x, u.uid, { gameUsed: [...(getUnit(x, u.uid).gameUsed ?? []), a.id] })
        },
        pick: {
          does: { ko: '애바퀴 소환 (게임당 1회)', en: 'SUMMON (Roachling), once per game' },
          cardId: 'Roachling',
          near: { units: [u.uid], within: CONTACT_WITHIN },
          apply: (g0: Game, p: { x: number; y: number }) => {
            const x = summonUnit(g0, 'Roachling', u.side, p, 0, u.uid)
            return x === g0 ? g0 : updateUnit(x, u.uid, { gameUsed: [...(getUnit(x, u.uid).gameUsed ?? []), a.id] })
          },
        },
      },
    ]
  },
  'Gestate Dark Swarm': (g, u) => {
    // 사용자 2026-12-18: 근접 아군이 적 사격 유닛에게 다가가는 길목에 깐다 (엄폐 없이도 회피를 받게)
    const shooters = enemies(g, u).filter((e) => weaponsFor(e, 'Assault').some((w) => typeof w.stat.rng === 'number' && w.stat.rng >= 6))
    const runners = friends(g, u).filter((f) => !isFlying(f) && !isEngaged(g, f) && !weaponsFor(f, 'Assault').length && weaponsFor(f, 'Combat').length && within(u, f, 12))
    const lanes = runners.flatMap((f) => {
      const e = [...shooters].sort((a, b) => unitDist(f, a) - unitDist(f, b))[0]
      return e && unitDist(f, e) <= speedOf(f, g) + 14 ? [{ f, e }] : []
    })
    let spot: Pt | null = null
    let covered = 0
    if (lanes.length) {
      // 파멸충 4″ 안 후보 자리 중, 다가갈 길(근접 아군 → 사격 적)을 가장 많이 덮는 곳. 길에서 아군이 머물 자리(한 번 이동한 거리 앞)에 가까울수록
      const m0 = u.models[0]
      const cands: Pt[] = []
      for (let r = 1.5; r <= 4 + u.r; r += 1.25) for (let k = 0; k < 12; k++) cands.push({ x: m0.x + Math.cos((k * Math.PI) / 6) * r, y: m0.y + Math.sin((k * Math.PI) / 6) * r })
      const score = (p: Pt) =>
        lanes.reduce((n, { f, e }) => {
          const a = f.models[0]
          const b = e.models[0]
          const d = Math.hypot(b.x - a.x, b.y - a.y) || 1
          const k = Math.min(speedOf(f, g), Math.max(0, d - 6)) / d
          const stop = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
          return n + (Math.hypot(p.x - stop.x, p.y - stop.y) <= 3.5 ? f.models.length : 0)
        }, 0)
      for (const c of cands) {
        if (tokenDist(u, c) > 4 + 1e-6) continue
        const v = score(c)
        if (v > covered) {
          const p = spotNear(g, c, (q) => tokenDist(u, q) <= 4 + 1e-6, 1)
          if (p) {
            spot = p
            covered = v
          }
        }
      }
    }
    if (!spot) {
      const mates = friends(g, u).filter((f) => f.uid !== u.uid && within(u, f, 8) && !isFlying(f))
      const ally = [...mates].sort((a, b) => b.models.length - a.models.length)[0] ?? u
      spot = spotNear(g, ally.models[0], (p) => tokenDist(u, p) <= 4 + 1e-6, 6)
    }
    if (!spot) return []
    const at = spot
    return [
      {
        summary: covered ? { ko: '근접 아군이 사격 유닛에게 다가갈 길목에 암흑 구름 토큰', en: 'Set a Dark Swarm token on the melee approach to enemy shooters' } : { ko: '4″ 안에 암흑 구름 토큰 (반응: 그 근처 아군 회피)', en: 'Set a Dark Swarm token within 4″' },
        weight: covered ? Math.min(2.5, 0.8 + covered * 0.15) : threatNear(g, u, 24) ? 1 : 0.2,
        apply: (g0: Game) => addToken(g0, { kind: 'darkSwarm', side: u.side, x: at.x, y: at.y, owner: u.uid }),
        // 사람은 4″ 안, 시야가 닿는 빈자리를 직접 고른다
        pick: { does: { ko: '4″ 안에 암흑 구름: 4″ 안 아군이 공격받으면 회피 굴림', en: 'Dark Swarm within 4″: friends within 4″ may Evade when attacked' }, token: { r: TOKEN_R, name: { ko: '암흑 구름', en: 'Dark Swarm' } }, near: { units: [u.uid], within: 4 }, los: u.uid, awayFrom: -1, apply: (g0: Game, p: Pt) => addToken(g0, { kind: 'darkSwarm', side: u.side, x: p.x, y: p.y, owner: u.uid }) },
      },
    ]
  },
  Plague: (g, u) => {
    const out: ReturnType<ActiveHandler> = []
    const run = (shape: { kind: 'BT'; x: number; y: number }, need: number) => (g0: Game) => {
      let g1 = g0
      for (const c of coverage(g0, shape, false)) {
        const dice = Array.from({ length: 2 + c.n }, () => Math.floor(engineRng() * 6) + 1)
        const hits = dice.filter((v) => v >= need).length
        const cu = getUnit(g1, c.unit.uid)
        g1 = updateUnit(g1, cu.uid, { statuses: withStatus(cu, 'HIDDEN', false) })
        const r = enemyNonLethal(g1, cu.uid, hits, u.side)
        g1 = addLog(r.game, u.side, `역병 → ${cu.card.name.ko}: 주사위 ${dice.join(' ')} → 비살상 피해 ${r.x}${r.note.ko}, 은신 해제`, `Plague → ${cu.card.name.en}: ${dice.join(' ')} → NON-LETHAL ${r.x}${r.note.en}, loses HIDDEN`)
      }
      return g1
    }
    // 사람은 템플릿 자리를 직접 고른다: 통째로 10″ 안, 중심이 이 유닛 시야 안 (모형과 겹쳐도 된다)
    const pickFor = (x: number): SummonPick => ({
      does: { ko: `덮인 유닛은 은신을 잃고 ${6 - x}+마다 비살상 피해 1`, en: `Covered Units lose HIDDEN; NON-LETHAL 1 per ${6 - x}+` },
      token: { r: 2.5, name: { ko: `역병 템플릿 (BM ${x})`, en: `Plague template (${x} BM)` } },
      near: { units: [u.uid], within: 10, wholly: true },
      awayFrom: -1,
      template: true,
      check: (g0, p) => (seesPoint(g0, getUnit(g0, u.uid), p, 0.05) ? null : { ko: '템플릿 중심에 시야가 닿지 않아요 (7.1).', en: 'No Line of Sight to the template centre (7.1).' }),
      hint: { ko: `중심이 시야 안, ${6 - x}+마다 비살상 피해 1`, en: `centre in Line of Sight, NON-LETHAL 1 per ${6 - x}+` },
      apply: (g0, p) => run({ kind: 'BT', x: p.x, y: p.y }, 6 - x)(g0),
      // 덮인 유닛마다 주사위 2 + 덮인 모형 수, (6 − x)+마다 비살상 피해 1 (사용자 2026-12-23: 템플릿을 놓는 동안 숫자만 작게)
      preview: (g0, p) =>
        coverage(g0, { kind: 'BT', x: p.x, y: p.y }, false).map((c) => {
          const e = (2 + c.n) * ((x + 1) / 6)
          const v = e.toFixed(1)
          return { uid: c.unit.uid, ko: `비살상 약 ${v}`, en: `Non-lethal ~${v}` }
        }),
    })
    for (const e of enemies(g, u)) {
      // 템플릿이 통째로 10″ 안: 중심이 10 − 2.5″ 안
      // 이 유닛의 시야 안 (11장 Plague: Line of Sight of this Unit)
      const centre = e.models.find((m) => tokenDist(u, m) + TOKEN_R <= 7.5 + 1e-6 && u.models.some((a) => modelSees(g, u, a, e, m, sizeOf)))
      if (!centre) continue
      const shape = { kind: 'BT' as const, x: centre.x, y: centre.y }
      const cover = coverage(g, shape, false)
      for (const x of [1, 2, 3]) {
        const need = 6 - x
        const p = (7 - need) / 6
        // 비살상 피해는 남아서 다음 공격에 모형을 쓰러뜨린다: 피해 1을 실제 피해의 0.8로 친다. 은신도 벗긴다
        let val = 0
        for (const c of cover) val += (c.unit.side === u.side ? -1 : 1) * (Math.min(c.unit.models.length * (c.unit.card.stat.hp + (c.unit.card.stat.shld ?? 0)), (2 + c.n) * p) * 0.8 + (hasStatus(c.unit, 'HIDDEN') ? 1 : 0))
        out.push({
          target: e.uid,
          summary: { ko: `${e.card.name.ko} 쪽 역병 (BM ${x}: ${need}+마다 비살상 피해 1)`, en: `Plague on ${e.card.name.en} (${x} BM: NON-LETHAL 1 per ${need}+)` },
          weight: Math.max(0, val - x * 0.4),
          apply: run(shape, need),
          pick: pickFor(x),
          cost1: x,
          template: shape,
        } as never)
      }
    }
    return out
  },
  'Spread Infestation': (g, u) =>
    pickEnemies(g, u)
      .filter((e) => within(u, e, 8) && !isInfested(e))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko}에 감염 상태 (약화)`, en: `INFESTATION on ${e.card.name.en} (DEBUFF)` },
        weight: 0.6 + (g.units.some((f) => f.side === u.side && (hasAbility(f, 'Bio-Kill Switch') || hasAbility(f, 'Live for the Swarm!') || hasAbility(f, 'Plague Warden'))) ? 0.8 : 0),
        debuffs: e.uid,
        apply: (g0: Game) => setInfested(g0, e.uid, true),
      })),
  'Crushing Grip': (g, u) =>
    pickEnemies(g, u)
      .filter((e) => within(u, e, 12) && !e.activated)
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko}를 이번 단계에 활성화한 것으로`, en: `${e.card.name.en} counts as Activated this Phase` },
        weight: 0.6 + e.card.squad[0].supply * 0.3,
        apply: (g0: Game) => updateUnit(g0, e.uid, { activated: true }),
      })),
  'Mutating Carapace': (g, u, a) =>
    pickEnemies(g, u)
      .filter((e) => within(u, e, 18))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko}의 모든 공격에 회피 굴림 +2`, en: `Evade +2 against all attacks by ${e.card.name.en}` },
        weight: 0.4 + Math.min(1.5, e.models.length * 0.15),
        apply: (g0: Game) => addFlag(g0, u.uid, `${a.id}:${e.uid}`),
      })),
  'Leaping Strike': (g, u) =>
    isEngaged(g, u) ? [] : [{ summary: { ko: '배치(6)', en: 'PLACE (6)' }, weight: threatNear(g, u, 12) ? 1.1 : 0.3, apply: (g0: Game) => g0, place: { unit: u.uid, range: 6 } }],
  'Spawn Creep Tumor': (g, u) => {
    // 베이스 접촉 자리 중 새로 덮는 점막이 가장 넓은 쪽 (기존 점막과 겹치면 거의 안 쓴다)
    const m = u.models[0]
    const spots = [0, 1, 2, 3, 4, 5, 6, 7]
      .map((k) => contactSpot(g, u, { x: m.x + Math.cos((k * Math.PI) / 4) * 3, y: m.y + Math.sin((k * Math.PI) / 4) * 3 }))
      .filter((p): p is Pt => !!p)
    if (!spots.length) return []
    // 점막 밖 아군 전열에 곧바로 점막을 대 주는 자리를 크게 쳐준다
    const best = spots.map((p) => ({ p, gain: creepGain(g, u.side, p) + 40 * uncreepedAllies(g, u.side, p, 6 + TOKEN_R, u.uid).length })).sort((a, b) => b.gain - a.gain)[0]
    const spot = best.p
    // 반지름 6″ 원 넓이 약 113: 절반 넘게 새로 덮으면 1 안팎
    const weight = best.gain < 20 ? 0.03 : Math.min(2.2, 0.2 + best.gain / 60)
    return [
      {
        summary: { ko: '베이스에 닿게 점막 종양 토큰', en: 'Set a Creep Tumor token in base contact' },
        weight,
        apply: (g0: Game) => addToken(g0, { kind: 'creepTumor', side: u.side, x: spot.x, y: spot.y, owner: u.uid }),
        pick: {
          does: { ko: '베이스에 닿게 점막 종양 토큰을 놓아 점막을 넓힘', en: 'Set a Creep Tumor in base contact to spread Creep' },
          token: { r: TOKEN_R, name: { ko: '점막 종양', en: 'Creep Tumor' } },
          awayFrom: -1,
          check: (g0: Game, p: Pt) => (tokenDist(getUnit(g0, u.uid), p) <= 0.1 ? null : { ko: '이 유닛 베이스에 닿게 놓아야 해요.', en: 'Must be in base contact with this Unit.' }),
          hint: { ko: '이 유닛 베이스에 닿게', en: 'in base contact with this Unit' },
          apply: (g0: Game, p: Pt) => addToken(g0, { kind: 'creepTumor', side: u.side, x: p.x, y: p.y, owner: u.uid }),
        },
      },
    ]
  },
  'Domineering Presence': (g, u, a) =>
    pickFriends(g, u)
      .filter((f) => f.uid !== u.uid && within(u, f, 6) && !hasFlag(f, a.id))
      .map((f) => ({
        target: f.uid,
        summary: { ko: `${f.card.name.ko}: 마커 점령·목표 인구수 +1`, en: `${f.card.name.en}: +1 Supply for markers and objectives` },
        weight: markerNear(g, f, 6) ? 1.2 : 0.2,
        apply: (g0: Game) => addFlag(g0, f.uid, a.id),
      })),
  'Corrosive Bile': (g, u) => {
    const aoe = hasAbility(u, 'Bloated Bile Ducts') ? 2 : 1
    const token = (p: Pt) => (g0: Game) => addToken(g0, { kind: 'corrosiveBile', side: u.side, x: p.x, y: p.y, owner: u.uid, aoe, potent: hasAbility(u, 'Potent Bile') })
    // 사람은 모형마다 토큰 하나를 그 모형 14″ 안에 직접 놓는다 (적과 겹치지 않게, 1″ 조건 없음)
    const pickFor = (i: number): SummonPick => ({
      does: { ko: '모형마다 14″ 안에 부식성 담즙: 공세 끝에 1″ 안 유닛 명중 5(1)', en: 'A Corrosive Bile per model within 14″: End of Assault HITS 5 (1) within 1″' },
      token: { r: TOKEN_R, name: { ko: '부식성 담즙', en: 'Corrosive Bile' } },
      near: { units: [u.uid], within: 14, models: [u.models[i].id] },
      awayFrom: -1,
      step: u.models.length > 1 ? { i: i + 1, n: u.models.length } : undefined,
      apply: (g0, p) => token(p)(g0),
      more: i + 1 < u.models.length ? () => pickFor(i + 1) : undefined,
    })
    const wait = canWait(g, u.side, u.uid)
    const stuckAim = aiParam(u.side, 'stuckAim') > 0
    // 아군은 토큰 범위 밖에 (공세 끝에 아군도 같이 맞는다)
    const clearOfFriends = (p: Pt) => !stuckAim || !g.units.some((f) => f.side === u.side && f.onField && alive(f) && tokenDist(f, p) <= aoe + 0.2)
    return enemies(g, u)
      .filter((e) => u.models.some((m) => e.models.some((n) => baseDist(m, u.base, n, e.base) <= 14)))
      .map((e) => ({
        target: e.uid,
        pick: pickFor(0),
        summary: { ko: `${e.card.name.ko} 쪽에 부식성 담즙 토큰 ${u.models.length}개 (공세 단계 종료 시 명중 5(1))`, en: `${u.models.length} Corrosive Bile token(s) at ${e.card.name.en} (HITS 5 (1) at End of Assault)` },
        // 공세 단계 끝에 터지니, 이번 단계에 이미 움직였거나 교전 중·공성 모드인 적이어야 맞는다 (사용자 2026-12-19)
        // 비킬 수 있는 적뿐이고 아직 기다릴 수 있으면 다른 유닛을 먼저 움직인다
        weight:
          (stuckAim ? (0.3 + 1.4 * stuckFactor(g, e, u.side)) * (wait && stuckFactor(g, e, u.side) < 0.9 ? 0.35 : 1) : e.activated || hasStatus(e, 'SIEGE MODE') || isEngaged(g, e) ? 1.6 : 0.8) *
          Math.min(u.models.length, e.models.length) *
          0.7,
        apply: (g0: Game) => {
          let g1 = g0
          const used = new Set<number>()
          for (const m of u.models) {
            const aim = [...e.models].filter((n) => !used.has(n.id)).sort((p, q) => Math.hypot(p.x - m.x, p.y - m.y) - Math.hypot(q.x - m.x, q.y - m.y))[0] ?? e.models[0]
            used.add(aim.id)
            const ok = (p: Pt) => baseDist(m, u.base, p, TB) <= 14 + 1e-6 && tokenDist(e, p) <= aoe
            const spot = spotNear(g1, aim, (p) => ok(p) && clearOfFriends(p), 4) ?? spotNear(g1, aim, ok, 4)
            if (spot) g1 = token(spot)(g1)
          }
          return g1
        },
      }))
  },
  'Deep Tunnel': (g, u) => {
    // 목표: 우리가 갖지 않은 가장 가까운 마커, 없으면 가장 가까운 적 쪽
    const lead = u.models[0]
    const marks = g.config.markers.filter((mk) => g.markerControl[mk.n] !== u.side)
    const goal = marks.sort((a, b) => Math.hypot(a.x - lead.x, a.y - lead.y) - Math.hypot(b.x - lead.x, b.y - lead.y))[0]
    if (!goal) return []
    const dx = goal.x - lead.x
    const dy = goal.y - lead.y
    const d = Math.hypot(dx, dy) || 1
    const step = Math.min(12 - TOKEN_R * 2, Math.max(0, d - 2))
    const spot = spotNear(g, { x: lead.x + (dx / d) * step, y: lead.y + (dy / d) * step }, (p) => tokenDist(u, p) + TOKEN_R * 2 <= 12 + 1e-6, 4)
    if (!spot || step < 3) return []
    return [
      {
        summary: { ko: '12″ 안에 땅굴 토큰 (라운드 종료 시 그 자리로 이동)', en: 'Set a Ravager Burrow token within 12″ (move there at End of Round)' },
        weight: 0.7,
        apply: (g0: Game) => addToken(g0, { kind: 'ravagerBurrow', side: u.side, x: spot.x, y: spot.y, owner: u.uid }),
        pick: { does: { ko: '12″ 안에 땅굴 토큰: 라운드 종료 시 유닛이 그 자리로 이동', en: 'Burrow token within 12″: the Unit moves there at End of Round' }, token: { r: TOKEN_R, name: { ko: '궤멸충 잠복', en: 'Ravager Burrow' } }, near: { units: [u.uid], within: 12, wholly: true }, awayFrom: -1, apply: (g0: Game, p: Pt) => addToken(g0, { kind: 'ravagerBurrow', side: u.side, x: p.x, y: p.y, owner: u.uid }) },
      },
    ]
  },
  'Bio-Kill Switch': (g, u) => {
    const hit = g.units.filter((e) => e.side !== u.side && e.onField && alive(e) && isInfested(e))
    if (!hit.length) return []
    return [
      {
        summary: { ko: `감염된 적 ${hit.length}개 유닛에 피해(2), 감염 제거`, en: `Damage (2) to ${hit.length} infested enemy unit(s), then remove INFESTATION` },
        // 비용 없는 일제 폭파: 행동보다 먼저 꼭 쓴다 (스투코프는 맨 마지막에 활성화해 감염을 모아 터뜨린다, 사용자 2026-12-18)
        weight: 2 + hit.length * 1.5,
        apply: (g0: Game) => {
          let g1 = g0
          for (const e of hit) {
            // 피해를 모두 처리한 뒤 감염을 없앤다 (명령 안에서는 flow.ts hitsFlow가 uninfest로)
            g1 = damageLogged(g1, e.uid, 2, { ko: '감염체 폭발', en: 'Bio-Kill Switch' }, u.side, { uninfest: true })
            if (!g1.deferHits && getUnit(g1, e.uid).models.length) g1 = setInfested(g1, e.uid, false)
          }
          return g1
        },
      },
    ]
  },
  'Admiral of the Infested': (g, u) => {
    const out: ReturnType<ActiveHandler> = []
    for (const e of pickEnemies(g, u).filter((x) => within(u, x, 8) && isInfested(x))) {
      const base = (g0: Game) => setInfested(updateUnit(g0, e.uid, { activated: true }), e.uid, false)
      out.push({
        target: e.uid,
        summary: { ko: `${e.card.name.ko}를 활성화한 것으로, 감염 제거`, en: `${e.card.name.en} counts as Activated; remove INFESTATION` },
        weight: e.activated ? 0.1 : 0.9,
        apply: base,
      })
      for (const f of pickFriends(g, u).filter((x) => x.activated && !x.card.isUnique && hasTag(x, 'Infested') && within(x, e, 8)))
        out.push({
          target: e.uid,
          summary: { ko: `${e.card.name.ko}를 활성화한 것으로 · ${f.card.name.ko}의 활성화 마커 제거`, en: `${e.card.name.en} counts as Activated; remove ${f.card.name.en}'s Activation Marker` },
          weight: (e.activated ? 0.1 : 0.9) + 1.2,
          apply: (g0: Game) => updateUnit(base(g0), f.uid, { activated: false }),
        })
    }
    return out
  },
  'Zergling Reconstitution': (g, u) => {
    const x = onCreep(g, u) ? 3 : 2
    const n = respawn(g, u.uid, x).n
    if (!n) return []
    return [{ summary: { ko: `재생성(${x}): ${n}기 복귀`, en: `RESPAWN (${x}): return ${n}` }, weight: n * 0.8, apply: (g0: Game) => respawn(g0, u.uid, x).game, respawn: { unit: u.uid, x } }]
  },
  Broodmother: (g, u, a) => {
    const last = (u.gameUsed ?? []).find((s) => s.startsWith(`${a.id}:${g.round - 1}:`))?.split(':')[2]
    const mine = g.units.filter((f) => f.side === u.side && alive(f))
    const count = (fn: (f: Unit) => boolean) => mine.filter(fn).reduce((n, f) => n + f.models.length, 0)
    const opts = [
      { k: '1', ko: '크기 1 유닛: 충격 명중 굴림 +1', en: 'Size 1 units: +1 to IMPACT Hit Rolls', w: count((f) => sizeOf(f) === 1) * 0.08 },
      { k: '2', ko: '크기 2 유닛: 모든 무기에 치명타(1)', en: 'Size 2 units: all weapons gain CRITICAL HIT (1)', w: mine.filter((f) => sizeOf(f) === 2).length * 0.6 },
      { k: '3', ko: '크기 3 이상 유닛: 강인함(1)', en: 'Size 3+ units: TOUGH (1)', w: mine.filter((f) => sizeOf(f) >= 3).length * 0.6 },
    ]
    return opts
      .filter((o) => o.k !== last)
      .map((o) => ({
        summary: { ko: o.ko, en: o.en },
        weight: o.w,
        apply: (g0: Game) => {
          let g1 = g0
          for (const f of g1.units.filter((x) => x.side === u.side)) {
            g1 = addFlag(g1, f.uid, `brood${o.k}`)
            if (o.k === '2' && sizeOf(f) === 2) g1 = addBoost(g1, f.uid, { name: a.name, weapons: 'all', keyword: { name: 'CRITICAL HIT', suffix: '(1)' } })
          }
          return updateUnit(g1, u.uid, { gameUsed: [...(getUnit(g1, u.uid).gameUsed ?? []), `${a.id}:${g.round}:${o.k}`] })
        },
      }))
  },
  // 폭격 (사용자와 정함, 2026-12-17): 사거리 밖 적을 때리는 것 말고도, 적이 들어오려는 마커 위에 놓아 진입을 막고
  // (그 3″ 안은 이번 라운드에 사거리·시야 없이 맞는다), 쏘고 나면 그 자리에 점막 종양이 생기니 아군 저그 길목이면 더 쳐준다.
  Bombard: (g, u) => {
    const set = (at: Pt) => (g0: Game) =>
      addToken({ ...g0, tokens: (g0.tokens ?? []).filter((t) => !(t.kind === 'bileBomb' && t.owner === u.uid)) }, { kind: 'bileBomb', side: u.side, x: at.x, y: at.y, owner: u.uid, round: g0.round })
    const reach = (p: Pt) => tokenDist(u, p) <= 24 + 1e-6
    // 사람은 24″ 안 자리를 직접 고른다
    const pick: SummonPick = { does: { ko: '24″ 안 담즙 폭탄 토큰: 이번 라운드 그 3″ 안 적은 사거리·시야·은신 무시하고 쏨', en: 'Bile Bomb within 24″: this Round, Bile Bomb may hit enemies within 3″ of it ignoring Range, LoS and HIDDEN' }, token: { r: TOKEN_R, name: { ko: '담즙 폭탄', en: 'Bile Bomb' } }, near: { units: [u.uid], within: 24 }, awayFrom: -1, apply: (g0, p) => set(p)(g0) }
    // 점막이 없는 아군 지상 저그가 6″ 안에 몇이나 (쏜 뒤 생길 점막 종양의 쓸모)
    const creepUse = (p: Pt) => friends(g, u).filter((f) => f.uid !== u.uid && hasTag(f, 'Ground') && !onCreep(g, f) && f.models.some((m) => Math.hypot(m.x - p.x, m.y - p.y) <= 6)).length
    const out: ReturnType<ActiveHandler> = []
    const wait = canWait(g, u.side, u.uid)
    for (const e of enemies(g, u)) {
      if (isFlying(e) || !u.models.some((m) => e.models.some((n) => baseDist(m, u.base, n, e.base) <= 24 + 3))) continue
      const spot = spotNear(g, e.models[0], (p) => reach(p) && tokenDist(e, p) <= 3, 4)
      if (!spot) continue
      out.push({
        target: e.uid,
        summary: { ko: `${e.card.name.ko} 옆에 담즙 폭탄 토큰 (그 3″ 안은 사거리·은신 무시)`, en: `Bile Bomb token by ${e.card.name.en} (Range and HIDDEN ignored within 3″)` },
        // 공세 단계에 쏠 때 그 적이 아직 3″ 안에 있어야 한다: 이미 움직였거나 교전 중·공성 모드인 적을 노린다 (사용자 2026-12-19)
        // 비킬 수 있는 적뿐이고 아직 기다릴 수 있으면 다른 유닛을 먼저 움직인다 (부패주둥이는 어차피 움직이지 못한다)
        weight:
          (within(u, e, 12) ? 0.3 : 1.3) * (aiParam(u.side, 'stuckAim') ? (0.4 + 0.8 * stuckFactor(g, e, u.side)) * (wait && stuckFactor(g, e, u.side) < 0.9 ? 0.35 : 1) : 1) +
          0.3 * Math.min(3, creepUse(spot)),
        apply: set(spot),
        pick,
      })
    }
    // 마커 막기: 이번 라운드에 그 마커로 들어올 수 있는 적이 있으면
    for (const mk of g.config.markers) {
      if (!markerLive(g, mk.n)) continue
      const comers = enemies(g, u).filter((e) => !isFlying(e) && e.models.some((m) => Math.hypot(m.x - mk.x, m.y - mk.y) <= speedOf(e, g) + CONTROL_RANGE + 2)).length
      if (!comers) continue
      const spot = spotNear(g, mk, reach, 2)
      if (!spot) continue
      out.push({
        summary: { ko: `${mk.n}번 마커에 담즙 폭탄 토큰 (들어오는 적을 사거리·시야 없이 노림)`, en: `Bile Bomb token on marker ${mk.n} (deny: enemies entering can be shot regardless of Range/LoS)` },
        // 부패주둥이는 움직이지 못하니 늦게 활성화해도 잃을 게 없다: 적이 더 움직인 뒤에 놓는다
        weight: (0.6 + 0.4 * Math.min(3, comers) + (g.markerControl[mk.n] === u.side ? 0.4 : 0)) * (wait ? 0.35 : 1) + 0.2 * Math.min(3, creepUse(spot)),
        apply: set(spot),
        pick,
      })
    }
    if (!out.length) {
      const spot = spotNear(g, u.models[0], reach, 6)
      if (spot) out.push({ summary: { ko: '24″ 안에 담즙 폭탄 토큰', en: 'Bile Bomb token within 24″' }, weight: 0.03, apply: set(spot), pick })
    }
    return out
  },
  'Coordinated Strike': (g, u, a) => {
    const w = u.card.abilities.find((x): x is WeaponProfile => x.kind === 'weapon' && x.id === 'Shock Cannon')
    if (!w || typeof w.stat.rng !== 'number') return []
    // 카드: 교전 중이 아닌 아군 유닛이면 누구나 (이미 활성화한 유닛도). 지금 그 아군 8″ 안에 적이 없어도 이번 라운드에
    // 적이 다가올 수 있으니 고를 수 있게 둔다 (시뮬 제보 2026-12-24: 8″ 안 적이 없으면 목록에서 빠졌다). AI 가중치만 낮춘다
    // n: 그 아군 8″ 안의 적 중 전차가 지금 제 사거리·시야로는 못 쏘는 적
    // 구조물(파괴 드론·자동 포탑·수정탑 등)은 고를 수 없다 (pickFriends)
    return pickFriends(g, u)
      .filter((f) => f.uid !== u.uid && !isEngaged(g, f))
      .map((f) => ({ f, n: enemies(g, u).filter((e) => within(f, e, 8) && !!rangedTargetProblem(g, u, e, w)).length }))
      .map(({ f, n }) => ({
        target: f.uid,
        summary: { ko: `${f.card.name.ko} 8″ 안의 적을 충격포로 노림`, en: `Shock Cannon may target enemies within 8″ of ${f.card.name.en}` },
        targetNote: n ? { ko: `지금 더 노릴 적 ${n}`, en: `${n} extra target${n > 1 ? 's' : ''} now` } : { ko: '지금은 더 노릴 적 없음', en: 'no extra target yet' },
        weight: n ? 0.5 + n * 0.4 : 0.05,
        apply: (g0: Game) => addFlag(updateUnit(g0, u.uid, { flags: getUnit(g0, u.uid).flags?.filter((x) => !x.startsWith(`${a.id}:`)) }), u.uid, `${a.id}:${f.uid}`),
      }))
  },
}

/**
 * '원거리 공격을 선언할 때' 쓰는 반응 (성형 폭발·지능형 포탄). 엔진은 공격을 고르기 직전에 쓰게 한다 (게임당 1회, 공성 모드).
 */
export const DECLARE_REACTIONS: Record<string, ActiveHandler> = {
  'Shaped Blast': (g, u, a) => {
    if (!hasStatus(u, 'SIEGE MODE') || g.phase !== 'assault' || u.gameUsed?.includes(a.id)) return []
    const good = enemies(g, u).some((e) => hasStatus(e, 'STATIONARY') || isEngaged(g, e))
    return [
      {
        summary: { ko: '이번 사격에 핀포인트, 정지 사격(4) (게임당 1회)', en: 'This Ranged Attack gains PINPOINT and LOCKED IN (4) (once per game)' },
        weight: good ? 1.4 : 0.2,
        apply: (g0: Game) =>
          updateUnit(addBoost(g0, u.uid, { name: a.name, weapons: 'ranged', keywords: [{ name: 'PINPOINT' }, { name: 'LOCKED IN', suffix: '(4)' }], once: true }), u.uid, { gameUsed: [...(getUnit(g0, u.uid).gameUsed ?? []), a.id] }),
      },
    ]
  },
  // 헤드샷 (노바 은신 모드): 게임당 1회. 교전 중이 아니고 정지 상태일 때 C-20A 산탄 소총으로 원거리 공격을 하면 피해 3, 점사(1)
  'Head Shot': (g, u, a) => {
    if (g.phase !== 'assault' || u.gameUsed?.includes(a.id) || !hasStatus(u, 'STATIONARY') || isEngaged(g, u)) return []
    const rifle = u.card.abilities.find((w): w is WeaponProfile => w.kind === 'weapon' && w.id === 'C-20A Canister Rifle')
    if (!rifle) return []
    // 게임당 1회라 아껴 두되, 영웅(팀 운영의 핵심, 서지가 잘 안 통하는 무장갑 단일 모형)을 쏠 수 있으면 지금이 쓸 때다.
    // 사용자 답 2026-12-22: '헤드샷은 요주의 인물, 특히 서지가 통하지 않는 영웅에게 강력. 예비대로 돌아가거나 아군과 붙기 전에 처단'
    const shots = enemies(g, u).filter((e) => within(u, e, 18) && !rangedTargetProblem(g, u, e, rifle))
    const hero = shots.some((e) => e.card.type === 'Hero')
    const big = shots.some((e) => e.models.length === 1 && e.card.stat.hp >= 6)
    return [
      {
        summary: { ko: '이번 C-20A 산탄 소총 사격: 피해 3, 점사(1) (게임당 1회)', en: 'This C-20A Canister Rifle attack: Damage 3, CONCENTRATED FIRE (1) (once per game)' },
        weight: hero ? 6 : big ? 1.5 : shots.length ? 0.4 : 0.05,
        apply: (g0: Game) =>
          updateUnit(addBoost(g0, u.uid, { name: a.name, weapons: [rifle.id], dmg: 3, keyword: { name: 'CONCENTRATED FIRE', suffix: '(1)' }, once: true }), u.uid, { gameUsed: [...(getUnit(g0, u.uid).gameUsed ?? []), a.id] }),
      },
    ]
  },
  'Smart Shells': (g, u, a) => {
    if (!hasStatus(u, 'SIEGE MODE') || g.phase !== 'assault' || u.gameUsed?.includes(a.id)) return []
    const far = enemies(g, u).some((e) => !within(u, e, 16) && within(u, e, 24))
    return [
      {
        summary: { ko: '이번 사격에 간접 사격, 장거리 사격(24″) (게임당 1회)', en: 'This Ranged Attack gains INDIRECT FIRE and LONG RANGE (24″) (once per game)' },
        weight: far ? 1.4 : 0.1,
        apply: (g0: Game) =>
          updateUnit(addBoost(g0, u.uid, { name: a.name, weapons: 'ranged', keywords: [{ name: 'INDIRECT FIRE' }, { name: 'LONG RANGE', suffix: '(24")' }], once: true }), u.uid, { gameUsed: [...(getUnit(g0, u.uid).gameUsed ?? []), a.id] }),
      },
    ]
  },
}

/* ───────── 비용 ───────── */

/** 사이오닉 연결: 라운드에 한 번, 아군 모형 7기 이상이 6″ 안이면 비용 -1 */
export function psionicLinkReady(game: Game, u: Unit): boolean {
  if (!hasAbility(u, 'Psionic Link') || hasFlag(u, 'Psionic Link')) return false
  const n = game.units.filter((f) => f.side === u.side && f.uid !== u.uid && f.onField && alive(f)).reduce((s, f) => s + f.models.filter((m) => u.models.some((q) => baseDist(q, u.base, m, f.base) <= 6 + 1e-6)).length, 0)
  return n >= 7
}

/** 흡수: 4″ 안 아군 유닛 모형 1기를 없애 BM 1 (가장 값싼 모형) */
export function consumeFodder(game: Game, u: Unit): Unit | null {
  if (!hasAbility(u, 'Consume')) return null
  const c = game.units.filter((f) => f.side === u.side && f.uid !== u.uid && f.onField && alive(f) && within(u, f, 4))
  // 구조물(점수 0)은 먹이로 마지막에
  const rank = (x: Unit) => (hasAbility(x, 'Structure') ? 999 : modelPts(x))
  return [...c].sort((a, b) => rank(a) - rank(b) || fodderValue(a) - fodderValue(b) || b.models.length - a.models.length)[0] ?? null
}

export function removeOneModel(game: Game, uid: string): Game {
  const u = getUnit(game, uid)
  const models = u.models.slice(0, -1)
  return updateUnit(game, uid, { models, onField: models.length > 0, lastModels: models.length ? undefined : u.models, damage: models.length ? u.damage : 0 })
}

