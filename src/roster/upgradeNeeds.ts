/**
 * 업그레이드끼리의 선행 관계. 어떤 상태(예: 공성 모드)를 업그레이드로만 얻을 수 있는데, 다른 업그레이드나
 * 그 업그레이드가 강화하는 무기가 그 상태를 요구하면, 먼저 상태를 주는 업그레이드가 있어야 쓸모가 있다.
 * 예: 공성전차의 연계 타격·성형작약탄·스마트 포탄은 크루시오 충격포(공성 모드 상태 전용)를 강화하므로
 * '모드 변환' 없이는 쓸 수 없다. 편성 규칙 위반은 아니지만, 무작위 로스터가 이런 조합을 짜지 않게 쓴다.
 */
import type { Ability, UnitCard } from '../types'

const GRANT = /gains?(?: or loses)? the ([A-Za-z][A-Za-z ]*?) Status/gi

/** 이 능력 규칙이 얻게 해 주는 상태들 (대문자) */
function grantedStatuses(a: Ability): string[] {
  if (a.kind !== 'rule') return []
  return [...a.rule.en.matchAll(GRANT)].map((m) => m[1].toUpperCase())
}

/** 이 능력이 동작하려면 있어야 하는 상태인지 */
function mentionsStatus(a: Ability, status: string): boolean {
  if (a.kind === 'weapon') return a.stat.keyword.some((k) => k.suffix === 'Status' && k.name.toUpperCase() === status)
  return a.rule.en.toUpperCase().includes(`${status} STATUS`)
}

/** upgradeIndex 업그레이드가 쓸모 있으려면 함께 있어야 하는 업그레이드 인덱스들 */
export function upgradeNeeds(card: UnitCard, upgradeIndex: number): number[] {
  const up = card.upgrades[upgradeIndex]
  if (!up) return []
  // 유닛이 기본으로 얻을 수 있는 상태는 선행 조건이 아니다 (예: 바퀴의 잠복)
  const base = new Set(card.abilities.flatMap(grantedStatuses))
  const needs = new Set<number>()
  card.upgrades.forEach((other, j) => {
    if (j === upgradeIndex) return
    for (const status of grantedStatuses(other.ability)) {
      if (base.has(status) || grantedStatuses(up.ability).includes(status)) continue
      const enhanced = up.ability.kind === 'rule' ? up.ability.enhances ?? [] : []
      const targets = [up.ability, ...card.abilities.filter((a) => enhanced.includes(a.id))]
      if (targets.some((a) => mentionsStatus(a, status))) needs.add(j)
    }
  })
  return [...needs]
}

/** 고른 업그레이드에 선행 업그레이드를 채워 넣은 목록 (오름차순) */
export function withUpgradeNeeds(card: UnitCard, upgradeIndexes: number[]): number[] {
  const all = new Set(upgradeIndexes)
  const queue = [...upgradeIndexes]
  while (queue.length) for (const j of upgradeNeeds(card, queue.pop()!)) if (!all.has(j)) all.add(j), queue.push(j)
  return [...all].sort((a, b) => a - b)
}

/** 선행 업그레이드 없이 달린 업그레이드 인덱스들 */
export function upgradesMissingNeeds(card: UnitCard, upgradeIndexes: number[]): number[] {
  return upgradeIndexes.filter((i) => upgradeNeeds(card, i).some((j) => !upgradeIndexes.includes(j)))
}
