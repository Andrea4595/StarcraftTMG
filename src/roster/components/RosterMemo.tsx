import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Roster } from '../../types'
import { useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { Modal } from '../../components/Modal'
import '../rosterMemo.css'

/** 입력을 멈추고 이만큼 지나면 저장한다 (글자마다 클라우드에 올리지 않도록) */
const SAVE_DELAY_MS = 600

/**
 * 로스터 메모 입력칸. 내용에 맞춰 높이가 늘어난다. 입력을 잠시 멈추거나 칸을 벗어나거나 닫힐 때 저장한다.
 * 다른 기기에서 메모가 바뀌면, 이 칸을 쓰고 있지 않을 때만 그 내용으로 바꾼다
 */
function MemoTextArea({ roster, autoFocus }: { roster: Roster; autoFocus?: boolean }) {
  const store = useRosterStore()
  const t = useT()
  const saved = roster.memo ?? ''
  const [text, setText] = useState(saved)
  const ref = useRef<HTMLTextAreaElement>(null)
  const pending = useRef<{ text: string; timer: number } | null>(null)
  const focused = useRef(false)

  const flush = () => {
    const p = pending.current
    if (!p) return
    window.clearTimeout(p.timer)
    pending.current = null
    store.setRosterMemo(roster.id, p.text)
  }
  const flushRef = useRef(flush)
  flushRef.current = flush
  // 닫히거나 다른 로스터로 바뀌며 사라질 때 아직 저장 안 한 내용을 남긴다
  useEffect(() => () => flushRef.current(), [])

  useEffect(() => {
    if (!focused.current && !pending.current) setText(saved)
  }, [saved])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [text])

  return (
    <textarea
      ref={ref}
      className="roster-memo-input"
      value={text}
      rows={3}
      autoFocus={autoFocus}
      placeholder={t('운영 계획, 상대별 팁 등을 적어 두세요.', 'Write your game plan, tips per opponent, and so on.')}
      aria-label={t('로스터 메모', 'Roster notes')}
      onFocus={() => {
        focused.current = true
      }}
      onBlur={() => {
        focused.current = false
        flush()
      }}
      onChange={(e) => {
        const next = e.target.value
        setText(next)
        if (pending.current) window.clearTimeout(pending.current.timer)
        pending.current = { text: next, timer: window.setTimeout(() => flushRef.current(), SAVE_DELAY_MS) }
      }}
    />
  )
}

/**
 * 로스터 편집 화면 맨 아래의 메모 칸. 메모가 비어 있으면 큰 입력칸 대신 '+ 메모' 버튼만 두고,
 * 누르면 입력칸을 펼쳐 바로 쓸 수 있게 한다. 다 지우고 칸을 벗어나면 다시 버튼으로 접힌다
 */
export function RosterMemoSection({ roster }: { roster: Roster }) {
  const t = useT()
  const hasMemo = (roster.memo ?? '').trim() !== ''
  const [editing, setEditing] = useState(false)
  // 다른 로스터로 바뀌면 접은 상태부터
  useEffect(() => setEditing(false), [roster.id])
  const open = hasMemo || editing
  return (
    <div className="roster-memo-section">
      <div className="roster-section-title-row roster-memo-divider">
        <span className="roster-section-title">{t('메모', 'Notes')}</span>
        {!open && (
          <button type="button" className="btn roster-memo-add-btn" onClick={() => setEditing(true)}>
            {t('+ 메모', '+ Note')}
          </button>
        )}
      </div>
      {open && (
        <div
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setEditing(false)
          }}
        >
          <MemoTextArea key={roster.id} roster={roster} autoFocus={editing && !hasMemo} />
        </div>
      )}
    </div>
  )
}

function MemoIcon() {
  return (
    <svg className="roster-memo-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M6 3h9l4 4v14H6z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M9 11h7M9 15h7M9 7h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

/** 플레이 화면 머리줄의 메모 버튼. 메모가 있으면 점을 찍어 알리고, 누르면 메모 창을 띄운다 (창에서 고칠 수도 있다) */
export function RosterMemoButton({ roster }: { roster: Roster }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const hasMemo = (roster.memo ?? '').trim() !== ''
  return (
    <>
      <button
        type="button"
        className="btn roster-memo-open-btn"
        onClick={() => setOpen(true)}
        aria-label={t(hasMemo ? '메모 (적어 둔 내용 있음)' : '메모', hasMemo ? 'Notes (has notes)' : 'Notes')}
        title={t('메모', 'Notes')}
      >
        <MemoIcon />
        {hasMemo && <span className="roster-memo-dot" aria-hidden="true" />}
      </button>
      {open && (
        <Modal title={t('메모', 'Notes')} onClose={() => setOpen(false)} className="modal-panel-narrow">
          <MemoTextArea roster={roster} autoFocus={!hasMemo} />
        </Modal>
      )}
    </>
  )
}
