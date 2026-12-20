/**
 * 견제 계획 (사용자 2026-12-20): 판을 시작하기 전에 두 로스터를 견줘
 * - 상성표: 내 유닛이 한 번 활성화해 적 유닛에 주는 피해(그 적 체력 대비 %)와 거꾸로 받는 피해
 * - 맡을 상대: 적 유닛마다 가장 잘 상대하는 내 유닛 (주는 몫이 크고 받는 몫이 작은)
 * - 함께 붙일 짝: 근접 위협에 약한 사격 유닛 곁에 막이(포탑·역장·화염 벽·탱커), 약화를 거는 유닛 → 그 적을 칠 유닛
 * - 자원 역할: 먹이(흡수용 싼 유닛·소환물), 미끼, 막이
 * 를 정한다. 지금은 글(설명)로 내고, AI 연결은 사용자가 계획을 확인한 뒤에.
 */
import { damageValue, expectedDamage, expectedMeleeIfEngaged, firepower, prefersRanged } from './ai'
import { armedModels } from './attack'
import { hasAbility } from './abilities'
import { currentSupply, weaponsFor } from './game'
import { alive, isFlying } from './geometry'
import type { WeaponProfile } from '../types'
import type { Game, Side, Unit } from './types'
import { seekerHitValue } from './ai'

/** 유닛 광물 값 (모형 수에 맞는 편성 단계, 업그레이드 뺌) */
export function unitPts(u: Unit): number {
  const n = u.models.length
  const tier = u.card.squad?.find((q) => n >= (q.modelMin ?? 1) && n <= (q.modelMax ?? n)) ?? u.card.squad?.[0]
  return tier?.pts ?? 100
}

const totalHp = (u: Unit) => u.models.length * (u.card.stat.hp + (u.card.stat.shld ?? 0))
const isSummonLike = (u: Unit) => !!u.flags?.some((f) => f.startsWith('parent:'))

export interface Hit {
  /** 가장 좋은 무기·능력 */
  how: string
  /** 한 번에 줄 기대 피해 (체력) */
  dmg: number
  /** 대상 전체 체력 대비 */
  share: number
  /** 대상 광물 값 기준 가치 (share × 대상 광물) */
  pts: number
  ranged: boolean
}

/** a가 한 번 활성화해 e에게 줄 수 있는 가장 좋은 공격 (사거리·위치는 무시: 닿는다고 본다) */
export function bestHit(g: Game, a: Unit, e: Unit): Hit | null {
  let best: Hit | null = null
  const consider = (how: string, dmg: number, ranged: boolean) => {
    if (dmg <= 0) return
    const share = Math.min(1, dmg / Math.max(1, totalHp(e)))
    const h = { how, dmg, share, pts: share * unitPts(e), ranged }
    if (!best || h.pts > best.pts) best = h
  }
  // 향상된 방어막(불멸자): 보호막이 있는 동안 무기 피해가 1로 줄어든다
  const barrier = hasAbility(e, 'Improved Barrier')
  const capped = (w: WeaponProfile): WeaponProfile => (barrier && w.stat.dmg > 1 ? { ...w, stat: { ...w.stat, dmg: 1 } } : w)
  for (const w of weaponsFor(a, 'Assault')) {
    if (w.stat.rng === 'E') continue
    if (w.stat.tgt === 'Ground' && isFlying(e)) continue
    if (w.stat.tgt === 'Flying' && !isFlying(e)) continue
    const n = armedModels(a, w, a.models).length
    consider(w.name?.ko ?? w.id, expectedDamage(g, a, e, capped(w), 'ranged', n), true)
  }
  for (const w of weaponsFor(a, 'Combat')) {
    if (isFlying(e)) continue
    consider(w.name?.ko ?? w.id, expectedMeleeIfEngaged(a, e, capped(w), g), false)
  }
  // 무기가 아닌 피해: 추적 미사일 명중 4(2)는 방어막 상한을 받지 않는다
  if (hasAbility(a, 'Seeker Missile')) {
    const v = seekerHitValue(g, e)
    const dmg = (v / Math.max(0.01, damageValue(e, 1))) * 1
    consider('추적 미사일', Math.min(totalHp(e), dmg), true)
  }
  return best
}

