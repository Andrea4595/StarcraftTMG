/**
 * 이동하기 전에 미리 보여 줄 위험 범위 (사용자 2026-12-19): 들어가면 피해를 받거나 적이 바로 쏘는 곳.
 * - 화염 벽: 지나가거나 토큰 1″ 안에 멈추면 명중 5(1) (triggerTokens)
 * - 경계 사격류 반응: 적이 그 범위 안에서 활성화를 끝내면 바로 공격 (자동 포탑 8″, 감염된 미사일 포탑 14″ 공중만, 스캐럽 2″ 지상만)
 * - 파괴 드론(좋은 하루 되세요): 공세 단계 끝에 3″ 안이면 명중 5(1)
 * 판에 그리는 범위와, 옮길 자리(고스트)가 그 범위에 걸리는지를 엔진 규칙과 같은 식으로 잰다.
 */
import { abilitiesOff, fireWallTouched, hasAbility } from './abilities'
import { rangedTargetProblem } from './attack'
import { alive, hasTag, unitDist } from './geometry'
import { reactionSpent } from './reactions'
import type { WeaponProfile } from '../types'
import type { Game, Model, Token, Unit } from './types'

type Text = { ko: string; en: string }

export interface Hazard {
  key: string
  kind: 'fireWall' | 'reaction' | 'drone'
  /** 화염 벽: 이 토큰에서 range″ */
  token?: Token
  /** 반응·드론: 이 유닛 베이스 가장자리에서 range″ */
  source?: Unit
  range: number
  /** 짧은 이름 (판 위 글자) */
  name: Text
  /** 걸리면 일어나는 일 */
  effect: Text
}

/** 활성화를 끝낼 때 범위 안의 적을 치는 반응: 능력 id → 범위, 대상 조건 */
const END_REACTIONS: Record<string, { range: number; only?: 'Flying' | 'Ground'; melee?: boolean }> = {
  Overwatch: { range: 8 },
  'Ocular Overwatch': { range: 14, only: 'Flying' },
  'Proximity Detonation': { range: 2, only: 'Ground', melee: true },
}

const repeatable = (rule: string) => /REPEATABLE/.test(rule)

/** 이 유닛이 지금 움직일 때 조심할 위험 범위 */
export function hazardsFor(game: Game, unit: Unit): Hazard[] {
  const out: Hazard[] = []
  const flying = hasTag(unit, 'Flying')
  // 화염 벽: 누가 놓았든 걸린다. 공중 유닛도 (triggerTokens가 가리지 않는다)
  ;(game.tokens ?? []).forEach((t, i) => {
    if (t.kind !== 'fireWall') return
    out.push({ key: `fw${i}`, kind: 'fireWall', token: t, range: 1, name: { ko: '화염 벽', en: 'Fire Wall' }, effect: { ko: '명중 5(1)', en: 'HITS 5 (1)' } })
  })
  const phaseOk = game.phase === 'assault'
  for (const s of game.units) {
    if (s.uid === unit.uid || !s.onField || !alive(s)) continue
    // 파괴 드론: 이동·공세 단계에만 (공세 단계 끝에 터진다)
    if ((game.phase === 'movement' || game.phase === 'assault') && hasAbility(s, 'Have a Nice Day'))
      out.push({ key: `dr${s.uid}`, kind: 'drone', source: s, range: 3, name: { ko: '파괴 드론', en: 'Destruction Drone' }, effect: { ko: '공세 단계 끝에 명중 5(1)', en: 'HITS 5 (1) at end of Assault' } })
    if (s.side === unit.side || !phaseOk || abilitiesOff(s)) continue
    for (const a of s.card.abilities) {
      if (a.kind !== 'rule') continue
      const r = END_REACTIONS[a.id]
      if (!r || (r.only === 'Flying' && !flying) || (r.only === 'Ground' && flying)) continue
      if (!repeatable(a.rule.en) && s.reactionsUsed?.includes(a.id)) continue
      // 반응형은 활성화당 한 번 (10.4): 이번 활성화에 상대가 이미 반응했으면 못 쏜다
      if (a.type === 'Reaction' && reactionSpent(game, s.side)) continue
      out.push({
        key: `re${s.uid}:${a.id}`,
        kind: 'reaction',
        source: s,
        range: r.range,
        name: { ko: `${s.card.name.ko} ${a.name.ko}`, en: `${s.card.name.en} ${a.name.en}` },
        effect: r.melee
          ? { ko: '활성화를 끝내면 근접 공격', en: 'Close Combat Attack when you end the activation' }
          : { ko: '활성화를 끝내면 바로 사격', en: 'shoots when you end the activation' },
      })
    }
  }
  return out
}

