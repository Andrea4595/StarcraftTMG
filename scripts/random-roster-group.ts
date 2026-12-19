/**
 * 시뮬레이터 '무작위' 로스터 그룹 만들기: 진영 카드마다 국지전(1000)·정규전(2000) 하나씩.
 * 진영마다 후보를 여럿 뽑아 광물·가스를 꽉 채우고 유닛이 고르게 섞인 것을 고른다.
 *   npx tsx --import ./scripts/ignore-css.mjs scripts/random-roster-group.ts > src/simulator/randomRosterGroup.ts
 */
import type { RaceData, Roster } from '../src/types'
import { RACE_DATA } from '../src/simulator/races'
import { randomRoster } from '../src/autobattle/rosterGen'
import { seededRng } from '../src/autobattle/rng'
import { findUnit, rosterGasCap, rosterGasTotal, rosterMineralTotal } from '../src/roster/rosterCalc'
import { rosterViolations } from '../src/roster/rosterValidation'
import { importRoster } from '../src/simulator/rosterImport'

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

const out: Roster[] = []
let n = 0
for (const race of RACE_DATA) {
  for (const faction of race.factionCards) {
    for (const cap of CAPS) {
      let best: { r: Roster; s: number } | null = null
      for (let i = 0; i < TRIES; i++) {
        const rng = seededRng(1000 * ++n + cap)
        const r = randomRoster(race, rng, { mineralCap: cap, factionCardId: faction.id })
        const s = score(race, r)
        if (s > (best?.s ?? -1)) best = { r, s }
      }
      if (!best) {
        console.error(`후보 없음: ${race.id} ${faction.id} ${cap}`)
        continue
      }
      const slug = faction.id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      const id = `random-${slug}-${cap}`
      const units = best.r.units.map((e, i) => ({ ...e, id: `${id}-u${i}` }))
      out.push({ ...best.r, id, name: `${faction.name.ko ?? faction.name.en} (${cap})`, units })
      console.error(`${id}: ${rosterMineralTotal(race, best.r)}/${cap}, gas ${rosterGasTotal(race, best.r)}/${rosterGasCap(best.r)}, score ${best.s.toFixed(2)}`)
    }
  }
}
console.log(`// scripts/random-roster-group.ts가 만든 파일. 손으로 고치지 말고 스크립트를 다시 돌린다
import type { Roster } from '../types'

/** 시뮬레이터 '무작위' 로스터 그룹: 진영 카드마다 국지전(1000)·정규전(2000) 하나씩 */
export const RANDOM_ROSTER_GROUP: Roster[] = [
${out.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
]
`)
