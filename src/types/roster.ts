/** 로스터에 포함된 유닛 스쿼드 한 장. 같은 유닛이라도 스쿼드별로 각자 별도 항목을 가진다 (Unique 유닛/카드는 예외적으로 로스터에 하나만) */
export interface RosterUnitEntry {
  id: string
  unitId: string
  /** UnitCard.squad 배열의 인덱스. 모델 수는 항상 해당 tier의 modelMax를 사용한다 */
  squadTierIndex: number
  /** UnitCard.upgrades 배열의 인덱스들. 여러 개 동시 선택 가능 */
  upgradeIndexes: number[]
  /**
   * '원하는 모형만'(perModel) 업그레이드를 몇 모형이 골랐는지 (업그레이드 인덱스 → 수). 켜져 있는데 값이
   * 없으면 1로 본다. 예: 감염된 해병의 야생 변이
   */
  upgradeCounts?: Record<string, number>
  /**
   * 이 유닛이 다른 택티컬 카드/유닛의 능력(summonsUnitId)으로 자동 소환된 것이면, 그 출처 카드/유닛의
   * id. 수동으로 추가한 유닛은 undefined. 값이 있으면 로스터 동기화 로직이 개수를 자동으로 맞추고,
   * 화면에서는 제거 버튼 대신 출처 태그를 보여준다.
   */
  summonedBy?: string
  /**
   * 플레이 모드 화면에서 이 유닛을 맵에 스폰한 스쿼드 등급(UnitCard.squad 인덱스). 로스터에서 정한
   * squadTierIndex와 별개로, 실제 게임에서 깔린 등급을 기록해 서플라이 합계를 내는 데 쓴다. 스폰하지
   * 않았으면 필드 자체가 없다 (Firestore가 undefined 값을 거부하므로 값 대신 키를 지운다).
   */
  spawnedTierIndex?: number
  /**
   * 플레이 모드에서 모델을 잃은 채 예비 병력으로 복귀한 유닛의 등급(UnitCard.squad 인덱스). 다시 투입하면
   * 이 등급으로 깔린다. 로스터 등급 그대로 복귀했거나 복귀한 적이 없으면 필드 자체가 없다.
   */
  reserveTierIndex?: number
  /** 플레이 모드 화면에서 '사망' 처리한 유닛이면 true. 사망하면 스폰 기록은 지워진다 */
  dead?: boolean
}

/** 드래프트로 정한 이번 게임의 시나리오 */
export interface GameScenario {
  missionId: string
  battlefieldId: string
  /** 이 로스터 쪽 플레이어의 색상 (적색/청색). 진입 가장자리·영향권·마커 친화도가 이 색을 따른다 */
  color: 'red' | 'blue'
}

/** 한 라운드에 한 플레이어가 얻은 승점 (임무 카드 득점 조건: 임무 마커 등 / 파괴한 적의 인구수) */
export interface RoundPoints {
  mission: number
  kill: number
}

/** 한 라운드의 양쪽 승점 */
export interface RoundScore {
  me: RoundPoints
  opponent: RoundPoints
}

/** 플레이 모드의 라운드·승점 기록 (기본 규칙서 8.9.2 승점 획득). 처음 바꾸기 전에는 필드 자체가 없다 */
export interface GameScore {
  /** 지금 라운드 (1부터) */
  round: number
  /** 라운드별 승점. rounds[0]이 1라운드. 적지 않은 라운드는 비어 있을 수 있다 */
  rounds: RoundScore[]
}

