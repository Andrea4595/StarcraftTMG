export const PHASES = ['Any', 'Movement', 'Assault', 'Combat'] as const
export type Phase = (typeof PHASES)[number]

export const UNIT_TYPES = ['Hero', 'Core', 'Elite', 'Support', 'Other'] as const
export type UnitType = (typeof UNIT_TYPES)[number]

export const ABILITY_TYPES = ['Passive', 'Active', 'Reaction'] as const
export type AbilityType = (typeof ABILITY_TYPES)[number]

export const TARGET_TYPES = ['All', 'Ground', 'Flying'] as const
export type TargetType = (typeof TARGET_TYPES)[number]

export const SURGE_TYPES = ['Light', 'Armoured'] as const
export type SurgeType = (typeof SURGE_TYPES)[number]

/** 원문/번역문 쌍 */
export interface Rule {
  en: string
  ko: string
}

/** 시뮬레이터 '범위 표시기' 기능에 쓰이는 거리 가이드라인 한 줄. alwaysShow가 false면 필요할 때만 켜서 보는 범위 */
export interface RangeIndicator {
  inch: number
  alwaysShow: boolean
}

/**
 * 'ANTI-EVADE (2)', 'BURST FIRE 8" (3)' 처럼 이름 뒤에 붙는 괄호/단위 표기.
 * 키워드 규칙 설명 기능에서 name으로 레퍼런싱하기 위해 name과 분리해서 저장.
 */
export interface Keyword {
  name: string
  suffix?: string
}

interface AbilityBase {
  /** 안정적인 영문 식별자. 기존 영문 name 문자열과 동일한 값 (sealed weapon 판정 등에 쓰임) */
  id: string
  name: Rule
  phase: Phase
}

export interface RuleAbility extends AbilityBase {
  kind: 'rule'
  rule: Rule
  type: AbilityType
  /** Command Point 비용 (명칭은 종족에 따라 달라짐). 'X'는 사용 시점에 가변적으로 지불하는 비용 */
  cost: number | 'X'
  /**
   * 이 능력이 강화하는, 같은 유닛의 다른 어빌리티/무기 id들. 카드 상세의 '강화:' 정방향 목록과,
   * 그 대상 쪽의 역방향 목록을 이 필드 하나로 만든다 — 텍스트를 기계적으로 스캔해 자동으로
   * 찾아내지 않는 이유는, 이름을 그대로 언급하지 않는 관계(예: 해병/불곰의 전투 자극제가 이름을
   * 대지 않고 '모든 근접무기'라고만 말하며 근접무기를 강화하는 경우)를 놓치기 때문. 어빌리티
   * 텍스트는 앞으로 거의 바뀌지 않을 데이터라, 처음 한 번만 채워두면 유지보수 부담이 크지 않다.
   */
  enhances?: string[]
  /** 이 능력이 전장에 배치하는 토큰의 id (data/tokens.ts의 TokenEntry.id 참조). 시뮬레이터 연동 데이터의 tokens 목록을 만드는 데 쓰인다 */
  placesTokenId?: string
  /**
   * 이 능력을 가진 카드/유닛이 로스터에 있을 때 자동으로 로스터에 추가돼야 하는 유닛의 id
   * (UnitCard.id 참조, 예: 'Point Defense Drone'). 지정돼 있으면 로스터 동기화 로직이 이 카드/유닛의
   * 수만큼 해당 유닛을 자동으로 추가/제거한다 — 사용자가 직접 추가하거나 제거할 수 없다.
   */
  summonsUnitId?: string
  /**
   * 서플라이 풀을 계산할 때 이 유닛의 서플라이 값을 (더하지 않고) 이 수치로 대입해 취급하게 만드는
   * 능력이면 지정. 예: 의무관 '고급 의무관 시설'은 "서플라이 값은 0으로 취급한다"는 룰이라 0.
   * 시뮬레이터 연동 데이터의 SimulatorExportUnit.supply_override를 만드는 데 쓰인다.
   */
  supplyOverride?: number
  /**
   * 이 능력의 '사용' 버튼을 눌렀을 때 시뮬레이터가 제공해야 하는 상호작용 기능. 지정돼 있지 않으면
   * 텍스트만 보여주면 충분한 능력이라는 뜻이며(대부분의 능력이 여기 해당) 그 경우 시뮬레이터는 아무
   * 기능도 만들 필요가 없다.
   *
   * placesTokenId/summonsUnitId와는 별개의 필드다 — 그 둘은 각각 로스터 자동 소환 로직과 시뮬레이터
   * 연동 데이터의 tokens 목록을 만드는 데 쓰이는, 목적이 다른 필드다. 예를 들어 '궤멸충 변화'(고치)는
   * 게임 중 소환형 상호작용이 필요하지만, 로스터에 궤멸충을 자동으로 추가하면 안 되므로 summonsUnitId는
   * 쓰지 않고 simulatorFeature만 채운다.
   */
  simulatorFeature?: SimulatorFeature
}

