/**
 * 후보 행동 특징 (작은 학습 시험, 2026-12-28): 지금 AI가 낸 후보(한 수 앞 보기가 견주는 묶음)마다 유닛 이름 없이
 * 행동 종류·손 가중치·자리의 위험·마커 거리·대상의 가치 같은 숫자로 적는다. 새 유닛에도 그대로 통한다.
 * 학습한 가중치(pickWeights.ts)로 후보 점수를 매겨 고른다 (aiParams 'pick'). 같은 판단 안의 후보끼리만 견주므로
 * 판단마다 같은 값(라운드·승점 등)은 넣지 않는다 (조건부 로짓: 모든 후보에 같으면 고르는 데 영향이 없다).
 */
import { damageValue, exposure, expectedDamage, priorityOf, type AiOption } from './ai'
import { chargeOdds, maxRange } from './attack'
import { CONTROL_RANGE, weaponsFor } from './game'
import { alive } from './geometry'
import { roleOf } from './roles'
import type { Game, Model, Side, Unit } from './types'
import { markerLive } from './missions'

export const PICK_FEATURES = [
  'kDeploy',
  'kMove',
  'kHold',
  'kShoot',
  'kCharge',
  'kMelee',
  'kAbility',
  'kMission',
  'wRatio', // 가중치 / 가장 큰 가중치
  'wLog', // ln(가중치 비율)
  'wTop', // 가중치 1위
  'combo', // 콤보 이득
  'moveAssault', // 공세 단계 질주 (이동·전개)
  'holdAssault',
  'hpFrac', // 이 유닛 남은 체력 비율
  'ptsShare', // 이 유닛 가치 / 우리 전장 가치
  'hero',
  'support',
  'tank',
  'skirmisher',
  'artillery',
  'expAfter', // 행동 뒤 자리의 노출 (0~1, 6에서 자름)
  'expDelta', // 노출 변화
  'mkAfter', // 가장 가까운 마커까지 (12″ = 1)
  'mkDelta', // 마커 거리 변화
  'onMkAfter', // 행동 뒤 마커 점령 거리 안
  'inRangeAfter', // 행동 뒤 사거리 안 적 유닛 수 (/3)
  'tgtValue', // 기대 피해 가치 (사격·근접) 또는 돌격 성공 확률 × 대상 가치
  'tgtPriority', // 대상 우선순위 / 적 최고 우선순위
  'tgtFresh', // 대상이 이번 단계에 아직 활성화 안 함
  'tgtHurt', // 대상이 다침
  'chargeP', // 돌격 성공 확률
] as const

const sideValue = (g: Game, side: Side) => g.units.filter((u) => u.side === side && u.onField && alive(u)).reduce((n, u) => n + priorityOf(u), 0)

function nearestMarker(g: Game, models: Model[]): number {
  const live = g.config.markers.filter((m) => markerLive(g, m.n))
  const mks = live.length ? live : g.config.markers
  let d = Infinity
  for (const mk of mks) for (const m of models) d = Math.min(d, Math.hypot(m.x - mk.x, m.y - mk.y))
  return d
}

function inRangeCount(g: Game, u: Unit, models: Model[]): number {
  const ws = weaponsFor(u, 'Assault').filter((w) => w.stat.rng !== 'E')
  if (!ws.length) return 0
  const r = Math.max(...ws.map(maxRange))
  return g.units.filter((e) => e.side !== u.side && e.onField && alive(e) && e.models.some((n) => models.some((m) => Math.hypot(m.x - n.x, m.y - n.y) <= r + 1))).length
}

/** 후보마다 특징 (opts 순서대로) */
export function pickFeatures(g: Game, side: Side, opts: AiOption[]): number[][] {
  const wMax = Math.max(1e-9, ...opts.map((o) => o.weight))
  const own = Math.max(1, sideValue(g, side))
  const foes = g.units.filter((e) => e.side !== side && e.onField && alive(e))
  const topPri = Math.max(1, ...foes.map(priorityOf))
  const nowCache = new Map<string, { exp: number; mk: number }>()
  return opts.map((o, k) => {
    const f = new Array<number>(PICK_FEATURES.length).fill(0)
    const p = o.plan
    const kinds = ['deploy', 'move', 'hold', 'shoot', 'charge', 'melee', 'ability', 'mission']
    const ki = kinds.indexOf(p.kind)
    if (ki >= 0) f[ki] = 1
    const ratio = o.weight / wMax
    f[8] = ratio
    f[9] = Math.log(Math.max(1e-3, ratio))
    f[10] = opts.every((x, j) => j === k || x.weight <= o.weight) ? 1 : 0
    f[11] = o.combo ?? 0
    const assault = g.phase === 'assault' ? 1 : 0
    f[12] = (p.kind === 'move' || p.kind === 'deploy') && assault ? 1 : 0
    f[13] = p.kind === 'hold' && assault ? 1 : 0
    const uid = p.kind === 'ability' ? p.option.unit : p.kind === 'pass' ? '' : p.unit
    const u = g.units.find((x) => x.uid === uid)
    if (!u) return f
    const hpAll = Math.max(1, u.card.stat.hp * Math.max(1, u.models.length))
    f[14] = Math.max(0, hpAll - u.damage) / hpAll
    f[15] = u.onField ? priorityOf(u) / own : 0
    f[16] = u.card.type === 'Hero' ? 1 : 0
    const role = roleOf(u.card).role
    f[17] = role === 'support' ? 1 : 0
    f[18] = role === 'tank' ? 1 : 0
    f[19] = role === 'skirmisher' ? 1 : 0
    f[20] = role === 'artillery' ? 1 : 0
    const after = p.kind === 'move' || p.kind === 'deploy' ? p.models : u.onField ? u.models : null
    if (after?.length) {
      let now = nowCache.get(u.uid)
      if (!now) nowCache.set(u.uid, (now = u.onField ? { exp: Math.min(6, exposure(g, u, u.models)), mk: Math.min(12, nearestMarker(g, u.models)) } : { exp: 0, mk: 12 }))
      const exp = Math.min(6, exposure(g, u, after))
      const mk = Math.min(12, nearestMarker(g, after))
      f[21] = exp / 6
      f[22] = (exp - now.exp) / 6
      f[23] = mk / 12
      f[24] = (mk - now.mk) / 12
      f[25] = mk <= CONTROL_RANGE ? 1 : 0
      f[26] = inRangeCount(g, u, after) / 3
    }
    if (p.kind === 'shoot' || p.kind === 'melee' || p.kind === 'charge') {
      const t = g.units.find((x) => x.uid === p.target)
      if (t) {
        f[28] = priorityOf(t) / topPri
        f[29] = t.activated ? 0 : 1
        f[30] = t.damage > 0 ? 1 : 0
        if (p.kind === 'charge') {
          const cp = chargeOdds(g, u, t).p
          f[31] = cp
          f[27] = cp * Math.min(3, priorityOf(t) / Math.max(1, priorityOf(u)))
        } else f[27] = damageValue(t, expectedDamage(g, u, t, p.weapon, p.kind === 'shoot' ? 'ranged' : 'melee', p.kind === 'melee' ? p.models?.length : undefined))
      }
    }
    return f
  })
}

/** 학습한 가중치로 본 후보 점수 */
export function pickScore(f: number[], w: readonly number[]): number {
  let s = 0
  for (let i = 0; i < f.length; i++) s += f[i] * (w[i] ?? 0)
  return s
}
