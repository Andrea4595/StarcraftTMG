import { describe, expect, it } from 'vitest'
import type { Roster } from '../types'
import { collectDeleted, findSameShared } from './rosterManage'
import { listedRosters, sharedRosters } from './opponent'

const roster = (id: string, extra: Partial<Roster> = {}): Roster => ({
  id,
  name: '문형님 프로토스',
  raceId: 'protoss',
  factionCardId: null,
  mineralCap: 1000,
  tacticalCardIds: ['a', 'b'],
  units: [{ id: `${id}-u1`, unitId: 'zealot', squadTierIndex: 1, upgradeIndexes: [0] }],
  updatedAt: 1,
  ...extra,
} as Roster)

describe('공유받은 로스터', () => {
  it('내 로스터와 공유받은 로스터를 나눈다', () => {
    const list = [roster('mine'), roster('got', { opponentOnly: true })]
    expect(listedRosters(list).map((r) => r.id)).toEqual(['mine'])
    expect(sharedRosters(list).map((r) => r.id)).toEqual(['got'])
  })

  it('같은 링크를 다시 받으면 이미 받아 둔 공유받은 로스터를 찾는다 (유닛 항목 id는 달라도 된다)', () => {
    const list = [roster('mine'), roster('got', { opponentOnly: true })]
    expect(findSameShared(list, roster('fresh'))?.id).toBe('got')
    expect(findSameShared(list, roster('fresh', { tacticalCardIds: ['b', 'a'] }))?.id).toBe('got')
    expect(findSameShared(list, roster('fresh', { tacticalCardIds: ['a'] }))).toBeUndefined()
    // 내 로스터와 편성이 같아도 공유받은 로스터만 찾는다
    expect(findSameShared([roster('mine')], roster('fresh'))).toBeUndefined()
  })

  it('상대로 두던 로스터를 지워도 공유받은 로스터는 함께 지우지 않는다', () => {
    const list = [roster('mine', { opponentRosterId: 'got' }), roster('got', { opponentOnly: true })]
    expect(collectDeleted(list, 'mine')?.rosters.map((r) => r.id)).toEqual(['mine'])
  })
})
