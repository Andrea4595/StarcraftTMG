import type { Rule, SurgeType } from '../types'

/**
 * 전투 계산기에 넣을 수 있는 능력 효과. 카드 문구는 글이라 앱이 해석할 수 없으므로, 공격 결과를 바꾸는 능력만
 * 골라 그 효과를 숫자로 옮겨 둔다. 거리·점막·첫 무기 같은 조건은 앱이 알 수 없어서 사용자가 스위치로 켠다.
 *
 * 키는 `${카드 id}/${능력 id}` (유닛 카드든 전술 카드든). 카드 데이터에 새 능력이 생기면 여기에도 추가한다.
 */

/** 계산기 보정값. 키워드 값(정밀 등)은 겹치면 가장 높은 값만, 수정치는 더한다 (11장 키워드 용어집, 3.4 수정치) */
export interface CalcMods {
  /** 명중 수정치. +면 쉬워진다 (강화 명중 +X, 약화 명중 −X) */
  hitMod: number
  /** 모형당 타수 추가 (강화 타수, 집중 포화, 정지 사격) */
  roa: number
  precision: number
  crit: number
  dodge: number
  /** 방어 수정치. +면 방어하는 쪽이 쉬워진다 (약화 방어 −X) */
  armourMod: number
  tough: number
  /** 회피 굴림을 할 수 있게 된다 */
  evade: boolean
  /** 회피 수정치. +면 쉬워진다 */
  evadeMod: number
  antiEvade: number
  reduce: number
  concentrated: number
}

export interface AttackEffect {
  /**
   * attack: 공격하는 유닛 쪽이 얻는 효과 (공격 쪽 로스터에서 온다)
   * defend: 공격받는 유닛 쪽이 얻는 효과 (대상 쪽 로스터에서 온다)
   */
  side: 'attack' | 'defend'
  /**
   * self: 이 능력을 가진 유닛이 직접 공격하거나 공격받을 때만
   * ally: 같은 로스터의 다른 유닛에게도 (전술 카드, 지원 능력). 유닛의 능력이면 그 유닛 자신은 빼고 준다(includeSelf로 포함)
   */
  scope: 'self' | 'ally'
  includeSelf?: boolean
  /** 이 무기들 중 하나로 공격할 때만 (self). melee/ranged와는 '또는'으로 묶인다 */
  weapons?: string[]
  /** 근접전 무기로 공격할 때만 (weapons와 함께 있으면 '또는') */
  melee?: boolean
  /** 원거리 무기로 공격할 때만 (weapons와 함께 있으면 '또는') */
  ranged?: boolean
  /** 효과를 받는 유닛이 이 분류를 모두 가져야 한다 (예: 생체, 기계+지상) */
  unitTags?: string[]
  /** 효과를 받는 유닛의 id가 이 중 하나여야 한다 (예: 밤까마귀가 설치한 자동 포탑) */
  unitIds?: string[]
  /** 효과를 받는 유닛의 크기 조건 (자가라 '무리 어미') */
  unitSize?: { min?: number; max?: number }
  /** 공격받는 대상의 크기가 이 이상일 때만 (예: 집정관 근위대 '타이탄 학살자') */
  targetMinSize?: number
  /** 조건이 없는 지속 효과면 true. 처음부터 켜진 채로 보여 준다 */
  defaultOn?: boolean
  mods?: Partial<CalcMods>
  /** 무기의 피해 특성을 이 값으로 바꾼다 */
  damage?: number
  /** 무기의 피해 특성을 대상의 크기로 바꾼다 (최소 1, 공성 전차 '여진 포탄') */
  damageFromTargetSize?: boolean
  /** 공격하는 무기의 피해 특성 최대값 (불멸자 '향상된 방벽') */
  damageMax?: number
  /** 지정 분류 대상에게 피해 특성을 X로 (관통) */
  pierce?: { tag: string; value: number }
  /** 무기의 상성 유형·S 주사위를 이것으로 바꾼다 */
  surge?: { types: SurgeType[]; die: string }
  /** 최종 피해 감소가 최소 1까지만 (다엘라암) */
  reduceMin1?: boolean
  /** 최종 피해 감소를 '이 유닛의 모형 수마다' 곱한다 (의무관 '생명 유지'). 켤 때 모형 수를 고른다 */
  reducePerModel?: boolean
  /** 회피 특성을 이 값(N+)으로 고정하고 수정할 수 없다 (제라툴 '예언자의 통찰') */
  evadeFixed?: number
  /** 스위치 아래에 보이는 조건 요약. 효과 수치는 앱이 mods 등에서 만들어 붙인다 */
  when?: Rule
}

