/**
 * 시뮬레이터 '무작위' 로스터 그룹 만들기: 국지전(1000)·정규전(2000)마다
 * - 고른 로스터: 진영 카드마다 하나. 후보를 여럿 뽑아 광물·가스를 꽉 채우고 유닛이 고르게 섞인 것을 고른다.
 * - 테마 로스터: 한두 가지 유닛만 잔뜩 넣은 극단적인 로스터 (THEMES). 가끔만 나온다 (SetupScreen의 THEME_CHANCE).
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/random-roster-group.ts > src/simulator/randomRosterGroup.ts
 */
import type { RaceData, Roster } from '../src/types'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { seededRng } from '../src/autobattle/rng'
import { findUnit, unitEntryMineralCost, rosterGasCap, rosterGasTotal, rosterMineralTotal } from '../src/roster/rosterCalc'
import { rosterViolations } from '../src/roster/rosterValidation'
import { importRoster } from '../src/simulator/rosterImport'
import { FACTION_HEROES } from '../src/simulator/factionHeroes'

const CAPS = [1000, 2000]
const TRIES = 300

function score(race: RaceData, r: Roster): number {
  if (rosterViolations(race, r).length) return -1
  const imp = importRoster(r, 'A')
  if (!imp || imp.skipped.length || !imp.units.length) return -1
  const minerals = rosterMineralTotal(race, r) / r.mineralCap
  if (minerals < 0.95) return -1
  const gas = rosterGasTotal(race, r) / Math.max(1, rosterGasCap(r))
  const cards = r.units.filter((e) => !e.summonedBy).map((e) => findUnit(race, e.unitId)!)
  const kinds = new Set(cards.map((c) => c.id)).size
  // 같은 유닛만 잔뜩이면 덜, 사격 무기가 있는 유닛이 하나도 없으면 빼기
  const ranged = cards.filter((c) => c.abilities.some((a) => a.kind === 'weapon' && a.stat.rng !== 'E')).length
  if (!ranged) return -1
  const want = r.mineralCap > 1000 ? 5 : 4
  // 같은 유닛 세 번째부터는 덜 (센트리 다섯 같은 쏠림)
  const counts = new Map<string, number>()
  for (const c of cards) counts.set(c.id, (counts.get(c.id) ?? 0) + 1)
  const piled = [...counts.values()].reduce((s, k) => s + Math.max(0, k - 2), 0)
  return minerals * 2 + gas + Math.min(kinds, want) / want + (ranged / cards.length) * 0.5 - piled * 0.3
}

/**
 * 극단적인 테마 로스터: units만 잔뜩 (min = 꼭 이만큼, max = 이보다 많이는 안 넣는다).
 * 가스·편성 슬롯 때문에 units만으로 광물이 안 차면 fill 유닛을 조금 섞는다 (점수가 테마 유닛 비중을 높게 친다)
 */
interface Theme {
  key: string
  name: { ko: string; en: string }
  race: string
  faction: string
  units: Record<string, { min?: number; max?: number }>
  fill?: string[]
}

const THEMES: Theme[] = [
  { key: 'zagara-zerglings', name: { ko: '자가라의 저글링 물결', en: "Zagara's Zergling Flood" }, race: 'zerg', faction: "Zagara's Swarm", units: { Zagara: { min: 1 }, Zergling: {}, 'Swarmling (Zergling)': {}, 'Raptor (Zergling)': {} } },
  { key: 'ravager-only', name: { ko: '궤멸충 포격대', en: 'Ravager Barrage' }, race: 'zerg', faction: 'Zerg Swarm', units: { Ravager: {} }, fill: ['Roach', 'Queen'] },
  { key: 'stukov-marines', name: { ko: '스투코프의 감염된 해병 떼', en: "Stukov's Infested Marine Horde" }, race: 'zerg', faction: "Stukov's Forces", units: { Stukov: { min: 1 }, 'Infested Marine': {} }, fill: ['Infested Trooper', 'Queen'] },
  { key: 'stukov-mech', name: { ko: '스투코프의 감염 기계화 부대', en: "Stukov's Infested Mech" }, race: 'zerg', faction: "Stukov's Forces", units: { Stukov: { min: 1 }, 'Infested Goliath': {}, 'Infested Siege Tank': {} }, fill: ['Infested Marine', 'Roach', 'Ravager'] },
  { key: 'alarak-zealots', name: { ko: '알라라크와 광전사들', en: 'Alarak and his Zealots' }, race: 'protoss', faction: "Tal'darim", units: { Alarak: { min: 1 }, Zealot: {} }, fill: ['Adept', 'Slayer (Stalker)', 'Sentry'] },
  { key: 'raynor-marines', name: { ko: '레이너와 해병들', en: 'Raynor and the Marines' }, race: 'terran', faction: "Raynor's Raiders", units: { 'Jim Raynor': { min: 1 }, Marine: {}, "Raynor's Raider (Marine)": {} } },
  { key: 'nova-tanks', name: { ko: '노바의 공성 전차 포대', en: "Nova's Siege Battery" }, race: 'terran', faction: 'Nova Covert Ops', units: { 'Nova Stealth Mode': { min: 1 }, 'Siege Tank': { max: 3 }, Raven: {} }, fill: ['Marine', 'Marauder'] },
]

