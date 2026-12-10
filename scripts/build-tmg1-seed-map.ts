/**
 * 다른 로스터 빌더(scarmybuilder.kr)의 시드(TMG1-...) 형식으로 내보내기 위한 매핑 테이블을 만든다.
 *
 * 그쪽 시드는 유닛 id(영문 이름 slug), 크기('small' | 'large'), 그 유닛 upgrades 배열의 인덱스로 이루어져 있어,
 * 우리 데이터와 그쪽 data.json을 이름으로 맞춰 src/roster/tmg1SeedMap.ts를 생성한다.
 * 그쪽 데이터가 바뀌면 다시 실행한다:  npx tsx scripts/build-tmg1-seed-map.ts
 */
import { writeFileSync } from 'node:fs'
import { terran } from '../src/data/terran'
import { zerg } from '../src/data/zerg'
import { protoss } from '../src/data/protoss'
import type { RaceData } from '../src/types'

const DATA_URL = 'https://scarmybuilder.kr/data.json'
const OUT = new URL('../src/roster/tmg1SeedMap.ts', import.meta.url)

interface TheirVariant {
  models: number
  supply: number
  cost: number
}
interface TheirUnit {
  id: string
  small: TheirVariant
  large: TheirVariant
  upgrades?: { name: string; costS: number; costL: number }[]
}
interface TheirCard {
  id: string
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '_')
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

const data = (await (await fetch(DATA_URL)).json()) as { units: TheirUnit[]; cards: TheirCard[] }
const theirUnits = new Map(data.units.map((u) => [u.id, u]))
const theirCards = new Set(data.cards.map((c) => c.id))

const units: Record<string, { id: string; tiers: ('small' | 'large' | null)[]; ups: Record<number, number> }> = {}
const cards: Record<string, string> = {}
const notes: string[] = []

for (const race of [terran, zerg, protoss] as RaceData[]) {
  for (const c of [...race.factionCards, ...race.tacticalCards]) {
    if (theirCards.has(slug(c.id))) cards[c.id] = slug(c.id)
    else notes.push(`card missing: ${c.id}`)
  }
  for (const u of race.units) {
    const tu = theirUnits.get(slug(u.id))
    if (!tu) {
      notes.push(`unit missing: ${u.id}`)
      continue
    }
    // 그쪽은 서플라이 0이거나 비용 0인 크기는 로스터에 못 넣으므로, 모델 수·서플라이·비용이 모두 같은 크기만 짝짓는다
    const tiers = u.squad.map((q) => {
      for (const size of ['small', 'large'] as const) {
        const v = tu[size]
        if (v.supply > 0 && v.cost > 0 && v.models === q.modelMax && v.supply === q.supply && v.cost === q.pts) return size
      }
      return null
    })
    const theirNames = (tu.upgrades ?? []).map((g) => norm(g.name))
    const ups: Record<number, number> = {}
    u.upgrades?.forEach((g, i) => {
      const pts = Array.isArray(g.pts) ? g.pts : [g.pts]
      if (Math.max(...pts) === 0) return
      const hits = theirNames.flatMap((n, k) => (n === norm(g.ability.id) ? [k] : []))
      if (hits.length !== 1) {
        notes.push(`upgrade unmatched: ${u.id} / ${g.ability.id}`)
        return
      }
      const tg = tu.upgrades![hits[0]]
      tiers.forEach((size, t) => {
        if (!size) return
        const ours = pts[Math.min(t, pts.length - 1)]
        const theirs = size === 'small' ? tg.costS : tg.costL
        if (ours !== theirs) notes.push(`cost differs: ${u.id} / ${g.ability.id} tier ${t}: ${ours} vs ${theirs}`)
      })
      ups[i] = hits[0]
    })
    units[u.id] = { id: tu.id, tiers, ups }
  }
}

const header = `// 자동 생성 파일: scripts/build-tmg1-seed-map.ts 로 다시 만든다. 직접 고치지 않는다.
// 우리 유닛/카드 id → 다른 로스터 빌더(scarmybuilder.kr) 시드에서 쓰는 id·크기·업그레이드 인덱스.
// tiers: UnitCard.squad 인덱스별로 대응하는 그쪽 크기 (null이면 그쪽에 없는 크기)
// ups: UnitCard.upgrades 인덱스 → 그쪽 upgrades 인덱스
`
const lines = (o: Record<string, unknown>) =>
  Object.entries(o)
    .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
    .join('\n')
const body = `export const TMG1_UNITS: Record<string, { id: string; tiers: ('small' | 'large' | null)[]; ups: Record<number, number> }> = {
${lines(units)}
}

export const TMG1_CARDS: Record<string, string> = {
${lines(cards)}
}
`
writeFileSync(OUT, header + '\n' + body)
console.log(notes.join('\n'))
