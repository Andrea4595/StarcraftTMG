import './dieFace.css'

/** 3×3 칸(0~8) 중 눈금이 찍히는 자리. 진짜 주사위 배치를 따른다 */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
}

/** 숫자 대신 눈금으로 그린 주사위 면. 주사위 도우미·굴림 대결·시뮬레이터가 함께 쓴다 */
export function DieFace({ value }: { value: number }) {
  const on = PIPS[value] ?? []
  return (
    <span className="dice-face" data-value={value} aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={on.includes(i) ? 'dice-pip' : undefined} />
      ))}
    </span>
  )
}
