/** 업그레이드 인덱스 → 모형 수에서 1보다 큰 정수만 남긴다. 남는 게 없으면 undefined */
export function parseUpgradeCounts(v: unknown): Record<string, number> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
  const out: Record<string, number> = {}
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    if (/^\d+$/.test(k) && typeof n === 'number' && Number.isInteger(n) && n > 1) out[k] = n
  }
  return Object.keys(out).length > 0 ? out : undefined
}
