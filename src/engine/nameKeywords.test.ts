/**
 * 이름 키워드 점검 (사용자 2026-12-19: 유닛 이름은 키워드처럼 — '바퀴 유닛'에는 'X (바퀴)' 변종도 든다, 애바퀴는 아님).
 * 카드 문장에서 '<유닛 이름> Unit'으로 유닛을 가리키는 곳을 모두 모아, 엔진이 어떻게 맞추는지 검토한 목록과 같은지 본다.
 * 새 카드 문장이 이름으로 유닛을 가리키면 이 테스트가 깨진다: 엔진에서 isKind(변종 포함)로 맞추는지 확인하고 목록에 적는다.
 */
import { describe, expect, it } from 'vitest'
import { terran } from '../data/terran'
import { zerg } from '../data/zerg'
import { protoss } from '../data/protoss'

/** 이름 → 엔진이 맞추는 방법 */
const REVIEWED: Record<string, string> = {
  // 카드가 놓는 구조물·소환 유닛: 그 카드 id 그대로 (변종 없음)
  'Auto-Turret': '밤까마귀 자동 포탑 설치 (summon id)',
  'Infested Missile Turret': '적대적 배양 (structureCard id)',
  'Omega Worm': '오메가 망 (structureCard id)',
  Pylon: '수정탑 소환 (structureCard id)',
  "Tal'darim Pylon": '전진 수정탑 (structureCard id)',
  'Sabotage Drone': '그리핀 지원 (summon id)',
  'Point Defence Drone': '신속 투입 (summon id)',
  // 변종 포함: cards.ts isKind
  Goliath: "표적 고정: isKind(Goliath) + 감염된 골리앗 (자기 카드 문장)",
  Roach: '라바저 변태: isKind(Roach) — 시체술사·역겨운 바퀴, 애바퀴 아님',
  Zergling: '타이밍 러시: isKind(Zergling) — 랩터·군단충·역겨운 저글링',
}

describe('이름 키워드', () => {
  it('카드 문장이 이름으로 가리키는 유닛은 모두 검토한 목록에 있다', () => {
    const races = [terran, zerg, protoss]
    const units = races.flatMap((r) => r.units)
    const names = new Set<string>()
    for (const u of units) {
      names.add(u.id)
      const m = /\(([^)]+)\)$/.exec(u.id)
      if (m) names.add(m[1])
    }
    names.add('Point Defence Drone')
    const texts: string[] = []
    for (const u of units) for (const a of [...u.abilities, ...u.upgrades.map((x) => x.ability)]) if (a.kind === 'rule') texts.push(a.rule.en)
    for (const c of races.flatMap((r) => [...r.factionCards, ...r.tacticalCards])) for (const a of c.cardAbilities) texts.push(a.rule.en)
    const found = new Set<string>()
    for (const t of texts)
      for (const m of t.matchAll(/\b(?:Friendly|Enemy|active|Allied) ((?:[A-Z][\w'-]*)(?: [A-Z][\w'-]*)*) Units?\b/g)) {
        // 'Friendly Mechanical Ground Unit' 같은 태그는 빼고, 이름 끝부분이 유닛 이름인 것만
        const words = m[1].split(' ')
        for (let i = 0; i < words.length; i++) {
          const n = words.slice(i).join(' ')
          if (names.has(n)) {
            found.add(n)
            break
          }
        }
      }
    expect([...found].sort()).toEqual(Object.keys(REVIEWED).sort())
  })
})
