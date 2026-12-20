import { describe, expect, it } from 'vitest'
import { medic } from '../data/terran/units/medic'
import { marauder } from '../data/terran/units/marauder'
import { siegeTank } from '../data/terran/units/siegeTank'
import { marine } from '../data/terran/units/marine'
import { infestedMarine } from '../data/zerg/units/infestedMarine'
import { goliath } from '../data/terran/units/goliath'
import { reaver } from '../data/protoss/units/reaver'
import { highTemplar } from '../data/protoss/units/highTemplar'
import { roleOf } from './roles'

describe('roleOf', () => {
  it('카드 스탯·능력으로 역할을 정한다', () => {
    expect(roleOf(medic).role).toBe('support')
    expect(roleOf(marauder).role).toBe('tank')
    expect(roleOf(siegeTank).role).toBe('artillery')
    expect(roleOf(marine).role).toBe('line')
    expect(roleOf(goliath).role).toBe('skirmisher')
    expect(roleOf(infestedMarine).role).toBe('tank')
    // 파괴자: 갑충탄이 피해를 내므로 물러서서 거리를 둔다
    expect(roleOf(reaver).role).toBe('skirmisher')
    expect(roleOf(highTemplar).role).toBe('skirmisher')
  })
})
