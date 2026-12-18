import { describe, expect, it } from 'vitest'
import type { BattleTrace, TraceUnit } from './trace'
import { deployRounds, matchupReport, summarize, vpSources, wilson, wipeRounds, type MatchupGame } from './matchupReport'

const unit = (uid: string, side: 'A' | 'B', cost: number): TraceUnit => ({
  uid, side, cardId: uid.slice(2), name: { ko: uid.slice(2), en: uid.slice(2) }, models: 2, cost, supply: 1, actives: [], weapons: ['gun'],
})

/** X(내 로스터)가 mine 쪽. win이면 X의 Tank가 상대 Bug를 2라운드에 전멸시키고 이긴다 */
function game(i: number, mine: 'A' | 'B', win: boolean): MatchupGame {
  const opp = mine === 'A' ? 'B' : 'A'
  const units = [unit(`${mine}-Tank`, mine, 200), unit(`${mine}-Scout`, mine, 100), unit(`${opp}-Bug`, opp, 150), unit(`${opp}-Wall`, opp, 150)]
  const t: BattleTrace = {
    id: `g${i}`, missionId: 'supply-drop', deploymentId: 'acropolis', races: { A: 'terran', B: 'zerg' }, units,
    attacks: win
      ? [
          { round: 2, phase: 'assault', kind: 'ranged', attacker: `${mine}-Tank`, target: `${opp}-Bug`, weapon: 'gun', damage: 2, removed: 2, supplyDelta: 1 },
        ]
      : [{ round: 1, phase: 'assault', kind: 'ranged', attacker: `${opp}-Bug`, target: `${mine}-Scout`, weapon: 'gun', damage: 2, removed: 2, supplyDelta: 1 }],
    decisions: [
      { round: 1, phase: 'movement', side: mine, kind: 'deploy', unit: `${mine}-Tank` },
      { round: win ? 1 : 3, phase: 'movement', side: mine, kind: 'deploy', unit: `${mine}-Scout` },
    ],
    end: units.map((u) => ({ uid: u.uid, models: (win && u.uid === `${opp}-Bug`) || (!win && u.uid === `${mine}-Scout`) ? 0 : 2, onField: true, deployed: true })),
    markers: [{ round: 2, n: 1, after: win ? mine : opp, units: [] }],
    vpLog: win
      ? [{ round: 2, side: mine, vp: 1, en: 'Enemy supply destroyed' }, { round: 2, side: mine, vp: 3, en: 'Marker' }]
      : [{ round: 1, side: opp, vp: 1, en: 'Enemy supply destroyed' }, { round: 2, side: opp, vp: 2, en: 'Marker' }],
    vp: win ? { [mine]: 4, [opp]: 0 } as Record<'A' | 'B', number> : ({ [mine]: 0, [opp]: 3 } as Record<'A' | 'B', number>),
    winner: win ? mine : opp,
    rounds: 3,
    finished: true,
  }
  return { trace: t, mine }
}

const games = [game(1, 'A', true), game(2, 'B', true), game(3, 'A', true), game(4, 'B', false)]

describe('로스터 대결 분석', () => {
  it('진영을 바꾼 판도 내 쪽 기준으로 승패와 승점 차를 센다', () => {
    const s = summarize(games)
    expect([s.wins, s.losses, s.draws]).toEqual([3, 1, 0])
    expect(s.margin).toBeCloseTo((4 + 4 + 4 - 3) / 4)
    expect(s.winRate).toBe(0.75)
  })
  it('승률 구간은 0~1 안에서 점추정을 감싼다', () => {
    const [lo, hi] = wilson(3, 4)
    expect(lo).toBeLessThan(0.75)
    expect(hi).toBeGreaterThan(0.75)
    expect(wilson(0, 0)).toEqual([0, 1])
  })
  it('승점을 킬과 임무로 나눈다', () => {
    expect(vpSources(games[0].trace, 'A')).toEqual({ kill: 1, mission: 3 })
  })
  it('전개 라운드와 전멸 라운드', () => {
    expect(deployRounds(games[3].trace).get('B-Scout')).toBe(3)
    expect(wipeRounds(games[0].trace).get('B-Bug')).toBe(2)
  })
  it('리포트: 이긴 판의 열쇠, 일찍 낸 전개, 노린 적을 적는다', () => {
    const md = matchupReport(games, { mineName: '내 것', oppName: '상대' })
    expect(md).toContain('3승 1패 0무')
    expect(md).toContain('이긴 판의 열쇠는 **Tank**')
    expect(md).toMatch(/Scout: 이긴 판에서 평균 1\.0라운드, 진 판에서 3\.0라운드에 전개 → 일찍/)
    expect(md).toMatch(/\| Bug \| 100% \| - \| 3 \/ 0 \|/)
    expect(md).toContain('2라운드**부터')
  })
})