export interface Roster {
  id: string
  name: string
  /** 로스터 생성 후 사용자가 선택하는 종족. 선택 전에는 null */
  raceId: string | null
  /** RaceData.factionCards 중 이 로스터가 선택한 팩션 카드의 id. 선택 전에는 null */
  factionCardId: string | null
  /** 이 로스터에 설정된 미네랄 예산 */
  mineralCap: number
  /** 팩션 카드 외에 추가로 포함시킨 택티컬 카드 id들 (팩션 카드는 항상 포함되므로 별도 표기 안 함) */
  tacticalCardIds: string[]
  units: RosterUnitEntry[]
  /**
   * 플레이 모드 화면에서 '소모' 처리한 팩션/택티컬 카드들의 키(consumedCardKey). 같은 택티컬 카드를
   * 여러 장 채용했으면 장마다 따로 소모 처리할 수 있도록, 카드 id에 몇 번째 장인지까지 붙여 식별한다.
   * Firestore에 이 필드가 생기기 전에 저장된 로스터는 값이 없을 수 있어 optional이다.
   */
  consumedCardKeys?: string[]
  /** 이 로스터가 게임에 가져가는 임무 카드 id들 (최대 2장, 중복 불가 - 기본 규칙서 9.2). 이 필드가 생기기 전 로스터에는 없다 */
  missionCardIds?: string[]
  /** 이 로스터가 게임에 가져가는 전장 카드 id들 (최대 2장, 중복 불가) */
  battlefieldCardIds?: string[]
  /** 플레이 모드 '게임 준비'(임무 선택 및 드래프트)로 정한 이번 게임의 임무·전장. 정하기 전이면 필드 자체가 없다 */
  scenario?: GameScenario
  /** 플레이 모드의 라운드·승점. 기본값(1라운드, 0:0)에서 바꾸기 전이면 필드 자체가 없다 */
  gameScore?: GameScore
  /**
   * 플레이 모드에서 이 로스터와 대전하는 상대 로스터의 id (같은 앱의 다른 로스터. 보통 상대가 보낸 공유 링크로 추가한 것).
   * 상대를 정하지 않았거나 이 필드가 생기기 전 로스터에는 없다. 가리키는 로스터가 지워졌으면 무시한다
   */
  opponentRosterId?: string
  /**
   * true면 공유 링크로 받아 둔 '공유받은 로스터'다 (게임 모드·시뮬레이터 상대로 받은 것). 내 로스터 목록에는 안 보이고
   * 로스터 목록 창의 '공유받은 로스터' 탭에 따로 보인다. 상대를 바꾸거나 상대로 두던 로스터를 지워도 남는다
   */
  opponentOnly?: true
  /** 사용자가 적어 두는 메모(운영 계획, 상대별 팁 등). 공유 링크에는 넣지 않는다. 비어 있으면 필드 자체가 없다 */
  memo?: string
  /** 로스터 목록 맨 위에 고정한 로스터면 true. 고정하지 않았으면 필드 자체가 없다 (Firestore가 undefined를 거부한다) */
  pinned?: true
  /**
   * 카드 id -> 이 로스터에서 마지막으로 확인한 그 카드 내용의 지문 (roster/cardChanges.ts). 앱 업데이트로 카드
   * 데이터가 바뀌면 지금 지문과 달라져 '카드 내용 변경' 알림이 뜬다. 이 필드가 생기기 전 로스터에는 없다
   */
  cardStamps?: Record<string, string>
  /**
   * 마지막으로 내용이 바뀐 시각(ms). 여러 기기에서 같은 로스터를 고쳤을 때 로그인 시점에 어느 쪽이
   * 더 최신인지 가르는 데 쓴다. 이 필드가 생기기 전에 저장된 로스터에는 없다.
   */
  updatedAt?: number
}

export type GameResult = 'win' | 'loss' | 'draw'

/** 끝난 게임 한 판의 기록 (전적). 로스터와 따로 저장하며, 만든 뒤로는 바꾸지 않는다 */
export interface GameRecord {
  id: string
  /** 게임을 끝내고 기록한 시각(ms) */
  endedAt: number
  result: GameResult
  /** 기록할 때의 내 로스터 이름·종족·진영 카드 (로스터가 나중에 바뀌거나 지워져도 남도록 복사해 둔다) */
  myRosterName: string
  myRaceId: string
  myFactionCardId?: string
  mineralCap: number
  opponent: { raceId?: string; name?: string; factionCardId?: string }
  missionId?: string
  battlefieldId?: string
  color?: 'red' | 'blue'
  rounds: RoundScore[]
  myVp: number
  opponentVp: number
}
