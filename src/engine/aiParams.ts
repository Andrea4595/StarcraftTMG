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
  /** 한 수 앞 보기에서 내 행동 뒤 이어 돌려 볼 활성화 수 (1 = 상대 응수 한 번, 클수록 이번 단계 끝까지 멀리) */
  lookDepth: number
  /** 피해 가치에 모형 점수·다친 모형 마무리를 넣는다 (1 = 켬, 0 = 예전처럼 인구수 몫만; 대상 선택 감사 2026-12-20) */
  ptsValue: number
  /** 마커 자리 점수를 이 유닛이 판정을 바꾸는지로 조절 (1 = 켬, 기본 0 = 끔: 마커 운영 감사 32판에서 놓친 마커가 28 → 34로 줄지 않았다, 2026-12-20) */
  markerPivot: number
  /** 쪽 전체 마커 배정 (markerPlan: 모자란 마커에 닿는 유닛을 나눠 보낸다. 1 = 켬, 기본 0 = 끔: 마커 운영 감사 32판에서 놓친 마커 35 → 35, 배정은 판당 3번쯤뿐, 사용자 2026-12-20) */
  markerPlan: number
  /** 공세 단계 달리기로 마커 판정이 바로 바뀌면 가중치 × (1 + 이 값) (0 = 끔; 기본 1: 마커 운영 감사 32판 놓친 마커 41 → 33, 2026-12-21) */
  runFlip: number
  /** 1 = 공세 단계 달리기는 '사거리에 둔다' 점수를 다음 이동으로 못 닿는 적에게만 준다 (사용자 2026-12-21: 다음 이동으로 되면 지금은 쏘거나 돌격) */
  runRange: number
  /** 마커를 다투는 탱커형 사격 유닛이 근처 적에게 돌격해 교전하면 받을 사격(노출)을 피하는 몫 × 이 값 (0 = 끔, 사용자 2026-12-21) */
  tankPin: number
  /** 한 수 앞 보기 판세에 앞으로 받을 위협(exposure)을 이 배율로 뺀다 (0 = 끔): 이동 단계처럼 피해가 아직 안 난 결과도 구분한다 */
  lookThreat: number
  /** 드론·부식성 담즙·폭격을 이번 단계에 이미 움직인(활성화한) 적·교전 중인 적 옆에 놓는다 (1 = 켬, 0 = 예전 기준, 사용자 2026-12-19) */
  stuckAim: number
  /** 한 수 앞 보기가 원래 가중치를 믿는 정도 (0 = 예전처럼 0.3 × 가중치 비율, k > 0이면 k × ln(가중치 비율)): 압도적인 전술 행동이 판세 작은 차이로 뒤집히지 않게 */
  lookPrior: number
  /** 콤보 (사용자 2026-12-20, combos.ts): 다른 아군이 거둘 약화·강화 이득을 능력 가중치에 더하는 배율, 곧 강화될 유닛은 기다린다 (0 = 끔) */
  combo: number
  /** 콤보 짝 곁 자리 점수 배율 (combos.ts comboPosScore: 강화해 줄 아군 곁, 약화를 걸 적이 아군 사격에 닿는 자리. 0 = 끔) */
  comboPos: number
  /** 게임 플랜 (사용자 2026-12-20, gamePlan.ts): 두 로스터를 견줘 마커 장악·섬멸·하늘 장악 중 하나를 정하고 손잡이를 쪽·유닛마다 조금씩 바꾼다 (0 = 끔) */
  plan: number
  /** 1 = 한 수 앞 보기는 가중치 1위를 같은 주사위의 모든 표본에서 앞설 때만 뒤집는다 (0 = 평균으로 비교) */
  lookSure: number
  /** 반응 한 수 앞 보기: 반응을 물을 때 '안 씀'과 가중치 상위 N개를 지금 명령을 다시 돌려 견준다 (0 = 끔, 화면 AI는 아직 안 씀) */
  lookReact: number
  /** 분할 정복: 마커 대신 4분면 인구수로 자리·판세를 본다 (마커 1–4는 점령 유닛 +1, 마커 5는 승점 2, 선에 걸치면 안 센다. 1 = 켬, 사용자 2026-12-21) */
  quarters: number
  /** 역할 자리 점수 배율 (roles.ts roleOf): 지원형(의무관 등 지킬 아군 곁), 탱커(앞장), 견제형(사거리 안·위험 감수), 포격형 */
  supportPos: number
  tankPos: number
  skirmPos: number
  artilleryPos: number
  /** 호위 (사용자 2026-12-22): 동료를 자원으로 쓰는 영웅(알라라크) 곁으로 뭉친다. 지원형(파수기)은 영웅을 지킬 아군으로 삼아 먼저 전개, 영웅의 대상이 되는 아군은 그 사거리 안 */
  escort: number
  /** 전술 카드 분배 계획 (사용자 2026-12-22, cardPlan.ts): 라운드에 남은 단계를 내다보고 카드마다 주인을 정해, 다른 유닛이 먼저 쓰거나 비용으로 내지 않게 한다 (0 = 끔) */
  cardPlan: number
  /** 공격 순서 (AI 평가 2026-12-23): 곧 맞을 아군이 먼저 치고, 이미 활성화한 적은 위협받지 않는 아군이 나중에 친다 (0 = 끔) */
  actOrder: number
  /** 행동 뒤 능력 (AI 평가 2026-12-23): 잠복·점막 종양은 움직인 뒤에. 행동 전 잠복 뒤에는 위치 사수 (0 = 끔) */
  afterAct: number
  /** 누가 먼저 치나 세부 (actFirst, 실험용): 곧 맞을 몫 배수, 먼저 쳐서 막는 몫, 전투 단계 가중치 거듭제곱 */
  actLost: number
  actCut: number
  actCube: number
  /** 먼저 패스 (사용자 2026-12-24): 상대가 아직 패스하지 않았고 남은 유닛이 모두 가치 없는 행동(능력 없는 위치 사수, 조금 움직이기)만 남았으면 그 행동 대신 패스해 다음 단계 선공을 가져온다. 값 = 가치 없다고 볼 이동 가중치 기준의 배율 (0 = 끔) */
  passFirst: number
  /** 공세 단계 이동·질주 위험 (사람이 이긴 판 분석 2026-12-25): 전열·탱커형도 그 자리에서 아직 활성화하지 않은 적에게 받을 기대 손실만큼 깎는다 (0 = 끔, 탱커형은 절반) */
  dashRisk: number
  /** 공세 단계 마커 몫 (사람 수 비교 2026-12-25: 사람이 쏜 자리의 39%에서 AI는 마커로 질주했다). 공세 단계 이동의 마커 점수·점령 뒤집기 배율에 곱한다 (1 = 예전 그대로) */
  assaultMarker: number
  /** 공세 단계 마커 몫에 '라운드 끝까지 버틸 몫'을 곱한다: 1 − (그 자리에서 아직 쏘지 않은 적에게 받을 기대 손실 / 유닛 가치). 0 = 끔 */
  markerHold: number
  /** 공세 단계 사격 가중치 배율 (1 = 예전 그대로) */
  assaultShoot: number
  /** 아직 활성화하지 않은 적을 쏘는 몫 (그 적의 돌격·마커 다툼을 막는다): 사격 가중치 × (1 + 값). 0 = 끔 */
  shootFresh: number
  /** 추적·대장갑 미사일 대상을 최우선 처리 대상 점수(광물 값, 영웅·서포터 더 높게)로 고르는 정도 (0 = 예전 피해 가치) */
  seekPriority: number
  /** 아케이드 리버: 갑충탄을 쏜 리버를 예비 병력으로 빼는 값 (0이면 예전처럼 다쳤을 때만, 전개 직후 갑충탄도 안 쏨) */
  arcade: number
  /** 학습한 후보 고르기 (작은 학습 시험 2026-12-28, pickWeights.ts): 1 = 한 수 앞 보기 대신 후보 특징(pickFeatures.ts) 점수로 고른다, 2 = 비교용으로 같은 후보 중 가중치 1위, 0 = 끔 */
  pick: number
  /** 1 = 한 수 앞 보기가 돌려 볼 후보를 손 가중치 대신 학습한 고르기 점수로 고른다 (상위 12개 안에서 다시 줄 세움), 0 = 끔 */
  lookByPick: number
  /** 갑충탄을 쏘는 돌격 확률 문턱 (사용자 2026-12-28: 80% 보장. 예전 0.25) */
  scarabP: number
  /** 적 갑충탄 돌격 거리를 피하는 정도 (사용자 2026-12-28: 적극적으로 피한다). 0 = 끔 */
  dodgeScarab: number
  /** 갑충탄을 두 적 사이로 보내 둘 중 하나에 닿게 하는 자리도 본다 (사용자 2026-12-28). 0 = 끔 */
  scarabPair: number
  /** 공세 단계: 소환된 유닛(애바퀴·분신·갑충탄 등)이 기다리는 부모를 먼저 활성화한다 (소환물은 부모 직후에만 움직여, 늦으면 먼저 격추된다. 2026-12-28). 0 = 갑충탄만 */
  kidFirst: number
}

