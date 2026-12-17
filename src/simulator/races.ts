import type { RaceData, UnitCard } from '../types'
import { terran } from '../data/terran'
import { zerg } from '../data/zerg'
import { protoss } from '../data/protoss'

export const RACE_DATA: RaceData[] = [terran, zerg, protoss]

/**
 * 이 엔진이 다루는 유닛: 속도가 있는 유닛과 생체 구조물(부패주둥이: 전개만 하고 움직이지 않는다).
 * 구조물(포탑·수정탑·오메가 벌레)은 카드 능력으로 소환된다. 십자형 베이스는 같은 지름의 원으로 본다
 */
export const supported = (c: UnitCard) => c.stat.spd !== null || c.abilities.some((a) => a.kind === 'rule' && a.id === 'Biological Structure')
