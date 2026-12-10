import type { RaceData, Roster, Rule } from '../types'
import { TMG1_CARDS, TMG1_UNITS } from './tmg1SeedMap'

/**
 * 다른 로스터 빌더(scarmybuilder.kr)의 '시드 내보내기' 형식. 그쪽 '시드 가져오기'에 붙여 넣으면 같은 로스터가 만들어진다.
 *
 * 형식: 'TMG1-' + base64url( UTF-8 JSON )
 *   { v: 1, n: 이름, s: { f: 종족, l: 미네랄 한도, c: 세력 카드 id, t: 전술 카드 id[], r: [유닛 id, 'small'|'large', 업그레이드 인덱스[]][] } }
 *
 * 그쪽 가져오기는 로스터에 하나라도 맞지 않는 항목이 있으면 시드 전체를 거부하므로, 옮길 수 없는 항목은 빼거나
 * 가까운 값으로 바꾸고 그 내역을 notes로 돌려준다.
 */

export type Tmg1Note =
  | { kind: 'unitMissing'; name: Rule }
  | { kind: 'tierRaised'; name: Rule }
  | { kind: 'cardMissing'; name: Rule }
  | { kind: 'upgradeMissing'; name: Rule; upgrade: Rule }
  | { kind: 'limitAdjusted'; from: number; to: number }

export type Tmg1Result =
  | { ok: true; seed: string; notes: Tmg1Note[] }
  | { ok: false; reason: 'noFaction' | 'factionMissing' | 'noUnits'; notes: Tmg1Note[] }

type SeedUnit = [string, 'small' | 'large', number[]]

function toBase64Url(text: string): string {
  let bin = ''
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function buildTmg1Seed(race: RaceData, roster: Roster): Tmg1Result {
  const notes: Tmg1Note[] = []
  const factionCard = race.factionCards.find((c) => c.id === roster.factionCardId)
  if (!factionCard) return { ok: false, reason: 'noFaction', notes }
  const factionId = TMG1_CARDS[factionCard.id]
  if (!factionId) return { ok: false, reason: 'factionMissing', notes: [{ kind: 'cardMissing', name: factionCard.name }] }

  const tactical: string[] = []
  for (const id of roster.tacticalCardIds) {
    const card = race.tacticalCards.find((c) => c.id === id)
    const theirs = TMG1_CARDS[id]
    if (theirs) tactical.push(theirs)
    else notes.push({ kind: 'cardMissing', name: card?.name ?? { en: id, ko: id } })
  }

  const units: SeedUnit[] = []
  for (const entry of roster.units) {
    const unit = race.units.find((u) => u.id === entry.unitId)
    const map = TMG1_UNITS[entry.unitId]
    // 다른 카드/유닛이 자동 소환한 유닛(토큰 등)은 그쪽 로스터에 넣지 않는다
    if (entry.summonedBy) continue
    const name = unit?.name ?? { en: entry.unitId, ko: entry.unitId }
    let size = map?.tiers[entry.squadTierIndex] ?? null
    if (map && !size) {
      // 그쪽에 없는 작은 스쿼드(서플라이 0 등급)는 그쪽에서 가장 작은 크기로 올려서 보낸다
      size = map.tiers.find((s) => s) ?? null
      if (size) notes.push({ kind: 'tierRaised', name })
    }
    if (!map || !size) {
      notes.push({ kind: 'unitMissing', name })
      continue
    }
    const ups: number[] = []
    for (const idx of entry.upgradeIndexes) {
      const theirs = map.ups[idx]
      if (theirs !== undefined) ups.push(theirs)
      else if (unit?.upgrades?.[idx]) {
        const pts = unit.upgrades[idx].pts
        // 0포인트 업그레이드는 그쪽에서 고를 수 없는 기본 능력이라 조용히 뺀다
        if ((Array.isArray(pts) ? Math.max(...pts) : pts) > 0)
          notes.push({ kind: 'upgradeMissing', name, upgrade: unit.upgrades[idx].ability.name })
      }
    }
    units.push([map.id, size, ups])
  }
  if (!units.length) return { ok: false, reason: 'noUnits', notes }

  // 그쪽 한도는 100~10000, 10 단위만 받는다
  const limit = Math.min(10000, Math.max(100, Math.round(roster.mineralCap / 10) * 10))
  if (limit !== roster.mineralCap) notes.push({ kind: 'limitAdjusted', from: roster.mineralCap, to: limit })

  // 그쪽은 이름을 1~40자로 제한한다
  const name = roster.name.trim().slice(0, 40) || 'Roster'
  const payload = { v: 1, n: name, s: { f: race.race, l: limit, c: factionId, t: tactical, r: units } }
  return { ok: true, seed: 'TMG1-' + toBase64Url(JSON.stringify(payload)), notes }
}
