/**
 * 승점 획득 (기본 규칙서 8.9.2). 승점은 임무 카드의 득점 조건대로만 얻는다.
 * 마커만 쓰는 임무는 자동으로 계산하고, 특수 행동·구역이 필요한 임무는 '직접 입력'으로 남긴다.
 * 색상 (9.2): 마커 1·3 적색, 2·4 청색, 5 중립. 시뮬레이터에서는 A = 청색, B = 적색으로 둔다.
 */
import { destroyedSupply, other } from './game'
import type { Game, Side } from './types'
import { MISSION_AUTO, missionScore } from './missions'

export type PlayerColor = 'red' | 'blue'
export const colorOf = (side: Side): PlayerColor => (side === 'A' ? 'blue' : 'red')
export const markerColor = (n: number): PlayerColor | 'neutral' => (n === 1 || n === 3 ? 'red' : n === 2 || n === 4 ? 'blue' : 'neutral')

export interface ScoreLine {
  side: Side
  /** kill: 파괴한 적 인구수, marker: 임무 마커 점수 */
  kind: 'kill' | 'marker'
  ko: string
  en: string
  vp: number
}

export interface RoundScore {
  lines: ScoreLine[]
  total: Record<Side, number>
  /** 이 임무의 마커 점수를 자동으로 계산하지 못하면 true (직접 입력) */
  manual: boolean
}

const AUTO = new Set(['frontlines', 'hold-position', 'gather-resources', 'media-blitz'])

export function roundScore(game: Game): RoundScore {
  const lines: ScoreLine[] = []
  const round = game.round
  const id = game.config.mission.id ?? ''
  for (const side of ['A', 'B'] as Side[]) {
    const ds = destroyedSupply(game, side)
    const sum = ds.reduce((s, x) => s + x.from - x.to, 0)
    lines.push({ side, kind: 'kill', ko: `파괴한 적 인구수 ${sum}`, en: `Enemy supply destroyed: ${sum}`, vp: sum })

    const held = game.config.markers.filter((m) => game.markerControl[m.n] === side).map((m) => m.n)
    const kind = (n: number) => {
      const c = markerColor(n)
      return c === 'neutral' ? 'neutral' : c === colorOf(side) ? 'own' : 'opp'
    }
    const label = (n: number) => {
      const k = kind(n)
      return { ko: `마커 ${n}(${k === 'neutral' ? '중립' : k === 'own' ? '자기 색' : '상대 색'})`, en: `Marker ${n} (${k === 'neutral' ? 'neutral' : k === 'own' ? 'own colour' : 'opponent colour'})` }
    }
    const add = (n: number, vp: number, ko = '', en = '') => {
      const l = label(n)
      lines.push({ side, kind: 'marker', ko: `${l.ko}${ko}`, en: `${l.en}${en}`, vp })
    }
    // 임무 카드별 규칙 (보급품 투하, 분할 정복, 유물 사냥, 하늘에서 내리는 불, 자원 채취)
    const ms = missionScore(game, side)
    if (ms) {
      for (const l of ms) lines.push({ side, kind: 'marker', ko: l.ko, en: l.en, vp: l.vp })
      continue
    }
    if (!AUTO.has(id)) continue
    if (id === 'media-blitz') {
      if (round === 2 || round === 3) for (const n of held) add(n, { own: 1, opp: 2, neutral: 3 }[kind(n)])
      else if (round >= 4) for (const n of held) add(n, { own: 0, opp: 1, neutral: 2 }[kind(n)])
      else if (held.length) lines.push({ side, kind: 'marker', ko: '마커 점수는 2라운드 종료부터', en: 'Marker points from the end of round 2', vp: 0 })
      continue
    }
    if (round < 2) {
      if (held.length) lines.push({ side, kind: 'marker', ko: `마커 ${held.join(', ')} 점령 중 · 마커 점수는 2라운드부터`, en: `Holding ${held.join(', ')} · marker points from round 2`, vp: 0 })
      continue
    }
    for (const n of held) {
      if (id === 'frontlines') {
        const taken = game.lastControl?.some((c) => c.n === n && c.before === other(side) && c.after === side)
        add(n, taken ? 3 : 1, taken ? ' · 이번 라운드에 빼앗음 +2' : '', taken ? ' · taken this round +2' : '')
      } else if (id === 'hold-position') add(n, kind(n) === 'opp' ? 2 : 1)
      else if (id === 'gather-resources') add(n, kind(n) === 'opp' ? 2 : 0)
    }
  }
  const total = { A: 0, B: 0 }
  for (const l of lines) total[l.side] += l.vp
  return { lines, total, manual: !AUTO.has(id) && !MISSION_AUTO.has(id) }
}
