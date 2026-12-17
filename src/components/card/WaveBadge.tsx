/**
 * 지금까지 모두 출시된 마지막 웨이브. 이 웨이브까지의 카드는 'Wave N' 배지를 달지 않는다.
 * 새 웨이브가 나오기 전 미리 넣은 카드(wave > RELEASED_WAVE)에만 배지가 붙는다. 다음 웨이브가 출시되면 이 숫자만 올린다.
 */
export const RELEASED_WAVE = 4

/** 아직 출시되지 않은 웨이브의 카드인지 (배지를 달지) */
export function isUnreleasedWave(wave?: number): wave is number {
  return wave !== undefined && wave > RELEASED_WAVE
}

/** 출시 전 웨이브 카드(CardBase.wave > RELEASED_WAVE)에 UNIQUE/팩션 배지와 나란히 붙이는 'Wave N' 배지. 출시된 카드면 아무것도 그리지 않는다 */
export function WaveBadge({ wave }: { wave?: number }) {
  if (!isUnreleasedWave(wave)) return null
  return <span className="card-wave-badge">Wave {wave}</span>
}
