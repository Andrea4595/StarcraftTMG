/**
 * 광물(미네랄) 아이콘: 푸른 결정 세 개가 모인 덩어리.
 * 결정마다 밝은 면/어두운 면을 나눠 깎인 보석 느낌을 낸다. 색은 광물 게이지 색(#5b9dff) 계열.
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
      <g stroke="#1d4a9e" strokeWidth="0.7" strokeLinejoin="round">
        {/* 왼쪽 결정 */}
        <path d="M4.2 7.5 L2.4 13 L4 21 L6.2 21 Z" fill="#8fbcff" />
        <path d="M4.2 7.5 L6.2 21 L8.2 21 L7.6 12.4 Z" fill="#3f7fe6" />
        {/* 오른쪽 결정 */}
        <path d="M19.9 5.6 L16.3 11.2 L16 21 L18.2 21 Z" fill="#8fbcff" />
        <path d="M19.9 5.6 L18.2 21 L20.3 21 L21.7 12.6 Z" fill="#3f7fe6" />
        {/* 가운데 큰 결정 */}
        <path d="M12 1.8 L8.6 8.8 L9.4 21.4 L12 21.4 Z" fill="#a9ccff" />
        <path d="M12 1.8 L12 21.4 L14.7 21.4 L15.4 8.8 Z" fill="#5b9dff" />
      </g>
      {/* 가운데 결정 하이라이트 */}
      <path d="M11.2 5.6 L10.1 9.4 L10.6 15.5" fill="none" stroke="#fff" strokeWidth="0.9" strokeLinecap="round" opacity="0.85" />
    </svg>
  )
}
