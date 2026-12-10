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

/** id → Storage 안 파일 이름. Wave 4 카드 시트 PDF(EN)에서 뽑은 것. 리버·스캐럽은 PDF에 두 색이 있고, 파랑·금색(-alt)을 쓴다 */
const CARD_IMAGE_FILES: Record<string, string> = {
  // Protoss
  Alarak: 'alarak.webp',
  "Tal'darim Pylon": 'taldarim-pylon.webp',
  'Slayer (Stalker)': 'slayer-stalker.webp',
  Reaver: 'reaver-alt.webp',
  Scarab: 'scarab-alt.webp',
  'Solarite Scarab': 'solarite-scarab-alt.webp',
  'Phasing Scarab': 'phasing-scarab-alt.webp',
  "Tal'darim": 'taldarim.webp',
  'Robotics Support Bay': 'robotics-support-bay.webp',
  // Terran
  Firebat: 'firebat.webp',
  'Barracks (Reactor)': 'barracks-reactor.webp',
  // Zerg
  Stukov: 'stukov.webp',
  'Infested Missile Turret': 'infested-missile-turret.webp',
  'Infested Trooper': 'infested-trooper.webp',
  'Infested Marine': 'infested-marine.webp',
  'Healing Pathogen': 'healing-pathogen.webp',
  'Weighted Pustule': 'weighted-pustule.webp',
  'Hungering Infestation': 'hungering-infestation.webp',
  "Stukov's Forces": 'stukovs-forces.webp',
  'Infested Barracks': 'infested-barracks.webp',
  'Infested Command Center': 'infested-command-center.webp',
  Hive: 'hive.webp',
}

const LOCAL_BASE: string | undefined = import.meta.env.VITE_CARD_IMAGE_BASE

export function cardImageUrl(id: string): string | undefined {
  const file = CARD_IMAGE_FILES[id]
  if (!file) return undefined
  if (LOCAL_BASE) return `${LOCAL_BASE.replace(/\/$/, '')}/${file}`
  const path = encodeURIComponent(`${STORAGE_FOLDER}/${file}`)
  return `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${path}?alt=media`
}
