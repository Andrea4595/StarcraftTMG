import type { RaceData } from '../types'
import { raceModelKinds, type ModelKind, type OwnedCounts } from './ownedModels'

/**
 * 보유 모형 목록을 사람이 읽는 텍스트로 (보유 모형 창의 '텍스트로 내려받기').
 * 줄 형식: `해병 (Marine): 12`. 괄호 속 영문 id로 다시 읽을 수 있어 로스터 대결 분석 스크립트(--owned)에도 넘길 수 있다.
 * 보유 수를 하나라도 적은 모형만, 종족별로 적는다. 두 종족이 함께 쓰는 모형은 처음 나온 종족에만 적는다.
 */
export function ownedModelsText(
  races: RaceData[],
  counts: OwnedCounts,
  label: { title: string; race: (race: RaceData) => string; kind: (kind: ModelKind) => string },
): string {
  const lines = [label.title]
  const written = new Set<string>()
  for (const race of races) {
    const kinds = raceModelKinds(race).filter((k) => k.id in counts && !written.has(k.id))
    if (kinds.length === 0) continue
    lines.push('', `[${label.race(race)}]`)
    for (const k of kinds) {
      written.add(k.id)
      const name = label.kind(k)
      lines.push(`${name === k.id ? name : `${name} (${k.id})`}: ${counts[k.id]}`)
    }
  }
  return lines.join('\n') + '\n'
}

/** ownedModelsText로 만든 글을 다시 보유 수로 읽는다. 형식에 맞지 않는 줄은 건너뛴다 */
export function parseOwnedModelsText(text: string): OwnedCounts {
  const counts: OwnedCounts = {}
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^(.+?)(?:\s*\(([^()]+)\))?\s*:\s*(\d+)$/)
    if (m) counts[(m[2] ?? m[1]).trim()] = Number(m[3])
  }
  return counts
}
