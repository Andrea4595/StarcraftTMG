import type { Side } from './types'

/**
 * AI 가중치 손잡이 (반복 자동 대전으로 조정하는 값). 모두 배율이며 기본 1 = 손으로 정한 값 그대로.
 * 쪽마다 따로 둘 수 있어서, 후보 값(한쪽)과 기준 값(다른 쪽)을 같은 판에서 맞붙여 비교한다.
 */
export interface AiParams {
  /** 마커를 지키거나 빼앗는 자리 점수 */
  marker: number
  /** 견제형·지원형이 이 자리에서 받을 기대 손실 감점 */
  exposure: number
  /** 사격 대상 점수의 돌격 위협 몫 */
  chargeThreat: number
  /** 자원(카드)을 쓰는 능력의 가중치 */
  spend: number
  /** 동료가 필요한 유닛(알라라크)의 동료 곁 점수 */
  partner: number
  /** 원거리형이 사거리 안 자리를 고르는 점수 */
  rangedPos: number
  /** 근접형이 적에게 다가가는 자리 점수 */
  meleePos: number
  /** 돌격 행동의 가중치 */
  charge: number
  /** 활성화 순서 판단 (0 = 끔, 기본 끔: 시험지 120판에서 효과가 안 보여 야간 학습이 값을 찾게 둔다): 위험한 유닛 먼저, 반응형 근접 유닛은 아껴 두기 */
  tempo: number
}

export const DEFAULT_AI: AiParams = { marker: 1, exposure: 1, chargeThreat: 1, spend: 1, partner: 1, rangedPos: 1, meleePos: 1, charge: 1, tempo: 0 }
export const AI_PARAM_KEYS = Object.keys(DEFAULT_AI) as (keyof AiParams)[]

let current: Partial<Record<Side, AiParams>> = {}

/** 자동 대전에서 쪽마다 손잡이를 정한다 (없으면 기본값) */
export function setAiParams(p: Partial<Record<Side, Partial<AiParams>>>): void {
  current = {}
  for (const s of Object.keys(p) as Side[]) current[s] = { ...DEFAULT_AI, ...p[s] }
}

export const aiParam = (side: Side, k: keyof AiParams): number => current[side]?.[k] ?? DEFAULT_AI[k]
