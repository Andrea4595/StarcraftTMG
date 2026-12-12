import type { RaceData, Roster } from '../types'
import { useRosterStore } from './RosterContext'

/** 로스터의 상대로 정한 로스터와 그 종족. 상대를 안 정했거나 가리키는 로스터가 지워졌으면 undefined */
export function useOpponent(races: RaceData[], roster: Roster): { roster: Roster; race: RaceData } | undefined {
  const store = useRosterStore()
  if (!roster.opponentRosterId) return undefined
  const opponent = store.rosters.find((r) => r.id === roster.opponentRosterId)
  const race = races.find((r) => r.id === opponent?.raceId)
  return opponent && race ? { roster: opponent, race } : undefined
}

/** 로스터 목록에 보이는 로스터 (상대 전용 로스터 제외) */
export function listedRosters(rosters: Roster[]): Roster[] {
  return rosters.filter((r) => !r.opponentOnly)
}
