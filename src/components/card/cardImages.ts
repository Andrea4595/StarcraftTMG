/**
 * 유닛 사진/카드 일러스트 주소.
 * 이미지는 Archon Studio의 허락을 받은 뒤 Firebase Storage의 cards/ 폴더에 올리고, 여기서 유닛/카드 id로 주소를 찾아 돌려준다.
 * 퍼블릭 레포에서 원본을 한꺼번에 받아 갈 수 없도록 이미지 파일은 레포에 절대 넣지 않는다. 여기에는 파일 이름만 둔다.
 * 목록에 없는 id는 undefined를 돌려주고, 그러면 화면에는 자리표시가 그려진다.
 *
 * 로컬에서 미리 볼 때는 VITE_CARD_IMAGE_BASE에 이미지 폴더 주소를 넣으면 Storage 대신 그곳에서 읽는다.
 */

const STORAGE_BUCKET = 'starcrafttmg-3157c.firebasestorage.app'
const STORAGE_FOLDER = 'cards'

/**
 * id → Storage 안 파일 이름. Wave 1~3은 진영별 P2P 카드 PDF(KR 1.1), Wave 4는 카드 시트 PDF(EN)에서 뽑았다.
 * 리버·스캐럽은 Wave 4 PDF에 두 색이 있고, 파랑·금색(-alt)을 쓴다
 */
