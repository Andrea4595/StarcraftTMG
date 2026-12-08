/**
 * 광물(미네랄) 아이콘: 크기가 다른 결정 세 개(왼쪽 중간, 가운데 큰 것, 오른쪽 작은 것)가 한 덩어리로 솟은 실루엣.
 * 단색으로 칠하며 색은 currentColor를 따른다 (쓰는 곳에서 color로 지정).
 */
export function MineralIcon({ size = 26, title }: { size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className="mineral-icon"
    >
      {title && <title>{title}</title>}
      <path
        d="M5.8 21.4 L3.1 12.4 L4.2 8.7 L5.3 4 L9 7.5 L10.9 12.5 L12.4 7.2 L13 5.6 L16.8 1 L19.3 4.6 L20 7.4 L16.8 16.9 L21 14.5 L20.6 18.7 L18.3 21.4 L17.3 23 Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}