export const DEFAULT_AI: AiParams = { marker: 1, exposure: 1, chargeThreat: 1, spend: 1, partner: 1, rangedPos: 1, meleePos: 1, charge: 1, tempo: 0, look: 3, leval: 0, chargeAim: 1, lookDiv: 1, lookMore: 1, turretBlock: 1, lookDepth: 1, ptsValue: 1, lookThreat: 0, stuckAim: 1, lookPrior: 0, combo: 0, comboPos: 0, plan: 0, lookSure: 0, markerPivot: 0, lookReact: 0, markerPlan: 0, quarters: 1, runFlip: 1, runRange: 1, tankPin: 1, supportPos: 1, tankPos: 1, skirmPos: 1, artilleryPos: 1, escort: 1, cardPlan: 1, actOrder: 1, afterAct: 1, passFirst: 1, actLost: 1, actCut: 0, actCube: 0, dashRisk: 1, assaultMarker: 0.3, markerHold: 1, assaultShoot: 1, shootFresh: 0, seekPriority: 1, arcade: 1, pick: 0, lookByPick: 0, scarabP: 0.8, dodgeScarab: 1, scarabPair: 1, kidFirst: 1 }
export const AI_PARAM_KEYS = Object.keys(DEFAULT_AI) as (keyof AiParams)[]
/** 야간 학습이 바꿔 보는 손잡이 (한 수 앞 보기는 판이 몇 배 느려져서 뺀다) */
export const TUNE_KEYS = AI_PARAM_KEYS.filter((k) => !['look', 'leval', 'lookDiv', 'lookMore', 'lookDepth', 'ptsValue', 'lookThreat', 'stuckAim', 'lookPrior', 'lookSure', 'markerPivot', 'lookReact', 'markerPlan', 'quarters', 'runFlip', 'runRange', 'tankPin', 'cardPlan', 'actOrder', 'afterAct', 'passFirst', 'actLost', 'actCut', 'actCube', 'dashRisk', 'assaultMarker', 'markerHold', 'assaultShoot', 'shootFresh', 'seekPriority', 'arcade', 'pick', 'lookByPick', 'scarabP', 'dodgeScarab', 'scarabPair', 'kidFirst'].includes(k))

let current: Partial<Record<Side, AiParams>> = {}
let pickWs: Partial<Record<Side, readonly number[]>> = {}

/** 자동 대전에서 쪽마다 손잡이를 정한다 (없으면 기본값). pickW(숫자 배열)를 주면 그 쪽 학습한 고르기 가중치 (판 결과로 배우는 시험용) */
export function setAiParams(p: Partial<Record<Side, Partial<AiParams> & { pickW?: readonly number[] }>>): void {
  current = {}
  pickWs = {}
  for (const s of Object.keys(p) as Side[]) {
    current[s] = { ...DEFAULT_AI, ...p[s] }
    const w = p[s]?.pickW
    if (Array.isArray(w)) pickWs[s] = w
  }
}

/** 이 쪽의 학습한 고르기 가중치 (setAiParams로 준 것, 없으면 null = pickWeights.ts) */
export const aiPickWeights = (side: Side): readonly number[] | null => pickWs[side] ?? null

export const aiParam = (side: Side, k: keyof AiParams): number => current[side]?.[k] ?? DEFAULT_AI[k]
