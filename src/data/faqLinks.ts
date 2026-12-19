import { FAQ_SECTIONS, type FaqItem } from './faq'

/**
 * FAQ 문항이 바꾸거나 분명히 해 주는 능력·키워드. 능력/키워드 옆의 FAQ 표시와, 그 표시를 눌렀을 때
 * 보여 줄 문항 목록을 이 표 하나로 만든다.
 *
 * - abilities: 능력 id(RuleAbility.id, 영문 이름). 같은 id를 쓰는 능력은 어느 유닛/카드에 있든 같은
 *   능력이라(예: 해병·불곰의 전투 자극제) 유닛을 따로 적지 않는다.
 * - keywords: KEYWORDS의 id.
 *
 * 일반 규칙만 다루는 문항(이동 0인치, 근접전 사상자 순서 등)은 붙일 곳이 없어 FAQ 모달에서만 보인다.
 */
const LINKS: Record<string, { abilities?: string[]; keywords?: string[] }> = {
  'units-1': { keywords: ['SHIELDED'] },
  'units-2': { keywords: ['SHIELDED'] },
  'units-3': { keywords: ['SHIELDED', 'NON-LETHAL DAMAGE (X)'] },

  'movement-1': { keywords: ['COHERENCY', 'MISSION MARKERS'] },
  'movement-2': { keywords: ['GAP CLEARANCE'] },
  'movement-3': { keywords: ['COHERENCY LINK'] },
  'movement-4': { abilities: ['Raptor Strain'], keywords: ['COHERENCY LINK', 'LEADING MODEL'] },
  'movement-5': { keywords: ['ACCESS POINT', 'COHERENCY LINK'] },
  'movement-8': { keywords: ['HIGH GROUND'] },
  'movement-9': { keywords: ['GAP CLEARANCE', 'HIGH GROUND'] },
  'movement-10': { keywords: ['HIGH GROUND'] },

  'battlefield-2': { keywords: ['MISSION MARKERS'] },
  'battlefield-5': { keywords: ['MISSION MARKERS', 'FLYING', 'BURROWED'] },
  'battlefield-6': { keywords: ['MISSION MARKERS'] },

  'deployment-1': { keywords: ['HIGH GROUND', 'ENTRY EDGE'] },
  'deployment-2': { abilities: ['Omega Network', 'Warp Conduit'], keywords: ['HIGH GROUND'] },
  'deployment-3': { abilities: ['Omega Network', 'Photon Overcharge'], keywords: ['ENTRY EDGE'] },
  'deployment-4': { abilities: ['Warp Conduit'] },
  'deployment-5': { abilities: ['Omega Network'], keywords: ['ZONE OF INFLUENCE'] },
  'deployment-6': { abilities: ['Ventral Sacs', 'Ready For Dust-off', 'Warp Conduit'] },
  'deployment-7': { abilities: ['Stimpack'], keywords: ['RESERVES'] },
  'deployment-8': { abilities: ['Rapid Reinforcements'], keywords: ['RESERVES'] },
  'deployment-9': { keywords: ['ON CREEP'] },

  'attack-1': { keywords: ['EVADE ROLL', 'SURGE'] },
  'attack-2': { keywords: ['ANTI-EVADE (X)', 'EVADE ROLL'] },

  'abilities-1': { keywords: ['SPECIAL ABILITY'] },
  'abilities-4': { keywords: ['SPECIAL ABILITY'] },
  'abilities-5': { abilities: ['Concussive Shells'] },
  'abilities-6': { abilities: ['Adrenal Overload', 'Malevolent Matriarch', 'Extended Claws'], keywords: ['IMPACT (X) Y'] },
  'abilities-7': { abilities: ['Speed on Creep', 'Creep Speed', 'Wild Mutation', 'Glial Reconstitution'] },
  'abilities-8': { abilities: ['Ventral Sacs', 'Ready For Dust-off', 'Warp Conduit'], keywords: ['FACTION INDICATOR'] },
  'abilities-9': { abilities: ['Phase Prism'], keywords: ['PLACE (X)'] },
  'abilities-10': { abilities: ['Life Support'] },
  'abilities-11': { abilities: ['Tunneling Claws', 'Force Field'] },
  'abilities-12': { abilities: ['Force Field'], keywords: ['PLACE (X)'] },
  'abilities-13': { abilities: ['Force Field', 'Raptor Strain'] },
  'abilities-14': { abilities: ['Speed on Creep'], keywords: ['ON CREEP'] },
  'abilities-15': { abilities: ['Advanced Training'] },
  'abilities-17': { abilities: ['Structure'] },
  'abilities-19': { abilities: ['Psionic Transfer'], keywords: ['MISSION MARKERS'] },
  'abilities-20': { abilities: ['Rapid Reinforcements', 'Structure'] },
  'abilities-21': { abilities: ['Combat Shield', 'Psionic Storm', 'Plague'], keywords: ['NON-LETHAL DAMAGE (X)'] },

  'keywords-1': { keywords: ['PINPOINT'] },
  'keywords-2': { abilities: ['Creep Removal', 'Spawn Creep Tumor'], keywords: ['PLACE (X)'] },
  'keywords-3': { keywords: ['LOCKED IN (X)', 'STATIONARY'] },
  'keywords-4': { keywords: ['INDIRECT FIRE'] },
  'keywords-5': { abilities: ['Scanner Sweep', 'Surveillance', 'Oversight Mode'], keywords: ['HIDDEN'] },
  'keywords-6': { keywords: ['WITHIN'] },
  'keywords-7': { keywords: ['REPEATABLE'] },
  'keywords-8': { keywords: ['PRECISION (X)', 'SURGE', 'CRITICAL HIT (X)', 'BATCH'] },
  'keywords-9': { keywords: ['PRECISION (X)', 'BATCH'] },
  'keywords-10': { abilities: ['Ravager Morph'], keywords: ['Morph (Name)', 'CURRENT SUPPLY VALUE'] },
  'keywords-11': { abilities: ['Ravager Morph'], keywords: ['Morph (Name)', 'CURRENT SUPPLY VALUE'] },
  'keywords-12': { keywords: ['SPECIALIST'] },
  'keywords-13': { abilities: ['Psionic Transfer'], keywords: ['ENGAGEMENT RANGE'] },

  'templates-1': { abilities: ['Psionic Storm', 'Plague'], keywords: ['SPILLOVER', 'TARGET POINT'] },
  'templates-2': { keywords: ['SPILLOVER', 'COMBAT TAGS'] },
  'templates-3': { abilities: ['Guardian Shield'], keywords: ['SPILLOVER'] },
  'templates-4': { keywords: ['SPILLOVER', 'PRECISION (X)', 'CRITICAL HIT (X)'] },
}

const ITEMS = new Map<string, FaqItem>(FAQ_SECTIONS.flatMap((s) => s.items.map((i) => [i.id, i] as const)))

function buildIndex(pick: (l: { abilities?: string[]; keywords?: string[] }) => string[] | undefined) {
  const index = new Map<string, FaqItem[]>()
  for (const [faqId, link] of Object.entries(LINKS)) {
    const item = ITEMS.get(faqId)
    if (!item) continue
    for (const target of pick(link) ?? []) {
      const list = index.get(target) ?? []
      list.push(item)
      index.set(target, list)
    }
  }
  return index
}

const BY_ABILITY = buildIndex((l) => l.abilities)
const BY_KEYWORD = buildIndex((l) => l.keywords)

/** 이 능력(RuleAbility.id)을 다루는 FAQ 문항. 없으면 빈 배열 */
export function faqForAbility(abilityId: string): FaqItem[] {
  return BY_ABILITY.get(abilityId) ?? []
}

/** 이 키워드(KeywordEntry.id)를 다루는 FAQ 문항. 없으면 빈 배열 */
export function faqForKeyword(keywordId: string): FaqItem[] {
  return BY_KEYWORD.get(keywordId) ?? []
}
