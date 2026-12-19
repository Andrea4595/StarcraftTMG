/**
 * 전투 계산기의 확률 계산. 기본 규칙서 8.7.4(원거리 공격 처리) 순서를 그대로 따라, 굴림 결과의 분포를
 * 정확히 계산한다(시뮬레이션이 아니다).
 *
 * 1. 명중 굴림: 공격 주사위를 굴려 명중 수치 이상이면 방어 주사위가 된다. 정밀(X)은 실패한 주사위 X개를 명중으로 옮긴다
 * 2. 상성 처리: 상성 결과 + 치명타(X) − 경감(X)만큼 방어 주사위를 방어 굴림 없이 피해 주사위로 옮긴다
 * 3. 방어 굴림: 남은 방어 주사위 중 방어 실패가 피해 주사위가 된다. 강인함(X)은 실패 X개를 성공으로 바꾼다
 * 4. 회피 굴림: 회피 굴림을 할 수 있으면 피해 주사위를 굴려 성공한 만큼 버린다
 * 5. 피해 및 사상자: 피해 주사위 × 피해 + 피해 마커 − 최종 피해 감소를 모형 체력 순서대로 배분한다
 *    (보호막은 첫 번째 모형의 체력에 더한다, 11장 보호막 가동). 보이는 모형 수·점사(X)가 처치 상한이다
 */

/** 굴림 난이도 수치는 2+ 미만이나 6+ 초과가 될 수 없다 (11장 수정치, 3.6 자연 1/6) */
export function clampTarget(n: number): number {
  return Math.min(6, Math.max(2, n))
}

/** 'N+' 형식의 특성치를 숫자로. 수치가 없으면('-' 등) null */
export function parseTarget(s: string): number | null {
  const m = /^(\d)\+$/.exec(s.trim())
  return m ? Number(m[1]) : null
}

/** 난이도 target+를 주사위 하나가 넘길 확률 */
function successChance(target: number): number {
  return (7 - clampTarget(target)) / 6
}

const binomCache = new Map<string, number[]>()
/** 이항분포 B(n, p)의 확률 질량 함수 (0..n) */
function binomial(n: number, p: number): number[] {
  const key = `${n}:${p}`
  const cached = binomCache.get(key)
  if (cached) return cached
  const out = new Array<number>(n + 1).fill(0)
  if (p <= 0) out[0] = 1
  else if (p >= 1) out[n] = 1
  else {
    // 점화식으로 C(n,k) p^k q^(n-k)를 차례로 구한다 (큰 n에서도 안정적)
    const q = 1 - p
    out[0] = q ** n
    for (let k = 1; k <= n; k++) out[k] = (out[k - 1] * (n - k + 1) * p) / (k * q)
  }
  if (binomCache.size > 2000) binomCache.clear()
  binomCache.set(key, out)
  return out
}

function convolve(a: number[], b: number[]): number[] {
  const out = new Array<number>(a.length + b.length - 1).fill(0)
  for (let i = 0; i < a.length; i++) {
    if (a[i] === 0) continue
    for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j]
  }
  return out
}

/** 상성 결과의 분포. none이면 상성 없음(결과 0) */
export type SurgeRoll =
  | { kind: 'none' }
  /** D(faces) + plus. 예: D3+1 → faces 3, plus 1 */
  | { kind: 'die'; faces: number; plus: number }
  /** 굴리지 않는 고정 결과. 예: 폭발 템플릿의 상성 결과 = 덮인 모형 수 (8.7.6) */
  | { kind: 'fixed'; value: number }

function surgeDistribution(s: SurgeRoll): number[] {
  if (s.kind === 'none') return [1]
  if (s.kind === 'fixed') {
    const out = new Array<number>(Math.max(0, s.value) + 1).fill(0)
    out[Math.max(0, s.value)] = 1
    return out
  }
  const out = new Array<number>(s.faces + s.plus + 1).fill(0)
  for (let f = 1; f <= s.faces; f++) out[f + s.plus] += 1 / s.faces
  return out
}

export interface AttackInput {
  /** 명중 난이도가 다른 주사위 묶음 (장거리 사격 구간 모형은 명중 −1이라 따로 굴린다) */
  hitGroups: { dice: number; target: number }[]
  precision: number
  surge: SurgeRoll
  crit: number
  dodge: number
  /** 방어 난이도. null이면 방어 굴림 없이 모두 실패 */
  armourTarget: number | null
  tough: number
  /** 회피 난이도. null이면 회피 굴림을 하지 않는다 */
  evadeTarget: number | null
  damage: number
  reduce: number
  /** 최종 피해 감소가 최소 1까지만 줄일 수 있으면 true (예: 다엘라암) */
  reduceMin1: boolean
  hp: number
  /** 첫 번째 모형에 더하는 보호막 수치 (보호막 가동 상태일 때만) */
  shield: number
  /** 보이는(제거할 수 있는) 모형 수 */
  models: number
  /** 공격 전에 이미 놓여 있던 피해 마커 */
  marker: number
  /** 점사(X). 0이면 없음 */
  concentrated: number
}

