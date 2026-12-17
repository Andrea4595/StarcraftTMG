import { Fragment, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../LangContext'
import { splitRuleRefs } from '../data/rulebook'
import { RulebookModal } from './RulebookModal'
import './topToast.css'

/** 알림이 저절로 닫히기까지의 기본 시간 (두 줄을 읽을 만큼) */
export const TOP_TOAST_MS = 6000

/** 한꺼번에 쌓아 두는 알림 수. 넘치면 오래된 것부터 닫는다 */
const MAX_TOASTS = 3

export interface TopToastInput {
  /** 같은 key의 알림이 떠 있으면 그 자리에 새로 바꿔 띄운다 (바뀐 알림의 onClose는 부르지 않는다) */
  key?: string
  /** 한 줄씩. 첫 줄이 제목처럼 진하게, 둘째 줄부터 작게 나온다. 글이면 그 속 규칙서 번호를 눌러 열 수 있다 */
  lines: ReactNode[]
  /** 알림 오른쪽에 붙는 버튼 (예: 되돌리기, 확인). 누르면 알림도 닫힌다 */
  action?: { label: string; onClick: () => void }
  /** 저절로 닫히기까지의 시간 */
  ms?: number
  /** warn이면 테두리를 경고 색으로 */
  tone?: 'info' | 'warn'
  /** 시간이 다 되거나, ×·버튼을 눌러 닫혔을 때 */
  onClose?: () => void
}

interface TopToast extends TopToastInput {
  id: number
}

let toasts: TopToast[] = []
let seq = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}
const snapshot = () => toasts

/**
 * 화면 위쪽에 알림을 띄운다. 레이아웃 자리를 차지하지 않고, 남은 시간이 배경 게이지로 줄어들다 다 줄면
 * 닫힌다. 마우스를 올리거나 누르고 있는 동안은 멈추고, ×로 바로 닫을 수 있다. 화면 어디서든 부를 수 있고,
 * 그리는 건 앱에 하나 있는 TopToastHost가 한다.
 */
export function showTopToast(input: TopToastInput): number {
  const id = ++seq
  const kept = toasts.filter((x) => !(input.key !== undefined && x.key === input.key))
  const next = [...kept, { ...input, id }]
  const dropped = next.slice(0, Math.max(0, next.length - MAX_TOASTS))
  toasts = next.slice(-MAX_TOASTS)
  emit()
  dropped.forEach((x) => x.onClose?.())
  return id
}

/** id(showTopToast가 돌려준 값)나 key로 알림을 닫는다. 없으면 아무 일도 없다 */
export function dismissTopToast(idOrKey: number | string) {
  const gone = toasts.filter((x) => (typeof idOrKey === 'number' ? x.id === idOrKey : x.key === idOrKey))
  if (gone.length === 0) return
  toasts = toasts.filter((x) => !gone.includes(x))
  emit()
  gone.forEach((x) => x.onClose?.())
}

/** 앱 맨 바깥에 하나만 둔다. 알림들을 body로 포털해 그리므로 모달 위에도 같은 자리에 뜬다 */
export function TopToastHost() {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot)
  const [ruleNum, setRuleNum] = useState<string | null>(null)
  const t = useT()
  return (
    <>
      {list.length > 0 &&
        createPortal(
          <div className="top-toasts" aria-live="polite">
            {list.map((item) => (
              <div
                key={item.id}
                className={`top-toast ${item.tone === 'warn' ? 'top-toast-warn' : ''}`}
                role="status"
                style={{ '--toast-ms': `${item.ms ?? TOP_TOAST_MS}ms` } as CSSProperties}
                // 글 아무 데나 누르면 닫힌다 (버튼·링크는 각자 할 일을 한다)
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest('button')) dismissTopToast(item.id)
                }}
              >
                {/* 남은 시간: 가득 찬 배경이 오른쪽에서 왼쪽으로 줄어들고, 다 줄면 닫힌다. 올려 두는 동안은 CSS가 멈춘다 */}
                <span className="top-toast-gauge" aria-hidden="true" onAnimationEnd={() => dismissTopToast(item.id)} />
                <div className="top-toast-body">
                  {item.lines.map((line, li) => (
                    <div className="top-toast-line" key={li}>
                      {typeof line === 'string'
                        ? splitRuleRefs(line).map((piece, pi) =>
                            'num' in piece ? (
                              <button
                                type="button"
                                className="rule-ref-btn"
                                key={pi}
                                onClick={() => {
                                  dismissTopToast(item.id)
                                  setRuleNum(piece.num)
                                }}
                              >
                                {piece.text}
                              </button>
                            ) : (
                              <Fragment key={pi}>{piece.text}</Fragment>
                            ),
                          )
                        : line}
                    </div>
                  ))}
                </div>
                {item.action && (
                  <button
                    type="button"
                    className="top-toast-action"
                    onClick={() => {
                      item.action!.onClick()
                      dismissTopToast(item.id)
                    }}
                  >
                    {item.action.label}
                  </button>
                )}
                <button
                  type="button"
                  className="top-toast-x"
                  aria-label={t('알림 닫기', 'Close')}
                  onClick={() => dismissTopToast(item.id)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
      {ruleNum !== null && <RulebookModal sectionKey={ruleNum} onClose={() => setRuleNum(null)} />}
    </>
  )
}
