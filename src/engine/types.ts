import type { Pt, Terrain, TerrainThemeId } from './terrain'
import type { MissionState } from './missions'
import type { Base } from './shape'
import type { TemplateShape } from './template'
/**
 * 규칙 엔진의 자료형. 화면(React)과 무관하게 카드 데이터만으로 게임 상태를 나타낸다.
 * 단위는 모두 인치. 좌표는 판 왼쪽 위가 (0,0)이며, A의 진입 경계는 아래쪽(y = 판 높이),
 * B의 진입 경계는 위쪽(y = 0)이다.
 */
import type { Keyword, Race, Rule, SurgeType, TacticalCard, UnitCard, WeaponProfile } from '../types'
import type { MissionSide } from '../data/scenario'

export type Side = 'A' | 'B'
export type Phase = 'setup' | 'rolloff' | 'movement' | 'assault' | 'combat' | 'control' | 'vp' | 'gameOver'

/** 0 이상 1 미만의 난수. 테스트에서는 정해진 값을 넣는다 */
export type Rng = () => number

export interface Model {
  id: number
  x: number
  y: number
  /** 바라보는 방향(라디안). 타원형 베이스는 긴 쪽이 이 방향 (원형은 그림에만 쓴다) */
  rot?: number
}

export interface Unit {
  /** 게임 안에서 유닛을 가리키는 고유 id (같은 카드가 둘 이상 있어도 다르다) */
  uid: string
  side: Side
  card: UnitCard
  /** 베이스를 감싸는 원의 반지름 (배치 간격·그림용). 거리는 base로 잰다 */
  r: number
  /** 베이스 모양 (원형 a = b, 타원형 a = 긴 쪽 절반) */
  base: Base
  /** 카드 효과로 하는 짧은 이동 (자, 빨리빨리! 2″): 사람이 자리를 고르는 동안 속도 대신 이 거리 */
  freeMove?: number
  /** 첫 모형이 대표 모형이다 */
  models: Model[]
  onField: boolean
  /** 이번 단계 활성화를 마쳤는지 (활성화 마커) */
  activated: boolean
  /** 피해 마커 (8.7.4 5단계) */
  damage: number
  /** 라운드 시작 시 현재 인구수. '이번 라운드 동안 파괴한 적의 인구수'에 쓴다 */
  roundStartSupply: number
  /** 이번 라운드 이동 단계에 이탈했는지 (8.5.4: 이어지는 공세 단계에 원거리 공격·돌격 불가) */
  disengaged: boolean
  /** 보호막 상태 (11장 SHIELDED): 보호막 수치를 첫 모형의 체력에 더한다. 첫 모형이 빠지면 끝 */
  shielded?: boolean
  /** 첫 모형이 빠져 보호막 체력이 없어졌다 (보호막 가동 상태를 잃어도 첫 모형이 살아 있는 동안 그 체력은 남는다: 11장 SHIELDED, FAQ) */
  shieldGone?: true
  /** '원하는 모형만' 업그레이드 무기: 무기 id → 그 무기를 든 모형 수 (예전 판 호환용. 새 판은 weaponCarriers) */
  weaponModels?: Record<string, number>
  /** '원하는 모형만' 업그레이드 무기: 무기 id → 그 무기를 든 모형 id들. 전문가 무기를 든 모형과 겹치지 않고, 파괴되면 줄어든다 */
  weaponCarriers?: Record<string, number[]>
  /** 전문가 무기 (9.1.7): 무기 id → 그 무기를 든 모형 id. 그 모형만 쓰고, 파괴되면 없어진다 */
  specialists?: Record<string, number>
  /** 전문가 무기로 바꿔 든 모형 (FOR): 원래 무기 id → 그 무기를 쓰지 않는 모형 id들 */
  swappedOut?: Record<string, number[]>
  /** 라운드 종료 시까지 붙는 강화·약화 (11장 BUFF/DEBUFF). 정리 단계에 지운다 */
  mods?: UnitMod[]
  /** 이번 라운드에 쓴 반응형 능력 id (이름별 라운드당 1회, 10.4) */
  reactionsUsed?: string[]
  /** 이번 라운드에 쓴 활성 능력 id (10.2) */
  activesUsed?: string[]
  /** 게임당 한 번 능력처럼 게임 내내 남는 기록 */
  gameUsed?: string[]
  /** 상태 (11장): STATIONARY, SIEGE MODE, HIDDEN, BURROWED … */
  statuses?: string[]
  /** 무기 강화 (라운드 종료까지, 또는 첫 무기만) */
  boosts?: WeaponBoost[]
  /** 라운드 종료까지의 표시 (전투 방패, 표적 고정 대상 등) */
  flags?: string[]
  /** 처음 모형 수 (되살리기 RESPAWN 한도) */
  maxModels?: number
  /** 파괴되기 직전 모형 자리 (파괴된 유닛에서 거리를 잴 때) */
  lastModels?: Model[]
  /** 이번 활성화에 이미 근접 공격한 모형 id (8.8.1 4단계: 여러 적과 교전하면 남은 모형이 다른 적을 친다) */
  meleeDone?: number[]
}

