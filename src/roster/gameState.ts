import type { GameScenario, GameScore, Roster, RosterUnitEntry } from '../types'

/**
 * 플레이 모드(게임 진행)에서만 쓰는 로스터 동작. 로스터 편집 동작과 섞이지 않도록 따로 둔다.
 * 모두 한 로스터만 바꾸므로 RosterContext의 reducer는 rosterId로 로스터를 찾아 applyGameAction에 넘긴다.
 */
export type GameAction =
  | { type: 'toggleConsumedCard'; rosterId: string; cardKey: string }
  /** 투입한 유닛의 지금 등급을 바꾼다 (모델을 잃어 등급이 내려갈 때) */
  | { type: 'setSpawnedSquad'; rosterId: string; entryId: string; squadTierIndex: number }
  /** 예비 병력의 유닛을 전장에 투입한다. 모델을 잃은 채 복귀했던 유닛은 그 줄어든 등급으로 투입된다 */
  | { type: 'deployUnit'; rosterId: string; entryId: string }
  /** 투입한 유닛을 예비 병력으로 복귀시킨다. 잃은 모델(줄어든 등급)은 그대로 기억한다 */
  | { type: 'returnUnitToReserve'; rosterId: string; entryId: string }
  | { type: 'toggleUnitDead'; rosterId: string; entryId: string }
  /** 플레이 모드의 게임 진행 기록(스폰, 사망, 카드 소모)을 모두 지운다 */
  | { type: 'resetGameState'; rosterId: string }
  /** 플레이 모드에서 소모 처리한 팩션/전술 카드를 모두 복구한다 (유닛 스폰/사망 기록은 그대로 둔다) */
  | { type: 'restoreConsumedCards'; rosterId: string }
  /** 로스터가 게임에 가져가는 임무/전장 카드 목록을 바꾼다 */
  | { type: 'setScenarioCards'; rosterId: string; kind: 'mission' | 'battlefield'; ids: string[] }
  /** 게임 준비(드래프트)로 정한 임무·전장을 기록한다. null이면 지운다 */
  | { type: 'setGameScenario'; rosterId: string; scenario: GameScenario | null }
  /** 라운드·승점 카운터를 바꾼다. null이면 지운다(1라운드, 0:0) */
  | { type: 'setGameScore'; rosterId: string; score: GameScore | null }

const GAME_ACTION_TYPES: ReadonlySet<string> = new Set<GameAction['type']>([
  'toggleConsumedCard',
  'setSpawnedSquad',
  'deployUnit',
  'returnUnitToReserve',
  'toggleUnitDead',
  'resetGameState',
  'restoreConsumedCards',
  'setScenarioCards',
  'setGameScenario',
  'setGameScore',
])

export function isGameAction(action: { type: string }): action is GameAction {
  return GAME_ACTION_TYPES.has(action.type)
}

export function mapUnitEntry(roster: Roster, entryId: string, fn: (e: RosterUnitEntry) => RosterUnitEntry): Roster {
  return { ...roster, units: roster.units.map((e) => (e.id === entryId ? fn(e) : e)) }
}

/** 게임 진행 기록(스폰 등급, 복귀 등급, 사망)을 뺀 항목. Firestore가 undefined 값을 거부해서 값 대신 키를 지운다 */
function withoutGameState(e: RosterUnitEntry): RosterUnitEntry {
  if (e.spawnedTierIndex === undefined && e.reserveTierIndex === undefined && !e.dead) return e
  const { spawnedTierIndex: _spawned, reserveTierIndex: _reserve, dead: _dead, ...rest } = e
  return rest
}

export function applyGameAction(r: Roster, action: GameAction): Roster {
  switch (action.type) {
    case 'toggleConsumedCard': {
      const keys = r.consumedCardKeys ?? []
      return {
        ...r,
        consumedCardKeys: keys.includes(action.cardKey)
          ? keys.filter((k) => k !== action.cardKey)
          : [...keys, action.cardKey],
      }
    }
    case 'setSpawnedSquad':
      return mapUnitEntry(r, action.entryId, (e) => {
        if (e.dead || e.spawnedTierIndex === undefined || e.spawnedTierIndex === action.squadTierIndex) return e
        return { ...e, spawnedTierIndex: action.squadTierIndex }
      })
    case 'deployUnit':
      return mapUnitEntry(r, action.entryId, (e) => {
        if (e.dead || e.spawnedTierIndex !== undefined) return e
        const { reserveTierIndex, ...rest } = e
        return { ...rest, spawnedTierIndex: reserveTierIndex ?? e.squadTierIndex }
      })
    case 'returnUnitToReserve':
      return mapUnitEntry(r, action.entryId, (e) => {
        if (e.dead || e.spawnedTierIndex === undefined) return e
        const { spawnedTierIndex, ...rest } = e
        return spawnedTierIndex === e.squadTierIndex ? rest : { ...rest, reserveTierIndex: spawnedTierIndex }
      })
    case 'toggleUnitDead':
      return mapUnitEntry(r, action.entryId, (e) =>
        e.dead ? withoutGameState(e) : { ...withoutGameState(e), dead: true },
      )
    case 'restoreConsumedCards':
      return (r.consumedCardKeys ?? []).length === 0 ? r : { ...r, consumedCardKeys: [] }
    case 'resetGameState': {
      const units = r.units.map(withoutGameState)
      const unchanged =
        units.every((e, i) => e === r.units[i]) &&
        (r.consumedCardKeys ?? []).length === 0 &&
        !r.scenario &&
        !r.gameScore
      if (unchanged) return r
      // 이번 게임의 임무·전장, 라운드·승점도 게임 기록이라 함께 지운다 (Firestore가 undefined를 거부해서 키를 지운다)
      const { scenario: _scenario, gameScore: _score, ...rest } = r
      return { ...rest, units, consumedCardKeys: [] }
    }
    case 'setScenarioCards': {
      // 자기 카드끼리는 중복 불가, 최대 2장 (기본 규칙서 9.2)
      const ids = [...new Set(action.ids)].slice(0, 2)
      return action.kind === 'mission' ? { ...r, missionCardIds: ids } : { ...r, battlefieldCardIds: ids }
    }
    case 'setGameScenario': {
      if (action.scenario) return { ...r, scenario: action.scenario }
      if (!r.scenario) return r
      const { scenario: _scenario, ...rest } = r
      return rest
    }
    case 'setGameScore': {
      const score = action.score && normalizeGameScore(action.score)
      if (score && (score.round !== 1 || score.myVp !== 0 || score.opponentVp !== 0)) {
        const prev = r.gameScore
        if (prev && prev.round === score.round && prev.myVp === score.myVp && prev.opponentVp === score.opponentVp) return r
        return { ...r, gameScore: score }
      }
      // 기본값(1라운드, 0:0)이면 필드를 남기지 않는다
      if (!r.gameScore) return r
      const { gameScore: _score, ...rest } = r
      return rest
    }
  }
}

/** 라운드는 1 이상, 승점은 0 이상의 정수로 맞춘다 */
export function normalizeGameScore(s: GameScore): GameScore {
  const int = (n: number, min: number) => (Number.isFinite(n) ? Math.max(min, Math.round(n)) : min)
  return { round: int(s.round, 1), myVp: int(s.myVp, 0), opponentVp: int(s.opponentVp, 0) }
}
