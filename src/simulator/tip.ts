import { aiOptions, aiPlaceTarget, alive, applyActive, beginActivation, getUnit, placeTo, placeUnit, seeded, setDecisionRng, setEngineRng, type AiOption, type AiPlan, type Game, type Model, type Side, type Token, type Unit } from '../engine'
import type { Rule } from '../types'

/**
 * '추천': AI가 이 쪽이라면 고를 만한 행동 (가중치 높은 순). 유닛마다 가장 나은 것 하나씩, 최대 3개.
 * 주사위를 굴리지 않는 순수 계산이라 게임 흐름·재현 기록에 영향이 없다.
 */
export function tipPlans(game: Game, side: Side, options?: AiOption[]): AiPlan[] {
  const opts = (options ?? aiOptions(game, side))
    .filter((o) => o.weight > 0)
    .sort((a, b) => b.weight - a.weight)
  const seen = new Set<string>()
  const out: AiPlan[] = []
  for (const o of opts) {
    const uid = planUnit(o.plan)
    if (!uid || seen.has(uid)) continue
    seen.add(uid)
    out.push(o.plan)
    if (out.length >= 3) break
  }
  return out
}

export function planUnit(p: AiPlan): string | null {
  if (p.kind === 'pass') return null
  if (p.kind === 'ability') return p.option.unit
  return p.unit
}

export function planTarget(p: AiPlan): string | null {
  return p.kind === 'shoot' || p.kind === 'charge' || p.kind === 'melee' ? p.target : null
}

/** 추천한 능력이 판에 놓거나 옮길 것: 소환된 유닛·옮겨진 모형, 새 토큰 */
export interface TipSpots {
  units: { unit: Unit; models: Model[] }[]
  tokens: Token[]
}

const samePt = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3

/**
 * 소환·설치·배치·무료 이동 능력의 추천: AI가 쓰면 무엇을 어디에 놓는지 (그리핀 지원의 사보타주 드론, 화염 벽, 자동 포탑 등).
 * '추천대로 두기'와 같은 길(applyActive + 배치)로 계산하고, 주사위는 버리는 시드로 바꿔 끼워 게임의 무작위 순서를 건드리지 않는다.
 */
export function tipSpots(game: Game, p: AiPlan): TipSpots | null {
  if (p.kind !== 'ability') return null
  const o = p.option
  const prevE = setEngineRng(seeded(1))
  const prevD = setDecisionRng(seeded(2))
  let after: Game
  try {
    after = applyActive(beginActivation(game, o.unit), o)
    if (o.place) {
      const models = o.place.at && !o.place.toward ? (placeTo(after, o.place.unit, o.place.at.x, o.place.at.y, o.place.range) ?? aiPlaceTarget(after, o.place.unit, o.place.range)) : aiPlaceTarget(after, o.place.unit, o.place.range, o.place.toward)
      if (models) after = placeUnit(after, o.place.unit, models, 'place')
    }
  } catch {
    return null
  } finally {
    setEngineRng(prevE)
    setDecisionRng(prevD)
  }
  const units: TipSpots['units'] = []
  for (const u of after.units) {
    if (!u.onField || !alive(u)) continue
    const was = game.units.find((x) => x.uid === u.uid)
    const models = !was || !was.onField ? u.models : u.models.filter((m) => {
      const b = was.models.find((x) => x.id === m.id)
      return b && !samePt(b, m)
    })
    if (models.length) units.push({ unit: u, models })
  }
  const before = game.tokens ?? []
  const tokens = (after.tokens ?? []).filter((t) => !before.some((b) => b.kind === t.kind && samePt(b, t)))
  return units.length || tokens.length ? { units, tokens } : null
}

const spotCache = new WeakMap<Game, WeakMap<AiPlan, TipSpots | null>>()
/** 화면이 그릴 때마다 다시 계산하지 않게 (같은 판·같은 추천이면 같은 답) */
export function tipSpotsCached(game: Game, p: AiPlan): TipSpots | null {
  let m = spotCache.get(game)
  if (!m) spotCache.set(game, (m = new WeakMap()))
  if (!m.has(p)) m.set(p, tipSpots(game, p))
  return m.get(p) ?? null
}

/** 추천 한 줄 (유닛 이름 · 할 일) */
/** spotShown: 판에 놓을 자리(tipSpots)를 보여 주고 있으면 true */
export function tipText(game: Game, p: AiPlan, localize: (r: Rule) => string, spotShown = false): { ko: string; en: string } {
  const uid = planUnit(p)
  const u = uid ? getUnit(game, uid) : null
  const nm = u ? localize(u.card.name) : ''
  const tg = planTarget(p)
  const tname = tg ? localize(getUnit(game, tg).card.name) : ''
  switch (p.kind) {
    case 'deploy':
      return { ko: `${nm} 전개: 판에 보이는 자리로`, en: `Deploy ${nm} to the spot shown` }
    case 'move':
      return game.phase === 'assault'
        ? { ko: `${nm} 질주: 판에 보이는 자리로`, en: `Run ${nm} to the spot shown` }
        : { ko: `${nm} 이동: 판에 보이는 자리로`, en: `Move ${nm} to the spot shown` }
    case 'shoot':
      return { ko: `${nm} → ${tname} 원거리 공격 (${localize(p.weapon.name)})`, en: `${nm} shoots ${tname} (${localize(p.weapon.name)})` }
    case 'charge':
      return { ko: `${nm} → ${tname} 돌격`, en: `${nm} charges ${tname}` }
    case 'melee':
      return { ko: `${nm} → ${tname} 근접 공격 (${localize(p.weapon.name)})`, en: `${nm} attacks ${tname} in melee (${localize(p.weapon.name)})` }
    case 'ability':
      return spotShown
        ? { ko: `${nm} · ${localize(p.option.ability.name)} 사용: 판에 보이는 자리에`, en: `${nm} uses ${localize(p.option.ability.name)}: at the spot shown` }
        : { ko: `${nm} · ${localize(p.option.ability.name)} 사용`, en: `${nm} uses ${localize(p.option.ability.name)}` }
    case 'mission':
      return { ko: `${nm} · 임무 행동`, en: `${nm} · mission action` }
    case 'hold':
      return { ko: `${nm} 위치 사수`, en: `${nm} holds position` }
    case 'pass':
      return { ko: '패스', en: 'Pass' }
  }
}
