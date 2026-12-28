/**
 * 프로토스 능력 (그림자·사이오닉 폭풍·역장·공허의 감옥 토큰, 갑충탄, 대군주 알라라크 등). 카드 문장을 능력 id별로 코드로 옮긴다.
 */
import { carriesRelic, markerLive } from './missions'
import { roleOf } from './roles'
import { damageValue, expectedMeleeIfEngaged } from './ai'
import { withDamageSource } from './damageLog'
import { engineRng } from './rng'
import type { Rule, WeaponProfile } from '../types'
import { CONTROL_RANGE, MARKER_BASE, addLog, contestsMarkers, currentSupply, getUnit, indicatorDeploy, updateUnit, weaponCanTarget, weaponsFor } from './game'
import { alive, baseDist, chargePlacement, hasTag, immobile, isEngaged, isFlying, speedOf, unitDist, engagedWith } from './geometry'
import { applyDirectDamage, chargeOdds, chargeProblem, damageLogged, hitsLogged, rangedTargetProblem } from './attack'
import { coverage } from './template'
import {
  addBoost,
  aiPlaceTarget,
  CONTACT_WITHIN,
  addFlag,
  cardById,
  enemies,
  pickEnemies,
  pickFriends,
  hasAbility,
  hasFlag,
  hasStatus,
  enemyNonLethal,
  pickProblem,
  sizeOf,
  summonUnit,
  summonNextTo,
  threatNear,
  guardsHero,
  timedLife,
  TOKEN_R,
  withStatus,
  within,
  type ActiveHandler,
  type SummonPick,
} from './abilities'
import { addToken, lungeMove, modelPts, spotNear, tokenDist } from './zerg'
import { LONG_TOKEN, longDist, segTokenDist } from './tokenShape'
import { forceWallSpot, longPickProblem, longToken, pushWallSpot, pushWallTo } from './barrierAi'
import { boundR } from './shape'
import type { Game, Side, Token, Unit } from './types'
import { aiParam } from './aiParams'

const isMelee = (w: WeaponProfile) => w.stat.rng === 'E'

/* ───────── 대군주 (알라라크) ───────── */

/** 아군이 잃은 인구수 합: 유닛마다 처음 인구수 − 현재 인구수 */
export function lostSupply(game: Game, side: string): number {
  return game.units
    .filter((u) => u.side === side && !hasAbility(u, 'Timed Life'))
    .reduce((n, u) => {
      const first = currentSupply({ ...u, models: Array.from({ length: u.maxModels ?? u.models.length }, (_, i) => u.models[i] ?? { id: -i, x: 0, y: 0 }) })
      return n + Math.max(0, first - currentSupply(u))
    }, 0)
}
const highlord = (game: Game, u: Unit) => (hasAbility(u, "Highlord of the Tal'darim") ? lostSupply(game, u.side) : 0)
/** 강화됨 (Empowered): 잃은 인구수 6 이상 */
export const empowered = (game: Game, u: Unit) => highlord(game, u) >= 6

/* ───────── 무기 ───────── */

export function protossWeapon(game: Game, att: Unit, tgt: Unit | null, w: WeaponProfile, stat: WeaponProfile['stat'], note: (ko: string, en: string) => void): WeaponProfile['stat'] {
  let s = stat
  // 같은 이름 키워드는 숫자가 큰 쪽만 (10.1, FAQ). 전에는 덮어써서 신속한 타격 정밀(2)이 사이오닉 존재감 정밀(1)로 줄었다 (2026-12-26)
  const num = (x?: string) => Number((x ?? '').match(/\d+/)?.[0] ?? 0)
  const kw = (name: string, suffix?: string) => {
    const old = s.keyword.find((k) => k.name === name)
    if (old && num(old.suffix) >= num(suffix)) return
    s = { ...s, keyword: [...s.keyword.filter((k) => k.name !== name), suffix ? { name, suffix } : { name }] }
  }
  const ab = (id: string) => hasAbility(att, id)
  if (ab('Guidance') && w.id === 'Glaive Cannon') kw('ANTI-EVADE', '(2)')
  if (tgt) {
    // 사이오닉 존재감: 아군 사도의 그림자 토큰 4″ 안 적을 노리면 정밀(1)
    if ((game.tokens ?? []).some((t) => t.kind === 'shade' && t.side === att.side && tokenDist(tgt, t) <= 4 + 1e-6 && game.units.some((o) => o.uid === t.owner && hasAbility(o, 'Psionic Presence')))) {
      kw('PRECISION', '(1)')
      note('사이오닉 존재감: 그림자 4″ 안이라 정밀(1)', 'Psionic Presence: PRECISION (1)')
    }
    if (ab('Fury Unyielding') && !isMelee(w) && game.config.markers.some((mk) => tokenDist(att, mk) <= 3 && tokenDist(tgt, mk) <= 3)) {
      kw('CRITICAL HIT', '(1)')
      note('굽히지 않는 분노: 같은 마커 3″ 안이라 치명타(1)', 'Fury Unyielding: CRITICAL HIT (1)')
    }
    if (ab('For the Ancients') && !isMelee(w) && !within(att, tgt, 8)) {
      kw('PRECISION', '(1)')
      note('고대인을 위하여: 8″ 밖이라 정밀(1)', 'For the Ancients: PRECISION (1)')
    }
    if (ab('Titan Killers') && isMelee(w) && sizeOf(tgt) >= 3) {
      s = { ...s, dmg: 2 }
      note('거인 사냥꾼: 크기 3 이상이라 피해 2', 'Titan Killers: Damage 2')
    }
    if (ab('We Stand as One') && isMelee(w) && engagedWith(game, tgt).some((f) => f.side === att.side && f.uid !== att.uid)) {
      kw('PRECISION', '(2)')
      note('우리는 하나: 다른 아군과 교전 중인 대상이라 정밀(2)', 'We Stand as One: PRECISION (2)')
    }
    if (ab('Fury of the Nerazim') && w.id === 'Particle Disruptors' && tgt.activated) {
      kw('INSTANT')
      note('네라짐의 분노: 이미 활성화한 대상이라 반응 불가', 'Fury of the Nerazim: INSTANT')
    }
    if (isMelee(w) && att.gameUsed?.includes(`Sentenced to Death:${tgt.uid}`)) {
      kw('CRITICAL HIT', '(2)')
      note('사형 선고: 치명타(2)', 'Sentenced to Death: CRITICAL HIT (2)')
    }
  }
  if (highlord(game, att) >= 4) {
    kw('INSTANT')
    note('탈다림의 대군주: 잃은 인구수 4 이상이라 반응 불가', "Highlord of the Tal'darim: INSTANT")
  }
  return s
}

/* ───────── 회피·은신 ───────── */

export function protossEvade(game: Game, tgt: Unit, kind: 'ranged' | 'melee' | 'impact'): Rule | null {
  if (hasAbility(tgt, 'Nimble')) return { ko: '민첩함: 언제나 회피 굴림을 해요.', en: 'Nimble: always may Evade.' }
  if (kind === 'impact') return null
  if (hasFlag(tgt, 'Farsight')) return { ko: '원시안: 이번 라운드 모든 공격에 회피 굴림을 해요.', en: 'Farsight: may Evade every attack this Round.' }
  if (hasAbility(tgt, 'Precognition') && game.phase === 'combat') return { ko: '예지: 모든 공격에 회피 굴림을 해요.', en: 'Precognition: may Evade every attack.' }
  return null
}

/** 네라짐 원시안: 아군 그림자 토큰 6″ 안의 적은 은신을 잃는다 */
export function shadeDetects(game: Game, u: Unit): boolean {
  return (game.tokens ?? []).some((t) => t.kind === 'shade' && t.side !== u.side && tokenDist(u, t) <= 6 + 1e-6 && game.units.some((o) => o.uid === t.owner && hasAbility(o, 'Nerazim Farsight')))
}

/** 공허의 감옥: 표지 2″ 안의 적은 속도(2) 약화 */
export function voidPrisonSlow(game: Game, u: Unit): number {
  return (game.tokens ?? []).some((t) => t.kind === 'voidPrison' && t.side !== u.side && tokenDist(u, t) <= 2 + 1e-6) ? 2 : 0
}

/** 수호 방패: 4″ 안 아군을 노리는 원거리 공격은 주사위 1개 적게 */
export function guardianShield(game: Game, tgt: Unit): boolean {
  return game.units.some((s) => s.side === tgt.side && s.onField && alive(s) && hasFlag(s, 'Guardian Shield') && unitDist(s, tgt) <= 4 + 1e-6)
}

/** 충격 주사위 추가: 아이어를 위하여 (모형마다 +1), 대군주 (잃은 인구수 2 이상이면 3개 더) */
export function extraImpactDice(game: Game, u: Unit): { perModel: number; flat: number } {
  return { perModel: hasAbility(u, 'My Life for Aiur') ? 1 : 0, flat: highlord(game, u) >= 2 ? 3 : 0 }
}

/* ───────── 역장 ───────── */

/** 사이오닉 번개 피해 1의 값어치 (모형 1기 값 ÷ 모형 체력, 25광물 = 1) */
export const lightningWorth = (x: Unit) => modelPts(x) / Math.max(1, x.card.stat.hp + (x.card.stat.shld ?? 0)) / 25