/**
 * 유닛을 models 자리로 옮기면 이 위험에 걸리는지. from = 옮기기 전 대표 모형 자리 (화염 벽을 지나가는지 볼 때)
 */
export function hazardHit(game: Game, unit: Unit, h: Hazard, models: Model[], from?: { x: number; y: number }): boolean {
  if (!models.length) return false
  const moved: Unit = { ...unit, onField: true, models }
  const g2: Game = { ...game, units: game.units.map((u) => (u.uid === unit.uid ? moved : u)) }
  if (h.kind === 'fireWall') return !!h.token && fireWallTouched(g2, moved, h.token, from ? [from] : [])
  const s = h.source
  if (!s || unitDist(moved, s) > h.range + 1e-6) return false
  if (h.kind === 'drone') return true
  const r = Object.entries(END_REACTIONS).find(([id]) => h.key.endsWith(`:${id}`))?.[1]
  if (r?.melee) return true
  // 사격 반응: 그 자리를 쏠 수 있는 무기가 있어야 한다 (시야·은신)
  return s.card.abilities.some((a): a is WeaponProfile => a.kind === 'weapon' && a.stat.rng !== 'E' && !rangedTargetProblem(g2, s, moved, a))
}

/**
 * 놓기 전에 보여 줄 범위 (사용자 2026-12-20): 사보타주 드론의 폭발 범위(3″)와 화염 벽의 1″.
 * ghost = 놓일 것 (드론: 그 카드·베이스의 유닛, models 없음), p = 놓일 자리.
 * caught = 지금 자리 그대로면 폭발에 걸리는 유닛 (드론만: 화염 벽은 지나가거나 그 안에 멈출 때 걸린다)
 */
export function pickBlast(game: Game, ghost: Unit, p: { x: number; y: number; rot?: number }, fireWall: boolean): { h: Hazard; caught: Unit[] } | null {
  if (fireWall) {
    const token: Token = { kind: 'fireWall', side: ghost.side, x: p.x, y: p.y, rot: p.rot ?? 0, owner: ghost.uid }
    return { h: { key: 'blast', kind: 'fireWall', token, range: 1, name: { ko: '화염 벽', en: 'Fire Wall' }, effect: { ko: '지나가거나 1″ 안에 멈추면 명중 5(1)', en: 'HITS 5 (1) passing or ending within 1″' } }, caught: [] }
  }
  if (!hasAbility(ghost, 'Have a Nice Day')) return null
  const d: Unit = { ...ghost, uid: '__blast', onField: true, models: [{ id: 0, x: p.x, y: p.y, rot: 0 }] }
  // 엔진 규칙(haveANiceDay)과 같은 식: 드론 베이스에서 3″ 안의 모든 유닛 (아군 포함)
  const caught = game.units.filter((x) => x.onField && alive(x) && unitDist(d, x) <= 3 + 1e-6)
  return { h: { key: 'blast', kind: 'drone', source: d, range: 3, name: { ko: '폭발 범위', en: 'Blast' }, effect: { ko: '공세 단계 끝에 명중 5(1)', en: 'HITS 5 (1) at end of Assault' } }, caught }
}
