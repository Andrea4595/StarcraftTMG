import type { Roster } from '../types'

/**
 * '바로 AI와 한 판'용 연습 로스터 (800 광물). 처음 해 보는 사람도 알아보기 쉬운 기본 유닛 위주로,
 * 로스터 화면과 같은 편성 규칙을 지킨다 (tutorialRosters.test.ts). 기기에 저장하지 않는다.
 */
export const TUTORIAL_ROSTERS: Record<'terran' | 'zerg', Roster> = {
  terran: {
    id: 'tutorial-terran',
    name: '연습용 테란 정규군',
    raceId: 'terran',
    factionCardId: 'Terran Armed Forces',
    mineralCap: 800,
    tacticalCardIds: ['Engineering Bay', 'Barracks (Tech Lab)'],
    units: [
      { id: 'tt-marine', unitId: 'Marine', squadTierIndex: 2, upgradeIndexes: [0] },
      { id: 'tt-marauder', unitId: 'Marauder', squadTierIndex: 1, upgradeIndexes: [0] },
      { id: 'tt-medic', unitId: 'Medic', squadTierIndex: 1, upgradeIndexes: [] },
      { id: 'tt-tank', unitId: 'Siege Tank', squadTierIndex: 0, upgradeIndexes: [0] },
    ],
  },
  zerg: {
    id: 'tutorial-zerg',
    name: '연습용 저그 군단',
    raceId: 'zerg',
    factionCardId: 'Zerg Swarm',
    mineralCap: 800,
    tacticalCardIds: ['Accelerating Creep', 'Spawning Pool', 'Hydralisk Den'],
    units: [
      { id: 'tz-ling1', unitId: 'Zergling', squadTierIndex: 1, upgradeIndexes: [2] },
      { id: 'tz-ling2', unitId: 'Zergling', squadTierIndex: 1, upgradeIndexes: [] },
      { id: 'tz-roach', unitId: 'Roach', squadTierIndex: 1, upgradeIndexes: [] },
      { id: 'tz-hydra', unitId: 'Hydralisk', squadTierIndex: 1, upgradeIndexes: [] },
      { id: 'tz-queen', unitId: 'Queen', squadTierIndex: 0, upgradeIndexes: [] },
    ],
  },
}