/** 크기 2 이하 유닛은 역장을 가로지르지 못한다. 대표 모형 경로(직선)가 역장 토큰을 지나면 막힌다 */
export function forceFieldBlocks(game: Game, unit: Unit, from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  if (sizeOf(unit) >= 3) return false
  return crossed(game, unit, from, to).length > 0
}
function crossed(game: Game, unit: Unit, from: { x: number; y: number }, to: { x: number; y: number }) {
  return (game.tokens ?? []).filter((t) => t.kind === 'forceField' && segTokenDist(t, from, to) < unit.base.a)
}
/** 크기 3 이상 모형이 넘어가면 역장은 치운다 */
export function crushForceFields(game: Game, unit: Unit, from: { x: number; y: number }, to: { x: number; y: number }): Game {
  if (sizeOf(unit) < 3) return game
  const gone = crossed(game, unit, from, to)
  if (!gone.length) return game
  return { ...game, tokens: (game.tokens ?? []).filter((t) => !gone.includes(t)) }
}

/* ───────── 단계 종료 시 ───────── */

/** 사이오닉 폭풍: 각 단계 종료 시 토큰 중심의 폭발 템플릿. 덮인 유닛마다 3 + 덮인 모형 수만큼 굴려 need 이상마다 이동: 비살상 1, 공세: 피해 1 */
export function resolveStorms(game: Game, phase: 'movement' | 'assault'): Game {
  let g = game
  for (const t of (game.tokens ?? []).filter((x) => x.kind === 'psionicStorm')) {
    for (const c of coverage(g, { kind: 'BT', x: t.x, y: t.y }, false)) {
      const src = t.owner
      const dice = Array.from({ length: 3 + c.n }, () => Math.floor(engineRng() * 6) + 1)
      const hits = dice.filter((v) => v >= (t.need ?? 5)).length
      if (!hits) {
        g = addLog(g, t.side, `사이오닉 폭풍 → ${c.unit.card.name.ko}: ${dice.join(' ')} → 효과 없음`, `Psionic Storm → ${c.unit.card.name.en}: ${dice.join(' ')} → nothing`)
        continue
      }
      if (phase === 'movement') {
        const r = enemyNonLethal(g, c.unit.uid, hits, t.side)
        g = addLog(r.game, t.side, `사이오닉 폭풍 → ${c.unit.card.name.ko}: ${dice.join(' ')} → 비살상 피해 ${r.x}${r.note.ko}`, `Psionic Storm → ${c.unit.card.name.en}: ${dice.join(' ')} → NON-LETHAL ${r.x}${r.note.en}`)
      } else {
        g = addLog(g, t.side, `사이오닉 폭풍 → ${c.unit.card.name.ko}: ${dice.join(' ')} → 피해 ${hits}`, `Psionic Storm → ${c.unit.card.name.en}: ${dice.join(' ')} → ${hits} damage`)
        g = withDamageSource(src, () => damageLogged(g, c.unit.uid, hits, { ko: '사이오닉 폭풍', en: 'Psionic Storm' }, t.side))
      }
    }
  }
  return g
}

/** 라운드 종료 시: 셔틀 표지 옆에 전개 */
export function resolveShuttles(game: Game): Game {
  let g = game
  for (const t of (game.tokens ?? []).filter((x) => x.kind === 'shuttle' && x.owner)) {
    const u = g.units.find((x) => x.uid === t.owner)
    if (!u || u.onField || !alive(u)) continue
    // 표지와 베이스 접촉, 겹치지 않게 (막히면 전개하지 못한다)
    const models = indicatorDeploy(g, u, t)
    if (!models) continue
    g = updateUnit(g, u.uid, { models, onField: true })
    g = addLog(g, u.side, `셔틀: ${u.card.name.ko} 전개`, `Shuttle: ${u.card.name.en} deploys`)
  }
  return g
}

/* ───────── 활성 능력 ───────── */

const bioFriends = (g: Game, u: Unit, d: number) => pickFriends(g, u).filter((f) => f.uid !== u.uid && hasTag(f, 'Biological') && within(u, f, d))
/** 알라라크 능력의 제물: 가장 값싼 아군 생체 유닛 */
const victim = (g: Game, u: Unit) => [...bioFriends(g, u, 8)].sort((a, b) => a.card.stat.hp * a.models.length - b.card.stat.hp * b.models.length)[0]

/**
 * 그림자 토큰 자리 (자동 상대). 라운드 종료 시(점수 계산 뒤) 그 자리로 옮겨 다음 라운드를 거기서 시작한다.
 * 사용자 테스트 판 2026-12-20: '기왕 쓸 거면 의미 있게'. 가까운 적 쪽 몇 걸음처럼 걸어서도 되는 자리에는 쓰지 않는다.
 * 의미 있는 경우만 자리를 내고, 없으면 null (쓰지 않는다):
 *  - 마커: 우리 것이 아니고 아군이 넉넉히 경합하지 않는 마커인데 걸어서는 이번에 닿지 않고, 그림자로 옮기면 다음 라운드 이동으로 닿는다
 *  - 빠지기: 다친 유닛이 적 위협 안에 있을 때, 모든 적에게서 멀리 (14″ 넘게) 빠지는 자리
 *  - 기습: 뒤에 선 적 지원형·포병형 유닛 곁 (다음 라운드에 바로 덮친다)
 * 어느 경우든 걸어서 가는 것보다 이속 + 2″ 넘게 더 가야 의미가 있다
 */
export function shadeSpot(g: Game, u: Unit, range: number): { x: number; y: number; value: number; why: 'marker' | 'escape' | 'strike' } | null {
  const lead = u.models[0]
  const speed = speedOf(u, g) ?? 0
  const d2 = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y)
  const ok = (p: { x: number; y: number }) => tokenDist(u, p) + TOKEN_R * 2 <= range + 1e-6
  const toward = (goal: { x: number; y: number }, stop: number) => {
    const d = d2(lead, goal) || 1
    const step = Math.min(range - TOKEN_R * 2, d - stop)
    return spotNear(g, { x: lead.x + ((goal.x - lead.x) / d) * step, y: lead.y + ((goal.y - lead.y) / d) * step }, ok, 4)
  }
  const supplyNear = (side: 'A' | 'B', p: { x: number; y: number }, r: number) =>
    g.units
      .filter((x) => x.side === side && x.uid !== u.uid && x.onField && alive(x) && x.models.length && contestsMarkers(x) && x.models.some((m) => d2(m, p) <= r))
      .reduce((n, x) => n + currentSupply(x), 0)
  const foeSide = u.side === 'A' ? 'B' : 'A'
  const foes = enemies(g, u)
  const cands: { x: number; y: number; value: number; why: 'marker' | 'escape' | 'strike' }[] = []
  const jump = (goal: { x: number; y: number }, at: { x: number; y: number }) => d2(lead, goal) - d2(at, goal) >= speed + 2
  for (const mk of g.config.markers.filter((m) => markerLive(g, m.n))) {
    const held = g.markerControl[mk.n]
    if (held === u.side || d2(lead, mk) <= speed + CONTROL_RANGE + 1) continue
    const foe = supplyNear(foeSide, mk, CONTROL_RANGE + 3)
    const mine = supplyNear(u.side, mk, CONTROL_RANGE + 1)
    if (mine > foe + 1) continue
    const value = 3 + (held ? 1 : 0) - 0.4 * foe - 0.4 * mine
    const at = value > 0 ? toward(mk, 0.5) : null
    if (at && jump(mk, at) && d2(at, mk) <= speed + CONTROL_RANGE) cands.push({ ...at, value, why: 'marker' })
  }
  const hurt = u.damage > 0 || (u.maxModels ?? u.models.length) > u.models.length
  if (hurt && foes.length && threatNear(g, u, 10)) {
    const cx = foes.reduce((n, e) => n + e.models[0].x, 0) / foes.length
    const cy = foes.reduce((n, e) => n + e.models[0].y, 0) / foes.length
    const away = { x: lead.x + (lead.x - cx) * 10, y: lead.y + (lead.y - cy) * 10 }
    const at = toward(away, 0)
    const near = (p: { x: number; y: number }) => Math.min(...foes.flatMap((e) => e.models.map((m) => d2(m, p))))
    if (at && near(at) >= 14 && near(at) - near(lead) >= speed + 2) cands.push({ ...at, value: 2, why: 'escape' })
  }
  for (const e of foes) {
    const role = roleOf(e.card).role
    if (role !== 'support' && role !== 'artillery') continue
    const at = toward(e.models[0], 4)
    if (at && jump(e.models[0], at) && d2(at, e.models[0]) <= speed + 3) cands.push({ ...at, value: 1.5, why: 'strike' })
  }
  return cands.map((c) => ({ ...c, value: c.value - 0.05 * d2(lead, c) })).sort((a, b) => b.value - a.value)[0] ?? null
}

/**
 * 갑충탄을 쓰는 돌격 확률 문턱 (게임당 1회라 아깝다). 사용자 2026-12-28: 80%를 보장할 때만 쏜다 (전엔 25%라 헛방이 많아 '멍청하다'는 피드백).
 * 돌격 거리는 D6 하나라 실제로는 83% 이상 (5″ 남짓 더 가까워야) 쏜다. 공성 측량 5″를 더해 80%가 되면 그 PE를 공세 단계까지 남겨 둔다 (cardPlan.ts)
 */
