/**
 * 공격 굴림이 아닌 피해·치유를 누가 했는지 남긴다 (폭풍, 전이, 명중 X, 능력·반응 효과).
 * 엔진 함수는 지금 효과를 낸 유닛을 withDamageSource로 감싸고, applyDirectDamage·heal이 여기에 알린다.
 * 자동 대전 지표(기여도)가 듣는다. 듣는 쪽이 없으면 아무것도 하지 않는다.
 */
export interface DamageEvent {
  kind: 'damage' | 'heal'
  /** 효과를 낸 유닛 uid (모르면 null) */
  source: string | null
  target: string
  /** 피해량 또는 치유한 체력 */
  amount: number
  /** 없앤 모형 수 (피해만) */
  removed: number
  /** 대상의 인구수 변화 (피해만, 파괴한 인구수 승점용) */
  supplyBefore?: number
  supplyAfter?: number
}

let sources: (string | null)[] = []
let listener: ((e: DamageEvent) => void) | null = null

/** 듣는 쪽을 바꾼다. 이전 것을 돌려준다 */
export function setDamageListener(fn: ((e: DamageEvent) => void) | null): ((e: DamageEvent) => void) | null {
  const prev = listener
  listener = fn
  return prev
}

/** fn 안에서 생긴 공격 아닌 피해·치유를 uid가 한 것으로 */
export function withDamageSource<T>(uid: string | null | undefined, fn: () => T): T {
  sources.push(uid ?? null)
  try {
    return fn()
  } finally {
    sources = sources.slice(0, -1)
  }
}

/** 지금 효과를 낸 유닛 uid (모르면 null) */
export const currentDamageSource = (): string | null => (sources.length ? sources[sources.length - 1] : null)

export function reportDamage(e: Omit<DamageEvent, 'source'>): void {
  if (!listener) return
  listener({ ...e, source: sources.length ? sources[sources.length - 1] : null })
}
