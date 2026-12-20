/** '방금' 흔적: 한 활성화에 두 번 움직이면 (번개 질주) 사이 자리를 남긴다 */
import { describe, expect, it } from 'vitest'
import type { Game } from '../engine'
import { diffActivation, noteStep, snapshot } from './recent'

const game = (x: number, y: number): Game => ({ actSeq: 1, log: [], units: [{ uid: 'A-X', side: 'A', onField: true, activated: false, models: [{ id: 'm1', x, y }] }] }) as unknown as Game

describe('recent', () => {
  it('두 번 움직인 유닛은 사이 자리를 via로 남긴다', () => {
    const s = snapshot(game(1, 1))
    noteStep(s, game(1, 1))
    noteStep(s, game(5, 1))
    const end = game(5, 6)
    noteStep(s, end)
    const r = diffActivation(s, end)!
    expect(r.moves[0].via?.map((v) => [v[0].x, v[0].y])).toEqual([[5, 1]])
  })
  it('한 번만 움직이면 via 없음', () => {
    const s = snapshot(game(1, 1))
    const end = game(5, 6)
    noteStep(s, end)
    expect(diffActivation(s, end)!.moves[0].via).toBeUndefined()
  })
  it('예비로 돌아간 유닛은 죽은 모형(lost)이 아니라 left로 남긴다', () => {
    const s = snapshot(game(1, 1))
    const back = { ...game(1, 1), units: [{ ...game(1, 1).units[0], onField: false }] } as Game
    const r = diffActivation(s, back)!
    expect(r.lost).toEqual([])
    expect(r.left?.map((l) => l.m.id)).toEqual(['m1'])
  })
  it('모형이 없어지면 lost', () => {
    const s = snapshot(game(1, 1))
    const dead = { ...game(1, 1), units: [{ ...game(1, 1).units[0], models: [] }] } as unknown as Game
    const r = diffActivation(s, dead)!
    expect(r.lost.map((l) => l.m.id)).toEqual(['m1'])
    expect(r.left).toBeUndefined()
  })
})
