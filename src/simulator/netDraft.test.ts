import { describe, expect, it } from 'vitest'
import { actorOf, defaultBring, draftResult, draftRoll, draftStage } from './netDraft'
import type { RoomDraft } from './net'

describe('친구와 대전 임무·전장 드래프트', () => {
  it('로스터 카드로 처음 체크: 없는 카드·중복은 빼고 2장까지', () => {
    expect(defaultBring(['supply-drop', 'supply-drop', 'nope', 'relic-hunt', 'frontlines'], ['typhoon'])).toEqual({ m: ['supply-drop', 'relic-hunt'], b: ['typhoon'] })
    expect(defaultBring(undefined, undefined)).toEqual({ m: [], b: [] })
  })

  it('굴림 대결은 시드가 같으면 같다 (두 기기)', () => {
    expect(draftRoll(42)).toEqual(draftRoll(42))
  })

  it('단계와 차례: 선정권 없는 쪽이 빼고, 가진 쪽이 고른다', () => {
    const d: RoomDraft = { on: true, A: { m: ['supply-drop', 'relic-hunt'], b: ['acropolis', 'typhoon'] } }
    expect(draftStage(d)).toBe('bring')
    d.B = { m: ['frontlines', 'divide-and-conquer'], b: ['gauntlet', 'encounter'] }
    expect(draftStage(d)).toBe('control')
    d.control = 'A'
    expect(draftStage(d)).toBe('mission')
    expect(actorOf(d, 'mission')).toBe('B')
    d.mission = { removed: ['me:supply-drop', 'op:frontlines'], picked: null }
    expect(actorOf(d, 'mission')).toBe('A')
    d.mission.picked = 'me:relic-hunt'
    expect(draftStage(d)).toBe('battlefield')
    expect(actorOf(d, 'battlefield')).toBe('A')
    d.battlefield = { removed: ['me:acropolis', 'op:gauntlet'], picked: 'op:encounter' }
    expect(draftStage(d)).toBe('done')
    expect(draftResult(d)).toEqual({ missionId: 'relic-hunt', battlefieldId: 'encounter' })
  })
})

describe('드래프트 없이', () => {
  it('둘 다 준비 완료하면 바로 끝 (방장이 정한 판)', () => {
    const d: RoomDraft = { on: false, A: { m: [], b: [] } }
    expect(draftStage(d)).toBe('bring')
    d.B = { m: [], b: [] }
    expect(draftStage(d)).toBe('done')
    expect(draftResult(d)).toBeNull()
  })
})
