import { Fragment, type ReactNode } from 'react'
import { splitRuleRefs } from '../data/rulebook'
import { RuleRefButton } from './RuleRefButton'

/** 글 속 룰북 번호만 눌러서 여는 버튼으로 바꾼다 (키워드 정의, FAQ 답변처럼 키워드 강조가 없는 곳) */
export function linkRuleRefs(text: string): ReactNode {
  const pieces = splitRuleRefs(text)
  if (pieces.length === 1 && !('num' in pieces[0])) return text
  return pieces.map((piece, i) =>
    'num' in piece ? (
      <RuleRefButton key={i} num={piece.num}>
        {piece.text}
      </RuleRefButton>
    ) : (
      <Fragment key={i}>{piece.text}</Fragment>
    ),
  )
}