const CARD_IMAGE_FILES: Record<string, string> = {
  // Protoss
  Adept: 'adept.webp',
  Alarak: 'alarak.webp',
  Artanis: 'artanis.webp',
  'High Templar': 'high-templar.webp',
  Immortal: 'immortal.webp',
  'Nerazim Watchers (Adept)': 'nerazim-watchers-adept.webp',
  'Phasing Scarab': 'phasing-scarab-alt.webp',
  'Praetor Guard (Zealot)': 'praetor-guard-zealot.webp',
  Pylon: 'pylon.webp',
  Reaver: 'reaver-alt.webp',
  Scarab: 'scarab-alt.webp',
  Sentry: 'sentry.webp',
  'Slayer (Stalker)': 'slayer-stalker.webp',
  'Solarite Scarab': 'solarite-scarab-alt.webp',
  Stalker: 'stalker.webp',
  "Tal'darim Pylon": 'taldarim-pylon.webp',
  Tassadar: 'tassadar.webp',
  'Twilight Templar (High Templar)': 'twilight-templar-high-templar.webp',
  Zealot: 'zealot.webp',
  Zeratul: 'zeratul.webp',
  Daelaam: 'daelaam.webp',
  Forge: 'forge.webp',
  'Gate Chronoboosted': 'gate-chronoboosted.webp',
  Gateway: 'gateway.webp',
  Khalai: 'khalai.webp',
  Nerazim: 'nerazim.webp',
  Nexus: 'nexus.webp',
  Observer: 'observer.webp',
  'Overcharged Nexus': 'overcharged-nexus.webp',
  'Power Field': 'power-field.webp',
  'Robotics Facility': 'robotics-facility.webp',
  'Robotics Support Bay': 'robotics-support-bay.webp',
  "Tal'darim": 'taldarim.webp',
  'Templar Archives': 'templar-archives.webp',
  'Templar Caste': 'templar-caste.webp',
  'Twilight Council': 'twilight-council.webp',
  'Void Seeker': 'void-seeker.webp',
  'Warp Gate': 'warp-gate.webp',
  'Warp Prism': 'warp-prism.webp',
  // Terran
  'Auto-Turret': 'auto-turret.webp',
  Firebat: 'firebat.webp',
  Goliath: 'goliath.webp',
  'Holo Decoy': 'holo-decoy.webp',
  'Jim Raynor': 'jim-raynor.webp',
  Marauder: 'marauder.webp',
  Marine: 'marine.webp',
  Medic: 'medic.webp',
  'Nova Assault Mode': 'nova-assault-mode.webp',
  'Nova Stealth Mode': 'nova-stealth-mode.webp',
  'Point Defense Drone': 'point-defense-drone.webp',
  Raven: 'raven.webp',
  "Raynor's Raider (Marine)": 'raynors-raider-marine.webp',
  'Sabotage Drone': 'sabotage-drone.webp',
  'Siege Tank': 'siege-tank.webp',
  'Spec Ops Marauder (Marauder)': 'spec-ops-marauder-marauder.webp',
  Academy: 'academy.webp',
  Armory: 'armory.webp',
  Barracks: 'barracks.webp',
  'Barracks (Proxy)': 'barracks-proxy.webp',
  'Barracks (Reactor)': 'barracks-reactor.webp',
  'Barracks (Tech Lab)': 'barracks-tech-lab.webp',
  Dropship: 'dropship.webp',
  'Engineering Bay': 'engineering-bay.webp',
  Factory: 'factory.webp',
  'Factory (Tech Lab)': 'factory-tech-lab.webp',
  'Nova Covert Ops': 'nova-covert-ops.webp',
  'Orbital Command': 'orbital-command.webp',
  "Raynor's Raiders": 'raynors-raiders.webp',
  'Supply Depot': 'supply-depot.webp',
  'Terran Armed Forces': 'terran-armed-forces.webp',
  'Vanadium Plating': 'vanadium-plating.webp',
  // Zerg
  // 감염된 골리앗/공성전차는 PDF에 전용 사진이 없어, 테란 골리앗/공성전차 사진을 쓴다(사용자 결정)
  'Infested Goliath': 'goliath.webp',
  'Infested Siege Tank': 'siege-tank.webp',
  'Bile Launcher': 'bile-launcher.webp',
  'Corpser (Roach)': 'corpser-roach.webp',
  Defiler: 'defiler.webp',
  Hydralisk: 'hydralisk.webp',
  'Infested Marine': 'infested-marine.webp',
  'Infested Missile Turret': 'infested-missile-turret.webp',
  'Infested Trooper': 'infested-trooper.webp',
  Kerrigan: 'kerrigan.webp',
  'Kerrigan Swarm Raptor (Zergling)': 'kerrigan-swarm-raptor-zergling.webp',
  'Omega Worm': 'omega-worm.webp',
  Queen: 'queen.webp',
  'Raptor (Zergling)': 'raptor-zergling.webp',
  Ravager: 'ravager.webp',
  Roach: 'roach.webp',
  Roachling: 'roachling.webp',
  Stukov: 'stukov.webp',
  'Swarmling (Zergling)': 'swarmling-zergling.webp',
  'Vile (Roach)': 'vile-roach.webp',
  'Vileling (Zergling)': 'vileling-zergling.webp',
  Zagara: 'zagara.webp',
  Zergling: 'zergling.webp',
  'Accelerating Creep': 'accelerating-creep.webp',
  Cocoon: 'cocoon.webp',
  'Defiler Mound': 'defiler-mound.webp',
  'Evolution Chamber': 'evolution-chamber.webp',
  Hatchery: 'hatchery.webp',
  'Healing Pathogen': 'healing-pathogen.webp',
  Hive: 'hive.webp',
  'Hungering Infestation': 'hungering-infestation.webp',
  'Hydralisk Den': 'hydralisk-den.webp',
  'Infested Barracks': 'infested-barracks.webp',
  'Infested Command Center': 'infested-command-center.webp',
  "Kerrigan's Swarm": 'kerrigans-swarm.webp',
  Lair: 'lair.webp',
  'Malignant Creep': 'malignant-creep.webp',
  Overlord: 'overlord.webp',
  Overseer: 'overseer.webp',
  'Reactive Creep': 'reactive-creep.webp',
  'Roach Warren': 'roach-warren.webp',
  'Spawning Pool': 'spawning-pool.webp',
  'Spawning Pool (Six Pool)': 'spawning-pool-six-pool.webp',
  "Stukov's Forces": 'stukovs-forces.webp',
  'Weighted Pustule': 'weighted-pustule.webp',
  "Zagara's Swarm": 'zagaras-swarm.webp',
  'Zerg Swarm': 'zerg-swarm.webp',
}

