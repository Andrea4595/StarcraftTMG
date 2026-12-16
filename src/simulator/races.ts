import type { RaceData, UnitCard } from '../types'
import { terran } from '../data/terran'
import { zerg } from '../data/zerg'
import { protoss } from '../data/protoss'

export const RACE_DATA: RaceData[] = [terran, zerg, protoss]

/** 이 엔진이 다루는 유닛: 속도가 있는 유닛 (속도 없는 포탑·수정탑 등은 능력으로 소환된다). 십자형 베이스는 같은 지름의 원으로 본다 */
export const supported = (c: UnitCard) => c.stat.spd !== null
