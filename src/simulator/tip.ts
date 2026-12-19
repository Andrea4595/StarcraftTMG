import { aiOptions, getUnit, type AiOption, type AiPlan, type Game, type Side } from '../engine'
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

/** 추천 한 줄 (유닛 이름 · 할 일) */
export function tipText(game: Game, p: AiPlan, localize: (r: Rule) => string): { ko: string; en: string } {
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
      return { ko: `${nm} · ${localize(p.option.ability.name)} 사용`, en: `${nm} uses ${localize(p.option.ability.name)}` }
    case 'mission':
      return { ko: `${nm} · 임무 행동`, en: `${nm} · mission action` }
    case 'hold':
      return { ko: `${nm} 위치 사수`, en: `${nm} holds position` }
    case 'pass':
      return { ko: '패스', en: 'Pass' }
  }
}