/** 무기에 붙는 변화 */
export interface WeaponBoost {
  name: Rule
  /** 대상 무기: all, melee(근접 전부), ranged, 또는 무기 id 목록 */
  weapons: 'all' | 'melee' | 'ranged' | string[]
  keyword?: Keyword
  /** 키워드 여러 개 */
  keywords?: Keyword[]
  /** 타수 강화 */
  roa?: number
  /** 사거리 강화 (원거리 무기) */
  rng?: number
  dmg?: number
  sDie?: string
  surge?: SurgeType[]
  /** 이 대상 유닛을 노릴 때만 */
  vs?: string
  /** 첫 무기 한 번만 */
  once?: boolean
}

export interface UnitMod {
  /** spd: 속도, hit: 원거리 무기 명중, arm: 방어, rng: 원거리 무기 사거리 */
  stat: 'spd' | 'hit' | 'arm' | 'rng'
  x: number
  debuff: boolean
  name: Rule
  /** 명중 약화가 닿는 무기 (기본: 원거리 무기) */
  weapons?: 'ranged' | 'all'
}

/** 팩션·전술 카드 한 장의 상태 (10.5.2): 준비(앞면) 또는 소모(뒷면) */
export interface CardState {
  key: string
  card: TacticalCard
  ready: boolean
}

/** 반응형 능력이 공격에 준 변화. 같은 주사위 흐름으로 다시 계산한다 */
export interface AttackMods {
  /** 회피 굴림 허용 / 회피 수치 고정 / 회피 굴림 보정(+면 쉬워짐) */
  /** by: 회피를 준 반응 (출처 · 능력 이름, 주사위 화면 안내) */
  evade?: { allowed?: boolean; fixed?: number; mod?: number; by?: Rule }
  /** 무기 피해 특성 상한 */
  damageCap?: number
  /** 피해 상한을 건 반응 (출처 · 능력 이름, 주사위 화면 안내) */
  damageCapBy?: Rule
  /** 강인함(X): 방어 굴림 실패 X개를 성공으로 */
  tough?: number
  /** 경감(X): 상성·치명타로 옮긴 주사위 X개를 방어 굴림으로 되돌림 */
  dodge?: number
  /** 배분 전 최종 피해 감소 */
  reduce?: number
  /** 원거리 공격 주사위 수를 줄인다 (점 방어 레이저) */
  fewerDice?: number
  /** 템플릿 목표점으로 사람이 고른 대상 모형 id (8.7.6 1단계). 없으면 가장 많이 덮는 자리 */
  aim?: number
  /** 화염 템플릿 자리를 사람이 고름 (8.7.6 1단계): 어느 공격 모형이 어느 대상 모형을 목표점으로. 빈 배열이면 템플릿 없이 굴림 */
  flames?: FlamePick[]
  /** 근접: 이 묶음으로 칠 모형 id (여러 적과 교전 중 나눠 칠 때, 8.8.1 4단계). 없으면 칠 수 있는 모형 모두 */
  only?: number[]
  /** 다중 대상 돌격의 충격: 이 대상에게 충격을 주는 모형 수 (8.7.7, 플레이어가 나눈 몫). noFlat이면 모형과 상관없이 더하는 주사위는 다른 대상 몫 */
  impactSplit?: { models: number; noFlat?: boolean }
  /** 쓴 반응형 능력 (단계별 안내) */
  used?: { step: 'target' | 'defense' | 'evade' | 'damage'; name: Rule; source: Rule; ko: string; en: string }[]
  /** 반응 불가(INSTANT) 무기라 (why 'spent': 이번 활성화에 이미 반응을 써서, 10.4) 쓰지 못한 반응형 능력 (단계별 안내) */
  blocked?: { step: 'target' | 'defense' | 'evade' | 'damage'; name: Rule; source: Rule; why?: 'spent' }[]
}

