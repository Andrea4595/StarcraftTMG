/**
 * 판세 특징 (한 수 앞 보기의 판세 점수용). 모두 'side 쪽 − 상대 쪽' 차이라 두 쪽에서 본 값이 부호만 다르다.
 * 자동 대전 장면과 그 판의 최종 승점 차로 가중치를 배운다 (scripts/ai-value.ts → evalWeights.json).
 */
import { exposure, firepower } from './ai'
import { currentSupply, resolveMarkers } from './game'
import { alive } from './geometry'
import type { Game, Side, Unit } from './types'

export const EVAL_FEATURES = [
  'field', // 전장 유닛 가치 (남은 모형 − 피해 비율 + 인구수 + 2)
  'reserve', // 예비 병력 유닛 가치
  'supply', // 전장 인구수
  'hp', // 전장 남은 체력 합
  'ranged', // 전장 원거리 화력
  'melee', // 전장 근접 화력
  'markNow', // 지금 점령할 마커 수
  'markHeld', // 지금 가진 마커 수
  'vp', // 승점
  'fieldLeft', // 전장 유닛 가치 × 남은 라운드 비율
  'markLeft', // 지금 점령할 마커 × 남은 라운드 비율
  'fresh', // 이번 단계에 아직 활성화하지 않은 전장 유닛 수
  'threat', // 위협: 적이 이 자리에서 받을 기대 손실 합 − 우리가 받을 기대 손실 합 (exposure, 자리의 좋고 나쁨)
  'markDist', // 마커마다 (적의 가장 가까운 유닛 거리 − 우리 쪽 거리), 12″에서 자름
] as const

const unitValue = (u: Unit) => u.models.length - u.damage / Math.max(1, u.card.stat.hp) + currentSupply(u) + 2

export function evalFeatures(g: Game, side: Side): number[] {
  const f = new Array<number>(EVAL_FEATURES.length).fill(0)
  const total = Math.max(1, g.config.mission.side.length)
  const left = Math.max(0, total - g.round + 1) / total
  for (const u of g.units) {
    if (!alive(u)) continue
    const s = u.side === side ? 1 : -1
    const v = unitValue(u)
    if (!u.onField) {
      f[1] += s * v
      continue
    }
    f[0] += s * v
    f[2] += s * currentSupply(u)
    f[3] += s * (u.models.length * u.card.stat.hp - u.damage)
    f[4] += s * firepower(u, 'Assault')
    f[5] += s * firepower(u, 'Combat')
    f[9] += s * v * left
    if (!u.activated) f[11] += s
  }
  for (const r of resolveMarkers(g)) if (r.after) f[6] += r.after === side ? 1 : -1
  for (const c of Object.values(g.markerControl)) if (c) f[7] += c === side ? 1 : -1
  const other: Side = side === 'A' ? 'B' : 'A'
  f[8] = g.vp[side] - g.vp[other]
  f[10] = f[6] * left
  for (const u of g.units) if (u.onField && alive(u)) f[12] += (u.side === side ? -1 : 1) * Math.min(6, exposure(g, u, u.models))
  for (const mk of g.config.markers) {
    const near = (s: Side) => Math.min(12, ...g.units.filter((u) => u.side === s && u.onField && alive(u)).flatMap((u) => u.models.map((m) => Math.hypot(m.x - mk.x, m.y - mk.y))))
    f[13] += near(other) - near(side)
  }
  return f
}

/** 배운 가중치로 본 판세 (최종 승점 차 예측) */
export function learnedEval(g: Game, side: Side, w: readonly number[]): number {
  const f = evalFeatures(g, side)
  let s = 0
  for (let i = 0; i < f.length; i++) s += f[i] * (w[i] ?? 0)
  return s
}
