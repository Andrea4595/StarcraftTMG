import type { Ability, Keyword, RaceData, Roster, Rule, RuleAbility, TacticalCard, UnitCard } from '../types'
import { findFactionCard, findUnit } from './rosterCalc'

/**
 * 카드 데이터 변경 알림.
 *
 * 로스터마다 '마지막으로 확인한 카드 내용'의 지문(Roster.cardStamps)을 카드별로 남겨 두고, 앱 업데이트로
 * 카드 데이터(비용, 특성치, 능력 문구 등 - FAQ·정오표 반영)가 바뀌면 지금 데이터의 지문과 달라진 카드를
 * 찾아 알린다. 사용자가 '확인'을 누르면 지금 지문으로 덮어써 알림이 사라진다.
 *
 * 지문은 영문 원문과 숫자만으로 만든다. 한국어 번역은 앱이 자주 다듬는 값이라 그것까지 넣으면 번역을
 * 고칠 때마다 알림이 떠서, 정작 규칙이 바뀐 알림이 묻힌다. 데이터 구조에 새 필드가 생겨도 지문이 바뀌지
 * 않도록, 규칙에 영향을 주는 필드만 골라 순서를 정해 이어 붙인다.
 */

/** 지문을 나눈 항목. 어느 항목이 바뀌었는지로 '무엇이 바뀌었는지'를 알려 준다 */
export type CardChangeKind = 'cost' | 'stat' | 'ability' | 'upgrade'

/** 카드 한 장의 지문. 'c=45/90;s=…;a=…;u=…' 꼴. 비용(c)은 바뀐 값을 보여 주려고 해시 대신 값 그대로 둔다 */
export type CardStamp = string

const KEY_OF: Record<CardChangeKind, string> = { cost: 'c', stat: 's', ability: 'a', upgrade: 'u' }

/** 32비트 FNV-1a를 36진수로. 짧고 브라우저마다 같은 값이 나오면 충분하다 (보안용이 아니다) */
function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

const en = (r: Rule) => r.en
const kw = (k: Keyword[]) => k.map((x) => `${x.name}${x.suffix ?? ''}`).join(',')

function ruleText(a: RuleAbility): string {
  return [a.id, en(a.name), a.phase, a.type, a.cost, en(a.rule)].join('|')
}

function abilityText(a: Ability): string {
  if (a.kind === 'rule') return ruleText(a)
  const s = a.stat
  return [a.id, en(a.name), a.phase, s.rng, s.tgt, s.roa, s.hit, s.surge.join(','), s.sDie, s.dmg, kw(s.keyword)].join('|')
}

const costText = (pts: number | number[]) => (Array.isArray(pts) ? pts.join('/') : String(pts))

function unitStamp(unit: UnitCard): CardStamp {
  const st = unit.stat
  const stat = [
    st.shld,
    st.spd ? `${st.spd.move}/${st.spd.cohesion}` : '-',
    st.eva,
    st.arm,
    st.hp,
    st.siz,
    unit.squad.map((q) => `${q.modelMin}-${q.modelMax}:${q.supply}`).join(','),
    kw(unit.tags),
  ].join('|')
  const upgrades = unit.upgrades.map((u) => `${costText(u.pts)}>${u.forId ?? ''}>${abilityText(u.ability)}`).join('\n')
  return [
    `c=${unit.squad.map((q) => q.pts).join('/')}`,
    `s=${hash(stat)}`,
    `a=${hash(unit.abilities.map(abilityText).join('\n'))}`,
    `u=${hash(upgrades)}`,
  ].join(';')
}

function tacticalStamp(card: TacticalCard): CardStamp {
  const stat = [card.resource, card.slot.map((s) => `${s.unitType}:${s.count}`).join(',')].join('|')
  return [
    `c=${card.gasPts ?? ''}`,
    `s=${hash(stat)}`,
    `a=${hash(card.cardAbilities.map(ruleText).join('\n'))}`,
  ].join(';')
}

