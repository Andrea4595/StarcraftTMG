import type { UnitType } from '../types'

/**
 * 편성 규칙 경고를 눌렀을 때 찾아갈 로스터 화면 요소의 이름표. 화면 요소에는 data-roster-target 속성으로
 * 공백으로 나눈 이름표를 단다 (예: 유닛 행 하나에 "unit:Marine utype:Core"). 유닛·카드 id에는 공백이 있을 수
 * 있어 (예: "Jim Raynor") 인코딩해서 넣는다.
 */
export const rosterTarget = {
  faction: 'faction',
  group: 'group',
  mineral: 'mineral',
  gas: 'gas',
  slots: 'slots',
  unit: (unitId: string) => `unit:${encodeURIComponent(unitId)}`,
  unitType: (type: UnitType) => `utype:${type}`,
  card: (cardId: string) => `card:${encodeURIComponent(cardId)}`,
}

const FLASH_CLASS = 'roster-target-flash'
const FLASH_MS = 1800

/**
 * display: contents로 감싼 래퍼는 상자가 없어 스크롤·강조가 안 되므로 그 안의 첫 요소를 대신 쓴다.
 */
function visibleBox(el: Element): HTMLElement | null {
  if (el instanceof HTMLElement && getComputedStyle(el).display === 'contents') {
    return el.firstElementChild instanceof HTMLElement ? el.firstElementChild : null
  }
  return el instanceof HTMLElement ? el : null
}

/**
 * scope 안에서 targets 이름표가 붙은 요소를 찾아 처음 찾은 곳으로 스크롤하고, 찾은 요소를 모두 잠깐 강조한다.
 * 하나라도 찾으면 true
 */
export function jumpToRosterTargets(scope: ParentNode, targets: string[]): boolean {
  const found: HTMLElement[] = []
  for (const target of targets) {
    for (const el of scope.querySelectorAll(`[data-roster-target~="${CSS.escape(target)}"]`)) {
      const box = visibleBox(el)
      if (box && !found.includes(box)) found.push(box)
    }
  }
  if (found.length === 0) return false

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // 가운데로 맞추면 위에 고정된 광물/슬롯 요약 줄에 가려지지 않는다
  found[0].scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' })
  for (const el of found) {
    el.classList.remove(FLASH_CLASS)
    // 같은 경고를 연달아 눌러도 애니메이션이 처음부터 다시 돌게 한다
    void el.offsetWidth
    el.classList.add(FLASH_CLASS)
    window.setTimeout(() => el.classList.remove(FLASH_CLASS), FLASH_MS)
  }
  return true
}
