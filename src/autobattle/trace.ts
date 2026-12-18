/**
 * 한 판의 기록을 지표 계산용으로 줄인 형태. 화면 없는 자동 대전과 실제 시뮬레이터 기록(engine-logs JSON)
 * 둘 다 이 형태로 바꿔서 같은 지표·리포트 코드를 쓴다.
 */
import type { Side } from '../engine/types'

export interface TraceUnit {
  uid: string
  side: Side
  cardId: string
  name: { ko: string; en: string }
  /** 시작 모형 수 */
  models: number
  /** 광물 비용 (업그레이드 포함) */
  cost: number
  /** 시작 인구수 */
  supply: number
  /** 활성 능력 id */
  actives: string[]
  /** 무기 id */
  weapons: string[]
  /** 모형 하나의 체력 */
  hp?: number
  /** 소환물이면 부른 유닛 uid */
  parent?: string
  /** 역할 (engine/roles.ts): support, tank, artillery, line */
  role?: string
}

export interface TraceAttack {
  round: number
  phase: string
  kind: 'ranged' | 'melee' | 'impact'
  attacker: string
  target: string
  weapon: string | null
  damage: number
  removed: number
  /** 대상의 인구수가 줄어든 만큼 (파괴한 인구수 승점) */
  supplyDelta?: number
  /** 소환물이 한 공격이면 그 소환물 uid (attacker는 부른 유닛) */
  via?: string
  /** 반응(경계 사격 등)으로 한 공격 */
  reaction?: boolean
}

export interface TraceDecision {
  round: number
  phase: string
  side: Side
  kind: string
  unit?: string
  target?: string
  /** kind === 'ability'면 능력 id */
  ability?: string
  weapon?: string
  /** 이 판단 때 후보에 있던 능력 (유닛 uid:능력 id). 가중치가 아주 낮은(0.05 이하, AI가 일부러 거의 안 고르는) 것은 뺀다 */
  offered?: string[]
}

export interface TraceUnitEnd {
  uid: string
  models: number
  onField: boolean
  /** 한 번이라도 전장에 나왔는지 */
  deployed: boolean
}

/** 공격이 아닌 피해·치유 (폭풍, 전이, 명중 X, 능력·반응) */
export interface TraceEffect {
  round: number
  kind: 'damage' | 'heal'
  /** 한 유닛 (소환물이면 부른 유닛). 모르면 null */
  source: string | null
  via?: string
  target: string
  amount: number
  removed: number
  supplyDelta?: number
}

/** 득점 단계마다 마커를 점령·경합한 유닛 */
export interface TraceMarkerRound {
  round: number
  n: number
  after: Side | null
  /** 경합에 낀 유닛 uid */
  units: string[]
  /** units와 같은 순서로 각 유닛의 현재 인구수 */
  supply?: number[]
}

/** 역장·자동 포탑 등이 적의 돌격·마커 진입을 막은 일 (blocking.ts) */
export interface TraceBlock {
  round: number
  /** 막는 것을 놓은 유닛 (소환물이면 부른 유닛) */
  blocker: string
  /** 소환물(자동 포탑 등)이 막았으면 그 uid */
  via?: string
  /** 막힌 적 유닛 */
  unit: string
  /** deter: 사이오닉 번개가 걸린 방벽 곁의 적이 공세 단계에 공격 대신 빠져나감 (그 공격 가치만큼) */
  kind: 'charge' | 'marker' | 'deter'
  /** 돌격 대상 uid 또는 marker:n */
  target: string
  /** 막은 가치: 돌격은 광물, 마커는 승점 */
  minerals: number
  vp: number
}

/** 라운드 끝에 남은 자원 (카드는 다음 라운드에 다시 준비되므로 남은 만큼 버린 것) */
export interface TraceCardRound {
  round: number
  side: Side
  /** 이 쪽 카드 자원 합 */
  total: number
  /** 라운드 끝에 안 쓰고 남은 자원 */
  unused: number
}

/** 라운드 끝 점막 (저그 쪽만): 전장 중 덮은 비율, 전장의 저그 지상 유닛 중 점막 위 비율 */
export interface TraceCreepRound {
  round: number
  side: Side
  coverage: number
  onCreep: number
  tumors: number
}

/**
 * 역할별 기여 (사용자 2026-12-17: 유닛마다 스탯·능력에 따라 점수 기준을 달리).
 * minerals: 광물 가치로 바로, cp: 아낀·바친 자원 (지표에서 광물로 바꾼다)
 * - armour: 방어·회피 굴림으로 막은 피해 (그 유닛의 체력당 가치)
 * - veteran: 그중 타소니스의 베테랑 방어 +1 덕분에 막은 몫
 * - detect: 탐지로 은신을 벗긴 적에게 아군이 준 피해
 * - corvid: 코비드 반응로로 아낀 자원
 * - decoy: 적이 소환물(애바퀴·자동 포탑 등)에 쓴 공격 (진짜 유닛에 갔다면 냈을 피해)
 * - infest: 감염시킨 적이 감염 중에 입은 피해의 절반 (도움)
 * - fodder: 흡수의 먹이가 되어 아낀 자원
 * - respawn: 되살아난 모형 가치
 * - protect: 반응으로 줄인 아군 피해 (생명 유지, 수혈 등: 최종 피해 감소, 강인함)
 */
export interface TraceCredit {
  round: number
  uid: string
  kind: 'armour' | 'veteran' | 'detect' | 'corvid' | 'decoy' | 'infest' | 'fodder' | 'respawn' | 'protect'
  minerals: number
  cp?: number
}

export interface BattleTrace {
  id: string
  /** 같은 판을 다시 돌릴 때 쓰는 시드 (자동 대전만) */
  seed?: number
  missionId: string
  deploymentId?: string
  races: Record<Side, string>
  /** 로스터 이름이나 조합 설명 */
  labels?: Partial<Record<Side, string>>
  units: TraceUnit[]
  attacks: TraceAttack[]
  effects?: TraceEffect[]
  decisions: TraceDecision[]
  end: TraceUnitEnd[]
  markers?: TraceMarkerRound[]
  blocks?: TraceBlock[]
  cardRounds?: TraceCardRound[]
  creepRounds?: TraceCreepRound[]
  credits?: TraceCredit[]
  /** 공격 기록으로 설명되지 않는 모형 손실 수 (폭풍·직접 피해 등, 지표에 안 잡힘) */
  lostOther?: number
  vp: Record<Side, number>
  /** 승점 기록 (라운드별) */
  vpLog?: { round: number; side: Side; vp: number; en: string }[]
  winner: Side | null
  rounds: number
  finished: boolean
}