export interface Assignment {
  enemy: Unit
  /** 이 적이 우리에게 가장 아프게 할 유닛과 그 몫 */
  threat: { to: Unit; hit: Hit } | null
  /** 맡을 내 유닛 (점수 순) */
  answers: { unit: Unit; give: Hit; take: Hit | null; score: number }[]
}

export interface Pairing {
  kind: 'guard' | 'setup' | 'heal'
  a: Unit
  b: Unit
  against?: Unit
  why: string
}

export interface CounterPlan {
  side: Side
  assignments: Assignment[]
  pairs: Pairing[]
  roles: { unit: Unit; role: '먹이' | '미끼' | '막이'; why: string }[]
}

const KO = (u: Unit) => u.card.name.ko + (u.uid.match(/-(\d+)$/) ? ` ${u.uid.match(/-(\d+)$/)![1]}` : '')

export function counterPlan(g: Game, side: Side): CounterPlan {
  const mine = g.units.filter((u) => u.side === side && alive(u) && !isSummonLike(u))
  const theirs = g.units.filter((u) => u.side !== side && alive(u) && !isSummonLike(u))

  // 맡을 상대: 주는 몫(대상 광물 기준) − 받는 몫(내 광물 기준)의 절반, 내 광물로 나눠 효율
  const assignments: Assignment[] = theirs
    .map((e) => {
      let threat: Assignment['threat'] = null
      for (const a of mine) {
        const h = bestHit(g, e, a)
        if (h && (!threat || h.pts > threat.hit.pts)) threat = { to: a, hit: h }
      }
      const answers = mine
        .map((a) => {
          const give = bestHit(g, a, e)
          const take = bestHit(g, e, a)
          if (!give) return null
          const score = (give.pts - 0.5 * (take?.pts ?? 0)) / Math.max(50, unitPts(a)) * 100
          return { unit: a, give, take, score }
        })
        .filter((x): x is NonNullable<typeof x> => !!x && x.score > 0)
        .sort((x, y) => y.score - x.score)
        .slice(0, 3)
      return { enemy: e, threat, answers }
    })
    .sort((x, y) => (y.threat?.hit.pts ?? 0) - (x.threat?.hit.pts ?? 0))

  const pairs: Pairing[] = []
  // 막이: 근접 적에게 약한 사격 유닛 곁에 막아 줄 유닛 (자동 포탑·역장·화염 벽을 놓는 유닛, 돌격 늦추기, 탱커)
  const blockers = mine.filter((b) => ['Deploy Auto-Turret', 'Force Field', 'Incinerator Gauntlets', 'Concussive Shells'].some((id) => hasAbility(b, id)))
  const meleeFoes = theirs.filter((e) => !prefersRanged(e))
  for (const a of mine.filter((u) => prefersRanged(u)).sort((x, y) => unitPts(y) - unitPts(x))) {
    let worst: { e: Unit; h: Hit } | null = null
    for (const e of meleeFoes) {
      const h = bestHit(g, e, a)
      if (h && !h.ranged && (!worst || h.pts > worst.h.pts)) worst = { e, h }
    }
    if (!worst || worst.h.share < 0.25) continue
    const b = blockers.find((x) => x.uid !== a.uid && !pairs.some((p) => p.kind === 'guard' && p.a.uid === x.uid))
    if (b) pairs.push({ kind: 'guard', a: b, b: a, against: worst.e, why: `${KO(worst.e)} 돌격 한 번에 ${KO(a)} 체력의 ${Math.round(worst.h.share * 100)}%` })
  }
  // 약화를 거는 유닛 → 그 적을 칠 유닛 (대장갑 미사일 → 중장갑 상성 무기)
  for (const s of mine.filter((u) => hasAbility(u, 'Anti-Armour Missile'))) {
    const armoured = theirs.filter((e) => e.card.tags.some((t) => t.name === 'Armoured')).sort((x, y) => unitPts(y) - unitPts(x))
    for (const e of armoured.slice(0, 2)) {
      const payoff = mine
        .filter((p) => p.uid !== s.uid)
        .map((p) => ({ p, h: bestHit(g, p, e) }))
        .filter((x) => x.h && x.h.ranged)
        .sort((x, y) => y.h!.pts - x.h!.pts)[0]
      if (payoff) pairs.push({ kind: 'setup', a: s, b: payoff.p, against: e, why: `대장갑 미사일(방어 −1) 뒤 ${payoff.h!.how}` })
    }
  }
  // 치유·피해 감소: 지원 유닛 → 가장 비싼 생체 아군
  for (const m of mine.filter((u) => hasAbility(u, 'Medpack') || hasAbility(u, 'Life Support'))) {
    const ward = mine.filter((u) => u.uid !== m.uid && u.card.tags.some((t) => t.name === 'Biological')).sort((x, y) => unitPts(y) * (prefersRanged(y) ? 1.2 : 1) - unitPts(x) * (prefersRanged(x) ? 1.2 : 1))[0]
    if (ward) pairs.push({ kind: 'heal', a: m, b: ward, why: '치유·생명 유지 4″ 안' })
  }

  // 자원 역할
  const roles: CounterPlan['roles'] = []
  const consumers = mine.filter((u) => hasAbility(u, 'Consume'))
  if (consumers.length)
    for (const f of mine.filter((u) => !consumers.includes(u) && u.models.length >= 3 && unitPts(u) / u.models.length <= 20).sort((x, y) => unitPts(x) / x.models.length - unitPts(y) / y.models.length))
      roles.push({ unit: f, role: '먹이', why: `모형당 ${Math.round(unitPts(f) / f.models.length)} 광물: 파멸충 흡수용` })
  // 송장바퀴: 감염 애바퀴(게임당 1회 소환)로 부른 애바퀴를 파멸충 먹이로 (사용자 2026-12-20)
  if (consumers.length)
    for (const c of mine.filter((u) => hasAbility(u, 'Roachling Infestation')))
      roles.push({ unit: c, role: '먹이', why: '감염 애바퀴로 부른 애바퀴를 파멸충 흡수용으로 댄다' })
  for (const d of mine.filter((u) => hasAbility(u, 'Holo Decoy'))) roles.push({ unit: d, role: '미끼', why: '홀로 디코이로 돌격·사격 대상을 끈다' })
  const BLOCK_KO: [string, string][] = [['Deploy Auto-Turret', '자동 포탑'], ['Force Field', '역장'], ['Incinerator Gauntlets', '화염 벽'], ['Concussive Shells', '진탕탄']]
  for (const b of blockers) roles.push({ unit: b, role: '막이', why: `${BLOCK_KO.filter(([id]) => hasAbility(b, id)).map(([, ko]) => ko).join('·')}: 돌격을 막거나 늦춘다` })

  return { side, assignments, pairs, roles }
}

