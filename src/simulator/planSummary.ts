import type { AiPlan } from '../engine'

/** 무기·능력 객체는 길어서 이름만 남긴다 */
export function planSummary(plan: AiPlan): unknown {
  const p = plan as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(p)) {
    if (k === 'weapon' && v && typeof v === 'object') out.weapon = (v as { id: string }).id
    else if (k === 'option' && v && typeof v === 'object') {
      const o = v as { id?: string; uid?: string; card?: string; weight?: number }
      out.option = { id: o.id, uid: o.uid, card: o.card, weight: o.weight }
    } else if (k === 'models' && Array.isArray(v)) out.models = v.map((m: { x: number; y: number }) => [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10])
    else if (k === 'route' && v && typeof v === 'object') out.route = v
    else out[k] = v
  }
  return out
}