/**
 * RuleAbility.placement에 쓰이는 배치 위치 제약.
 * - 'contact': 특정 유닛과 베이스 접촉(거리 0)
 * - 'within': 기준점으로부터 range 인치 '이내'
 * - 'atLeast': 기준점(주로 적 유닛)으로부터 range 인치 '이상' 떨어짐
 * - 'anywhere': 제약 없음(전장 아무곳)
 */
export interface Placement {
  rangeType: 'contact' | 'within' | 'atLeast' | 'anywhere'
  /** 'contact'/'anywhere'가 아니면 인치 값 */
  range?: number
}

export type SimulatorFeature =
  /** 사거리 내(또는 무제한) 아군/적 유닛 하나를 지정해 효과를 적용 */
  | { kind: 'targetOne'; side: 'ally' | 'enemy'; range: number | null }
  /** 이 유닛 자신을 재배치(이동) */
  | { kind: 'selfMove'; range: number | null }
  /** data/tokens.ts의 토큰을 전장에 배치 */
  | { kind: 'placeToken'; tokenId: string; placement: Placement }
  /** 완전한 유닛을 전장에 배치. replacesSelfModel이면 배치와 동시에 이 능력을 쓴 유닛의 모델 하나를 제거 */
  | { kind: 'summonUnit'; unitId: string; placement: Placement; replacesSelfModel?: boolean }

export interface WeaponProfile extends AbilityBase {
  kind: 'weapon'
  stat: {
    /** 사거리. 'E'는 근접(Engagement Range) 무기를 뜻함 */
    rng: number | 'E'
    tgt: TargetType
    /** 주사위 굴리는 개수. 'BT+4'처럼 Blast Template(BT) 표기가 섞인 경우도 있어 문자열도 허용 */
    roa: number | string
    /** 명중, '0+' 양식 */
    hit: string
    /** 다중 선택 가능 */
    surge: SurgeType[]
    /** D3, D6, D3+1 같은 형식 */
    sDie: string
    dmg: number
    keyword: Keyword[]
  }
}

export type Ability = RuleAbility | WeaponProfile

/**
 * 미네랄 비용. 스쿼드 크기와 무관하게 고정이면 number.
 * 스쿼드 tier(UnitCard.squad)에 따라 값이 달라지면, squad와 같은 길이/순서의 배열로 대응.
 * 예: squad가 [1-3, 4-6, 7-9] 3 tier면 pts도 [소, 소, 대] 형태로 3개.
 */
export type SquadScaledCost = number | number[]

export interface Upgrade {
  ability: Ability
  pts: SquadScaledCost
  /** 이 업그레이드가 대체/강화하는 기본 무기·능력의 id. 없으면 undefined ('FOR -') */
  forId?: string
  /**
   * forId 무기를 유닛 전체가 아니라 원하는 수의 모델만 골라 대체하는 무기 업그레이드면 true.
   * 켜도 원래 무기를 봉인하지 않고(나머지 모델은 계속 사용) FOR 표기에 '원하는 모델만'을 붙인다.
   * 몇 명이 바꿀지는 앱에서 추적하지 않는다. 예: 감염된 해병의 야생 변이
   */
  perModel?: boolean
}

interface CardBase {
  /**
   * 안정적인 영문 식별자. 원래 name이 하던 역할(로스터 저장 데이터, 팩션/택티컬 카드
   * 선택 상태 등에서의 식별키)을 그대로 이어받는다 — 기존 영문 name 문자열과 동일한 값을 쓴다.
   */
  id: string
  name: Rule
  /** 유니크일 경우 로스터에 하나만 포함시킬 수 있다. */
  isUnique: boolean
  /** 프로젝트 내 이미지 경로. 텍스트 기반 렌더링에서는 사용하지 않을 수 있음 */
  thumb?: string
  /** 기본 구성 이후 추가 웨이브로 출시된 카드면 그 웨이브 번호 (2, 3, ...). 기본 구성품은 undefined */
  wave?: number
}