export const scarabBar = (side: Side) => aiParam(side, 'scarabP')
/** 공성 측량을 믿고 쏜 갑충탄 깃발: 공세 단계까지 PE 1을 남겨 둔다 */
export const NEED_TRI = 'needTri'
/** 갑충탄 소환 능력 */
export const SCARAB_IDS = ['Scarab', 'Solarite Scarab', 'Phasing Scarab']

/**
 * 아케이드 리버: 이번 라운드에 갑충탄을 이미 날렸거나 더 날릴 수 없는 갑충탄 부모 (리버).
 * 갑충탄은 부모가 전장에 없으면 혼자 활성화한다(11장 SUMMON). 남아서 할 일은 마커 장악·약한 근접뿐이라 빼낼 만하다
 */
export function scarabSpent(g: Game, u: Unit): boolean {
  if (!SCARAB_IDS.some((id) => hasAbility(u, id))) return false
  if (g.units.some((x) => x.onField && alive(x) && x.flags?.includes(`parent:${u.uid}`))) return true
  // 아직 쏠 갑충탄이 남았으면(안 쓴 능력, 이번 라운드 초소형 공장) 남아서 쏜다
  const used = u.gameUsed ?? []
  if (SCARAB_IDS.some((id) => hasAbility(u, id) && (!used.includes(id) || (id === 'Scarab' && hasFlag(u, 'Microfactory'))))) return false
  // 초소형 공장(PE 2)으로 이번 라운드에 다시 쏠 만하면 먼저 쏜다
  if (hasAbility(u, 'Microfactory') && used.includes('Scarab') && !hasFlag(u, 'Microfactory') && !u.activesUsed?.includes('Microfactory')) {
    const pe = (g.cards?.[u.side] ?? []).filter((c) => c.ready).reduce((n, c) => n + c.card.resource, 0)
    const aim = pe >= 2 && cardById('Scarab') ? scarabAim(g, u, 'Scarab', enemies(g, u).filter((e) => !isFlying(e))) : null
    if (aim && aim.p >= scarabBar(u.side)) return false
  }
  return true
}

type ScarabAim = { foe: Unit; p: number; v: number; tri: boolean; at?: { x: number; y: number }; also?: Unit }

/**
 * 갑충탄을 지금 소환하면 다음 공세 단계에 돌격으로 닿을 확률이 가장 높은 적 (가치 × 확률).
 * 소환 → 바로 이동(속도만큼) → 공세 단계: 공성 측량 5″ (자원 1이 있으면) → 돌격 속도 + 1D6.
 * 아직 이동하지 않은 적은 그 사이에 멀어질 수 있어 반으로 친다 (사람은 2″ 폭발 범위를 보고 피한다).
 * 두 적 사이로 보내 둘 중 하나에는 닿게 하는 자리도 본다 (사용자 2026-12-28: 한 적이 늦게 활성화해 피하더라도 다른 적을 친다).
 * 그 자리의 확률 = 1 − (둘 다 못 닿을 확률), 가치 = 더 값진 적부터 노리고 못 닿으면 다른 적.
 */
function scarabAim(g: Game, u: Unit, cardId: string, ground: Unit[]): ScarabAim | null {
  const cp = (g.cards?.[u.side] ?? []).filter((c) => c.ready).reduce((n, c) => n + c.card.resource, 0)
  const tri = hasAbility(u, 'Siege Triangulation') && cp >= 1
  const bar = scarabBar(u.side)
  let best: ScarabAim | null = null
  // 가장 비싼 적(영웅 ×2, 서포터 ×1.5)이 ×1.5, 싼 적일수록 ×0.5 쪽으로
  const prio = (e: Unit) => modelPts(e) * e.models.length * (e.card.type === 'Hero' ? 2 : 1) * (roleOf(e.card).role === 'support' ? 1.5 : 1)
  const top = Math.max(1, ...ground.map(prio))
  /** 갑충탄을 to 쪽에 소환해 그쪽으로 이동시킨 판 */
  const launch = (to: { x: number; y: number }, lunge: string | { x: number; y: number }) => {
    const before = new Set(g.units.map((x) => x.uid))
    const g1 = summonNextTo(g, cardId, u.uid, to)
    const sc = g1.units.find((x) => !before.has(x.uid))
    return sc ? { g1: lungeMove(g1, sc.uid, lunge), sid: sc.uid } : null
  }
  /** 그 자리에서 e에 닿을 확률: 공성 측량 없이, 있으면 (공성 측량은 그냥으로 문턱에 못 미칠 때만 믿는다, 사용자 2026-12-28 '필요하면') */
  const odds = (g1: Game, sid: string, e: Unit) => {
    const bare = chargeOdds(g1, getUnit(g1, sid), e).p
    let p = bare
    if (tri && p < bar) {
      const g2 = lungeMove(g1, sid, e.uid, 5)
      p = Math.max(p, chargeOdds(g2, getUnit(g2, sid), e).p)
    }
    // 아직 이동하지 않은 적은 그 사이에 멀어질 수 있다: 이동 단계에는 이미 활성화한 적만 확실히 노린다
    // 공성 모드·못 움직이는 유닛·교전 중인 적은 비켜 갈 수 없어 그대로 친다 (리버로 공성 전차 저격, 사용자 2026-12-27)
    const half = !e.activated && g.phase === 'movement' && !immobile(e) && !(e.statuses ?? []).includes('SIEGE MODE') && !isEngaged(g, e)
    // 확실히 잡아야 할 고가치 유닛 먼저 (사용자 2026-12-27: 리버로 공성 전차·영웅 같은 핵심 유닛 저격):
    // 터졌을 때의 기대 피해 가치 × 대상 우선순위 (사용자 2026-12-25: 광물을 많이 쓴 유닛, 영웅, 서포터 먼저)
    const w = weaponsFor(getUnit(g1, sid), 'Combat')[0]
    const hit = w ? damageValue(e, expectedMeleeIfEngaged(getUnit(g1, sid), e, w, g1)) : 0
    const k = half ? 0.5 : 1
    return { bare: bare * k, p: p * k, worth: (0.2 + hit) * (0.5 + prio(e) / top) }
  }
  const near = ground.filter((e) => within(u, e, 22))
  for (const e of near) {
    const l = launch(e.models[0], e.uid)
    if (!l) continue
    const o = odds(l.g1, l.sid, e)
    const v = o.p * o.worth
    if (o.p > 0 && (!best || v > best.v)) best = { foe: e, p: o.p, v, tri: o.p > o.bare + 1e-9 }
  }
  // 두 적 사이: 한 적만으로는 문턱에 못 미칠 때 (돌격 속도 + 6″ 두 배 안에 붙어 있는 짝)
  if ((!best || best.p < bar) && aiParam(u.side, 'scarabPair') > 0)
    for (let i = 0; i < near.length; i++)
      for (let j = i + 1; j < near.length; j++) {
        const [e1, e2] = [near[i], near[j]]
        if (unitDist(e1, e2) > 18) continue
        const at = { x: (e1.models[0].x + e2.models[0].x) / 2, y: (e1.models[0].y + e2.models[0].y) / 2 }
        const l = launch(at, at)
        if (!l) continue
        const [a, b] = [odds(l.g1, l.sid, e1), odds(l.g1, l.sid, e2)]
        const p = 1 - (1 - a.p) * (1 - b.p)
        const bare = 1 - (1 - a.bare) * (1 - b.bare)
        if (p <= 0) continue
        const [hi, lo] = a.worth >= b.worth ? [a, b] : [b, a]
        const v = hi.p * hi.worth + (1 - hi.p) * lo.p * lo.worth
        // 문턱을 넘기는 짝이 한 적만 노리는 것보다 낫다 (문턱 밑은 아예 안 쏜다)
        const better = !best || (p >= bar && best.p < bar) || ((p >= bar) === (best.p >= bar) && v > best.v)
        if (better) best = { foe: a.worth >= b.worth ? e1 : e2, also: a.worth >= b.worth ? e2 : e1, p, v, tri: p > bare + 1e-9, at }
      }
  return best
}

/**
 * 이 자리(지금 전장에 있는 자리)에서 쏠 수 있는 갑충탄으로 노릴 값 (돌격 확률 × 대상 우선순위). 쏠 만한 대상이 없으면 0.
 * 아케이드 리버의 전개 자리 고르기에 쓴다 (사용자 2026-12-27: 그럴 만한 상황을 계산)
 */
export function scarabStab(g: Game, u: Unit): number {
  const used = u.gameUsed ?? []
  const ids = SCARAB_IDS.filter((id) => hasAbility(u, id) && !used.includes(id) && cardById(id))
  if (!ids.length) return 0
  const ground = enemies(g, u).filter((e) => !isFlying(e))
  let best = 0
  for (const id of ids) {
    const aim = scarabAim(g, u, id, ground)
    if (aim && aim.p >= scarabBar(u.side)) best = Math.max(best, aim.v)
  }
  return best
}

