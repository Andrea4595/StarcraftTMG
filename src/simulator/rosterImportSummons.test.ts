import { describe, expect, it } from 'vitest'
import type { Roster } from '../types'
import { RACE_DATA, isSummon } from './races'
import { importRoster } from './rosterImport'

const entry = (unitId: string, summonedBy?: string) => ({ id: unitId, unitId, squadTierIndex: 0, upgradeIndexes: [], ...(summonedBy ? { summonedBy } : {}) })

describe('소환물은 예비 병력이 아니다', () => {
  it('비용 0 유닛은 모두 소환물로 본다', () => {
    const ids = RACE_DATA.flatMap((r) => r.units.filter(isSummon).map((u) => u.id))
    for (const id of ['Holo Decoy', 'Roachling', 'Scarab', 'Auto-Turret', 'Pylon']) expect(ids).toContain(id)
  })

  it('노바에 딸려 온 홀로그램 분신은 불러오지 않는다', () => {
    const nova = RACE_DATA.find((r) => r.id === 'terran')!.units.find((u) => u.squad[0].pts > 0 && u.abilities.some((a) => a.kind === 'rule' && a.summonsUnitId === 'Holo Decoy'))!
    const roster = { name: 't', raceId: 'terran', units: [entry(nova.id), entry('Holo Decoy', nova.id)], tacticalCardIds: [] } as unknown as Roster
    const imp = importRoster(roster, 'A')!
    expect(imp.units.map((u) => u.card.id)).toEqual([nova.id])
    expect(imp.skipped).toEqual([])
  })
})