export interface MissionMarker {
  n: number
  x: number
  y: number
}

export interface Player {
  name: string
  race: Race
}

export interface GameConfig {
  board: { w: number; h: number }
  markers: MissionMarker[]
  /** id: 임무 카드 id (승점 자동 계산에 쓴다) */
  mission: { id?: string; name: Rule; side: MissionSide }
  players: Record<Side, Player>
  /** 지형 (7장). 없으면 빈 판 */
  terrain?: Terrain[]
  /** 전개 카드의 영향권 (5.6). 영향권 다각형이 판 가장자리에 닿는 변이 그 쪽 진입 경계. 없으면 A 아래, B 위 전체 */
  zones?: { side: Side; poly: [number, number][] }[]
  /** 전개 카드 이름 */
  deployment?: { id: string; name: Rule }
  /** 지형 테마 (terrain.ts TERRAIN_THEMES id). 판 색과 도로 */
  terrainTheme?: TerrainThemeId
  /** 도로 (코프룰루 폐허): 지형이 없는 넓은 길. 그리기만 한다 */
  roads?: Pt[][]
}

export interface LogEntry {
  round: number
  phase: Phase
  side: Side | null
  ko: string
  en: string
  /** 능력·전술 카드·반응을 쓴 줄 (구경할 때 따로 모아 보여 준다). spill = 템플릿 전이 결과 (내 공격이어도 화면에 알린다) */
  use?: 'ability' | 'card' | 'reaction' | 'spill'
}