function scarabActive(cardId: string): ActiveHandler {
  return (g, u, a) => {
    if (!cardById(cardId)) return []
    // 초소형 공장은 '갑충탄' 특수 능력만 다시 쓰게 한다 (태양석·위상 갑충탄은 따로인 게임당 1회 능력, 커뮤니티 제보 2026-12-22)
    if (u.gameUsed?.includes(a.id) && !(a.id === 'Scarab' && hasFlag(u, 'Microfactory'))) return []
    // 제한된 인공지능: 소환한 유닛이 남아 있으면 또 소환할 수 없다
    if (hasAbility(u, 'Limited Artificial Intelligence') && g.units.some((x) => x.onField && alive(x) && x.flags?.includes(`parent:${u.uid}`))) return []
    // 쓸 수 있는 때는 늘 내놓는다 (닿을 적이 없으면 자동 상대만 거의 고르지 않는다)
    const ground = enemies(g, u).filter((e) => !isFlying(e))
    const aim = scarabAim(g, u, cardId, ground)
    const foe = aim?.foe ?? ([...ground].sort((p, q) => unitDist(u, p) - unitDist(u, q))[0] as Unit | undefined)
    // 놓을 자리·보급품이 없으면 내놓지 않는다
    if (summonNextTo(g, cardId, u.uid, foe?.models[0]) === g) return []
    const name = cardById(cardId)!.name
    return [
      {
        summary: aim?.also
          ? { ko: `${name.ko} 소환 후 ${aim.foe.card.name.ko}·${aim.also.card.name.ko} 사이로 이동`, en: `SUMMON (${cardId}), then it moves between ${aim.foe.card.name.en} and ${aim.also.card.name.en}` }
          : foe
            ? { ko: `${name.ko} 소환 후 ${foe.card.name.ko} 쪽으로 이동`, en: `SUMMON (${cardId}), then it moves towards ${foe.card.name.en}` }
            : { ko: `${name.ko} 소환`, en: `SUMMON (${cardId})` },
        // 게임당 1회라 아깝다 (사용자 2026-12-24: AI 갑충탄이 한 번도 안 맞음): 다음 공세 단계에 돌격으로 닿을 만할 때 쓴다
        weight: aim && aim.p >= scarabBar(u.side) ? 0.6 + 1.6 * aim.p : 0.02,
        apply: (g0: Game) => {
          const before = new Set(g0.units.map((x) => x.uid))
          let g1 = summonNextTo(g0, cardId, u.uid, aim?.at ?? foe?.models[0])
          const sc = g1.units.find((x) => !before.has(x.uid))
          if (!sc) return g0
          if (aim?.at) g1 = lungeMove(g1, sc.uid, aim.at)
          else if (foe) g1 = lungeMove(g1, sc.uid, foe.uid)
          if (aim?.tri && aim.p >= scarabBar(u.side)) g1 = addFlag(g1, sc.uid, NEED_TRI)
          return updateUnit(g1, u.uid, { gameUsed: [...(getUnit(g1, u.uid).gameUsed ?? []), a.id], flags: a.id === 'Scarab' ? getUnit(g1, u.uid).flags?.filter((f) => f !== 'Microfactory') : getUnit(g1, u.uid).flags })
        },
        pick: {
          does: { ko: `${name.ko} 소환 후 바로 이동`, en: `SUMMON (${cardId}), then it may Move` },
          cardId,
          // 소환: 대표 모형은 부모 유닛과 베이스가 닿게 (SUMMON). 떨어진 곳을 눌러도 닿는 자리로 당긴다
          near: { units: [u.uid], within: CONTACT_WITHIN },
          apply: (g0: Game, p: { x: number; y: number }) => {
            const before = new Set(g0.units.map((x) => x.uid))
            let g1 = summonUnit(g0, cardId, u.side, p, 0, u.uid)
            const sc = g1.units.find((x) => !before.has(x.uid))
            if (!sc) return g0
            // 사람이 둔다: 이어지는 이동도 사람이 판에서 고른다 (자리는 다음 'move' free 명령, 속도만큼)
            g1 = updateUnit(g1, sc.uid, { freeMove: speedOf(sc, g1) })
            return updateUnit(g1, u.uid, { gameUsed: [...(getUnit(g1, u.uid).gameUsed ?? []), a.id], flags: a.id === 'Scarab' ? getUnit(g1, u.uid).flags?.filter((f) => f !== 'Microfactory') : getUnit(g1, u.uid).flags })
          },
        },
      },
    ]
  }
}

function forceField(n: number): ActiveHandler {
  return (g, u) => {
    // 적과 우리 사이, 적에 가까이 (8″ 안)
    const foe = [...enemies(g, u).filter((e) => !isFlying(e) && sizeOf(e) <= 2)].sort((p, q) => unitDist(u, p) - unitDist(u, q))[0]
    // 사람은 8″ 안 빈자리를 직접 고른다 (가까운 적이 없어도 쓸 수 있다)
    const put = (g0: Game, p: { x: number; y: number }) => addToken(g0, { kind: 'forceField', side: u.side, x: p.x, y: p.y, owner: u.uid })
    const pick: SummonPick = { does: { ko: '8″ 안에 역장: 크기 2 이하 유닛은 지나갈 수 없음', en: 'Force Field within 8″: Size 2 or less cannot move through' }, token: { r: TOKEN_R, name: { ko: '역장', en: 'Force Field' } }, near: { units: [u.uid], within: 8 }, awayFrom: -1, apply: put }
    if (!foe || !within(u, foe, 16)) {
      const p = spotNear(g, u.models[0], (q) => tokenDist(u, q) + TOKEN_R * 2 <= 8 + 1e-6, 8)
      return p ? [{ summary: { ko: '8″ 안에 역장 토큰 (크기 2 이하는 못 지나감)', en: 'Force Field token within 8″' }, weight: 0.03, apply: (g0: Game) => put(g0, p), pick }] : []
    }
    const a = u.models[0]
    const b = foe.models[0]
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const ux = (b.x - a.x) / d
    const uy = (b.y - a.y) / d
    const fits = (q: { x: number; y: number }) => tokenDist(u, q) + TOKEN_R * 2 <= 8 + 1e-6
    // 사이오닉 번개(태사다르, 사용자 2026-12-18): 방벽을 적에게 바짝 붙여 깔고 공세 단계에 번개를 친다
    const lightning = hasAbility(u, 'Psi Lightning')
    const touch = lightning ? spotNear(g, { x: b.x - ux * (foe.base.a + TOKEN_R + 0.4), y: b.y - uy * (foe.base.a + TOKEN_R + 0.4) }, (q) => fits(q) && tokenDist(foe, q) <= 1.5, 3) : null
    // 이미 이 유닛이 깐 역장이 있으면 그 옆에 이어 깔아 벽을 넓힌다 (파수기 역장 투사기: 두 개로 접근로·사선 차단)
    const mine = (g.tokens ?? []).filter((t) => t.kind === 'forceField' && t.owner === u.uid)
    const last = mine[mine.length - 1]
    const chain = !touch && last ? last : null
    const at = touch ?? (chain ? { x: chain.x - uy * (TOKEN_R * 2 + 0.3), y: chain.y + ux * (TOKEN_R * 2 + 0.3) } : { x: a.x + ux * Math.min(6, d / 2), y: a.y + uy * Math.min(6, d / 2) })
    const where = touch ? '바로 앞' : chain ? '앞 (앞서 깐 역장 옆)' : '앞'
    return [
      {
        summary: { ko: `${foe.card.name.ko} ${where}에 역장 토큰 ${n}개 (크기 2 이하는 못 지나감)`, en: `${n} Force Field token(s) ${touch ? 'against' : 'before'} ${foe.card.name.en}` },
        weight: touch ? 1.4 : foe.activated ? 0.2 : chain ? 1.1 : 0.8,
        apply: (g0: Game) => {
          let g1 = g0
          for (let i = 0; i < n; i++) {
            const want = i ? { x: at.x - uy * 1.3, y: at.y + ux * 1.3 } : at
            const p = spotNear(g1, want, (q) => fits(q) && (!touch || tokenDist(foe, q) <= 2), 3) ?? (touch ? spotNear(g1, want, fits, 3) : null)
            if (p) g1 = put(g1, p)
          }
          return g1
        },
        pick,
      },
    ]
  }
}

function placeAbility(range: number): ActiveHandler {
  return (g, u) =>
    isEngaged(g, u) ? [] : [{ summary: { ko: `배치(${range})`, en: `PLACE (${range})` }, weight: threatNear(g, u, range + 10) ? 1 : 0.4, apply: (g0: Game) => g0, place: { unit: u.uid, range } }]
}

/** 열성의 원을 쓸 수 있는지: 공세 단계, 아직 활성화하지 않음, 이번 라운드에 아직 안 씀 */
export function zealousRoundOk(g: Game, v: Unit): boolean {
  return g.phase === 'assault' && hasAbility(v, 'Zealous Round') && !v.activated && !v.reactionsUsed?.includes('Zealous Round')
}

