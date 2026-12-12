import type { Rule } from '../types'

/**
 * 시나리오 카드(임무 카드, 전장 카드). 출처: 한국어 P2P 카드 시트 1.1의 '시나리오 카드' 면, 웨이브 4 카드 시트(영문).
 * 한 장의 카드가 앞뒤로 정규전 면과 국지전 면을 가지므로, 카드 하나에 두 면을 함께 담는다.
 * 영문 이름이 확인되지 않은 카드(룰북 스타터 목록에 없는 카드)는 영문 이름을 직접 옮겼다.
 * 웨이브 4 카드(언론 장악, 아이어를 향한 대장정/피바다)는 공식 한국어판이 없어 KO P2P 문체에 맞춘 비공식 번역이다.
 */

/** 교전 규모 (기본 규칙서 9.1.1). 대공세용 시나리오 카드는 아직 없어 대공세 로스터는 정규전 면을 쓴다 */
export type EngagementScale = 'skirmish' | 'standard'

export const SCALE_LABEL: Record<EngagementScale, Rule> = {
  skirmish: { ko: '국지전', en: 'Skirmish' },
  standard: { ko: '정규전', en: 'Standard' },
}

/** 로스터의 광물 한도로 교전 규모를 정한다: 1,000 이하 국지전, 그보다 크면 정규전 면 */
export function scaleForMineralCap(mineralCap: number): EngagementScale {
  return mineralCap <= 1000 ? 'skirmish' : 'standard'
}

export interface MissionSide {
  /** 1라운드 보급품 한도 (시작 보급품) */
  supply: number
  /** 이후 라운드마다 늘어나는 보급품 (보급품 증가) */
  escalation: number
  /** 게임 길이 (라운드 수) */
  length: number
  /** 임무 규칙. 줄마다 한 문단이고 '• '로 시작하면 목록, '라벨:'로 시작하면 라벨을 굵게 */
  rules: Rule
  /** 득점 조건 */
  scoring: Rule
  /** 추가 조건 */
  additional: Rule
}

export interface MissionCard {
  id: string
  name: Rule
  wave: number
  sides: Record<EngagementScale, MissionSide>
}

export type PlayerColor = 'red' | 'blue'

export const COLOR_LABEL: Record<PlayerColor, Rule> = {
  red: { ko: '적색', en: 'Red' },
  blue: { ko: '청색', en: 'Blue' },
}

export interface BattlefieldZone {
  color: PlayerColor
  /** 영향권 영역 다각형 꼭짓점 (인치, 왼쪽 위 기준). 테이블 가장자리에 붙은 변이 진입 가장자리다 */
  points: [number, number][]
}

export interface BattlefieldSide {
  name: Rule
  /** 전장 크기 (인치) */
  width: number
  height: number
  zones: BattlefieldZone[]
  /** [마커 번호, x, y] (인치) */
  markers: [number, number, number][]
}

export interface BattlefieldCard {
  id: string
  wave: number
  sides: Record<EngagementScale, BattlefieldSide>
}

/** 1·3번은 적색, 2·4번은 청색, 5번은 중립 (기본 규칙서 9.2 4단계 마커 친화도) */
export function markerAffinity(n: number): PlayerColor | null {
  if (n === 1 || n === 3) return 'red'
  if (n === 2 || n === 4) return 'blue'
  return null
}

const DESTROYED_KO = '이번 라운드 동안 파괴한 적의 인구수만큼 승점을 획득합니다.'
const DESTROYED_EN = 'Score VPs equal to Enemy Supply destroyed this Round.'
const ALL_ACTIVE: Rule = {
  ko: '모든 임무 마커는 활성화 상태로 시작합니다.',
  en: 'All Mission Markers are Activated.',
}

function specialWin(vp: number): Rule {
  return {
    ko: `특수 승리 조건: 한 플레이어가 ${vp}점 이상의 승점 차이로 앞서게 되면 게임은 즉시 종료됩니다.`,
    en: `SPECIAL WINNING CONDITIONS: The game ends immediately if a Player leads by ${vp}+ VPs.`,
  }
}

