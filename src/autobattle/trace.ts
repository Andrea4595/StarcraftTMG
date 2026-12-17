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
  /** 이 판단 때 후보에 있던 능력 (유닛 uid:능력 id) */
  offered?: string[]
}

export interface TraceUnitEnd {
  uid: string
  models: number
  onField: boolean
  /** 한 번이라도 전장에 나왔는지 */
  deployed: boolean
}

/** 득점 단계마다 마커를 점령·경합한 유닛 */
export interface TraceMarkerRound {
  round: number
  n: number
  after: Side | null
  /** 경합에 낀 유닛 uid */
  units: string[]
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
  decisions: TraceDecision[]
  end: TraceUnitEnd[]
  markers?: TraceMarkerRound[]
  /** 공격 기록으로 설명되지 않는 모형 손실 수 (폭풍·직접 피해 등, 지표에 안 잡힘) */
  lostOther?: number
  vp: Record<Side, number>
  /** 승점 기록 (라운드별) */
  vpLog?: { round: number; side: Side; vp: number; en: string }[]
  winner: Side | null
  rounds: number
  finished: boolean
}
