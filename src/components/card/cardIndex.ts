import type { Ability, RaceData, Rule, TacticalCard, UnitCard } from '../../types'
import { terran } from '../../data/terran'
import { zerg } from '../../data/zerg'
import { protoss } from '../../data/protoss'
import { keywordEntryForName, keywordIdsMentionedIn } from './keywordHighlight'

/**
 * 전 종족의 유닛·카드를 한 번 훑어, 키워드나 능력 이름으로 그걸 가진 카드를 찾을 수 있게 만든 색인.
 * 상단 검색과 키워드 창은 로스터 화면 밖(로스터 컨텍스트 없이)에서도 뜨므로, 로스터 상태가 아니라
 * 종족 데이터만 본다.
 */

const ALL_RACES: RaceData[] = [terran, zerg, protoss]

export type IndexedCard =
  | { kind: 'unit'; race: RaceData; card: UnitCard }
  | { kind: 'tactical'; race: RaceData; card: TacticalCard; isFactionCard: boolean }

/** 카드 안에서 키워드가 나오는 자리 하나 */
export interface KeywordSource {
  /** weapon: 무기 KEYWORD 칸, rule: 능력 본문, tag: 유닛 자체의 키워드 */
  kind: 'weapon' | 'rule' | 'tag'
  /** 무기·능력 이름. tag면 없다 */
  name?: Rule
  /** 업그레이드로 얻는 무기·능력이면 true */
  upgrade: boolean
}

export interface KeywordHit {
  item: IndexedCard
  sources: KeywordSource[]
}

/** 카드 하나의 능력·무기 하나. 같은 이름이어도 카드마다 설명이 달라서 카드별로 따로 다룬다 */
export interface AbilityHit {
  ability: Ability
  item: IndexedCard
  upgrade: boolean
}

function cardKey(item: IndexedCard): string {
  return `${item.race.id}/${item.card.id}`
}

export function indexedCardKey(item: IndexedCard): string {
  return cardKey(item)
}

const ALL_CARDS: IndexedCard[] = ALL_RACES.flatMap((race) => [
  ...race.units.map((card): IndexedCard => ({ kind: 'unit', race, card })),
  ...race.factionCards.map((card): IndexedCard => ({ kind: 'tactical', race, card, isFactionCard: true })),
  ...race.tacticalCards.map((card): IndexedCard => ({ kind: 'tactical', race, card, isFactionCard: false })),
])

function abilitiesOf(item: IndexedCard): { ability: Ability; upgrade: boolean }[] {
  if (item.kind === 'unit') {
    return [
      ...item.card.abilities.map((ability) => ({ ability, upgrade: false })),
      ...item.card.upgrades.map((u) => ({ ability: u.ability, upgrade: true })),
    ]
  }
  return item.card.cardAbilities.map((ability) => ({ ability, upgrade: false }))
}

/** 키워드 id → 그 키워드가 나오는 카드들. 처음 쓸 때 한 번만 만든다 */
let keywordIndex: Map<string, KeywordHit[]> | null = null

function buildKeywordIndex(): Map<string, KeywordHit[]> {
  const index = new Map<string, KeywordHit[]>()
  const add = (keywordId: string, item: IndexedCard, source: KeywordSource) => {
    const hits = index.get(keywordId) ?? []
    let hit = hits.find((h) => h.item === item)
    if (!hit) {
      hit = { item, sources: [] }
      hits.push(hit)
      index.set(keywordId, hits)
    }
    const same = hit.sources.some(
      (s) => s.kind === source.kind && s.name?.en === source.name?.en && s.upgrade === source.upgrade,
    )
    if (!same) hit.sources.push(source)
  }

  for (const item of ALL_CARDS) {
    for (const tag of item.card.tags ?? []) {
      const entry = keywordEntryForName(tag.name)
      if (entry) add(entry.id, item, { kind: 'tag', upgrade: false })
    }
    if (item.kind === 'unit' && item.card.hasDisplacement) {
      const entry = keywordEntryForName('DISPLACEMENT')
      if (entry) add(entry.id, item, { kind: 'tag', upgrade: false })
    }
    for (const { ability, upgrade } of abilitiesOf(item)) {
      if (ability.kind === 'weapon') {
        for (const k of ability.stat.keyword) {
          const entry = keywordEntryForName(k.name)
          if (entry) add(entry.id, item, { kind: 'weapon', name: ability.name, upgrade })
        }
      } else {
        const ids = new Set([...keywordIdsMentionedIn(ability.rule.ko), ...keywordIdsMentionedIn(ability.rule.en)])
        for (const id of ids) add(id, item, { kind: 'rule', name: ability.name, upgrade })
      }
    }
  }
  return index
}

/** 이 키워드가 나오는 카드들. 종족 순서(테란·저그·프로토스), 각 종족 안에서는 유닛 → 진영 → 전술 카드 순 */
export function cardsForKeyword(keywordId: string): KeywordHit[] {
  keywordIndex ??= buildKeywordIndex()
  return keywordIndex.get(keywordId) ?? []
}

let abilityHits: AbilityHit[] | null = null

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, '')
}

/** 이름으로 능력·무기를 찾는다. 카드마다 한 줄씩, 이름이 검색어로 시작하는 것을 앞에 둔다 */
export function searchAbilities(query: string, limit: number): AbilityHit[] {
  const q = normalize(query)
  if (!q) return []
  abilityHits ??= ALL_CARDS.flatMap((item) => abilitiesOf(item).map(({ ability, upgrade }) => ({ ability, item, upgrade })))
  const scored: { hit: AbilityHit; score: number }[] = []
  for (const hit of abilityHits) {
    const names = [normalize(hit.ability.name.ko), normalize(hit.ability.name.en)]
    if (names.some((n) => n.startsWith(q))) scored.push({ hit, score: 0 })
    else if (names.some((n) => n.includes(q))) scored.push({ hit, score: 1 })
  }
  return scored
    // 같은 이름끼리 붙어 있게: 점수 → 이름 순 (같은 이름 안에서는 종족·카드 순서 유지)
    .sort((a, b) => a.score - b.score || a.hit.ability.name.ko.localeCompare(b.hit.ability.name.ko, 'ko'))
    .slice(0, limit)
    .map((s) => s.hit)
}

/** '전투 자극제 · 무기: C-14 소총(업그레이드)'처럼 나오는 자리들을 한 줄로 */
export function joinSources(
  parts: { name?: Rule; label?: string; upgrade: boolean }[],
  lang: 'ko' | 'en',
  localize: (r: Rule) => string,
): string {
  const upgradeMark = lang === 'en' ? ' (upgrade)' : ' (업그레이드)'
  return parts
    .map((p) => `${p.label ?? ''}${p.name ? localize(p.name) : ''}${p.upgrade ? upgradeMark : ''}`)
    .join(' · ')
}