function joinRules(...parts: Rule[]): Rule {
  return { ko: parts.map((p) => p.ko).join('\n'), en: parts.map((p) => p.en).join('\n') }
}

export const MISSION_CARDS: MissionCard[] = [
  {
    id: 'supply-drop',
    name: { ko: '보급품 투하', en: 'Supply Drop' },
    wave: 1,
    sides: {
      standard: {
        supply: 6,
        escalation: 2,
        length: 5,
        rules: {
          ko: '모든 임무 마커는 비활성화 상태로 시작합니다.\n라운드 시작 시 (1~4): 비활성화된 임무 마커(1~4) 중 하나를 무작위로 선택하여 활성화 상태로 뒤집습니다.\n5라운드 시작 시: 임무 마커 5는 자동으로 활성화됩니다.',
          en: 'All Mission Markers start Deactivated.\nSTART OF ROUND (1-4): Randomly select one Deactivated Mission Marker (1-4) and flip it to Activated.\nSTART OF ROUND 5: Mission Marker 5 is Activated automatically.',
        },
        scoring: {
          ko: `${DESTROYED_KO}\n첫 번째 라운드 시작부터:\n활성화된 임무 마커를 점령하고 있다면, 해당 마커가 활성화된 라운드 번호와 동일한 승점을 획득한 뒤 그 마커를 제거합니다.`,
          en: `${DESTROYED_EN}\nFROM ROUND 1:\nIf you Control an Activated Mission Marker, gain VPs equal to the number of the Round in which it was Activated, then remove that Marker.`,
        },
        additional: specialWin(12),
      },
      skirmish: {
        supply: 4,
        escalation: 1,
        length: 4,
        rules: {
          ko: '모든 임무 마커는 비활성화 상태로 시작합니다.\n라운드 시작 시 (2~4): 비활성화된 임무 마커(1, 2, 5) 중 하나를 무작위로 선택하여 활성화 상태로 뒤집습니다.',
          en: 'All Mission Markers start Deactivated.\nSTART OF ROUND (2-4): Randomly select one Deactivated Mission Marker (1, 2, 5) and flip it to Activated.',
        },
        scoring: {
          ko: `${DESTROYED_KO}\n두 번째 라운드 시작부터:\n활성화된 임무 마커를 점령하고 있다면, 해당 마커가 활성화된 라운드 번호와 동일한 승점을 획득한 뒤 그 마커를 제거합니다.`,
          en: `${DESTROYED_EN}\nFROM ROUND 2:\nIf you Control an Activated Mission Marker, gain VPs equal to the number of the Round in which it was Activated, then remove that Marker.`,
        },
        additional: specialWin(8),
      },
    },
  },
  ...(['hold-position', 'frontlines', 'gather-resources'] as const).map((id): MissionCard => {
    const scoringTail: Record<typeof id, Rule> = {
      'hold-position': {
        ko: '두 번째 라운드 시작부터:\n중립 임무 마커 또는 자신의 색상 임무 마커를 점령 중이라면, 해당 임무 마커 하나당 승점 1점을 획득합니다.\n상대 색상의 임무 마커를 점령 중이라면, 해당 임무 마커 하나당 승점 2점을 획득합니다.',
        en: 'FROM ROUND 2:\nGain 1 VP for each Controlled Mission Marker that is Neutral or associated with your colour.\nGain 2 VPs for each Controlled Mission Marker that is associated with Opponent colour.',
      },
      frontlines: {
        ko: '두 번째 라운드 시작부터:\n점령 중인 임무 마커 하나당 승점 1점을 획득합니다.\n이번 라운드에 상대에게서 빼앗은 마커라면 추가로 승점 2점을 획득합니다.',
        en: 'FROM ROUND 2:\nGain 1 VP for each Controlled Mission Marker.\nGain 2 additional VPs for each Marker you took from the Opponent this Round.',
      },
      'gather-resources': {
        ko: '두 번째 라운드 시작부터:\n점령 중인 상대 색상의 임무 마커 하나당 승점 2점을 획득합니다.',
        en: 'FROM ROUND 2:\nGain 2 VPs for each Controlled Mission Marker that is associated with Opponent colour.',
      },
    }
    const harvest: Rule = {
      ko: '공세 단계: 교전 중이 아닌 유닛이 점령 중인 중립 임무 마커 또는 상대 색상의 임무 마커의 3인치 이내에 있다면, 일반 행동 대신 채취 행동을 수행할 수 있습니다.\n채취 행동: 승점 1점을 획득합니다.',
      en: 'ASSAULT PHASE: A Unit that is not Engaged and is Within 3" of a Controlled Neutral Mission Marker or a Mission Marker of Opponent colour may perform a Harvest action instead of a normal action.\nHARVEST ACTION: Gain 1 VP.',
    }
    const names: Record<typeof id, Rule> = {
      'hold-position': { ko: '위치 사수', en: 'Hold Position' },
      frontlines: { ko: '최전선', en: 'Frontlines' },
      'gather-resources': { ko: '자원 채취', en: 'Gather the Resources' },
    }
    const side = (supply: number, escalation: number, winVp: number): MissionSide => ({
      supply,
      escalation,
      length: 5,
      rules: ALL_ACTIVE,
      scoring: joinRules({ ko: DESTROYED_KO, en: DESTROYED_EN }, scoringTail[id]),
      additional: id === 'gather-resources' ? joinRules(harvest, specialWin(winVp)) : specialWin(winVp),
    })
    return { id, name: names[id], wave: 1, sides: { standard: side(6, 2, 10), skirmish: side(3, 1, 8) } }
  }),
  {
    id: 'divide-and-conquer',
    name: { ko: '분할 정복', en: 'Divide and Conquer' },
    wave: 1,
    sides: (() => {
      const rules: Rule = {
        ko: '모든 임무 마커는 활성화 상태로 시작합니다.\n전장 카드에 표시된 것처럼 전장을 4개의 구역으로 나눕니다.',
        en: 'All Mission Markers are Activated.\nDivide the battlefield into 4 quarters as shown on the Deployment Card.',
      }
      const scoring: Rule = {
        ko: `${DESTROYED_KO}\n첫 번째 라운드 시작부터:\n각 전장 구역마다 현재 최종 인구수를 계산합니다. 자신의 현재 최종 인구수가 상대보다 높은 구역 하나당 승점 1점을 획득합니다.\n이때 각 구역 안에 완전히 들어와 있는 유닛만 인구수를 더합니다.\n유닛이 임무 마커를 점령하고 있다면, 구역 장악 판정 시 해당 유닛의 인구수는 +1 증가한 것으로 간주합니다.\n임무 마커 5번을 점령하고 있다면 승점 2점을 획득합니다.`,
        en: `${DESTROYED_EN}\nFROM ROUND 1:\nTotal the Current Supply in each quarter. Gain 1 VP for each quarter where your total is higher than your Opponent's.\nOnly Units wholly within a quarter count towards it.\nA Unit that Controls a Mission Marker counts its Supply as +1 for this check.\nGain 2 VPs if you Control Mission Marker 5.`,
      }
      return {
        standard: { supply: 8, escalation: 2, length: 4, rules, scoring, additional: specialWin(10) },
        skirmish: { supply: 4, escalation: 1, length: 4, rules, scoring, additional: specialWin(8) },
      }
    })(),
  },
  {
    id: 'relic-hunt',
    name: { ko: '유물 사냥', en: 'Relic Hunt' },
    wave: 1,
    sides: (() => {
      const scoring = (perUnit: number, perMarker: number): Rule => ({
        ko: `${DESTROYED_KO}\n5라운드 종료 시: 임무 마커를 획득하고 아군 영향권에 완전히 들어온 각 아군 유닛마다 승점 ${perUnit}점을 획득합니다.\n적 유닛이 획득하지 않은 자신의 색상과 연관된 각 임무 마커마다 승점 ${perMarker}점을 획득합니다.`,
        en: `${DESTROYED_EN}\nEND OF ROUND 5: Gain ${perUnit} VPs for each Friendly Unit that carries a Mission Marker and is wholly within your Zone of Influence.\nGain ${perMarker} VP${perMarker > 1 ? 's' : ''} for each Mission Marker associated with your colour that is not carried by an Enemy Unit.`,
      })
      const additional: Rule = {
        ko: '득점 단계: 두 번째 라운드 시작부터, 유닛은 중립이거나 상대방 색상과 연관된 점령한 임무 마커의 3인치 범위에 들어온 상태라면, 그 유닛은 해당 마커를 획득할 수 있습니다.\n획득: 임무 마커를 해당 유닛 카드 위에 올려놓습니다.\n임무 마커를 획득한 유닛은 이런 경우 마커를 내립니다.\n• 현재 인구수가 감소한 경우.\n• 배치 효과를 해결하기 전\n• 자신보다 현재 전체 인구수가 더 높은 적과 교전 중인 경우\n• 파괴되거나, 전장에서 제거되거나, 예비 병력으로 복귀하는 경우\n유닛이 임무 마커를 내릴 때, 상대방이 해당 유닛(또는 마지막으로 제거된 모형)의 2인치 범위에 들어온 위치에 임무 마커를 배치합니다.\n유닛은 한 번에 하나의 임무 마커만 획득할 수 있습니다.',
        en: 'SCORING PHASE: From Round 2, a Unit Within 3" of a Controlled Mission Marker that is Neutral or associated with Opponent colour may pick up that Marker.\nPICK UP: Place the Mission Marker on that Unit\'s card.\nA Unit carrying a Mission Marker drops it when:\n• its Current Supply is reduced.\n• before resolving a Deploy effect.\n• it is Engaged with an Enemy that has a higher Current Supply.\n• it is Destroyed, removed from the battlefield, or returned to Reserves.\nWhen a Unit drops a Mission Marker, the Opponent places it Within 2" of that Unit (or the last model removed).\nA Unit can carry only one Mission Marker at a time.',
      }
      return {
        standard: { supply: 6, escalation: 2, length: 5, rules: ALL_ACTIVE, scoring: scoring(4, 2), additional },
        skirmish: { supply: 3, escalation: 1, length: 5, rules: ALL_ACTIVE, scoring: scoring(3, 1), additional },
      }
    })(),
  },
  {
    id: 'fire-from-the-sky',
    name: { ko: '하늘에서 쏟아지는 불벼락', en: 'Fire from the Sky' },
    wave: 1,
    sides: (() => {
      const rules: Rule = {
        ko: '모든 임무 마커는 활성화 상태로 시작합니다.\n전장 준비 중 각 임무 마커 옆에 D6 하나를 놓아 해당 마커의 파괴 공작 단계를 표시합니다. 각 임무 마커의 시작 파괴 공작 단계는 1로 설정합니다.',
        en: 'All Mission Markers are Activated.\nDuring battlefield setup, place a D6 next to each Mission Marker to show its Sabotage Level. Each Mission Marker starts at Sabotage Level 1.',
      }
      const scoring: Rule = {
        ko: `${DESTROYED_KO}\n두 번째 라운드 시작부터:\n중립이거나 상대 색상에 해당하는 점령 중인 임무 마커 하나당 승점을 획득합니다. 획득하는 승점은 해당 마커의 파괴 공작 단계와 같습니다.\n• 파괴 공작 단계 3 = 승점 3\n• 파괴 공작 단계 2 = 승점 2\n• 파괴 공작 단계 1 = 승점 1`,
        en: `${DESTROYED_EN}\nFROM ROUND 2:\nFor each Controlled Mission Marker that is Neutral or associated with Opponent colour, gain VPs equal to its Sabotage Level.\n• Sabotage Level 3 = 3 VPs\n• Sabotage Level 2 = 2 VPs\n• Sabotage Level 1 = 1 VP`,
      }
      const additional = (vp: number) =>
        joinRules(
          {
            ko: '공세 단계: 교전 중이 아닌 유닛이 점령 중인 중립 임무 마커 또는 상대 색상의 임무 마커의 3인치 이내에 있다면, 일반 행동 대신 파괴 공작 행동을 수행할 수 있습니다.\n파괴 공작 행동: 해당 임무 마커의 파괴 공작 단계를 1 감소시키거나 증가시킵니다. 최소 1, 최대 3입니다.',
            en: 'ASSAULT PHASE: A Unit that is not Engaged and is Within 3" of a Controlled Neutral Mission Marker or a Mission Marker of Opponent colour may perform a Sabotage action instead of a normal action.\nSABOTAGE ACTION: Raise or lower that Mission Marker\'s Sabotage Level by 1 (minimum 1, maximum 3).',
          },
          specialWin(vp),
        )
      return {
        standard: { supply: 5, escalation: 3, length: 5, rules, scoring, additional: additional(10) },
        skirmish: { supply: 3, escalation: 2, length: 5, rules, scoring, additional: additional(8) },
      }
    })(),
  },
  {
    id: 'media-blitz',
    name: { ko: '언론 장악', en: 'Media Blitz' },
    wave: 4,
    sides: (() => {
      const scoring: Rule = {
        ko: `${DESTROYED_KO}\n2라운드 및 3라운드 종료 시:\n• 점령 중인 자신의 색상 임무 마커 하나당 승점 1점을 획득합니다.\n• 점령 중인 상대 색상의 임무 마커 하나당 승점 2점을 획득합니다.\n• 점령 중인 중립 임무 마커 하나당 승점 3점을 획득합니다.\n4라운드 및 5라운드 종료 시:\n• 점령 중인 상대 색상의 임무 마커 하나당 승점 1점을 획득합니다.\n• 점령 중인 중립 임무 마커 하나당 승점 2점을 획득합니다.`,
        en: `${DESTROYED_EN}\nEND OF ROUND 2 & 3:\n• Gain 1 VP for each Controlled Mission Marker that is associated with your colour.\n• Gain 2 VPs for each Controlled Mission Marker that is associated with Opponent colour.\n• Gain 3 VPs for each Controlled Mission Marker that is Neutral.\nEND OF ROUND 4 & 5:\n• Gain 1 VP for each Controlled Mission Marker that is associated with Opponent colour.\n• Gain 2 VPs for each Controlled Mission Marker that is Neutral.`,
      }
      return {
        standard: { supply: 6, escalation: 2, length: 5, rules: ALL_ACTIVE, scoring, additional: specialWin(10) },
        skirmish: { supply: 3, escalation: 1, length: 5, rules: ALL_ACTIVE, scoring, additional: specialWin(8) },
      }
    })(),
  },
]

