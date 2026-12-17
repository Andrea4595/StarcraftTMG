import { josa } from '../korean'

/** 유닛·전술 카드 선택 창에서 막힌 + 버튼을 눌렀을 때 화면 위쪽 알림에 띄울 이유. 한국어·영어 각각 줄 목록 */
export interface AddBlockReason {
  ko: string[]
  en: string[]
}

/** 유일 카드를 이미 넣었다 (규칙서 9.1.5) */
export function uniqueReason(name: { ko: string; en: string }): AddBlockReason {
  return {
    ko: [`${josa(name.ko, '은/는')} 유일 카드라 하나만 넣을 수 있어요.`, '유일 표시가 있는 카드는 병력에 한 장만 (9.1.5 항목)'],
    en: [`${name.en} is Unique, so only one can be included.`, 'A Unique card may be included only once (Part 9.1.5)'],
  }
}

/** 카드의 진영 분류가 지금 진영 카드에 없다 (규칙서 9.1.2). factionLabel은 필요한 진영 카드 이름 */
export function factionReason(name: { ko: string; en: string }, factionLabel: { ko: string; en: string }): AddBlockReason {
  return {
    ko: [
      `${josa(name.ko, '은/는')} ${factionLabel.ko} 진영 카드를 골라야 넣을 수 있어요.`,
      '카드의 진영 분류가 모두 진영 카드에 있어야 해요 (9.1.2 항목)',
    ],
    en: [
      `${name.en} needs the ${factionLabel.en} Faction Card.`,
      "All of a card's Faction Tags must be on your Faction Card (Part 9.1.2)",
    ],
  }
}

/** 카드 문구로 함께 넣을 수 없는 유닛이 이미 있다 */
export function exclusionReason(name: { ko: string; en: string }, other: { ko: string; en: string }): AddBlockReason {
  return {
    ko: [`${josa(name.ko, '은/는')} ${josa(other.ko, '과/와')} 함께 넣을 수 없어요.`, `넣으려면 ${josa(other.ko, '을/를')} 먼저 빼 주세요.`],
    en: [`${name.en} can't be fielded with ${other.en}.`, `Remove ${other.en} first to add it.`],
  }
}

/** 점막/바이러스 카드: 지금 진영 카드가 이 묶음을 요구하지 않는다 */
export function groupMismatchReason(groupLabel: { ko: string; en: string }): AddBlockReason {
  return {
    ko: [`${josa(groupLabel.ko, '은/는')} 이 묶음을 쓰는 진영 카드에서만 넣을 수 있어요.`],
    en: [`${groupLabel.en}s can only be included with a Faction Card that uses them.`],
  }
}

/** 점막/바이러스 카드: 같은 묶음 카드를 이미 한 장 넣었다 */
export function groupFullReason(groupLabel: { ko: string; en: string }): AddBlockReason {
  return {
    ko: [`${josa(groupLabel.ko, '은/는')} 한 장만 넣을 수 있어요.`, '다른 카드로 바꾸려면 넣은 카드를 먼저 빼 주세요.'],
    en: [`Only one ${groupLabel.en} can be included.`, 'Remove the current one first to switch.'],
  }
}
