import type { Side } from '../engine/types'
import { RACE_THEME_COLORS } from '../roster/raceThemeColor'

/**
 * 진영 카드별 플레이어 색: 스타크래프트 II 협동전 사령관 팀 색을 따른다 (사용자 2026-12-24).
 * 진영마다 대표 사령관을 골라 그 팀 색을, 밝은·어두운 화면 둘 다 보이게 조금 밝혀 쓴다.
 */
export const FACTION_COLORS: Record<string, string> = {
  // 테란
  "Raynor's Raiders": '#4f8dff', // 레이너: 파랑
  'Nova Covert Ops': '#22c3e6', // 노바: 청록
  // 저그
  "Kerrigan's Swarm": '#a855f7', // 케리건: 저그 보라 (사용자 2026-12-24)
  "Zagara's Swarm": '#f97316', // 자가라: 주황 (자가라 외형 색, 제안)
  "Stukov's Forces": '#cfa8fc', // 스투코프: 연분홍
  // 프로토스
  Khalai: '#eadf3a', // 아르타니스: 노랑 (사용자 2026-12-24)
  Nerazim: '#34d399', // 제라툴: 아쿠아마린
  'Templar Caste': '#7dd3fc', // 태사다르: 사이오닉 에너지 하늘색
  "Tal'darim": '#dc2626', // 알라라크: 진한 빨강
}

/** 영웅 없는 기본 진영은 그 종족 대표 영웅 진영과 같은 색 (사용자 2026-12-24) */
export const BASE_FACTION_OF: Record<string, string> = {
  'Terran Armed Forces': "Raynor's Raiders",
  'Zerg Swarm': "Kerrigan's Swarm",
  Daelaam: 'Khalai',
}

/** 두 색이 겹칠 때 쓰는 색: 적색(B)은 빨강, 청색(A)은 파랑 쪽으로 (이름과 색이 맞도록) */
const RED = '#f87171'
const BLUE = '#4f8dff'
/** 그래도 안 되면 적색 쪽이 앞에서부터 고른다 */
const FALLBACKS = ['#e2d43a', '#34d399', '#a855f7', '#f97316', '#7dd3fc']

/** 이보다 가까우면 같은 색으로 본다 (OKLab 거리) */
const MIN_DIST = 0.12
/** 바꿔 쓸 색은 이만큼 떨어진 것만 (빨강 옆에 연빨강 같은 것은 건너뛴다) */
const FALLBACK_DIST = 0.2

function oklab(hex: string): [number, number, number] {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  const [r, g, b] = c
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

export function colorDistance(a: string, b: string): number {
  const [x, y] = [oklab(a), oklab(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

/** 한 쪽 색: 진영 카드 색, 모르면 종족 색 */
export const sideColor = (race: string, faction?: string | null): string => (faction && FACTION_COLORS[BASE_FACTION_OF[faction] ?? faction]) || RACE_THEME_COLORS[race] || '#5b9dff'

/**
 * 양쪽 색. 둘이 비슷하면(같은 진영끼리 등) 적색(B)을 빨강으로 바꾸고,
 * 청색 색이 이미 빨강 계열이면 대신 청색(A)을 파랑으로 바꾼다
 */
export function sideColors(races: Record<Side, string>, factions?: Partial<Record<Side, string | null>>): Record<Side, string> {
  const a = sideColor(races.A, factions?.A)
  const b = sideColor(races.B, factions?.B)
  if (colorDistance(a, b) >= MIN_DIST) return { A: a, B: b }
  if (colorDistance(a, RED) >= FALLBACK_DIST) return { A: a, B: RED }
  if (colorDistance(BLUE, b) >= FALLBACK_DIST) return { A: BLUE, B: b }
  return { A: a, B: FALLBACKS.find((c) => colorDistance(a, c) >= FALLBACK_DIST) ?? RED }
}