/** 직사각형 영역 꼭짓점 */
function rect(x: number, y: number, w: number, h: number): [number, number][] {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]
}

const name = (ko: string, en: string): Rule => ({ ko, en })

export const BATTLEFIELD_CARDS: BattlefieldCard[] = [
  {
    id: 'acropolis',
    wave: 1,
    sides: {
      standard: {
        name: name('아크로폴리스', 'Acropolis'),
        width: 54,
        height: 36,
        zones: [
          { color: 'red', points: rect(0, 0, 18, 6) },
          { color: 'blue', points: rect(36, 0, 18, 6) },
          { color: 'blue', points: rect(0, 30, 18, 6) },
          { color: 'red', points: rect(36, 30, 18, 6) },
        ],
        markers: [[1, 12, 12], [2, 42, 12], [3, 42, 24], [4, 12, 24], [5, 27, 18]],
      },
      skirmish: {
        name: name('황무지', 'Dirt Side'),
        width: 36,
        height: 36,
        zones: [
          { color: 'red', points: [[0, 0], [12, 0], [12, 6], [6, 6], [6, 12], [0, 12]] },
          { color: 'blue', points: [[36, 24], [36, 36], [24, 36], [24, 30], [30, 30], [30, 24]] },
        ],
        markers: [[1, 6, 18], [2, 30, 18], [5, 18, 18]],
      },
    },
  },
  {
    id: 'encounter',
    wave: 1,
    sides: {
      standard: {
        name: name('조우전', 'Encounter'),
        width: 54,
        height: 36,
        zones: [
          { color: 'blue', points: rect(18, 0, 18, 6) },
          { color: 'blue', points: rect(0, 12, 6, 12) },
          { color: 'red', points: rect(18, 30, 18, 6) },
          { color: 'red', points: rect(48, 12, 6, 12) },
        ],
        markers: [[1, 12, 12], [2, 42, 24], [3, 42, 12], [4, 12, 24], [5, 27, 18]],
      },
      skirmish: {
        name: name('푸른 계곡', 'Blue Valley'),
        width: 36,
        height: 36,
        zones: [
          { color: 'red', points: rect(0, 0, 6, 6) },
          { color: 'blue', points: rect(0, 12, 6, 12) },
          { color: 'red', points: rect(30, 12, 6, 12) },
          { color: 'blue', points: rect(30, 30, 6, 6) },
        ],
        markers: [[1, 12, 30], [2, 24, 6], [5, 18, 18]],
      },
    },
  },
  {
    id: 'proving-grounds',
    wave: 1,
    sides: {
      standard: {
        name: name('성능 시험장', 'Proving Grounds'),
        width: 54,
        height: 36,
        zones: [
          { color: 'red', points: rect(0, 0, 6, 36) },
          { color: 'red', points: rect(48, 0, 6, 36) },
          { color: 'blue', points: rect(18, 0, 18, 6) },
        ],
        markers: [[1, 12, 12], [2, 36, 24], [3, 42, 12], [4, 18, 24], [5, 27, 12]],
      },
      skirmish: {
        name: name('차 평원', 'Char Plains'),
        width: 36,
        height: 36,
        zones: [
          { color: 'blue', points: rect(18, 0, 18, 6) },
          { color: 'red', points: rect(18, 30, 18, 6) },
        ],
        markers: [[1, 6, 30], [2, 6, 6], [5, 24, 18]],
      },
    },
  },
  {
    id: 'breakthrough',
    wave: 1,
    sides: {
      standard: {
        name: name('돌파구', 'Breakthrough'),
        width: 54,
        height: 36,
        zones: [
          { color: 'blue', points: rect(0, 0, 6, 36) },
          { color: 'red', points: rect(48, 0, 6, 36) },
        ],
        markers: [[1, 18, 6], [2, 36, 6], [3, 36, 30], [4, 18, 30], [5, 27, 18]],
      },
      skirmish: {
        name: name('프론티어', 'Frontier'),
        width: 36,
        height: 36,
        zones: [
          { color: 'red', points: rect(12, 0, 12, 6) },
          { color: 'red', points: rect(12, 30, 12, 6) },
          { color: 'blue', points: rect(0, 12, 6, 12) },
          { color: 'blue', points: rect(30, 12, 6, 12) },
        ],
        markers: [[1, 6, 30], [2, 30, 6], [5, 18, 18]],
      },
    },
  },
  {
    id: 'typhoon',
    wave: 1,
    sides: {
      standard: {
        name: name('태풍', 'Typhoon'),
        width: 54,
        height: 36,
        zones: [
          { color: 'red', points: [[30, 0], [54, 0], [54, 18], [48, 18], [48, 6], [30, 6]] },
          { color: 'blue', points: [[0, 18], [6, 18], [6, 30], [24, 30], [24, 36], [0, 36]] },
        ],
        markers: [[1, 18, 12], [2, 6, 6], [3, 48, 30], [4, 36, 24], [5, 27, 18]],
      },
      skirmish: {
        name: name('아그리아 계곡', 'Agria Valley'),
        width: 36,
        height: 36,
        zones: [
          { color: 'red', points: [[0, 0], [12, 0], [12, 6], [6, 6], [6, 12], [0, 12]] },
          { color: 'blue', points: [[36, 24], [36, 36], [24, 36], [24, 30], [30, 30], [30, 24]] },
        ],
        markers: [[1, 6, 30], [2, 30, 6], [5, 18, 18]],
      },
    },
  },
  {
    id: 'gauntlet',
    wave: 1,
    sides: {
      standard: {
        name: name('건틀릿', 'Gauntlet'),
        width: 54,
        height: 36,
        zones: [
          { color: 'red', points: rect(0, 0, 54, 6) },
          { color: 'blue', points: rect(0, 30, 54, 6) },
        ],
        markers: [[1, 12, 12], [2, 42, 24], [3, 36, 12], [4, 18, 24], [5, 27, 18]],
      },
      skirmish: {
        name: name('버려진 야영지', 'Abandoned Camp'),
        width: 36,
        height: 36,
        zones: [
          { color: 'blue', points: rect(0, 0, 36, 6) },
          { color: 'red', points: rect(0, 30, 36, 6) },
        ],
        markers: [[1, 6, 18], [2, 30, 18], [5, 18, 18]],
      },
    },
  },
  {
    id: 'bridge-too-close',
    wave: 1,
    sides: {
      standard: {
        name: name('너무나도 가까운 다리', 'A Bridge Too Close'),
        width: 54,
        height: 36,
        zones: [
          { color: 'blue', points: [[0, 0], [27, 0], [27, 6], [6, 6], [6, 36], [0, 36]] },
          { color: 'red', points: [[27, 0], [54, 0], [54, 36], [48, 36], [48, 6], [27, 6]] },
        ],
        markers: [[1, 36, 15], [2, 18, 15], [3, 42, 30], [4, 12, 30], [5, 27, 30]],
      },
      skirmish: {
        name: name('송전선', 'Power Lines'),
        width: 36,
        height: 36,
        zones: [
          { color: 'blue', points: [[0, 0], [18, 0], [18, 6], [6, 6], [6, 36], [0, 36]] },
          { color: 'red', points: [[18, 0], [36, 0], [36, 36], [30, 36], [30, 6], [18, 6]] },
        ],
        markers: [[1, 24, 15], [2, 12, 15], [5, 18, 30]],
      },
    },
  },
  {
    id: 'long-march-for-aiur',
    wave: 4,
    sides: {
      standard: {
        name: name('아이어를 향한 대장정', 'The Long March for Aiur'),
        width: 54,
        height: 36,
        zones: [
          { color: 'red', points: [[0, 0], [18, 0], [18, 6], [6, 6], [6, 9], [0, 9]] },
          { color: 'blue', points: [[0, 27], [6, 27], [6, 30], [18, 30], [18, 36], [0, 36]] },
        ],
        markers: [[1, 24, 6], [2, 24, 30], [3, 42, 12], [4, 42, 24], [5, 12, 18]],
      },
      skirmish: {
        name: name('피바다', 'Blood Bath'),
        width: 36,
        height: 36,
        zones: [
          { color: 'red', points: [[0, 0], [12, 0], [12, 6], [6, 6], [6, 12], [0, 12]] },
          { color: 'blue', points: [[24, 0], [36, 0], [36, 12], [30, 12], [30, 6], [24, 6]] },
          { color: 'blue', points: [[0, 24], [6, 24], [6, 30], [12, 30], [12, 36], [0, 36]] },
          { color: 'red', points: [[36, 24], [36, 36], [24, 36], [24, 30], [30, 30], [30, 24]] },
        ],
        markers: [[1, 6, 18], [2, 30, 18], [5, 18, 18]],
      },
    },
  },
]

export function findMissionCard(id: string): MissionCard | undefined {
  return MISSION_CARDS.find((c) => c.id === id)
}

export function findBattlefieldCard(id: string): BattlefieldCard | undefined {
  return BATTLEFIELD_CARDS.find((c) => c.id === id)
}

/**
 * 라운드의 보급품 한도 (기본 규칙서 6.2, 9.1): 1라운드는 시작 보급품, 이후 라운드마다 보급품 증가만큼 늘어난다.
 * 최종 라운드(게임 길이)부터는 무제한이라 null
 */
export function supplyLimitForRound(side: MissionSide, round: number): number | null {
  if (round >= side.length) return null
  return side.supply + side.escalation * (Math.max(round, 1) - 1)
}

/** 임무 카드 추가 조건의 특수 승리 조건(승점 N점 이상 차이로 앞서면 즉시 종료)의 N. 없으면 null */
export function specialWinLead(side: MissionSide): number | null {
  const m = /leads by (\d+)\+ VPs/.exec(side.additional.en)
  return m ? Number(m[1]) : null
}