/**
 * 미니어처의 물리 베이스 크기(mm). 사용자에게 노출하는 정보가 아니라, 다른 앱과의
 * 데이터 연동을 위해 보관한다. 원형(diameterMm 하나) / 타원형(widthMm x lengthMm) /
 * 십자형(밤까마귀처럼 가로·세로 막대가 겹친 베이스, 전체 외곽 widthMm x lengthMm)을
 * 표현 가능하도록 shape로 판별한다.
 */
export type BaseSize =
  | { shape: 'circle'; diameterMm: number }
  | { shape: 'oval'; widthMm: number; lengthMm: number }
  | { shape: 'cross'; widthMm: number; lengthMm: number }

export interface Squad {
  /** Min과 Max 사이의 유닛 수는 이 스쿼드에 해당한다. */
  modelMin: number
  modelMax: number
  /** 이 스쿼드가 소모하는 보급 */
  supply: number
  /** 로스터에 포함시키는데 들어가는 미네랄 비용 */
  pts: number
}

export interface UnitCard extends CardBase {
  category: 'unit'
  type: UnitType
  stat: {
    /** null이면 이 스탯 자체가 없는 유닛(예: 쉴드 없음) */
    shld: number | null
    /** null이면 이동 불가 유닛(예: 고정 배치된 드론) */
    spd: {
      /** 리더 모델이 이동하는 거리 */
      move: number
      /** 코헤런시 거리. 기본값은 규칙상 3이며, 능력으로 변경될 수 있다 */
      cohesion: number
    } | null
    /** 회피, '0+' 양식 */
    eva: string
    /** 방어력, '0+' 양식 */
    arm: string
    hp: number
    siz: number | null
  }
  /** 무기 KEYWORD와 별개인 유닛 자체의 태그 (예: Biological, Light, Ground) */
  tags: Keyword[]
  /** 이 유닛(모델) 자체가 DISPLACEMENT 키워드를 지니는지. 유닛이 배치하는 토큰의 변위 여부와는 별개 */
  hasDisplacement?: boolean
  /** 시뮬레이터의 '범위 표시기' 기능에 쓰이는 거리 가이드라인. 없으면 표시할 범위가 없는 것 */
  ranges?: RangeIndicator[]
  baseSize: BaseSize
  /**
   * 이 유닛과 같은 로스터에 함께 넣을 수 없는 유닛 id들 (예: 노바 강습 모드 ↔ 노바 은신 모드).
   * 양쪽 유닛 모두에 서로를 적어 둔다.
   */
  excludesUnitIds?: string[]
  squad: Squad[]
  abilities: Ability[]
  upgrades: Upgrade[]
}

export interface Slot {
  unitType: UnitType
  count: number
}

/**
 * 팩션 카드가 '아미 구성 시 정확히 한 장 넣으라'고 요구하는 택티컬 카드 묶음.
 * - Creep: 점막 카드 (케리건/자가라/저그 군단의 '저그 점막' 규칙)
 * - Virus: 바이러스 카드 (스투코프의 부대의 '감염' 규칙. 점막 카드 대신 넣는다)
 */
export const CARD_GROUPS = ['Creep', 'Virus'] as const
export type CardGroup = (typeof CARD_GROUPS)[number]

export interface TacticalCard extends CardBase {
  category: 'tactical'
  /** 이 카드가 속한 카드 묶음. 지정돼 있으면 그 묶음을 요구하는 팩션 카드(requiredCardGroup)가 선택돼 있어야만 넣을 수 있다 */
  cardGroup?: CardGroup
  /**
   * 팩션 카드 전용. 이 팩션은 아미 구성 시 이 묶음의 카드를 정확히 한 장 넣어야 한다. 다른 묶음의
   * 카드는 넣을 수 없다 (예: 스투코프 군대는 바이러스 카드 한 장, 점막 카드는 불가)
   */
  requiredCardGroup?: CardGroup
  /** 로스터에 포함시키는데 필요한 가스 비용. 팩션 카드처럼 비용이 없으면 undefined */
  gasPts?: number
  /** 라운드 진행 도중 이 카드를 소모시켜 얻는 Command Point */
  resource: number
  slot: Slot[]
  cardAbilities: RuleAbility[]
  /** 서브팩션 등 팩션 태그 (예: Nerazim). 동명의 팩션 카드가 로스터에 선택돼 있어야만 포함할 수 있다 */
  tags?: Keyword[]
}

export type Card = UnitCard | TacticalCard