/** 열성의 원: 피해 2를 0으로 줄이고 활성화 마커를 뒤집는다 */
export function applyZealousRound(g: Game, uid: string): Game {
  const v = getUnit(g, uid)
  const g1 = updateUnit(g, uid, { activated: true, reactionsUsed: [...(v.reactionsUsed ?? []), 'Zealous Round'] })
  return addLog(g1, v.side, `반응: ${v.card.name.ko} · 열성의 원 — 피해 2 → 0, 활성화한 것으로 침`, `Reaction: ${v.card.name.en} · Zealous Round — 2 Damage → 0, counts as Activated`)
}

/**
 * 알라라크의 제물 여유 (사용자 2026-12-22: 알라라크를 최대한 보호하고 알라라크가 딜을 넣는다).
 * 8″ 안 생체 아군이 피해 2를 몇 번 더 받아 줄 수 있는지. 위협받는 알라라크는 이것을 제물(피해 -2) 몫으로 남겨 둔다
 */
export function sacrificeReserve(g: Game, u: Unit): number {
  return bioFriends(g, u, 8).reduce((n, f) => n + Math.floor((f.models.length * f.card.stat.hp - f.damage) / 2), 0)
}

/** 알라라크: 아군 생체 유닛에 피해 2를 주고 효과 */
function alarak(effect: (g: Game, u: Unit, emp: boolean) => { ko: string; en: string; weight: number; apply: (g: Game) => Game; place?: number; urgent?: boolean } | null): ActiveHandler {
  return (g, u) => {
    const v = victim(g, u)
    if (!v) return []
    const emp = empowered(g, u)
    const e = effect(g, u, emp)
    if (!e) return []
    return [
      {
        target: v.uid,
        summary: { ko: `${v.card.name.ko}에 피해 2 · ${e.ko}`, en: `${v.card.name.en} suffers 2 Damage; ${e.en}` },
        // 위협받는데 제물 여유가 적으면 아껴 둔다 (자기 능력으로 동료를 다 깎으면 제물이 없어 알라라크가 먼저 죽는다)
        weight: (e.weight - 2 / Math.max(1, v.card.stat.hp) * 0.5) * (!e.urgent && (threatNear(g, u, 14) || isEngaged(g, u)) ? Math.min(1, Math.max(0, (sacrificeReserve(g, u) - 2) / 4)) : 1),
        apply: (g0: Game) => e.apply(applyDirectDamage(g0, v.uid, 2).game),
        place: e.place ? { unit: u.uid, range: e.place } : undefined,
      },
      // 광전사 '열성의 원' (반응): 활성화하지 않은 채 피해를 받으면 활성화한 것으로 치고 최종 피해 -2
      ...(zealousRoundOk(g, v)
        ? [
            {
              target: v.uid,
              summary: { ko: `${v.card.name.ko}에 피해 2 → 열성의 원으로 0 (활성화 처리) · ${e.ko}`, en: `${v.card.name.en}: 2 Damage → 0 via Zealous Round (counts as Activated); ${e.en}` },
              weight: e.weight - 0.4,
              apply: (g0: Game) => e.apply(applyZealousRound(g0, v.uid)),
              place: e.place ? { unit: u.uid, range: e.place } : undefined,
            },
          ]
        : []),
    ]
  }
}

/**
 * 혈석 점멸로 그 적 쪽으로 배치할 가치: 그 적을 이번 공세 단계에 쏠 계획일 때만 (사용자 AI 평가 2026-12-22: '학살자 점멸은 대상을 공격할 계획일 때 써야지').
 * 그 적 쪽으로 곧장 배치(6)한 자리에서 원거리 무기로 노릴 수 있으면 쓴다. 노릴 수 없는 적 쪽으로는 (공중 대상 무기가 없는 등) 거의 쓰지 않는다
 */
function bloodshardWeight(g: Game, u: Unit, e: Unit): number {
  const at = aiPlaceTarget(g, u.uid, 6, e.uid)
  if (!at) return 0
  const moved: Unit = { ...u, models: at }
  const g1: Game = { ...g, units: g.units.map((x) => (x.uid === u.uid ? moved : x)) }
  const shoots = weaponsFor(moved, 'Assault').some((w) => w.stat.rng !== 'E' && !rangedTargetProblem(g1, moved, e, w))
  if (!shoots) return 0.02
  // 지금 지키는 마커(우리 것이거나 다투는 마커)에서 벗어나는 자리면 그 적을 쫓느라 마커를 버리는 셈: 그 적 쪽으로 가도 마커에 남을 때만
  const on = (ms: Unit['models']) => (mk: { x: number; y: number }) => ms.some((m) => baseDist(m, u.base, { x: mk.x, y: mk.y }, MARKER_BASE) <= CONTROL_RANGE)
  const held = contestsMarkers(u) ? g.config.markers.filter((mk) => markerLive(g, mk.n) && on(u.models)(mk)) : []
  if (held.length && !held.some(on(at))) return 0.2
  return 1.1
}

