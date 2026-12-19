import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../LangContext'

/** 모달이 열릴 때마다 하나씩 올라가는 전역 카운터. 나중에 열린 모달이 항상 그 위에 그려지도록,
 *  마운트 순서를 z-index로 그대로 옮긴다. */
let topZIndex = 99

/** 지금 열려 있는 모달들의 z-index. Esc는 이 중 가장 위(가장 큰 값)의 모달만 닫는다 */
const openZIndexes = new Set<number>()

/**
 * 모달이 하나라도 열려 있는 동안 뒤 페이지가 스크롤되지 않게 한다(폰에서 모달을 쓸어 넘길 때 뒤
 * 목록이 같이 움직이던 문제). 스크롤바가 사라지며 데스크톱 레이아웃이 옆으로 밀리지 않도록 그 폭만큼
 * 오른쪽 여백을 채운다. 모달 본문 끝에서 스크롤이 뒤로 넘어가는 것은 CSS overscroll-behavior가 막는다.
 */
/** 모달 층이 하나라도 떠 있나 (모달이 아닌 떠 있는 창이 Esc를 모달에 양보할 때) */
export const anyModalOpen = () => openZIndexes.size > 0

function lockPageScroll() {
  const scrollbar = window.innerWidth - document.documentElement.clientWidth
  document.body.style.overflow = 'hidden'
  if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`
}

function unlockPageScroll() {
  document.body.style.overflow = ''
  document.body.style.paddingRight = ''
}

function nextZIndex() {
  topZIndex += 1
  return topZIndex
}

/**
 * 모달처럼 뜨는 층 하나: 맨 위 층만 Esc로 닫히고, 하나라도 떠 있는 동안 뒤 화면 스크롤을 막는다.
 * 돌려주는 z-index로 그 층을 그린다 (Modal 말고도 화면 둘러보기 같은 덮개가 같은 규칙을 따르게).
 */
export function useModalLayer(onClose: () => void): number {
  /** 마운트 시점에 한 번만 발급받아 이 층에 고정한다 */
  const [zIndex] = useState(nextZIndex)

  useEffect(() => {
    openZIndexes.add(zIndex)
    if (openZIndexes.size === 1) lockPageScroll()
    return () => {
      openZIndexes.delete(zIndex)
      if (openZIndexes.size === 0) unlockPageScroll()
    }
  }, [zIndex])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // 모달 위에 모달(예: 능력 상세 위의 키워드 룰)이 떠 있으면 맨 위 것 하나만 닫는다
      if (e.key === 'Escape' && zIndex === Math.max(...openZIndexes)) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, zIndex])
  return zIndex
}

export function Modal({
  title,
  subHeader,
  onClose,
  children,
  className,
  headerActions,
  footer,
}: {
  /** 보통은 문자열이지만, 제목 옆에 배지 등을 함께 붙여야 할 때는 커스텀 노드를 넘길 수 있다 */
  title: ReactNode
  /** 헤더 아래, 스크롤되는 본문 위에 고정으로 표시되는 요약 정보 (예산/슬롯 현황 등) */
  subHeader?: ReactNode
  onClose: () => void
  children: ReactNode
  /** 기본 max-width(1100px)를 좁히는 등, 이 모달 인스턴스만 폭을 다르게 주고 싶을 때 .modal-panel에 덧붙일 클래스 */
  className?: string
  /** 닫기(✕) 버튼 바로 왼쪽, 헤더 우측 끝에 붙는 버튼 등 (예: 업그레이드 켜기/끄기 토글) */
  headerActions?: ReactNode
  /** 스크롤되는 본문 아래, 모달 맨 밑에 고정으로 붙는 버튼 줄 등 (예: 플레이 모드의 스쿼드·소모 버튼) */
  footer?: ReactNode
}) {
  const zIndex = useModalLayer(onClose)
  const t = useT()

  /**
   * body에 직접 포탈로 렌더링한다. 그렇지 않으면 모달이 sticky 조상(.roster-builder-body 등)의
   * 스태킹 컨텍스트에 갇혀서, z-index와 무관하게 그 조상 뒤에 가려져 그려진다.
   */
  return createPortal(
    <div className="modal-backdrop" style={{ zIndex }} onClick={onClose}>
      <div className={`modal-panel ${footer ? 'modal-panel-with-footer' : ''} ${className ?? ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">{title}</span>
          <div className="modal-header-actions">
            {headerActions}
            <button type="button" className="btn btn-danger modal-close-btn" onClick={onClose} aria-label={t('닫기', 'Close')}>
              ✕
            </button>
          </div>
        </div>
        {subHeader && <div className="modal-subheader">{subHeader}</div>}
        <div className="modal-body">{children}</div>
        {footer && (
          <div className="modal-footer">
            <div className="modal-footer-main">{footer}</div>
            {/* 폰·태블릿에서는 엄지가 닿는 하단 고정 줄 맨 오른쪽에 닫기를 두고, 헤더의 닫기는 숨긴다(CSS) */}
            <button type="button" className="btn btn-danger modal-footer-close" onClick={onClose} aria-label={t('닫기', 'Close')}>
              ✕
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