export interface Game {
  config: GameConfig
  /** 위치 변환(DISPLACEMENT)으로 자동 자리에 옮겨 둔 토큰: by 쪽 플레이어가 'displace' 명령으로 자리를 정한다. 다음 명령이 오면 사라진다 */
  displaced?: { i: number; kind: TokenKind; by: Side; unit: string }[]
  /** 지난번에 본 은신 유닛 (은신을 잃는 순간을 알아내려고: 네라짐의 힘) */
  hiddenSeen?: string[]
  phase: Phase
  round: number
  units: Unit[]
  /** 지금 활성화할 차례 */
  turn: Side
  /** 지금 단계의 선공 마커 */
  firstPlayer: Side
  /** 이번 단계에 패스한 순서 */
  passed: Side[]
  /** 임무 마커 번호 → 점령한 쪽 (한 번 점령하면 다시 중립이 되지 않는다, 8.9.1) */
  markerControl: Record<number, Side | null>
  /** 이번 라운드 점령 결정 결과 (점령 전 → 후). '이번 라운드에 빼앗은 마커' 계산에 쓴다 */
  lastControl?: { n: number; before: Side | null; after: Side | null }[]
  vp: Record<Side, number>
  /** 승점을 어디서 몇 점 얻었는지 (라운드별, 0점 줄은 빼고) */
  vpLog?: VpLogEntry[]
  log: LogEntry[]
  /** 팩션·전술 카드 (자원) */
  cards?: Record<Side, CardState[]>
  /** 활성화 번호 (차례가 넘어갈 때마다 1 증가). 플레이어당 활성화마다 반응 1번 (10.4) */
  actSeq?: number
  /** 각 쪽이 마지막으로 반응한 활성화 번호 */
  reactedAt?: Partial<Record<Side, number>>
  /** 집행관의 의지: 이 쪽이 다음 차례에 유닛 둘을 잇달아 활성화 */
  bonusTurn?: Side
  /** 곧바로 한 번 더 행동할 유닛 (카사르 디 템플라리): 다음 활성화는 이 유닛만. 마치면 비살상 피해 nonLethal */
  forcedNext?: { uid: string; nonLethal?: number }
  /** 활성화 밖에서 처리 중 (단계 끝 효과): 반응은 선공 플레이어부터 (FAQ abilities-16) */
  outside?: boolean
  /** 임무 카드별 상태 (마커 활성화, 파괴 공작 수준, 유물 운반, 수확 승점) */
  mission?: MissionState
  /** 테란의 끈기: 이번 단계 선공 마커를 가져간 쪽 */
  firstClaim?: Side
  /** 라운드 시작에 쓸지 묻는 능력을 이미 물어본 라운드 */
  roundAsked?: number
  /** 콤샛 스테이션을 쓴 쪽 (상대는 이번 라운드 옆 경계 전개 불가) */
  comsat?: Side[]
  /** 게임·라운드에 한 번인 카드 능력 기록 ('A:Mass Recall', 'A:Ancestral Wisdom:2') */
  onceUsed?: string[]
  /** 나중에 터지는 효과 (추적 미사일: 공세 단계 종료 시) */
  delayed?: DelayedEffect[]
  /** 전장의 토큰 (7.3.1) */
  tokens?: Token[]
  /** 마지막 굴림 대결 (첫 라운드 3.2, 승점이 같은 새 라운드 8.9.6): 화면이 주사위를 보여 주고, 첫 라운드는 이긴 쪽이 선공을 정한다 */
  /** 지금까지 소환·설치한 유닛 수 (소환 uid 번호) */
  summons?: number
  rolled?: { round: number; A: [number, number]; B: [number, number]; winner: Side }
  /**
   * 명령 하나를 처리하는 동안 true: 능력·카드·토큰의 명중 X(Y)·피해를 바로 굴리지 않고 pendingHits에 쌓는다.
   * 흐름(flow.ts drainHits)이 쌓인 것을 하나씩 꺼내 방어 굴림 전·피해 배분 전 반응을 묻고 굴린다 (11장 HITS X (Y): 8.7.4 3~4단계)
   */
  deferHits?: boolean
  pendingHits?: PendingHit[]
}

/** 아직 굴리지 않은 명중 X(Y) 또는 공격이 아닌 피해 (deferHits) */
export interface PendingHit {
  uid: string
  /** 명중 X(Y)의 X. 없으면 direct (방어 굴림 없이 피해 dmg) */
  x?: number
  dmg: number
  evade?: boolean
  /** 효과를 낸 유닛 (피해 기록·전투 방패 판단) */
  src: string | null
  /** 효과가 난 단계 (반응의 단계 제한을 그 단계로 본다: 공세 단계 종료 시 효과 등) */
  phase: Phase
  /** 기록 앞머리 ('파괴의 파동') */
  label: Rule
  side: Side | null
  /** 처리한 뒤 이 유닛의 감염 상태를 없앤다 (감염체 폭발: 능력이 끝난 직후) */
  uninfest?: true
  /** 비살상 피해 (모형을 없애지 않는다): 전투 자극제 같은 자기 능력. 피해 배분 전 반응(생명 유지 등)만 묻는다 */
  nonLethal?: true
}