export const PROTOSS_ACTIVES: Record<string, ActiveHandler> = {
  'Psionic Transfer': (g, u) => {
    // 유물을 든 동안은 쓸 수 없다 (FAQ abilities-19)
    if (carriesRelic(g, u.uid)) return []
    const auto = shadeSpot(g, u, 12)
    const spot = auto ?? spotNear(g, u.models[0], (p) => tokenDist(u, p) + TOKEN_R * 2 <= 12 + 1e-6, 6)
    if (!spot) return []
    return [
      {
        summary: { ko: '12″ 안에 그림자 토큰 (라운드 종료 시 그 자리로 이동)', en: 'Set a Shade token within 12″ (move there at End of Round)' },
        // 의미 있는 자리가 없으면 자동 상대는 쓰지 않는다 (사람은 아무 데나 고를 수 있다)
        weight: auto && auto.value > 0 ? 0.8 : 0,
        apply: (g0: Game) => addToken(g0, { kind: 'shade', side: u.side, x: spot.x, y: spot.y, owner: u.uid }),
        pick: { does: { ko: '12″ 안에 그림자 토큰: 라운드 종료 시 유닛이 그 자리로 이동', en: 'Shade token within 12″: the Unit moves there at End of Round' }, token: { r: TOKEN_R, name: { ko: '그림자', en: 'Shade' } }, near: { units: [u.uid], within: 12, wholly: true }, awayFrom: -1, apply: (g0: Game, p: { x: number; y: number }) => addToken(g0, { kind: 'shade', side: u.side, x: p.x, y: p.y, owner: u.uid }) },
      },
    ]
  },
  'Resonating Glaives': (g, u, a) =>
    enemies(g, u).some((e) => within(u, e, 14))
      ? [{ summary: { ko: '파동 글레이브 타수 +1', en: 'Glaive Cannon gains BUFF RoA (1)' }, weight: 1, apply: (g0: Game) => addBoost(g0, u.uid, { name: a.name, weapons: ['Glaive Cannon'], roa: 1 }) }]
      : [],
  // 파괴 드론 3″ 안(공세 단계 끝에 명중 5(1))이면 빠져나가는 게 급하다: 교전 중이어도 질주로 벗어난다
  'Wrath of the Highlord': alarak((g, u, emp) => {
    const drone = (g.phase === 'movement' || g.phase === 'assault') && g.units.some((d) => d.side !== u.side && d.onField && alive(d) && d.card.abilities.some((a) => a.id === 'Have a Nice Day') && within(u, d, 3))
    return { ko: `${emp ? 6 : 4}″ 질주`, en: `${emp ? 6 : 4}″ Run`, weight: drone ? 1.5 : threatNear(g, u, 12) ? 0.6 : 0.1, urgent: drone, apply: (x) => addFlag(x, u.uid, 'runPlace'), place: emp ? 6 : 4 }
  }),
  'Destruction Wave': alarak((g, u, emp) => {
    const foe = [...pickEnemies(g, u).filter((e) => within(u, e, 8))].sort((p, q) => q.models.length - p.models.length)[0]
    if (!foe) return null
    const n = emp ? 6 : 4
    return {
      ko: `${foe.card.name.ko}에 명중 ${n}(1)`,
      en: `${foe.card.name.en} suffers HITS ${n} (1)`,
      weight: 1.2,
      apply: (x) => {
        return hitsLogged(x, foe.uid, n, 1, false, { ko: '파괴의 파동', en: 'Destruction Wave' }, u.side)
      },
    }
  }),
  // 이번 라운드에 칼을 휘두를 때만: 교전 중이거나, 공세 단계에 아직 활성화 전이고 돌격이 40% 이상 닿는 적이 있을 때 (써 놓고 가만히 있던 문제)
  'Empower Me': alarak((g, u, emp) =>
    isEngaged(g, u) || (g.phase === 'assault' && !u.activated && enemies(g, u).some((e) => within(u, e, 13) && !chargeProblem(g, u, e) && chargeOdds(g, u, e).p >= 0.4))
      ? { ko: `파멸의 칼날 타수 +${emp ? 6 : 4}`, en: `Bane Blades gain BUFF RoA (${emp ? 6 : 4})`, weight: 1.3, apply: (x) => addBoost(x, u.uid, { name: { ko: '내게 힘을', en: 'Empower Me' }, weapons: ['Bane Blades'], roa: emp ? 6 : 4 }) }
      : null,
  ),
  Feedback: (g, u) =>
    pickEnemies(g, u)
      .filter((e) => within(u, e, 8) && (hasTag(e, 'Mechanical') || hasTag(e, 'Psionic')) && e.card.abilities.some((a) => a.kind === 'rule' && (a.type === 'Active' || a.type === 'Reaction')))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko}: 이번 라운드 능력을 쓸 때마다 비살상 피해(3)`, en: `${e.card.name.en}: NON-LETHAL DAMAGE (3) after each Active/Reaction this Round` },
        weight: 0.7,
        apply: (g0: Game) => addFlag(g0, e.uid, 'Feedback'),
      })),
  'Psionic Storm': storm(5),
  'Psionic Gale': storm(4),
  Farsight: (g, u, a) =>
    pickFriends(g, u)
      .filter((f) => within(u, f, 12) && !hasFlag(f, a.id))
      .map((f) => ({ target: f.uid, summary: { ko: `${f.card.name.ko}: 이번 라운드 모든 공격에 회피 굴림`, en: `${f.card.name.en} may Evade all attacks this Round` }, weight: threatNear(g, f, 16) ? 0.4 + f.models.length * 0.1 : 0.1, apply: (g0: Game) => addFlag(g0, f.uid, a.id) })),
  'Path of Shadows': (g, u) =>
    hasFlag(u, 'hiddenUntilAction') || hasFlag(u, 'hiddenFresh')
      ? []
      : [
          {
            summary: { ko: '다른 행동을 할 때까지 은신', en: 'HIDDEN until it performs another action' },
            weight: threatNear(g, u, 16) ? 1 : 0.2,
            apply: (g0: Game) => addFlag(updateUnit(g0, u.uid, { statuses: withStatus(getUnit(g0, u.uid), 'HIDDEN', true) }), u.uid, 'hiddenFresh'),
          },
        ],
  // 다리 강화: 2″ 이동 행동 (행동 수에 안 셈). 배치(PLACE)가 아니라 이동이라 지형·틈을 따른다
  'Leg Enhancements': (g, u) =>
    isEngaged(g, u) ? [] : [{ summary: { ko: '2″ 이동 (행동 수에 안 셈)', en: '2″ Move (does not count as an action)' }, weight: threatNear(g, u, 12) ? 0.6 : 0.2, freeMove: 2, apply: (g0: Game) => g0 }],
  Charge: (g, u) =>
    !isEngaged(g, u) && enemies(g, u).some((e) => hasTag(e, 'Ground') && within(u, e, 14))
      ? [{ summary: { ko: '돌격 거리 2D6 중 높은 값', en: 'Charge Distance: roll 2D6, use the higher' }, weight: 1.3, apply: (g0: Game) => addFlag(g0, u.uid, 'Charge') }]
      : [],
  Microfactory: (g, u) => {
    if (!(u.gameUsed ?? []).includes('Scarab') || hasFlag(u, 'Microfactory')) return []
    // PE 2를 들여 다시 쏠 만큼 닿을 적이 있을 때만 (전엔 늘 1: 쏠 데 없이 PE만 쓰고 갑충탄을 헛 소환하기도)
    const childOut = hasAbility(u, 'Limited Artificial Intelligence') && g.units.some((x) => x.onField && alive(x) && x.flags?.includes(`parent:${u.uid}`))
    const aim = childOut || !cardById('Scarab') ? null : scarabAim(g, u, 'Scarab', enemies(g, u).filter((e) => !isFlying(e)))
    return [{ summary: { ko: '이번 라운드 갑충탄을 다시 쓸 수 있음', en: 'Scarab may be used again this Round' }, weight: aim && aim.p >= scarabBar(u.side) ? 0.7 + 1.6 * aim.p : 0, apply: (g0: Game) => addFlag(g0, u.uid, 'Microfactory') }]
  },
  Scarab: scarabActive('Scarab'),
  'Solarite Scarab': scarabActive('Solarite Scarab'),
  'Phasing Scarab': scarabActive('Phasing Scarab'),
  'Siege Triangulation': (g, u) => {
    // 이 유닛이 만든 갑충탄 하나를 5″까지 움직인다. 사람은 이동처럼 판에서 자리를 고르고 (moveUnit), AI는 가장 가까운 적 쪽으로
    const mine = g.units.filter((x) => x.onField && alive(x) && x.flags?.includes(`parent:${u.uid}`) && /Scarab/.test(x.card.id))
    return mine.map((s) => {
      // 돌격으로 닿을 확률이 가장 많이 오르는 지상 적 쪽으로 (사용자 2026-12-24: 갑충탄이 안 맞음).
      // 사용자 2026-12-28: '필요하면' 적극적으로. 이미 닿을 적이 문턱(80%) 위면 아껴 두고, 아니면 문턱을 넘기는 쪽을 크게 쳐준다
      let foe: Unit | undefined
      let gain = 0
      let reach = false
      const now = (e: Unit) => chargeOdds(g, s, e).p
      const sure = !s.activated && !isEngaged(g, s) && enemies(g, s).some((e) => !isFlying(e) && now(e) >= scarabBar(s.side))
      if (!s.activated && !isEngaged(g, s) && !sure)
        for (const e of enemies(g, s)) {
          if (isFlying(e) || within(s, e, 1) || !within(s, e, 17)) continue
          const g2 = lungeMove(g, s.uid, e.uid, 5)
          const after = chargeOdds(g2, getUnit(g2, s.uid), e).p
          const d = after - now(e)
          const r = after >= scarabBar(s.side)
          if ((r && !reach) || (r === reach && d > gain)) {
            gain = d
            foe = e
            reach = r
          }
        }
      return {
        target: s.uid,
        summary: { ko: `${s.card.name.ko}을 5″까지 이동`, en: `Move ${s.card.name.en} up to 5″` },
        weight: foe && gain >= 0.1 ? (reach ? 1.5 : 0.5) + 2 * gain : 0.02,
        freeMove: 5,
        moveUnit: s.uid,
        apply: (g0: Game) => (foe ? lungeMove(g0, s.uid, foe.uid, 5) : g0),
      }
    })
  },

  Shuttle: (g, u, a) => {
    if (u.onField || u.gameUsed?.includes(a.id)) return []
    const goal = g.config.markers[0]
    const spot = goal && spotNear(g, goal, (p) => !enemies(g, u).some((e) => tokenDist(e, p) <= 10), 12)
    if (!spot) return []
    return [
      {
        summary: { ko: '적 10″ 밖에 표지 (라운드 종료 시 그 옆에 전개)', en: 'Set an indicator 10″+ from enemies (deploy there at End of Round)' },
        weight: 1,
        ends: true,
        apply: (g0: Game) => updateUnit(addToken(g0, { kind: 'shuttle', side: u.side, x: spot.x, y: spot.y, owner: u.uid }), u.uid, { gameUsed: [...(u.gameUsed ?? []), a.id] }),
        pick: {
          does: { ko: '적 10″ 밖에 표지: 라운드 종료 시 이 유닛을 그 옆에 전개', en: 'Indicator 10″+ from enemies: deploy this Unit next to it at End of Round' },
          token: { r: 0.5, name: { ko: '표지', en: 'Indicator' } },
          awayFrom: 10,
          apply: (g0: Game, p: { x: number; y: number }) => updateUnit(addToken(g0, { kind: 'shuttle', side: u.side, x: p.x, y: p.y, owner: u.uid }), u.uid, { gameUsed: [...(u.gameUsed ?? []), a.id] }),
        },
      },
    ]
  },
  'Force Field': forceField(1),
  'Solid-Field Projectors': forceField(1),
  'Force Wall': (g, u) => {
    // 크기 2 이하 상대가 우리 유닛·마커로 오는 길목을 막는 자리 (barrierAi.ts). 40×100mm 두 개를 이어 약 8″ 벽
    const spot = forceWallSpot(g, u, 8)
    // 사람은 두 토큰을 하나씩, 자리와 방향을 직접 고른다 (각각 8″ 안에 통째로)
    const near = { units: [u.uid], within: 8, wholly: true }
    const pickFor = (i: number): SummonPick => ({
      does: { ko: '8″ 안에 역장 방벽 2개: 크기 2 이하 유닛은 지나갈 수 없음', en: 'Two Force Walls within 8″: Size 2 or less cannot move through' },
      token: { r: LONG_TOKEN.w / 2, name: { ko: '역장 방벽', en: 'Force Wall' } },
      long: { kind: 'forceWall', owner: u.uid },
      near,
      awayFrom: -1,
      step: { i, n: 2 },
      apply: (g0, p) => {
        const tk = longToken('forceWall', u.side, u.uid, p)
        return longPickProblem(g0, tk, near) ? g0 : addToken(g0, tk)
      },
      more: i < 2 ? () => pickFor(i + 1) : undefined,
    })
    return [
      {
        summary: { ko: '역장 방벽 2개로 길목 막기 (크기 2 이하는 못 지나감)', en: 'Two Force Wall tokens across the enemy path' },
        weight: spot ? Math.min(2, 0.2 + spot.score * 0.3) : 0,
        apply: (g0: Game) => (spot ? spot.toks.reduce(addToken, g0) : g0),
        pick: pickFor(1),
      },
    ]
  },
  // 호위 (사용자 2026-12-22): 4″ 안에 아군을 자원으로 쓰는 영웅(알라라크)이 있으면 더 쓴다
  'Guardian Shield': (g, u, a) => [
    { summary: { ko: '4″ 안 아군을 노리는 원거리 공격은 주사위 1개 적게', en: 'Ranged Attacks on friendly units within 4″ roll 1 fewer die' }, weight: (threatNear(g, u, 18) ? 1 : 0.2) + (guardsHero(g, u) ? 0.8 : 0), apply: (g0: Game) => addFlag(g0, u.uid, a.id) },
  ],
  // 점멸: 교전 중이어도 쓸 수 있다 (카드에 '교전 중이 아니면' 조건이 없다). 놓는 자리만 적 교전 범위 밖
  Blink: (g, u) => {
    const out: ReturnType<ActiveHandler> = [{ summary: { ko: '배치(6)', en: 'PLACE (6)' }, weight: threatNear(g, u, 16) ? 0.9 : 0.3, apply: (g0: Game) => g0, place: { unit: u.uid, range: 6 } }]
    // 핏빛 파편 점멸: 적을 하나 고르면 그 적에게 타수 +1, 그 적 쪽으로 곧장
    if (hasAbility(u, 'Bloodshard Blink'))
      for (const e of pickEnemies(g, u).filter((x) => within(u, x, 20)))
        out.push({
          target: e.uid,
          summary: { ko: `${e.card.name.ko} 쪽으로 배치(6), 그 적에게 타수 +1`, en: `PLACE (6) towards ${e.card.name.en}; BUFF RoA (1) against it` },
          weight: bloodshardWeight(g, u, e),
          apply: (g0: Game) => addBoost(g0, u.uid, { name: { ko: '핏빛 파편 점멸', en: 'Bloodshard Blink' }, weapons: 'all', roa: 1, vs: e.uid }),
          place: { unit: u.uid, range: 6, toward: e.uid },
        } as never)
    return out
  },
  "Executor's Will": (g, u) => {
    if (g.phase !== 'movement') return []
    // 적 둘을 고른다 (시야 필요 없음). 사람은 모든 쌍에서 고르고, AI는 아직 활성화하지 않은 큰 유닛 쌍을 높게 본다
    const foes = [...pickEnemies(g, u)].sort((p, q) => q.models.length - p.models.length)
    const val = (f: Unit) => (f.activated ? 0.1 : 0.3) + f.models.length * 0.02
    const pairs: Unit[][] = foes.length === 1 ? [[foes[0]]] : foes.flatMap((p, i) => foes.slice(i + 1).map((q) => [p, q]))
    return pairs.map((fs) => ({
      target: fs[0].uid,
      summary: { ko: `${fs.map((f) => f.card.name.ko).join(', ')}에 표지 (공세 단계에 먼저 움직이면 아군 둘을 잇달아 활성화)`, en: `Mark ${fs.map((f) => f.card.name.en).join(', ')}` },
      weight: fs.reduce((n, f) => n + val(f), 0),
      apply: (g0: Game) => fs.reduce((x, f) => addFlag(x, f.uid, `Executor:${u.side}`), g0),
    }))
  },

  "Khala's Gift": (g, u, a) =>
    bioFriends(g, u, 12)
      .filter((f) => !hasFlag(f, a.id) && f.card.abilities.some((x) => x.kind === 'rule' && x.type === 'Active' && typeof x.cost === 'number' && x.cost > 0))
      .map((f) => ({ target: f.uid, summary: { ko: `${f.card.name.ko}: 첫 특수 능력 비용 -1`, en: `${f.card.name.en}: first Special Ability costs 1 less` }, weight: 0.6, apply: (g0: Game) => addFlag(g0, f.uid, a.id) })),
  'Telekinetic Push': (g, u) => {
    // 벽을 지금보다 나은 길목으로 (아직 활성화하지 않은 상대의 돌격 길, 사이오닉 번개 거리)
    const walls = (g.tokens ?? []).filter((t) => t.kind === 'forceField' && t.wall && t.owner === u.uid)
    if (!walls.length) return []
    const spot = pushWallSpot(g, u, 6)
    const swap = (g0: Game, toks: Token[]) => toks.reduce(addToken, { ...g0, tokens: (g0.tokens ?? []).filter((t) => !(t.kind === 'forceField' && t.wall && t.owner === u.uid)) })
    // 사람은 방벽 가운데를 옮길 자리를 고른다 (돌림은 그대로, 각 토큰이 6″ 안에 통째로)
    const pick: SummonPick = {
      does: { ko: '아군 역장 방벽을 6″ 안에서 옮기기', en: 'Move your Force Walls within 6″' },
      token: { r: 0.4, name: { ko: '역장 방벽 가운데', en: 'Force Wall centre' } },
      free: true,
      awayFrom: -1,
      check: (g0, p) => (pushWallTo(g0, u.uid, p, 6) ? null : { ko: '방벽이 6″ 안에 통째로, 모형·지형과 겹치지 않게 놓여야 해요.', en: 'Each Force Wall must stay wholly within 6″ and clear of models and terrain.' }),
      hint: { ko: '방벽 가운데를 옮길 자리, 각 방벽이 6″ 안에 통째로', en: 'new centre for the walls, each wholly within 6″' },
      apply: (g0, p) => {
        const toks = pushWallTo(g0, u.uid, p, 6)
        return toks ? swap(g0, toks) : g0
      },
    }
    return [
      {
        summary: spot ? { ko: '역장 방벽을 6″ 안의 더 나은 길목으로', en: 'Move Force Walls up to 6″ to a better choke' } : { ko: '역장 방벽을 6″ 안에서 옮기기', en: 'Move Force Walls up to 6″' },
        weight: spot ? Math.min(1.5, spot.score * 0.3) : 0.03,
        apply: (g0: Game) => (spot ? swap(g0, spot.toks) : g0),
        pick,
      },
    ]
  },
  'Psi Lightning': (g, u) => {
    // 아군 역장 방벽만 (파수기 역장은 아니다)
    const walls = (g.tokens ?? []).filter((t) => t.kind === 'forceField' && t.wall && t.side === u.side)
    const hit = g.units.filter((x) => x.onField && alive(x) && walls.some((t) => x.models.some((m) => longDist(t, m) - boundR(x.base) <= 2 + 1e-6)))
    // 피해 1의 값어치 = 모형 1기 값 ÷ 모형 체력(보호막 포함): 1체력 모형이 많은 유닛은 크게, 영웅은 작게
    const val = hit.reduce((n, x) => n + (x.side === u.side ? -1 : 1) * lightningWorth(x), 0)
    if (!hit.length) return []
    return [
      {
        summary: { ko: `역장 방벽 2″ 안 유닛 ${hit.length}개에 피해 1`, en: `${hit.length} unit(s) within 2″ of Force Walls suffer 1 Damage` },
        // 비용 없는 피해: 적이 더 많이 걸리면 늘 친다
        weight: val > 0 ? 2 + Math.min(3, val) : 0,
        apply: (g0: Game) => hit.reduce((x, h) => damageLogged(x, h.uid, 1, { ko: '사이오닉 번개', en: 'Psi Lightning' }, u.side), g0),
      },
    ]
  },
  'Warp-In': placeAbility(6),
  // 사형 선고: 제라툴 자신의 근접 공격에만 치명타(2). 사용자 테스트 판 2026-12-20: 근접으로 못 치는 밤까마귀에 쓴 건 의미 없음,
  // 썼다면 그 유닛에 돌격할 것을 전제로. 이번 라운드에 돌격해 칠 수 있는 (지상·14″ 안·소환물 아닌) 비싼 적만 고른다
  'Sentenced to Death': (g, u, a) => {
    const blade = u.card.abilities.find((w): w is WeaponProfile => w.kind === 'weapon' && w.stat.rng === 'E')
    // 사람은 누구에게나 쓸 수 있다 (규칙상 전장 위 적 유닛 하나). 자동 상대만 가중치 0으로 거른다
    const chargeable = (e: Unit) => !!blade && weaponCanTarget(blade, e) && !timedLife(e) && within(u, e, 14)
    return pickEnemies(g, u)
      .filter((e) => !u.gameUsed?.includes(`${a.id}:${e.uid}`))
      .map((e) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko}: 근접 공격에 치명타(2)`, en: `${e.card.name.en}: Close Combat Attacks gain CRITICAL HIT (2)` },
        weight: chargeable(e) ? 0.4 + 0.5 * Math.min(1, (modelPts(e) * e.models.length) / 150) : 0,
        apply: (g0: Game) => updateUnit(g0, u.uid, { gameUsed: [...(getUnit(g0, u.uid).gameUsed ?? []), `${a.id}:${e.uid}`] }),
      }))
  },
  // 공허 감옥: 2″ 안 적의 속도 -2 (토큰은 남는다). 사용자 테스트 판 2026-12-20: 움직일 일 없는 파괴 드론 옆은 의미 없음,
  // '움직일 예정이며 움직임이 중요한 유닛'에게. 움직일 적(속도가 있고 구조물·시한부·공성 모드가 아님)마다
  //   이번 라운드에 움직일 예정(아직 활성화 안 함)이면 1, 이미 움직였으면 0.3 (다음 라운드 시작에 걸릴 수도)
  //   × 움직임의 중요도: 1 + 돌격해 오는 근접형 1 + 우리 것이 아닌 마커로 가는 길(속도 + 3″ 안) 1 + 비싼 유닛(점수) 최대 1
  // 합이 2 이상인 자리만 쓴다
  'Void Prison': (g, u) => {
    const movers = enemies(g, u).filter((e) => !!e.card.stat.spd && !hasAbility(e, 'Structure') && !timedLife(e) && !hasStatus(e, 'SIEGE MODE'))
    const melee = (e: Unit) => e.card.abilities.some((w) => w.kind === 'weapon' && w.stat.rng === 'E') && !e.card.abilities.some((w) => w.kind === 'weapon' && typeof w.stat.rng === 'number' && w.stat.rng >= 8)
    const goingTo = (e: Unit) => g.config.markers.some((mk) => markerLive(g, mk.n) && g.markerControl[mk.n] !== e.side && Math.hypot(e.models[0].x - mk.x, e.models[0].y - mk.y) <= (e.card.stat.spd?.move ?? 0) + CONTROL_RANGE + 3)
    const need = (e: Unit) => (e.activated ? 0.3 : 1) * (1 + (melee(e) ? 1 : 0) + (goingTo(e) ? 1 : 0) + Math.min(1, (modelPts(e) * e.models.length) / 200))
    const worth = (q: { x: number; y: number }) => movers.reduce((n, e) => n + (tokenDist(e, q) <= 2 + 1e-6 ? need(e) : 0), 0)
    // 사람은 어디든 놓을 수 있다: 대상 후보는 8″ 안 모든 적, 자동 상대만 걸리는 적이 없으면 가중치 0
    return enemies(g, u)
      .filter((e) => e.models.some((m) => tokenDist(u, m) <= 8))
      .map((e) => {
        const p = spotNear(g, e.models[0], (q) => tokenDist(u, q) <= 8 + 1e-6 && tokenDist(e, q) <= 2, 3)
        return { e, p, v: p ? worth(p) : 0 }
      })
      .filter((x) => x.p)
      .map(({ e, p, v }) => ({
        target: e.uid,
        summary: { ko: `${e.card.name.ko} 옆에 공허의 감옥 (2″ 안 적 속도 -2)`, en: `Void Prison by ${e.card.name.en} (enemies within 2″: DEBUFF Speed (2))` },
        weight: v >= 2 ? Math.min(1, 0.1 + 0.15 * v) : 0,
        apply: (g0: Game) => addToken(g0, { kind: 'voidPrison', side: u.side, x: p!.x, y: p!.y, owner: u.uid }),
        pick: { does: { ko: '8″ 안에 진영 표시 마커: 2″ 안의 적은 속도(2) 약화', en: 'Faction Indicator within 8″: enemies within 2″ suffer DEBUFF Speed (2)' }, token: { r: TOKEN_R, name: { ko: '진영 표시 마커', en: 'Faction Indicator' } }, near: { units: [u.uid], within: 8 }, awayFrom: -1, apply: (g0: Game, q: { x: number; y: number }) => addToken(g0, { kind: 'voidPrison', side: u.side, x: q.x, y: q.y, owner: u.uid }) },
      }))
  },
  'Shadow Strike': (g, u) => {
    const foes = engagedWith(g, u)
    if (!foes.length) return []
    return [
      {
        summary: { ko: `교전 중인 적 ${foes.length}개 유닛에 명중 4(1)`, en: `Engaged enemies suffer HITS 4 (1)` },
        weight: foes.length * 1.2,
        apply: (g0: Game) => foes.reduce((x, f) => hitsLogged(x, f.uid, 4, 1, false, { ko: '그림자 일격', en: 'Shadow Strike' }, u.side), g0),
      },
    ]
  },
}

