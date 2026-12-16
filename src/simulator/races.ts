import type { RaceData, UnitCard } from '../types'
import { terran } from '../data/terran'
import { zerg } from '../data/zerg'
import { protoss } from '../data/protoss'

export const RACE_DATA: RaceData[] = [terran, zerg, protoss]

/** 이 엔진이 아직 다루는 유닛: 원형·타원형 베이스, 속도가 있는 유닛 */
export const supported = (c: UnitCard) => c.baseSize.shape !== 'cross' && c.stat.spd !== null