const r = (ko: string, en: string): Rule => ({ ko, en })

const STIM = r('전투 자극제를 쓴 라운드', 'Round Stimpack was used')
const FIRST_RANGED = r('이번 활성화의 첫 원거리 무기', 'First ranged weapon used')
const FIRST_MELEE = r('이번 활성화의 첫 근접전 무기', 'First close combat weapon used')
const BEFORE_ARMOUR = r('방어 굴림 전에 사용', 'Before the Armour Roll')
const INDOMITABLE = r('교전 중인 이 유닛을 교전 중이 아닌 유닛이 공격', 'Attacked by an Unengaged Unit while Engaged')
const NIMBLE = r('항상', 'Always')

export const ATTACK_EFFECTS: Record<string, AttackEffect> = {
  // ── 테란 ──────────────────────────────────────────────
  'Marine/Stimpack': { side: 'attack', scope: 'self', weapons: ['C-14 Rifle'], melee: true, mods: { precision: 3 }, when: STIM },
  "Raynor's Raider (Marine)/Stimpack": { side: 'attack', scope: 'self', weapons: ['C-14 rifle'], melee: true, mods: { precision: 3 }, when: STIM },
  'Firebat/Stimpack': { side: 'attack', scope: 'self', weapons: ['Perdition Flamethrower'], melee: true, mods: { precision: 3 }, when: STIM },
  'Marauder/Stimpack': { side: 'attack', scope: 'self', weapons: ['Quad K12'], melee: true, mods: { precision: 2 }, when: STIM },
  'Spec Ops Marauder (Marauder)/Commando Stimpack': { side: 'attack', scope: 'self', weapons: ['Quad K12'], melee: true, mods: { precision: 2 }, when: r('특공 자극제를 쓴 라운드', 'Round Commando Stimpack was used') },
  'Spec Ops Marauder (Marauder)/Magrail Munitions': { side: 'attack', scope: 'self', weapons: ['Quad K12'], pierce: { tag: 'Armoured', value: 3 }, when: r('게임에서 첫 번째 공격', 'First attack of the game') },
  'Marine/Slugthrower': { side: 'attack', scope: 'self', weapons: ['C-14 Rifle'], mods: { antiEvade: 1 }, when: r('대상이 8" 이내', 'Target within 8"') },
  "Raynor's Raider (Marine)/Slugthrower": { side: 'attack', scope: 'self', weapons: ['C-14 rifle'], mods: { antiEvade: 1 }, when: r('대상이 8" 이내', 'Target within 8"') },
  'Marine/Combat Shield': { side: 'defend', scope: 'self', melee: true, mods: { evade: true }, defaultOn: true, when: r('근접전 공격을 받을 때', 'Against close combat attacks') },
  'Goliath/Target Lock': { side: 'attack', scope: 'self', weapons: ['Autocannon'], surge: { types: ['Light', 'Armoured'], die: 'D3+1' }, when: r('표적 고정한 적', 'Target Locked enemy') },
  'Goliath/Ares-Class Targeting System': { side: 'attack', scope: 'self', weapons: ['Autocannon', 'Underbelly Machine Gun'], mods: { precision: 1 }, defaultOn: true },
  'Goliath/Indomitable': { side: 'defend', scope: 'self', mods: { evade: true }, when: INDOMITABLE },
  'Holo Decoy/Lethal Hologram': { side: 'attack', scope: 'ally', mods: { precision: 1 }, when: r('대상이 분신 4" 이내', 'Target within 4" of the decoy') },
  'Jim Raynor/Orders': { side: 'attack', scope: 'ally', unitTags: ['Biological'], mods: { crit: 2 }, when: r('8" 이내, 1 CP 효과, 처음 사용하는 무기', 'Within 8", 1 CP option, first weapon used') },
  'Medic/Life Support': { side: 'defend', scope: 'ally', unitTags: ['Biological'], mods: { reduce: 1 }, reducePerModel: true, when: r('4" 이내 의무관 모형 수마다', 'Per medic model within 4"') },
  'Nova Assault Mode/Super Stimpack': { side: 'attack', scope: 'self', mods: { precision: 2 }, when: r('초강력 자극제를 쓴 라운드', 'Round Super Stimpack was used') },
  'Nova Stealth Mode/Super Stimpack': { side: 'attack', scope: 'self', mods: { precision: 2 }, when: r('초강력 자극제를 쓴 라운드', 'Round Super Stimpack was used') },
  'Nova Stealth Mode/Head Shot': { side: 'attack', scope: 'self', weapons: ['C-20A Canister Rifle'], damage: 3, mods: { concentrated: 1 }, when: r('교전 중 아님, 정지한 상태, 게임당 1회', 'Unengaged and Stationary, once per game') },
  'Raven/Anti-Armour Missile': { side: 'attack', scope: 'ally', includeSelf: true, mods: { armourMod: -1 }, when: r('대상이 방어 약화(1)를 받은 상태', 'Target has DEBUFF Armour (1)') },
  'Raven/Explosive Shrapnel Shells': { side: 'attack', scope: 'ally', unitIds: ['Auto-Turret'], surge: { types: ['Light'], die: 'D3+1' }, defaultOn: true },
  'Siege Tank/Heavy Plating': { side: 'defend', scope: 'self', mods: { tough: 1 }, defaultOn: true, when: r('공성 모드가 아닐 때', 'Not in SIEGE MODE') },
  'Siege Tank/Aftershock Rounds': { side: 'attack', scope: 'self', damageFromTargetSize: true, when: r('공성 모드일 때', 'In SIEGE MODE') },
  'Siege Tank/Indomitable': { side: 'defend', scope: 'self', mods: { evade: true }, when: INDOMITABLE },
  'Nova Covert Ops/Mark for Death': { side: 'attack', scope: 'ally', mods: { crit: 1, precision: 1 }, when: r('죽음의 표식을 받은 적, 처음 사용하는 무기', 'Marked enemy, first weapon used') },
  'Armory/Vehicle Plating': { side: 'defend', scope: 'ally', unitTags: ['Mechanical'], mods: { tough: 1 }, when: BEFORE_ARMOUR },
  'Armory/Vehicle Weapons': { side: 'attack', scope: 'ally', unitTags: ['Mechanical'], ranged: true, mods: { crit: 1 }, when: FIRST_RANGED },
  'Barracks (Tech Lab)/Let\'s Have a Blast!': { side: 'attack', scope: 'ally', unitTags: ['Biological'], ranged: true, mods: { antiEvade: 1 }, when: FIRST_RANGED },
  'Engineering Bay/Infantry Armor': { side: 'defend', scope: 'ally', unitTags: ['Biological'], mods: { tough: 1 }, when: BEFORE_ARMOUR },
  'Engineering Bay/Infantry Weapons': { side: 'attack', scope: 'ally', unitTags: ['Biological'], ranged: true, mods: { crit: 1 }, when: FIRST_RANGED },
  'Factory (Tech Lab)/Pound \'Em Flat!': { side: 'attack', scope: 'ally', unitTags: ['Mechanical'], ranged: true, mods: { precision: 2 }, when: r('정지한 상태, 첫 원거리 무기', 'Stationary, first ranged weapon used') },
  'Vanadium Plating/Crystalline Alloy': { side: 'defend', scope: 'ally', unitTags: ['Mechanical'], mods: { dodge: 2 }, when: BEFORE_ARMOUR },

  // ── 저그 ──────────────────────────────────────────────
  'Zergling/Adrenal Glands': { side: 'attack', scope: 'self', weapons: ['Claws', 'Shredding Claws'], mods: { precision: 2 }, defaultOn: true },
  'Raptor (Zergling)/Adrenal Glands': { side: 'attack', scope: 'self', weapons: ['Claws', 'Shredding Claws'], mods: { precision: 2 }, defaultOn: true },
  'Roach/Hydriodic Bile': { side: 'attack', scope: 'self', weapons: ['Acid Saliva'], surge: { types: ['Light'], die: 'D3+1' }, defaultOn: true },
  'Corpser (Roach)/Hydriodic Bile': { side: 'attack', scope: 'self', weapons: ['Acid Saliva'], surge: { types: ['Light'], die: 'D3+1' }, defaultOn: true },
  'Vile (Roach)/Hydriodic Bile': { side: 'attack', scope: 'self', weapons: ['Acid Saliva'], surge: { types: ['Light'], die: 'D3+1' }, defaultOn: true },
  'Vile (Roach)/Debilitating Saliva': { side: 'defend', scope: 'ally', includeSelf: true, ranged: true, mods: { hitMod: -1 }, when: r('공격하는 유닛이 8" 이내', 'Attacker within 8"') },
  'Vileling (Zergling)/Debilitating Claws': { side: 'defend', scope: 'ally', includeSelf: true, mods: { hitMod: -1 }, when: r('공격하는 유닛이 맹독 발톱 피해를 받은 상태', 'Attacker was damaged by these claws') },
  'Hydralisk/Ancillary Carapace': { side: 'defend', scope: 'self', mods: { tough: 1 }, when: r('활성화마다 첫 방어 굴림', 'First Armour Roll each activation') },
  'Hydralisk/Lurking': { side: 'defend', scope: 'self', ranged: true, mods: { evade: true }, when: r('정지한 상태, 라운드 첫 원거리 공격 (점막 위면 회피 +1)', 'Stationary, first ranged attack this round (+1 on creep)') },
  'Infested Goliath/Target Lock': { side: 'attack', scope: 'self', weapons: ['Autocannon'], surge: { types: ['Light', 'Armoured'], die: 'D3+1' }, when: r('표적 고정한 적', 'Target Locked enemy') },
  'Infested Goliath/Ares-Class Targeting System': { side: 'attack', scope: 'self', weapons: ['Autocannon', 'Underbelly Machine Gun'], mods: { precision: 1 }, defaultOn: true },
  'Infested Goliath/Indomitable': { side: 'defend', scope: 'self', mods: { evade: true }, when: INDOMITABLE },
  'Infested Marine/Live for the Swarm!': { side: 'attack', scope: 'self', weapons: ['Infested C-14 Rifle'], melee: true, mods: { precision: 2 }, when: r('대상이 감염 상태거나 점막 생성원 6" 이내', 'Target INFESTED or within 6" of creep') },
  'Infested Trooper/Live for the Swarm!': { side: 'attack', scope: 'self', weapons: ['Infested C-14 Rifle'], melee: true, mods: { precision: 2 }, when: r('대상이 감염 상태거나 점막 생성원 6" 이내', 'Target INFESTED or within 6" of creep') },
  'Infested Siege Tank/Heavy Plating': { side: 'defend', scope: 'self', mods: { tough: 1 }, defaultOn: true, when: r('공성 모드가 아닐 때', 'Not in SIEGE MODE') },
  'Infested Siege Tank/Aftershock Rounds': { side: 'attack', scope: 'self', damageFromTargetSize: true, when: r('공성 모드일 때', 'In SIEGE MODE') },
  'Infested Siege Tank/Indomitable': { side: 'defend', scope: 'self', mods: { evade: true }, when: INDOMITABLE },
  'Bile Launcher/Indomitable': { side: 'defend', scope: 'self', mods: { evade: true }, when: INDOMITABLE },
  'Queen/Transfusion': { side: 'defend', scope: 'ally', unitTags: ['Biological'], mods: { reduce: 2 }, when: r('4" 이내', 'Within 4"') },
  'Zagara/Transfusion': { side: 'defend', scope: 'ally', unitTags: ['Biological'], mods: { reduce: 2 }, when: r('4" 이내', 'Within 4"') },
  'Zagara/Indomitable': { side: 'defend', scope: 'self', mods: { evade: true }, when: INDOMITABLE },
  'Zagara/Broodmother#crit': { side: 'attack', scope: 'ally', includeSelf: true, unitSize: { min: 2, max: 2 }, mods: { crit: 1 }, when: r('무리 어미: 크기 2 유닛 효과를 고른 라운드', 'Broodmother: size 2 effect chosen') },
  'Zagara/Broodmother#tough': { side: 'defend', scope: 'ally', includeSelf: true, unitSize: { min: 3 }, mods: { tough: 1 }, when: r('무리 어미: 크기 3 이상 효과를 고른 라운드', 'Broodmother: size 3+ effect chosen') },
  'Stukov/Corrode Armor': { side: 'attack', scope: 'ally', includeSelf: true, mods: { armourMod: -1 }, when: r('스투코프의 원거리 공격으로 방어 약화(1)를 받은 대상', 'Target has DEBUFF Armour (1) from Stukov') },
  'Kerrigan/Mutating Carapace': { side: 'defend', scope: 'self', mods: { evade: true, evadeMod: 2 }, when: r('고른 적 유닛의 공격', 'Attacks from the selected enemy') },
  'Defiler/Dark Swarm': { side: 'defend', scope: 'ally', includeSelf: true, mods: { evade: true }, when: r('암흑 구름 4" 이내 (크기 1이면 회피 +1)', 'Within 4" of Dark Swarm (+1 if size 1)') },
  "Kerrigan's Swarm/Wild Mutation": { side: 'attack', scope: 'ally', mods: { precision: 1 }, when: r('점막 위, 처음 사용하는 무기', 'ON CREEP, first weapon used') },
  "Zagara's Swarm/Scourge Queen": { side: 'attack', scope: 'ally', melee: true, mods: { precision: 4 }, when: r('교전 중인 적 모형 수 합보다 모형이 많을 때', 'More models than all engaged enemies') },
  "Zagara's Swarm/Instinctive Reaction": { side: 'defend', scope: 'ally', melee: true, mods: { evade: true }, when: r('근접전 공격을 받을 때', 'Against a close combat attack') },
  'Evolution Chamber/Carapace': { side: 'defend', scope: 'ally', mods: { tough: 1 }, when: BEFORE_ARMOUR },
  'Hydralisk Den/Missile Attacks': { side: 'attack', scope: 'ally', ranged: true, mods: { precision: 1 }, when: FIRST_RANGED },
  'Reactive Creep/Reactive Tissue': { side: 'defend', scope: 'ally', mods: { dodge: 1 }, when: r('점막 위', 'ON CREEP') },
  'Spawning Pool/Feral Rage': { side: 'attack', scope: 'ally', melee: true, mods: { precision: 2 }, when: FIRST_MELEE },
  'Spawning Pool (Six Pool)/Feral Rage': { side: 'attack', scope: 'ally', melee: true, mods: { precision: 2 }, when: FIRST_MELEE },
  'Zerg Swarm/Brood Instinct': { side: 'defend', scope: 'ally', mods: { evadeMod: 1 }, when: r('회피 굴림 전에 사용', 'Before the Evade Roll') },

  // ── 프로토스 ──────────────────────────────────────────
  'Adept/Psionic Presence': { side: 'attack', scope: 'ally', includeSelf: true, mods: { precision: 1 }, when: r('대상이 그림자 토큰 4" 이내', "Target within 4\" of the Shade") },
  'Adept/Resonating Glaives': { side: 'attack', scope: 'self', weapons: ['Glaive Cannon'], mods: { roa: 1 }, when: r('공명 글레이브를 쓴 활성화', 'Activation Resonating Glaives was used') },
  'Adept/Guidance': { side: 'attack', scope: 'self', weapons: ['Glaive Cannon'], mods: { antiEvade: 2 }, defaultOn: true },
  'Alarak/Empower Me': { side: 'attack', scope: 'self', weapons: ['Bane Blades'], mods: { roa: 4 }, when: r('날 강화하라 (강화되면 타수 6)', 'Empower Me (RoA 6 when Empowered)') },
  'Alarak/Sacrifice': { side: 'defend', scope: 'self', mods: { reduce: 2 }, when: r('제물 (강화되면 3)', 'Sacrifice (3 when Empowered)') },
  'Artanis/Hierarch\'s Stand': { side: 'defend', scope: 'self', ranged: true, mods: { evade: true }, when: r('공격을 이 유닛으로 돌렸을 때', 'Redirected attack') },
  'High Templar/Farsight': { side: 'defend', scope: 'ally', includeSelf: true, mods: { evade: true }, when: r('선견을 받은 라운드', 'Round Farsight was used on it') },
  'Immortal/Improved Barrier': { side: 'defend', scope: 'self', damageMax: 1, when: r('보호막 가동 상태', 'Shielded') },
  'Immortal/Shield Overcharge': { side: 'defend', scope: 'self', mods: { tough: 2 }, when: r('보호막 가동 상태', 'Shielded') },
  'Immortal/Fury Unyielding': { side: 'attack', scope: 'self', ranged: true, mods: { crit: 1 }, when: r('둘 다 같은 임무 마커 3" 이내', 'Both within 3" of the same marker') },
  'Immortal/For the Ancients': { side: 'attack', scope: 'self', ranged: true, mods: { precision: 1 }, when: r('대상이 8" 초과', 'Target more than 8" away') },
  'Immortal/Indomitable': { side: 'defend', scope: 'self', mods: { evade: true }, when: INDOMITABLE },
  'Reaver/Indomitable': { side: 'defend', scope: 'self', mods: { evade: true }, when: INDOMITABLE },
  'Praetor Guard (Zealot)/Shield Overcharge': { side: 'defend', scope: 'self', mods: { tough: 2 }, when: r('라운드 첫 방어 굴림', 'First Armour Roll each round') },
  'Praetor Guard (Zealot)/Titan Killers': { side: 'attack', scope: 'self', melee: true, targetMinSize: 3, damage: 2, defaultOn: true },
  'Praetor Guard (Zealot)/Precognition': { side: 'defend', scope: 'self', mods: { evade: true }, defaultOn: true, when: r('전투 단계', 'Combat Phase') },
  'Scarab/Nimble': { side: 'defend', scope: 'self', mods: { evade: true }, defaultOn: true, when: NIMBLE },
  'Solarite Scarab/Nimble': { side: 'defend', scope: 'self', mods: { evade: true }, defaultOn: true, when: NIMBLE },
  'Phasing Scarab/Nimble': { side: 'defend', scope: 'self', mods: { evade: true }, defaultOn: true, when: NIMBLE },
  'Sentry/Hallucination': { side: 'defend', scope: 'ally', includeSelf: true, ranged: true, mods: { evade: true }, when: r('4" 이내 아군이 원거리 공격을 받을 때', 'Ranged attack on a friendly unit within 4"') },
  'Slayer (Stalker)/Bloodshard Blink': { side: 'attack', scope: 'self', mods: { roa: 1 }, when: r('배치 전에 고른 적', 'Enemy chosen before PLACE') },
  'Zealot/Zealous Round': { side: 'defend', scope: 'self', mods: { reduce: 2 }, when: r('활성화 전, 활성화한 것으로 치고 사용', 'Not yet activated, flip the marker') },
  'Zealot/We Stand as One': { side: 'attack', scope: 'self', melee: true, mods: { precision: 2 }, when: r('대상이 다른 아군과도 교전 중', 'Target engaged with another friendly unit') },
  'Zeratul/Sentenced to Death': { side: 'attack', scope: 'self', melee: true, mods: { crit: 2 }, when: r('사형 선고한 적', 'Sentenced enemy') },
  'Zeratul/Prophetic Vision': { side: 'defend', scope: 'self', mods: { evade: true }, evadeFixed: 4, when: r('이 유닛이 공격 대상이 될 때', 'When targeted by an attack') },
  'Daelaam/Dae\'Uhl': { side: 'defend', scope: 'ally', mods: { reduce: 2 }, reduceMin1: true, when: r('최소 1까지', 'To a minimum of 1') },
  'Nerazim/Might of the Nerazim': { side: 'attack', scope: 'ally', mods: { crit: 2 }, when: r('은신을 잃은 뒤 처음 사용하는 무기', 'First weapon after losing HIDDEN') },
  "Tal'darim/4 or more": { side: 'attack', scope: 'ally', mods: { precision: 1 }, when: r('잃은 인구수 4 이상, 처음 사용하는 무기', '4 or more, first weapon used') },
  "Tal'darim/6 or more": { side: 'attack', scope: 'ally', mods: { crit: 1 }, when: r('잃은 인구수 6 이상, 처음 사용하는 무기', '6 or more, first weapon used') },
  'Forge/Ground Armor': { side: 'defend', scope: 'ally', unitTags: ['Ground'], mods: { tough: 1 }, when: BEFORE_ARMOUR },
  'Forge/Ground Weapons': { side: 'attack', scope: 'ally', unitTags: ['Ground'], ranged: true, mods: { crit: 1 }, when: FIRST_RANGED },
  'Gate Chronoboosted/Quick Strikes': { side: 'attack', scope: 'ally', melee: true, mods: { precision: 2 }, when: FIRST_MELEE },
  'Gateway/Quick Strikes': { side: 'attack', scope: 'ally', melee: true, mods: { precision: 2 }, when: FIRST_MELEE },
  'Warp Gate/Quick Strikes': { side: 'attack', scope: 'ally', melee: true, mods: { precision: 2 }, when: FIRST_MELEE },
  'Power Field/Guardian Shell': { side: 'defend', scope: 'ally', unitTags: ['Ground'], mods: { dodge: 2 }, when: BEFORE_ARMOUR },
  'Robotics Facility/Plasma Shields': { side: 'defend', scope: 'ally', unitTags: ['Mechanical', 'Ground'], mods: { tough: 1, dodge: 1 }, when: r('방어 굴림 전, 보호막 가동 상태', 'Before the Armour Roll, Shielded') },
}

/** 한 능력이 효과를 여러 개 가지면 키 뒤에 '#이름'을 붙인다 (자가라 '무리 어미'). 능력 id만 뽑는다 */
export function effectAbilityId(key: string): string {
  const slash = key.indexOf('/')
  const rest = key.slice(slash + 1)
  const hash = rest.indexOf('#')
  return hash < 0 ? rest : rest.slice(0, hash)
}

export function effectSourceId(key: string): string {
  return key.slice(0, key.indexOf('/'))
}