/** 고른 로스터의 부대 이름 (로어에 어울리게): 진영 카드 → [1000, 2000] */
const UNIT_NAMES: Record<string, [{ ko: string; en: string }, { ko: string; en: string }]> = {
  "Raynor's Raiders": [{ ko: '하이페리온 강습대', en: 'Hyperion Strike Team' }, { ko: '마 사라 해방군', en: 'Mar Sara Liberators' }],
  'Terran Armed Forces': [{ ko: '코랄 방위 순찰대', en: 'Korhal Defense Patrol' }, { ko: '자치령 알파 전대', en: 'Dominion Alpha Squadron' }],
  'Nova Covert Ops': [{ ko: '유령 요원 침투조', en: 'Ghost Infiltration Cell' }, { ko: '그림자 송곳니 작전단', en: 'Shadow Fang Task Force' }],
  "Kerrigan's Swarm": [{ ko: '칼날 여왕 선봉대', en: "Queen of Blades' Vanguard" }, { ko: '차 침공 군단', en: 'Char Invasion Brood' }],
  'Zerg Swarm': [{ ko: '굶주린 사냥 무리', en: 'Ravenous Hunting Pack' }, { ko: '타르소니스 함락 무리', en: 'Fall of Tarsonis Brood' }],
  "Zagara's Swarm": [{ ko: '자가라의 공포 무리', en: "Zagara's Terror Brood" }, { ko: '무리 어미 습격대', en: 'Broodmother Raid' }],
  "Stukov's Forces": [{ ko: '브락시스 감염 순찰대', en: 'Braxis Infested Patrol' }, { ko: '감염된 UED 잔존군', en: 'Infested UED Remnant' }],
  Daelaam: [{ ko: '아이어 탈환 선발대', en: 'Aiur Reclamation Vanguard' }, { ko: '황금 함대 원정군', en: 'Golden Armada Expedition' }],
  Khalai: [{ ko: '칼라이 장인 방위대', en: 'Khalai Artisan Guard' }, { ko: '신관의 성전군', en: "Hierarch's Crusade" }],
  Nerazim: [{ ko: '그림자 파수대', en: 'Shadow Watch' }, { ko: '샤쿠라스 수호대', en: 'Shakuras Wardens' }],
  'Templar Caste': [{ ko: '기사단 순찰대', en: 'Templar Patrol' }, { ko: '콘클라베 성전대', en: 'Conclave Host' }],
  "Tal'darim": [{ ko: '승천의 사슬', en: 'Chain of Ascension' }, { ko: '고위 군주의 학살단', en: "Highlord's Slaughter Host" }],
}