/** 사이오닉 폭풍 토큰: 크기 0 지형이라 모형·다른 토큰과 겹치지 않게, 10″ 안 시야 안에 놓는다 (7.3.1) */
function storm(need: number): ActiveHandler {
  return (g, u) => {
    const bonus = hasAbility(u, 'Our Minds as One') && currentSupply(u) === 2 ? 1 : 0
    const n = need - bonus
    const put = (g0: Game, p: { x: number; y: number }) => addToken(g0, { kind: 'psionicStorm', side: u.side, x: p.x, y: p.y, owner: u.uid, need: n })
    const pick: SummonPick = { does: { ko: `10″ 안 시야 안에 폭풍 토큰: 단계마다 덮인 유닛에 주사위, ${n}+마다 피해`, en: `Storm token within 10″ in sight: each phase end, covered Units take damage per ${n}+` }, token: { r: TOKEN_R, name: { ko: '사이오닉 폭풍', en: 'Psionic Storm' } }, near: { units: [u.uid], within: 10 }, los: u.uid, awayFrom: -1, apply: put }
    const p = (7 - n) / 6
    // 후보 자리: 적 모형 둘레 (베이스에 닿을락 말락) 에서 템플릿 값이 가장 큰 곳
    const best = new Map<string, { x: number; y: number; val: number }>()
    for (const e of enemies(g, u)) {
      for (const m of e.models) {
        if (tokenDist(u, m) > 10 + Math.max(e.base.a, e.base.b) + TOKEN_R) continue
        const r0 = Math.max(e.base.a, e.base.b) + TOKEN_R + 0.05
        for (const r of [r0, r0 + 0.6, r0 + 1.4]) {
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2
            const q = { x: m.x + Math.cos(a) * r, y: m.y + Math.sin(a) * r }
            if (pickProblem(g, u.side, pick, q)) continue
            const cover = coverage(g, { kind: 'BT', x: q.x, y: q.y }, false)
            if (!cover.some((c) => c.unit.uid === e.uid)) continue
            const val = cover.reduce((s0, c) => s0 + (c.unit.side === u.side ? -1 : 1) * (3 + c.n) * p, 0)
            const cur = best.get(e.uid)
            if (!cur || val > cur.val) best.set(e.uid, { ...q, val })
          }
        }
      }
    }
    return [...best.entries()].map(([uid, q]) => {
      const e = getUnit(g, uid)
      return {
        target: uid,
        summary: { ko: `${e.card.name.ko} 옆에 사이오닉 폭풍 (단계 종료마다 ${n}+)`, en: `Psionic Storm next to ${e.card.name.en} (${n}+ at each Phase end)` },
        weight: Math.max(0, q.val * 0.5),
        apply: (g0: Game) => put(g0, q),
        pick,
      }
    })
  }
}