/**
 * 유닛 사진에서 꼭 보여야 하는 곳의 세로 위치(사진 높이의 %). 미니어처 상반신쯤에 둔다.
 * 사진은 세로로 길고 쓰는 곳마다 잘리는 모양이 달라서(게임 버튼 4:3, 창 배너, 로스터 띠 등), 위치 하나만 정해 두고
 * 각 자리의 CSS(--crop-b: 그 자리에서 보이는 높이 / 사진 높이)가 그 점이 보이는 영역 가운데 오도록 계산한다.
 * 목록에 없는 사진은 42%로 본다.
 */
const CARD_IMAGE_FOCUS_Y: Record<string, number> = {
  'adept': 37,
  'alarak': 38,
  'artanis': 37,
  'auto-turret': 57,
  'bile-launcher': 50,
  'corpser-roach': 45,
  'defiler': 50,
  'firebat': 33,
  'goliath': 40,
  'high-templar': 39,
  'holo-decoy': 40,
  'hydralisk': 35,
  'immortal': 50,
  'infested-marine': 32,
  'infested-missile-turret': 45,
  'infested-trooper': 33,
  'jim-raynor': 32,
  'kerrigan': 42,
  'kerrigan-swarm-raptor-zergling': 55,
  'marauder': 52,
  'marine': 32,
  'medic': 32,
  'nerazim-watchers-adept': 45,
  'nova-assault-mode': 38,
  'nova-stealth-mode': 33,
  'omega-worm': 48,
  'phasing-scarab-alt': 55,
  'point-defense-drone': 42,
  'praetor-guard-zealot': 60,
  'pylon': 42,
  'queen': 42,
  'raptor-zergling': 40,
  'ravager': 50,
  'raven': 42,
  'raynors-raider-marine': 33,
  'reaver-alt': 55,
  'roach': 50,
  'roachling': 32,
  'sabotage-drone': 42,
  'scarab-alt': 57,
  'sentry': 45,
  'siege-tank': 48,
  'slayer-stalker': 64,
  'solarite-scarab-alt': 57,
  'spec-ops-marauder-marauder': 30,
  'stalker': 35,
  'stukov': 46,
  'swarmling-zergling': 45,
  'taldarim-pylon': 44,
  'tassadar': 38,
  'twilight-templar-high-templar': 42,
  'vile-roach': 66,
  'vileling-zergling': 50,
  'zagara': 45,
  'zealot': 45,
  'zeratul': 45,
  'zergling': 42,
}

const DEFAULT_FOCUS_Y = 42

/** 유닛 사진의 중심 세로 위치(0~1). CardArt의 focus로 넘긴다 */
export function cardImageFocus(id: string): number {
  const file = CARD_IMAGE_FILES[id]?.replace(/\.webp$/, '')
  return (file ? CARD_IMAGE_FOCUS_Y[file] ?? DEFAULT_FOCUS_Y : DEFAULT_FOCUS_Y) / 100
}

/** id → 파일 이름(확장자 뺀 것). 시뮬레이터 베이스 사진의 자르는 자리 표처럼 파일별 값을 찾을 때 쓴다 */
export function cardImageFile(id: string): string | undefined {
  return CARD_IMAGE_FILES[id]?.replace(/\.webp$/, '')
}

const LOCAL_BASE: string | undefined = import.meta.env.VITE_CARD_IMAGE_BASE

/** file을 주면 카드에 붙은 사진 대신 그 파일(같은 폴더)을 쓴다 (예: 시뮬레이터 공성 전차의 전차 모드 사진) */
export function cardImageUrl(id: string, file = CARD_IMAGE_FILES[id]): string | undefined {
  if (!file) return undefined
  if (LOCAL_BASE) return `${LOCAL_BASE.replace(/\/$/, '')}/${file}`
  const path = encodeURIComponent(`${STORAGE_FOLDER}/${file}`)
  return `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${path}?alt=media`
}