const out: Roster[] = []
const info: Record<string, { theme: boolean; en: string }> = {}
let n = 0
const finish = (race: RaceData, r: Roster, id: string, ko: string, en: string, theme: boolean, s: number) => {
  const units = r.units.map((e, i) => ({ ...e, id: `${id}-u${i}` }))
  out.push({ ...r, id, name: ko, units })
  info[id] = { theme, en }
  console.error(`${id}: ${rosterMineralTotal(race, r)}/${r.mineralCap}, gas ${rosterGasTotal(race, r)}/${rosterGasCap(r)}, score ${s.toFixed(2)} | ${r.units.filter((e) => !e.summonedBy).map((e) => `${e.unitId}#${e.squadTierIndex}`).join(', ')}`)
}

for (const race of RACE_DATA) {
  for (const faction of race.factionCards) {
    for (const cap of CAPS) {
      let best: { r: Roster; s: number } | null = null
      for (let i = 0; i < TRIES; i++) {
        const rng = seededRng(1000 * ++n + cap)
        const heroes = FACTION_HEROES[faction.id] ?? []
        const hero = heroes.length ? heroes[Math.floor(rng() * heroes.length)] : undefined
        // 진영에 맞는 영웅 하나만: 다른 영웅은 빼고, 짝 영웅은 꼭 넣는다
        const exclude = race.units.filter((u) => u.type === 'Hero' && u.id !== hero).map((u) => u.id)
        const r = randomRoster(race, rng, { mineralCap: cap, factionCardId: faction.id, include: hero ? [hero] : [], exclude })
        if (hero && !r.units.some((e) => e.unitId === hero)) continue
        const s = score(race, r)
        if (s > (best?.s ?? -1)) best = { r, s }
      }
      if (!best) {
        console.error(`후보 없음: ${race.id} ${faction.id} ${cap}`)
        continue
      }
      const slug = faction.id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      const nm = UNIT_NAMES[faction.id]?.[CAPS.indexOf(cap)] ?? { ko: faction.name.ko ?? faction.name.en, en: faction.name.en }
      finish(race, best.r, `random-${slug}-${cap}`, `${nm.ko} (${cap})`, `${nm.en} (${cap})`, false, best.s)
    }
  }
}

/** 테마 로스터 점수: 광물·가스를 채우고 모형이 많을수록 (스팸다움) */
function themeScore(race: RaceData, th: Theme, r: Roster): number {
  if (rosterViolations(race, r).length) return -1
  const imp = importRoster(r, 'A')
  if (!imp || imp.skipped.length || !imp.units.length) return -1
  const minerals = rosterMineralTotal(race, r) / r.mineralCap
  if (minerals < 0.85) return -1
  const main = r.units.filter((e) => !e.summonedBy)
  for (const [id, lim] of Object.entries(th.units)) {
    const k = main.filter((e) => e.unitId === id).length
    if (k < (lim.min ?? 0)) return -1
  }
  const gas = rosterGasTotal(race, r) / Math.max(1, rosterGasCap(r))
  const models = imp.units.reduce((s, u) => s + u.models, 0)
  // 테마 유닛에 쓴 광물 비중 (섞은 유닛은 적을수록)
  const cost = (e: (typeof main)[number]) => unitEntryMineralCost(findUnit(race, e.unitId)!, e)
  const themed = main.filter((e) => e.unitId in th.units).reduce((s, e) => s + cost(e), 0) / Math.max(1, main.reduce((s, e) => s + cost(e), 0))
  if (themed < 0.45) return -1
  // 노바 포대처럼 상한을 둔 유닛은 상한까지 채울수록
  const capped = Object.entries(th.units).filter(([, l]) => l.max).reduce((s, [id, l]) => s + Math.min(l.max!, main.filter((e) => e.unitId === id).length) / l.max!, 0)
  return minerals * 3 + gas + models / (r.mineralCap / 40) + themed * 3 + capped * 2
}

for (const th of THEMES) {
  const race = RACE_DATA.find((r) => r.id === th.race)!
  const allowed = [...Object.keys(th.units), ...(th.fill ?? [])]
  const include = Object.entries(th.units).flatMap(([id, l]) => Array(l.min ?? 0).fill(id))
  const exclude = race.units.map((u) => u.id).filter((id) => !allowed.includes(id))
  const fits = (r: Roster) =>
    Object.keys(th.units).every((id) => th.units[id].max === undefined || r.units.filter((e) => e.unitId === id).length <= th.units[id].max!)
  for (const cap of CAPS) {
    let best: { r: Roster; s: number } | null = null
    for (let i = 0; i < TRIES; i++) {
      const rng = seededRng(7000 * ++n + cap)
      const r = randomRoster(race, rng, { mineralCap: cap, factionCardId: th.faction, include, exclude, fits })
      const s = themeScore(race, th, r)
      if (s > (best?.s ?? -1)) best = { r, s }
    }
    if (!best) {
      console.error(`테마 후보 없음: ${th.key} ${cap}`)
      continue
    }
    finish(race, best.r, `theme-${th.key}-${cap}`, `${th.name.ko} (${cap})`, `${th.name.en} (${cap})`, true, best.s)
  }
}

console.log(`// scripts/random-roster-group.ts가 만든 파일. 손으로 고치지 말고 스크립트를 다시 돌린다
import type { Roster } from '../types'

/** 시뮬레이터 '무작위' 로스터 그룹: 진영 카드마다 고른 로스터 + 극단적인 테마 로스터, 국지전(1000)·정규전(2000)마다 */
export const RANDOM_ROSTER_GROUP: Roster[] = [
${out.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
]

/** 로스터 id → 테마 로스터인지, 영어 이름 */
export const RANDOM_ROSTER_INFO: Record<string, { theme: boolean; en: string }> = ${JSON.stringify(info, null, 2)}
`)
