import type { Roster } from '../types'
import { applyGameAction } from './gameState'
import { makeId } from './makeId'

/**
 * 로스터 복제본. 편성(종족, 진영 카드, 전술 카드, 유닛, 임무·전장 카드)만 옮기고, 게임 진행 기록과 상대 지정은
 * 지운다 - 복제는 편성을 조금 바꿔 보는 데 쓰므로 지난 게임 상태까지 따라오면 헷갈린다.
 */
export function duplicateRoster(source: Roster, name: string): Roster {
  const reset = applyGameAction(source, { type: 'resetGameState', rosterId: source.id })
  const { opponentRosterId: _opponent, opponentOnly: _only, ...rest } = reset
  return { ...rest, id: makeId(), name, updatedAt: Date.now() }
}

/** '이름' → '이름 (2)', '이름 (2)' → '이름 (3)'. 이미 있는 이름이면 번호를 더 올린다 */
export function duplicateName(name: string, taken: string[]): string {
  const base = name.replace(/ \(\d+\)$/, '')
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`
    if (!taken.includes(candidate)) return candidate
  }
}

/** 방금 지운 로스터. 되돌리기로 다시 넣는다 */
export interface DeletedRosters {
  rosters: Roster[]
  /** 지운 로스터가 목록에서 있던 자리 */
  index: number
  name: string
}

/** 지울 로스터를 되돌리기용으로 모아 둔다. 공유받은 로스터는 상대로 두던 로스터를 지워도 남으니 함께 모으지 않는다 */
export function collectDeleted(rosters: Roster[], rosterId: string): DeletedRosters | null {
  const index = rosters.findIndex((r) => r.id === rosterId)
  if (index === -1) return null
  return { rosters: [rosters[index]], index, name: rosters[index].name }
}

/** 편성이 같은지 (이름·종족·진영·전술 카드·유닛 단계·업그레이드). 같은 링크를 두 번 열어도 공유받은 로스터가 겹치지 않게 한다 */
function sameLineup(a: Roster, b: Roster): boolean {
  const key = (r: Roster) =>
    JSON.stringify([
      r.name,
      r.raceId,
      r.factionCardId ?? null,
      r.mineralCap,
      [...r.tacticalCardIds].sort(),
      r.units.map((u) => [u.unitId, u.squadTierIndex, [...u.upgradeIndexes].sort(), u.upgradeCounts ?? null]),
    ])
  return key(a) === key(b)
}

/** 받은 로스터와 편성이 같은 공유받은 로스터 (이미 받아 둔 것) */
export function findSameShared(rosters: Roster[], received: Roster): Roster | undefined {
  return rosters.find((r) => r.opponentOnly && sameLineup(r, received))
}


/**
 * 지운 로스터를 새 id로 되살린다. 원래 id를 다시 쓰지 않는 이유: 로그인 중이면 지우는 순간 클라우드에
 * 그 id의 톰스톤이 기록되고, 그 스냅샷이 되살린 뒤에 도착하면 '다른 기기에서 삭제됨'으로 보고 다시 지운다.
 * 되살린 로스터끼리, 그리고 지운 로스터를 상대로 두던 다른 로스터의 상대 지정은 새 id로 이어 준다.
 */
export function restoreDeleted(rosters: Roster[], deleted: DeletedRosters): { rosters: Roster[]; activeId: string } {
  const idMap = new Map(deleted.rosters.map((r) => [r.id, makeId()]))
  const relink = (r: Roster): Roster =>
    r.opponentRosterId && idMap.has(r.opponentRosterId) ? { ...r, opponentRosterId: idMap.get(r.opponentRosterId)! } : r
  const now = Date.now()
  const revived = deleted.rosters.map((r) => ({ ...relink(r), id: idMap.get(r.id)!, updatedAt: now }))
  const others = rosters.map((r) => {
    const linked = relink(r)
    return linked === r ? r : { ...linked, updatedAt: now }
  })
  const [main, ...rest] = revived
  const at = Math.min(deleted.index, others.length)
  return { rosters: [...others.slice(0, at), main, ...others.slice(at), ...rest], activeId: main.id }
}
