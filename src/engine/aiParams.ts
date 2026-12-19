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
  /** 한 수 앞 보기 (0 = 끔, 기본 3: 시험지 120판 77승 38패, 사용자 2026-12-19 켬): 가중치 상위 N개 행동을 판 복사본에서 실제로 돌려 보고 상대 응수 뒤 판세가 가장 좋은 것을 고른다. 느려서 야간 학습 손잡이에서는 뺀다 */
  look: number
  /** 한 수 앞 보기의 판세: 0 = 손으로 만든 점수, 1 = 최종 승점 차로 배운 점수 (evalWeights.ts), 2 = 행동 차이로 배운 점수 (evalDiffWeights.ts), 3 = 손 점수 + 2 */
  leval: number
  /** 돌격 판단에 '굴림이 길면 대상 옆을 돌아 마커를 경합' 가치를 넣는다 (1 = 켬, 0 = 예전처럼 대상 자리의 마커 점수만) */
  chargeAim: number
  /** 한 수 앞 보기 후보 다양화 (1 = 가중치 상위 N개에 더해 행동 종류(사격·돌격·이동·배치·능력·임무)별 최선 하나씩) */
  lookDiv: number
  /** 한 수 앞 보기 박빙 재굴림 (1 = 상위 둘의 점수 차가 작으면 둘만 표본을 4개 더) */
  lookMore: number
  /** 자동 포탑을 지킬 유닛 옆·돌격 길목에 놓아 돌격을 막는 판단 (1 = 켬, 0 = 예전처럼 적에게 가까운 자리, 사용자 2026-12-19) */
  turretBlock: number
  /** 콤보 (사용자 2026-12-20, combos.ts): 다른 아군이 거둘 약화·강화 이득을 능력 가중치에 더하는 배율, 곧 강화될 유닛은 기다린다 (0 = 끔) */
  combo: number
  /** 콤보 짝 곁 자리 점수 배율 (combos.ts comboPosScore: 강화해 줄 아군 곁, 약화를 걸 적이 아군 사격에 닿는 자리. 0 = 끔) */
  comboPos: number
  /** 게임 플랜 (사용자 2026-12-20, gamePlan.ts): 두 로스터를 견줘 마커 장악·섬멸·하늘 장악 중 하나를 정하고 손잡이를 쪽·유닛마다 조금씩 바꾼다 (0 = 끔) */
  plan: number
}

export const DEFAULT_AI: AiParams = { marker: 1, exposure: 1, chargeThreat: 1, spend: 1, partner: 1, rangedPos: 1, meleePos: 1, charge: 1, tempo: 0, look: 3, leval: 0, chargeAim: 1, lookDiv: 0, lookMore: 0, turretBlock: 1, combo: 0, comboPos: 0, plan: 0 }
export const AI_PARAM_KEYS = Object.keys(DEFAULT_AI) as (keyof AiParams)[]
/** 야간 학습이 바꿔 보는 손잡이 (한 수 앞 보기는 판이 몇 배 느려져서 뺀다) */
export const TUNE_KEYS = AI_PARAM_KEYS.filter((k) => !['look', 'leval', 'lookDiv', 'lookMore'].includes(k))

let current: Partial<Record<Side, AiParams>> = {}

/** 자동 대전에서 쪽마다 손잡이를 정한다 (없으면 기본값) */
export function setAiParams(p: Partial<Record<Side, Partial<AiParams>>>): void {
  current = {}
  for (const s of Object.keys(p) as Side[]) current[s] = { ...DEFAULT_AI, ...p[s] }
}

export const aiParam = (side: Side, k: keyof AiParams): number => current[side]?.[k] ?? DEFAULT_AI[k]