/* ───────── 비용 줄이기 ───────── */

/** 이번에 쓸 수 있는 비용 감소 (사이오닉 연결 제외): 칼라이의 독창성, 우리의 마음은 하나, 칼라의 선물 */
export function protossDiscount(game: Game, u: Unit): { label: Rule; apply: (g: Game) => Game } | null {
  const pylon = game.units.find((p) => p.side === u.side && p.onField && alive(p) && hasAbility(p, 'Khalai Ingenuity') && !hasFlag(p, 'Khalai Ingenuity') && unitDist(p, u) <= 4 + 1e-6)
  if (pylon) return { label: { ko: `${pylon.card.name.ko} 칼라이의 독창성`, en: `${pylon.card.name.en} Khalai Ingenuity` }, apply: (g) => addFlag(g, pylon.uid, 'Khalai Ingenuity') }
  if (hasAbility(u, 'Our Minds as One') && currentSupply(u) === 2 && !hasFlag(u, 'Our Minds as One')) return { label: { ko: '우리의 마음은 하나', en: 'Our Minds as One' }, apply: (g) => addFlag(g, u.uid, 'Our Minds as One') }
  if (hasFlag(u, "Khala's Gift") && !hasFlag(u, "Khala's Gift used")) return { label: { ko: '칼라의 선물', en: "Khala's Gift" }, apply: (g) => addFlag(g, u.uid, "Khala's Gift used") }
  return null
}

/** 되먹임: 능력을 쓴 뒤 비살상 피해(3) */
export function feedbackAfter(game: Game, uid: string): Game {
  const u = game.units.find((x) => x.uid === uid)
  if (!u || !hasFlag(u, 'Feedback')) return game
  // 되먹임 표지는 적(황혼 기사단)이 붙인다
  const r = enemyNonLethal(game, uid, 3, null)
  return addLog(r.game, null, `되먹임: ${u.card.name.ko} 비살상 피해(${r.x})${r.note.ko}`, `Feedback: ${u.card.name.en} NON-LETHAL DAMAGE (${r.x})${r.note.en}`)
}

/** 근접 공격을 하러 대상과 붙인 임시 상태 (근접 폭발: 2″ 안이면 붙어서 공격) */
export function contactFor(game: Game, uid: string, target: string): Game | null {
  const u = getUnit(game, uid)
  const t = getUnit(game, target)
  const models = chargePlacement(game, u, t, 4)
  return models ? updateUnit(game, uid, { models }) : null
}

/** 공격 뒤 사라지는 유닛 (갑충탄) */
export function removeExploded(game: Game, uid: string): Game {
  const u = game.units.find((x) => x.uid === uid)
  if (!u || !hasFlag(u, 'explode')) return game
  return updateUnit(game, uid, { models: [], onField: false, lastModels: u.models, damage: 0 })
}