const pct = (x: number) => `${Math.round(x * 100)}%`

/** 사람이 읽는 계획 (한국어 마크다운) */
export function counterPlanText(_g: Game, p: CounterPlan, title: string): string {
  const lines: string[] = [`# 견제 계획: ${title}`, '']
  lines.push('## 위협 순서와 맡을 유닛', '', '적 유닛마다: 우리에게 가장 아픈 대상, 그리고 맡기 좋은 내 유닛 (한 번 활성화에 그 적 체력의 몇 %를 깎고, 반격에 몇 %를 잃는지).', '')
  for (const a of p.assignments) {
    const t = a.threat ? ` — ${KO(a.threat.to)}에게 ${a.threat.hit.how} 한 번에 ${pct(a.threat.hit.share)}` : ''
    lines.push(`- **${KO(a.enemy)}** (${unitPts(a.enemy)} 광물)${t}`)
    for (const s of a.answers) lines.push(`  - ${KO(s.unit)}: ${s.give.how} ${pct(s.give.share)} 깎음 / 반격 ${s.take ? `${s.take.how} ${pct(s.take.share)}` : '없음'}`)
    if (!a.answers.length) lines.push('  - 맡을 유닛 없음 (마커·회피로 버틴다)')
  }
  lines.push('', '## 함께 붙일 짝', '')
  for (const x of p.pairs) {
    const tag = x.kind === 'guard' ? '지킴' : x.kind === 'setup' ? '연계' : '치유'
    lines.push(`- [${tag}] ${KO(x.a)} → ${KO(x.b)}${x.against ? ` (vs ${KO(x.against)})` : ''}: ${x.why}`)
  }
  if (!p.pairs.length) lines.push('- 없음')
  lines.push('', '## 자원 역할', '')
  for (const r of p.roles) lines.push(`- ${r.role}: ${KO(r.unit)} — ${r.why}`)
  if (!p.roles.length) lines.push('- 없음')
  void currentSupply
  void firepower
  return lines.join('\n')
}