export interface Token {
  kind: TokenKind
  side: Side
  x: number
  y: number
  /** 토큰을 놓은 유닛 */
  owner?: string
  /** 효과 범위 (부식성 담즙 1″, 부푼 담즙관 2″) */
  aoe?: number
  /** 강력한 담즙: 방어 굴림 전에 방어(1) 약화 */
  potent?: boolean
  /** 사이오닉 폭풍: 이 값 이상이면 효과 */
  need?: number
  /** 놓은 라운드 (담즙 폭탄: 놓은 라운드에만 사거리·시야 무시) */
  round?: number
  /** 긴 토큰(화염 벽·역장 방벽 40×100mm)의 방향: 긴 축이 이 각도(라디안) */
  rot?: number
  /** 역장 방벽 (태사다르): 둥근 역장이 아니라 40×100mm 직사각형 */
  wall?: boolean
}

export type TokenKind =
  | 'fireWall'
  | 'creepTumor'
  | 'darkSwarm'
  | 'bileBomb'
  | 'corrosiveBile'
  | 'ravagerBurrow'
  | 'shade'
  | 'psionicStorm'
  | 'forceField'
  | 'voidPrison'
  | 'shuttle'
  | 'scan'
  | 'dropPoint'

export interface DelayedEffect {
  at: 'assaultEnd' | 'roundEnd'
  kind: 'seekerMissile'
  source: string
  target: string
}

export interface VpLogEntry {
  round: number
  side: Side
  ko: string
  en: string
  vp: number
  /** kill: 파괴한 적 인구수, marker: 임무 마커 점수, wipe: 상대 전멸 (연습 판 돌아보기에서 나눠 센다). 예전 기록에는 없다 */
  kind?: 'kill' | 'marker' | 'wipe'
}

export interface PlacementCheck {
  ok: boolean
  ko?: string
  en?: string
}

export type AttackKind = 'ranged' | 'melee' | 'impact'

export interface ImpactAbility {
  name: Rule
  /** 모형당 주사위 수 */
  x: number
  /** 명중 수치 */
  y: number
}