export interface AttackResult {
  /** kills[k] = k기 처치 확률 */
  kills: number[]
  expectedKills: number
  /** 이번 공격으로 들어간 평균 피해 (감소 적용 후, 피해 마커 제외) */
  expectedDamage: number
  expectedMarkerAfter: number
  stages: {
    attack: number
    hits: number
    afterPrecision: number
    moved: number
    armourFailed: number
    damageDice: number
    afterEvade: number
  }
}

/** 최종 피해 total을 모형에 배분했을 때 처치 수와 남는 피해 마커 */
function allocate(total: number, inp: AttackInput): { kills: number; marker: number } {
  const cap = inp.concentrated > 0 ? Math.min(inp.models, inp.concentrated) : inp.models
  let left = total
  let kills = 0
  while (kills < cap) {
    const need = inp.hp + (kills === 0 ? inp.shield : 0)
    if (need <= 0 || left < need) break
    left -= need
    kills++
  }
  // 보이는 모형이 모두 파괴됐거나 점사 상한에 닿으면 남은 피해는 버린다
  const discard = kills >= inp.models || (inp.concentrated > 0 && kills >= cap)
  return { kills, marker: discard ? 0 : left }
}

export function computeAttack(inp: AttackInput): AttackResult {
  // 1. 명중 굴림
  let hitDist: number[] = [1]
  let total = 0
  for (const g of inp.hitGroups) {
    if (g.dice <= 0) continue
    hitDist = convolve(hitDist, binomial(g.dice, successChance(g.target)))
    total += g.dice
  }
  const stages = { attack: total, hits: 0, afterPrecision: 0, moved: 0, armourFailed: 0, damageDice: 0, afterEvade: 0 }
  const precDist = new Array<number>(total + 1).fill(0)
  hitDist.forEach((p, h) => {
    stages.hits += p * h
    const h2 = h + Math.min(inp.precision, total - h)
    precDist[h2] += p
    stages.afterPrecision += p * h2
  })

  // 2·3. 상성·치명타로 옮기기, 방어 굴림
  const surge = surgeDistribution(inp.surge)
  const armourFail = inp.armourTarget === null ? 1 : 1 - successChance(inp.armourTarget)
  const dmgDice = new Array<number>(total + 1).fill(0)
  precDist.forEach((ph, h) => {
    if (ph === 0) return
    surge.forEach((ps, s) => {
      if (ps === 0) return
      const w = ph * ps
      const moved = Math.min(h, Math.max(0, s + inp.crit - inp.dodge))
      stages.moved += w * moved
      const rest = h - moved
      binomial(rest, armourFail).forEach((pf, f) => {
        if (pf === 0) return
        const failed = Math.max(0, f - inp.tough)
        stages.armourFailed += w * pf * failed
        dmgDice[moved + failed] += w * pf
      })
    })
  })
  dmgDice.forEach((p, d) => {
    stages.damageDice += p * d
  })

  // 4. 회피 굴림
  let finalDice = dmgDice
  if (inp.evadeTarget !== null) {
    const evadeFail = 1 - successChance(inp.evadeTarget)
    finalDice = new Array<number>(total + 1).fill(0)
    dmgDice.forEach((p, d) => {
      if (p === 0) return
      binomial(d, evadeFail).forEach((pe, e) => {
        finalDice[e] += p * pe
      })
    })
  }

  // 5. 피해 및 사상자
  const kills = new Array<number>(inp.models + 1).fill(0)
  let expectedDamage = 0
  let expectedMarkerAfter = 0
  finalDice.forEach((p, d) => {
    if (p === 0) return
    stages.afterEvade += p * d
    const raw = d * inp.damage
    // 최종 피해 감소는 이미 있던 피해 마커까지 합친 최종 피해에 적용한다 (FAQ abilities-10)
    let total = raw + inp.marker
    if (raw > 0 && inp.reduce > 0) total = Math.max(inp.reduceMin1 ? Math.min(1, raw) + inp.marker : 0, total - inp.reduce)
    const dealt = Math.max(0, total - inp.marker)
    expectedDamage += p * dealt
    // 피해를 받지 않았으면 피해 마커도 그대로다
    const result = raw > 0 ? allocate(total, inp) : { kills: 0, marker: inp.marker }
    kills[result.kills] += p
    expectedMarkerAfter += p * result.marker
  })
  const expectedKills = kills.reduce((s, p, k) => s + p * k, 0)
  return { kills, expectedKills, expectedDamage, expectedMarkerAfter, stages }
}
