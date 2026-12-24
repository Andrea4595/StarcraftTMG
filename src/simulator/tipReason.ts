import {
  CONTROL_RANGE,
  MARKER_BASE,
  alive,
  baseDist,
  chargeOdds,
  chargeProblem,
  expectedDamage,
  expectedMeleeIfEngaged,
  exposure,
  getUnit,
  isEngaged,
  isFlying,
  markerLive,
  missionActions,
  prefersRanged,
  rangedTargetProblem,
  surgeMatches,
  weaponsFor,
  type AiPlan,
  type Game,
  type Model,
  type Unit,
} from '../engine'
import { shieldHp } from '../engine/attack'
import { localizeTag } from '../components/card/tagLabels'
import { josa } from '../korean'
import type { Rule } from '../types'

export interface TipReason {
  ko: string
  en: string
}

/**
 * '추천' 코멘트: AI가 왜 이 수를 고르는지 짧은 이유 (최대 3줄).
 * AI 가중치 계산(ai.ts)과 같은 재료(기대 피해, 상성, 돌격 확률, 마커, 노출)를 사람 말로 옮긴다. 주사위를 굴리지 않는 순수 계산.
 */
export function tipReasons(game: Game, plan: AiPlan, localize: (r: Rule) => string): TipReason[] {
  const out = reasonsFor(game, plan, localize)
  return out.slice(0, 3)
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString()
const pct = (p: number) => `${Math.round(p * 100)}%`

function reasonsFor(game: Game, p: AiPlan, localize: (r: Rule) => string): TipReason[] {
  switch (p.kind) {
    case 'shoot':
    case 'melee': {
      const u = getUnit(game, p.unit)
      const t = getUnit(game, p.target)
      return attackReasons(game, u, t, p.weapon, p.kind === 'shoot' ? 'ranged' : 'melee', localize)
    }
    case 'charge':
      return chargeReasons(game, getUnit(game, p.unit), (p.targets ?? [p.target]).map((id) => getUnit(game, id)), localize)
    case 'move':
    case 'deploy':
      return placeReasons(game, getUnit(game, p.unit), p.models, p.kind === 'deploy' ? p.route?.kind : undefined)
    case 'ability': {
      const o = p.option
      const out: TipReason[] = [{ ko: `효과: ${localize(o.summary)}`, en: `Effect: ${localize(o.summary)}` }]
      if (o.card || o.id.endsWith(':consume'))
        out.push({ ko: '카드는 라운드마다 다시 준비되니, 쓸 곳이 있을 때 아끼지 않고 써요', en: 'Cards refresh each round, so use them while there is a good spot' })
      if (o.place) out.push({ ko: '쓰면서 더 좋은 자리로 옮겨요', en: 'Moves the unit to a better spot as it is used' })
      else if (!o.ends) out.push({ ko: '쓴 뒤에도 이 유닛은 이어서 행동해요', en: 'The unit still takes its action afterwards' })
      return out
    }
    case 'mission': {
      const u = getUnit(game, p.unit)
      const a = missionActions(game, u).find((x) => x.id === p.action)
      const label = a ? localize(a.label) : ''
      return [{ ko: `${label ? `${label}: ` : ''}잡고 있는 마커로 임무 점수를 챙겨요`, en: `${label ? `${label}: ` : ''}uses a held marker for mission points` }]
    }
    case 'hold':
      return [{ ko: '지금은 이 유닛이 할 만한 다른 행동이 없어요', en: 'This unit has nothing better to do right now' }]
    case 'pass':
      // 먼저 패스 (passFirst): 상대가 아직 패스하지 않았으면 다음 단계 선공 마커를 가져온다
      if ((game.phase === 'movement' || game.phase === 'assault') && !game.passed.length)
        return [{ ko: '남은 유닛이 할 만한 행동이 없어요. 먼저 패스하면 다음 단계 선공을 가져와요', en: 'No remaining unit has anything worth doing. Passing first takes the first player marker for the next phase' }]
      return []
  }
}

function attackReasons(game: Game, u: Unit, t: Unit, weapon: Parameters<typeof expectedDamage>[3], kind: 'ranged' | 'melee', localize: (r: Rule) => string): TipReason[] {
  const out: TipReason[] = []
  const tname = localize(t.card.name)
  const dmg = expectedDamage(game, u, t, weapon, kind)
  const hp = Math.max(1, t.card.stat.hp)
  const hpLeft = t.models.length * t.card.stat.hp - t.damage + shieldHp(t)
  const kills = Math.min(t.models.length, Math.floor(dmg / hp + 1e-6))
  if (hpLeft > 0 && dmg >= hpLeft - 0.05) out.push({ ko: `평균적으로 ${josa(tname, '을/를')} 통째로 없앨 수 있어요`, en: `On average this wipes out ${tname}` })
  else if (kills >= 1 && t.models.length > 1) out.push({ ko: `평균 피해 ${fmt(dmg)}: 모형 ${kills}기쯤 쓰러뜨려요`, en: `Average ${fmt(dmg)} damage: about ${kills} model${kills > 1 ? 's' : ''} down` })
  else out.push({ ko: `평균 피해 ${fmt(dmg)} (남은 체력 ${fmt(hpLeft)})`, en: `Average ${fmt(dmg)} damage (${fmt(hpLeft)} HP left)` })
  if (weapon.stat.surge.length && surgeMatches(weapon, t)) {
    const tags = weapon.stat.surge.filter((s) => t.card.tags.some((x) => x.name === s))
    out.push({ ko: `상성이 맞아요 (${tags.map((s) => localizeTag(s, 'ko')).join('·')}): 상성 주사위만큼 바로 피해`, en: `Surge matches (${tags.join('/')}): surge hits go straight to damage` })
  }
  const threat = threatReason(game, u, t, tname)
  if (threat) out.push(threat)
  const mk = markerNear(game, t, t.models)
  if (mk !== null) out.push({ ko: `${josa(tname, '이/가')} 마커 ${mk} 곁에 있어서 줄이면 점령이 유리해져요`, en: `${tname} sits by marker ${mk}; thinning it helps control` })
  return out
}

/** 대상이 아직 이번 단계에 행동하지 않았으면: 먼저 치면 그만큼 덜 맞는다 */
function threatReason(game: Game, u: Unit, t: Unit, tname: string): TipReason | null {
  if (t.activated) return null
  if (game.phase === 'assault') {
    const melee = weaponsFor(t, 'Combat')[0]
    if (melee && !prefersRanged(t) && !isEngaged(game, t)) {
      const mine = game.units.filter((f) => f.side === u.side && f.onField && alive(f))
      const p = Math.max(0, ...mine.map((f) => (chargeProblem(game, t, f) ? 0 : chargeOdds(game, t, f).p)))
      if (p >= 0.25) return { ko: `아직 행동 안 한 ${josa(tname, '이/가')} 우리에게 돌격해 올 수 있어요 (성공 ${pct(p)}). 먼저 줄여 둬요`, en: `${tname} hasn't acted and could charge us (${pct(p)}). Thin it first` }
    }
    const shoots = weaponsFor(t, 'Assault').some((w) => game.units.some((f) => f.side === u.side && f.onField && alive(f) && !rangedTargetProblem(game, t, f, w)))
    if (shoots) return { ko: '아직 행동 안 한 적이라, 먼저 치면 받을 사격이 줄어요', en: "It hasn't acted yet, so hitting it first means less return fire" }
  } else if (game.phase === 'combat') return { ko: '아직 싸우지 않은 적이라, 먼저 치면 반격이 줄어요', en: "It hasn't fought yet, so striking first means less damage back" }
  return null
}

function chargeReasons(game: Game, u: Unit, targets: Unit[], localize: (r: Rule) => string): TipReason[] {
  const out: TipReason[] = []
  const odds = chargeOdds(game, u, targets.length > 1 ? targets : targets[0])
  const need = odds.face <= 1 ? { ko: '무조건 닿아요', en: 'always reaches' } : { ko: `주사위 ${odds.face} 이상`, en: `needs ${odds.face}+` }
  out.push({ ko: `돌격 성공 ${pct(odds.p)} (${need.ko}${odds.dice === 2 ? ', 2개 중 높은 값' : ''})`, en: `Charge succeeds ${pct(odds.p)} (${need.en}${odds.dice === 2 ? ', best of 2' : ''})` })
  if (targets.length > 1) out.push({ ko: `${targets.map((t) => localize(t.card.name)).join('·')} 둘을 한꺼번에 묶어요`, en: `Ties up both ${targets.map((t) => localize(t.card.name)).join(' and ')}` })
  const t = targets[0]
  const melee = weaponsFor(u, 'Combat')[0]
  if (melee) {
    const dmg = expectedMeleeIfEngaged(u, t, melee, game)
    out.push({ ko: `붙으면 근접 평균 피해 ${fmt(dmg)}${surgeMatches(melee, t) ? ' (상성 맞음)' : ''}`, en: `Once engaged, about ${fmt(dmg)} melee damage${surgeMatches(melee, t) ? ' (surge matches)' : ''}` })
  }
  if (prefersRanged(t)) out.push({ ko: `${localize(t.card.name)}의 사격을 묶어 둬요 (교전 중엔 다른 유닛을 못 쏴요)`, en: `Pins ${localize(t.card.name)} so it can't shoot elsewhere` })
  else {
    const mk = markerNear(game, t, t.models)
    if (mk !== null) out.push({ ko: `마커 ${mk} 곁의 적이라 점령 다툼에 도움이 돼요`, en: `The enemy is by marker ${mk}, which helps control` })
  }
  return out
}

function placeReasons(game: Game, u: Unit, models: Model[], route: string | undefined): TipReason[] {
  const out: TipReason[] = []
  if (route === 'ambush') out.push({ ko: '잠복 기습: 진입 경계에서 18″ 앞까지 한 번에 나가요', en: 'Ambush: appears up to 18″ from the entry edge in one go' })
  else if (route === 'gate' || route === 'reinforce') out.push({ ko: '아군 곁에서 바로 전개해 앞쪽에 나와요', en: 'Deploys right next to a friendly unit, further forward' })
  else if (route === 'flank') out.push({ ko: '옆 경계로 들어가 적의 측면을 잡아요', en: 'Enters from the side edge to flank' })
  const before = u.onField ? u.models : null
  const moved: Unit = { ...u, models, onField: true }
  const g: Game = { ...game, units: game.units.map((x) => (x.uid === u.uid ? moved : x)) }
  // 마커 점령 거리
  const mkAfter = markersInRange(game, u, models)
  const mkBefore = before ? markersInRange(game, u, before) : []
  const newMk = mkAfter.filter((n) => !mkBefore.includes(n))
  if (newMk.length) {
    const held = newMk.filter((n) => game.markerControl[n] !== u.side)
    out.push(held.length ? { ko: `마커 ${held.join('·')}에 다가가 점령을 노려요`, en: `Moves onto marker ${held.join('/')} to contest it` } : { ko: `마커 ${newMk.join('·')} 곁에서 지켜요`, en: `Guards marker ${newMk.join('/')}` })
  } else if (mkAfter.length && mkBefore.length) out.push({ ko: `마커 ${mkAfter.join('·')} 곁을 지키면서 움직여요`, en: `Stays on marker ${mkAfter.join('/')} while moving` })
  // 다음 사격·돌격
  const enemies = game.units.filter((e) => e.side !== u.side && e.onField && alive(e))
  const shotWeapons = weaponsFor(u, 'Assault').filter((w) => w.stat.rng !== 'E')
  const shootable = (gg: Game, me: Unit) => enemies.filter((e) => shotWeapons.some((w) => !rangedTargetProblem(gg, me, gg.units.find((x) => x.uid === e.uid)!, w))).length
  const melee = weaponsFor(u, 'Combat')[0]
  if (melee && !prefersRanged(u)) {
    const best = (gg: Game, me: Unit) => Math.max(0, ...enemies.map((e) => (chargeProblem(gg, me, e) ? 0 : chargeOdds(gg, me, e).p)))
    const pa = best(g, moved)
    const pb = before ? best(game, u) : 0
    const when = game.phase === 'movement' ? { ko: '이번 공세 단계', en: 'This Assault Phase' } : { ko: '다음 라운드', en: 'Next round' }
    if (pa > pb + 0.05 && pa >= 0.2) out.push({ ko: `${when.ko} 돌격 성공 ${pct(pa)}${before ? ` (지금 자리 ${pct(pb)})` : ''}`, en: `${when.en}: charge ${pct(pa)}${before ? ` (from here ${pct(pb)})` : ''}` })
  } else if (shotWeapons.length && game.phase !== 'assault') {
    const na = shootable(g, moved)
    const nb = before ? shootable(game, u) : 0
    if (na > nb) out.push({ ko: `쏠 수 있는 적 ${before ? `${nb} → ` : ''}${na}`, en: `Enemies in range: ${before ? `${nb} → ` : ''}${na}` })
  }
  // 노출
  if (before && enemies.length) {
    const ea = exposure(game, u, models)
    const eb = exposure(game, u, before)
    if (eb - ea > 0.3) out.push({ ko: '적에게 덜 노출되는 자리예요', en: 'Less exposed to enemy fire here' })
    else if (game.phase === 'movement' && !game.units.every((e) => e.side === u.side || e.activated) && eb > 1 && ea <= eb)
      out.push({ ko: '아직 행동 안 한 적에게 노려지고 있어서 먼저 움직여요', en: "Enemies that haven't acted are eyeing it, so it moves first" })
  }
  if (!out.length) out.push(before ? { ko: '다음 행동을 하기 좋은 자리로 다가가요', en: 'Gets closer to a better spot for its next action' } : { ko: '전장에 나와야 점령도 공격도 할 수 있어요', en: 'It must be on the battlefield to fight or hold markers' })
  return out
}

function markersInRange(game: Game, u: Unit, models: Model[]): number[] {
  if (isFlying(u)) return []
  return game.config.markers
    .filter((mk) => markerLive(game, mk.n) && models.some((m) => baseDist(m, u.base, { x: mk.x, y: mk.y }, MARKER_BASE) <= CONTROL_RANGE))
    .map((mk) => mk.n)
}

/** 이 유닛이 곁에 있는(점령 거리 안) 마커 번호. 없으면 null */
function markerNear(game: Game, u: Unit, models: Model[]): number | null {
  const ns = markersInRange(game, u, models)
  return ns.length ? ns[0] : null
}
