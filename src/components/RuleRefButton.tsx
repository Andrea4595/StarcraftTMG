import { useState, type ReactNode } from 'react'
import { RulebookModal } from './RulebookModal'

/**
 * 능력·키워드 설명 속 룰북 번호(예: "8.9.4 항목"의 8.9.4). 누르면 그 섹션을 룰북 모달로 연다.
 * KeywordButton처럼 행 전체가 눌리는 곳 안에 있어도 행 클릭이 같이 일어나지 않게 전파를 막는다.
 */
export function RuleRefButton({ num, children }: { num: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="rule-ref-btn"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
      >
        {children}
      </button>
      {open && (
        <span onClick={(e) => e.stopPropagation()}>
          <RulebookModal sectionKey={num} onClose={() => setOpen(false)} />
        </span>
      )}
    </>
  )
}