/** 공격 한 번의 굴림 결과 전체 (8.7.4). 화면은 이것을 단계별로 보여 주고, applyAttack이 피해를 반영한다 */
export interface AttackRoll {
  kind: AttackKind
  attacker: string
  target: string
  weapon: WeaponProfile | null
  impact?: ImpactAbility
  models: number
  /** 모형당 주사위 수 (타수 또는 충격 X) */
  perModel: number
  hitTarget: number
  /** 굴린 순서 그대로 */
  hitDice: number[]
  /** 주사위마다 명중 수치가 다를 때 (장거리 사격 -1). 없으면 모두 hitTarget */
  hitTargets?: number[]
  /** 장거리 사격(LONG RANGE)으로 굴린 주사위 수 */
  longRange?: number
  /** 집중 포화(BURST FIRE)으로 더한 주사위 수 */
  burst?: number
  surge: { die: string; value: number; applies: boolean } | null
  hits: number
  /** 상성(과 치명타)으로 방어 굴림 없이 피해가 된 수 */
  surged: number
  /** 그중 치명타(CRITICAL HIT)로 옮긴 수 */
  critical?: number
  /** 방어자 보호막 (첫 모형 체력에 더함) */
  shieldBonus?: number
  /** 점사(CONCENTRATED FIRE)으로 제거 수 상한 */
  concentrated?: number
  /** 원거리 공격에서 공격 유닛에게 보이는 대상 모형 id (8.7.4 5단계: 보이는 모형만 제거). 없으면 제한 없음 */
  visible?: number[]
  /** 간접 사격인데 대상이 시야 밖이라 회피 굴림 (11장 INDIRECT FIRE) */
  indirectUnseen?: boolean
  armTarget: number
  defDice: number[]
  evade: { target: number; dice: number[] } | null
  evadeReason: Rule
  /** 회피 굴림을 하는 이유를 짧게 (주사위 줄 옆 작은 글씨). 회피가 없으면 없음 */
  evadeWhy?: Rule
  damagePer: number
  pierce: boolean
  damageDice: number
  totalDamage: number
  /** 이전 피해 마커 */
  priorMarker: number
  removed: number
  newMarker: number
  /** 반응형 능력으로 바뀐 것 */
  mods?: AttackMods
  /** 이 공격에 쓴 난수 흐름 (반응 뒤 다시 계산할 때 같은 주사위를 쓴다) */
  stream?: number[]
  /** 경감으로 방어 굴림에 되돌린 수 */
  dodged?: number
  /** 강인함으로 성공이 된 방어 주사위 위치 */
  toughIdx?: number[]
  /** 반응으로 줄인 피해 */
  reduced?: number
  /** 능력 반영 전 무기 (다시 계산할 때 쓴다) */
  baseWeapon?: WeaponProfile
  /** 정밀(X)로 명중이 된 주사위 위치 */
  precisionIdx?: number[]
  /** 정지 사격(X)으로 더한 주사위 */
  lockedIn?: number
  /** 템플릿 공격: 덮인 모형 수 */
  /** 공격이 아닌 명중 X(Y)·피해를 반응에 물을 때 (flow.ts hitsFlow): 효과 이름. 있으면 kind는 뜻이 없다 */
  hitsOf?: Rule
  template?: { kind: 'BT' | 'FT'; covered: number; shapes: TemplateShape[]; spill: SpillGroup[]; flames?: FlamePick[] }
  /** 능력·상태가 바꾼 것 (주사위 화면 안내) */
  notes?: Rule[]
  /** 근접 공격한 모형 id (8.8.1) */
  meleeModels?: number[]
  /** 여러 적과 교전 중 나눠 친 두 번째 이후 묶음: 상성 주사위·정밀·치명타는 첫 묶음에 다 썼다 (8.8.1 4단계, FAQ keywords-9) */
  splitBatch?: boolean
  /** 템플릿 전이 묶음 (8.7.6): of = 주 대상 유닛, n = 덮인 모형 수, shield = 수호 방패로 줄인 주사위 */
  spill?: { of: string; n: number; shield?: number }
}

/**
 * 화염 템플릿 하나: from = 템플릿을 쓰는 공격 모형 id, aim = 목표점 대상 모형 id.
 * skew = 좁은 끝을 베이스 가장자리를 따라 옮겨 방향을 조금 트는 정도 (-1~1, 0 = 두 중심을 잇는 선).
 * 어느 쪽이든 좁은 끝은 베이스 가장자리에 붙고 축은 목표점(대상 모형 베이스 중심)을 지난다 (8.7.6 1단계)
 */
export interface FlamePick {
  from: number
  aim: number
  skew?: number
}

/** 템플릿 전이 (8.7.6): 덮인 다른 유닛 하나 */
export interface SpillGroup {
  uid: string
  /** 덮인 모형 수 */
  n: number
}

export interface ChargeRoll {
  unit: string
  target: string
  /** 다중 대상 돌격 (8.7.7 1단계): 선언한 대상 모두 (target이 첫 대상). 하나면 없음 */
  targets?: string[]
  die: number
  distance: number
  need: number
  success: boolean
  /** 성공했을 때 모형 배치 */
  models: Model[] | null
  /** 가장 가깝게 닿는 자리 대신 돌아 들어가 경합하게 된 마커 번호들 (8.7.7 4단계, 8.9.1) */
  aim?: number[]
  /** 성공했을 때 대표 모형 중심이 실제로 지나는 길 (시작 → 끝, 돌격 거리를 잰 그 길). 화면이 이동·흔적을 이 길로 그린다 */
  route?: { x: number; y: number }[]
  /** 반응으로 더한 거리 / 더 굴린 주사위 */
  bonus?: number
  extraDie?: number
  notes?: { ko: string; en: string }[]
}