export type StampedCard = { kind: 'unit'; card: UnitCard } | { kind: 'tactical'; card: TacticalCard }

export function cardStamp(c: StampedCard): CardStamp {
  return c.kind === 'unit' ? unitStamp(c.card) : tacticalStamp(c.card)
}

/** 로스터에 들어 있는 카드들 (진영 카드, 전술 카드, 유닛 카드). 같은 카드는 한 번만 */
export function rosterCards(race: RaceData, roster: Roster): StampedCard[] {
  const out: StampedCard[] = []
  const seen = new Set<string>()
  const faction = findFactionCard(race, roster)
  if (faction) {
    seen.add(faction.id)
    out.push({ kind: 'tactical', card: faction })
  }
  for (const id of roster.tacticalCardIds) {
    if (seen.has(id)) continue
    const card = race.tacticalCards.find((c) => c.id === id)
    if (!card) continue
    seen.add(id)
    out.push({ kind: 'tactical', card })
  }
  for (const entry of roster.units) {
    if (seen.has(entry.unitId)) continue
    const unit = findUnit(race, entry.unitId)
    if (!unit) continue
    seen.add(entry.unitId)
    out.push({ kind: 'unit', card: unit })
  }
  return out
}

/**
 * 로스터의 지문 목록을 지금 구성에 맞춘다: 새로 들어온 카드는 지금 지문을 기준으로 남기고, 빠진 카드의
 * 지문은 지운다. 이미 있는 지문은 그대로 둔다 (그래야 바뀐 카드를 찾을 수 있다). 맞출 게 없으면 undefined
 */
export function syncedCardStamps(race: RaceData, roster: Roster): Record<string, CardStamp> | undefined {
  const prev = roster.cardStamps ?? {}
  const next: Record<string, CardStamp> = {}
  for (const c of rosterCards(race, roster)) next[c.card.id] = prev[c.card.id] ?? cardStamp(c)
  const prevKeys = Object.keys(prev)
  const nextKeys = Object.keys(next)
  const same = prevKeys.length === nextKeys.length && nextKeys.every((k) => prev[k] === next[k])
  return same && roster.cardStamps ? undefined : next
}

/** 지금 데이터 기준 지문 목록 ('확인'을 누르면 이것으로 덮어쓴다) */
export function currentCardStamps(race: RaceData, roster: Roster): Record<string, CardStamp> {
  return Object.fromEntries(rosterCards(race, roster).map((c) => [c.card.id, cardStamp(c)]))
}

function parse(stamp: CardStamp): Record<string, string> {
  return Object.fromEntries(stamp.split(';').map((part) => [part.slice(0, 1), part.slice(2)]))
}

export interface CardChange {
  target: StampedCard
  kinds: CardChangeKind[]
  /** 비용이 바뀌었으면 이전 값과 지금 값 ('45/90' 꼴. 가스 비용이 없던 카드는 빈 문자열) */
  cost?: { from: string; to: string }
}

/** 마지막으로 확인한 뒤 내용이 바뀐 카드들. 지문이 없는 카드(아직 기준이 안 잡힌 카드)는 건너뛴다 */
export function rosterCardChanges(race: RaceData, roster: Roster): CardChange[] {
  const stamps = roster.cardStamps
  if (!stamps) return []
  const out: CardChange[] = []
  for (const target of rosterCards(race, roster)) {
    const saved = stamps[target.card.id]
    if (saved === undefined) continue
    const now = cardStamp(target)
    if (saved === now) continue
    const a = parse(saved)
    const b = parse(now)
    const kinds = (Object.keys(KEY_OF) as CardChangeKind[]).filter((k) => a[KEY_OF[k]] !== b[KEY_OF[k]])
    if (kinds.length === 0) continue
    out.push({ target, kinds, ...(kinds.includes('cost') ? { cost: { from: a.c ?? '', to: b.c ?? '' } } : {}) })
  }
  return out
}
