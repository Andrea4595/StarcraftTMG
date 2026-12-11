import type { CSSProperties } from 'react'
import './cardArt.css'

/**
 * 유닛 사진/카드 일러스트 한 장. 주소가 있으면 이미지를, 없으면 같은 자리·크기의 자리표시를 그린다.
 * 위치와 크기는 쓰는 곳에서 className(card-art-*)으로 정한다.
 */
export function CardArt({
  src,
  className = '',
  label,
  style,
  focus,
}: {
  src: string | undefined
  className?: string
  /** 자리표시에만 쓰는 안내 문구 (예: '유닛 사진') */
  label?: string
  style?: CSSProperties
  /** 유닛 사진에서 꼭 보여야 하는 세로 위치(0~1, cardImageFocus). 자르는 위치를 이 점에 맞춘다 */
  focus?: number
}) {
  if (src) {
    const imgStyle = focus === undefined ? style : ({ ...style, '--focus-y': focus } as CSSProperties)
    return <img className={`card-art ${focus === undefined ? '' : 'card-art-focus'} ${className}`} src={src} alt="" loading="lazy" decoding="async" style={imgStyle} />
  }
  return <span className={`card-art card-art-placeholder ${className}`} data-label={label} style={style} aria-hidden="true" />
}
