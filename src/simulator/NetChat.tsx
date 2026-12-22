/**
 * 친구와 대전 중 작은 채팅창 (멀티 플레이 3단계).
 * - 오른쪽 아래 말풍선 단추: 안 읽은 수를 붙이고, 새 말이 오면 단추 옆에 잠깐 한 줄로 보여 준다.
 * - 누르면 작은 창이 뜬다. 모달이 아니라 판·결정 창은 그대로 쓸 수 있다 (폰에서는 화면 아래쪽 일부만 쓴다).
 * - 주사위 창(공격·돌격 굴림) 위에도 떠서 굴리는 동안에도 말할 수 있다. 앱 모달(규칙 설명 등)보다는 아래.
 * - Esc는 모달이 없을 때만 이 창을 닫는다 (모달이 떠 있으면 맨 위 모달이 먼저).
 * - 폰 (사용자 2026-12-22): 화면 맨 아래 가로 한 줄 전체가 채팅 줄이다 (말풍선 단추 + 입력 칸 + 보내기). 지난 말은 그 위로 펼친다.
 */
import { MessageCircle, Send, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { anyModalOpen } from '../components/Modal'
import { useT } from '../LangContext'
import { useMediaQuery } from '../roster/useMediaQuery'
import type { Side } from '../engine'
import { CHAT_MAX, sendChat, watchChat, type ChatMsg } from './net'

const QUICK: [string, string][] = [
  ['안녕하세요! 잘 부탁해요', 'Hi! Have a good game'],
  ['잠깐만요', 'One moment'],
  ['좋은 수!', 'Nice move!'],
  ['GG', 'GG'],
]

const seenKey = (room: string) => `sim-chat-seen:${room}`

export function NetChat({
  room,
  uid,
  me,
  players,
  moveCount,
  sideName,
  style,
  onMessages,
}: {
  /** 받은 말 전체 (리플레이·텍스트 기록에 끼운다) */
  onMessages?: (msgs: ChatMsg[]) => void
  /** 진영 색 (--sim-A·--sim-B). 주사위 창 위에도 뜨게 body에 따로 그린다 */
  style?: CSSProperties
  room: string
  uid: string
  me: Side
  players: { A: string; B: string | null }
  /** 지금까지 실행한 선택 기록 줄 수 (채팅을 판 기록의 어느 자리에 끼울지) */
  moveCount: () => number
  sideName: (s: Side) => string
}) {
  const t = useT()
  /** 폰: 아래 한 줄 채팅 바 */
  const bar = useMediaQuery('(max-width: 600px)')
  const [msgs, setMsgs] = useState<ChatMsg[]>([])
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [err, setErr] = useState(false)
  // 읽은 줄 수 (다시 들어와도 지난 말이 새 말로 뜨지 않게 기기에 남긴다)
  const [seen, setSeen] = useState(() => {
    try {
      return Number(localStorage.getItem(seenKey(room))) || 0
    } catch {
      return 0
    }
  })
  const [bubble, setBubble] = useState<ChatMsg | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const prevLen = useRef<number | null>(null)

  useEffect(() => watchChat(room, players, setMsgs, (e) => console.warn('chat listen failed', e)), [room, players])
  useEffect(() => onMessages?.(msgs), [msgs, onMessages])
  // 화면 오른쪽 아래에 떠 있는 채팅 버튼이 맨 아래 버튼(패스 등)을 가리지 않게, 떠 있는 동안 페이지 끝에 그만큼 여백을 둔다
  useEffect(() => {
    document.body.classList.add('sim-has-chat')
    return () => document.body.classList.remove('sim-has-chat')
  }, [])

  // 새 말: 창이 닫혀 있으면 단추 옆에 잠깐 보여 준다 (처음 불러온 지난 말은 빼고)
  useEffect(() => {
    const before = prevLen.current
    prevLen.current = msgs.length
    if (before === null || msgs.length <= before) return
    const last = msgs[msgs.length - 1]
    if (open || last.by === uid) return
    setBubble(last)
    const id = window.setTimeout(() => setBubble(null), 5000)
    return () => window.clearTimeout(id)
  }, [msgs, open, uid])

  // 열려 있으면 다 읽은 것
  useEffect(() => {
    if (!open || seen === msgs.length) return
    setSeen(msgs.length)
    try {
      localStorage.setItem(seenKey(room), String(msgs.length))
    } catch {
      /* 저장 못 해도 그만 */
    }
  }, [open, msgs.length, seen, room])

  useEffect(() => {
    if (open) listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [open, msgs.length])

  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !anyModalOpen()) setOpen(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open])

  const unread = Math.max(0, msgs.slice(seen).filter((m) => m.by !== uid).length)

  const send = (s: string) => {
    const body = s.trim()
    if (!body) return
    setErr(false)
    setText('')
    sendChat(room, uid, body, moveCount()).catch((e) => {
      console.warn('chat send failed', e)
      setErr(true)
      setText(body)
    })
  }

  const who = (m: ChatMsg) => (m.by === uid ? t('나', 'Me') : m.side ? sideName(m.side) : '?')
  const opp: Side = me === 'A' ? 'B' : 'A'

  const form = (
    <form
      className="sim-chat-form"
      onSubmit={(e) => {
        e.preventDefault()
        send(text)
      }}
    >
      <input
        ref={inputRef}
        className="sim-chat-input"
        value={text}
        maxLength={CHAT_MAX}
        placeholder={t('메시지', 'Message')}
        enterKeyHint="send"
        onChange={(e) => setText(e.target.value)}
        // 폰: 입력 칸을 누르면 지난 말도 함께 펼친다
        onFocus={() => bar && setOpen(true)}
      />
      <button type="submit" className="btn sim-chat-send" disabled={!text.trim()} aria-label={t('보내기', 'Send')}>
        <Send size={16} aria-hidden />
      </button>
    </form>
  )

  const fab = (
    <button
      type="button"
      className={`sim-chat-fab ${open ? 'is-open' : ''}`}
      aria-expanded={open}
      aria-label={unread ? t(`채팅 (새 메시지 ${unread}개)`, `Chat (${unread} new)`) : t('채팅', 'Chat')}
      onClick={() => {
        setBubble(null)
        setOpen((v) => !v)
      }}
    >
      <MessageCircle size={20} aria-hidden />
      {unread > 0 && !open && <span className="sim-chat-badge">{unread > 9 ? '9+' : unread}</span>}
    </button>
  )

  return createPortal(
    <div className={`sim-chat ${bar ? 'is-bar' : ''}`} style={style}>
      {open && (
        <section className="sim-chat-panel" aria-label={t('채팅', 'Chat')}>
          <header className="sim-chat-head">
            <b>{t('상대와 채팅', 'Chat with opponent')}</b> <span className={`sim-chat-opp sim-chat-${opp}`}>{sideName(opp)}</span>
            <button type="button" className="sim-chat-close" onClick={() => setOpen(false)} aria-label={t('채팅 닫기', 'Close chat')}>
              <X size={16} aria-hidden />
            </button>
          </header>
          <div className="sim-chat-list" ref={listRef} aria-live="polite">
            {msgs.length === 0 && <p className="sim-chat-empty">{t('아직 나눈 말이 없어요.', 'No messages yet.')}</p>}
            {msgs.map((m) => (
              <div key={m.id} className={`sim-chat-msg ${m.by === uid ? 'is-me' : ''} ${m.side ? `sim-chat-${m.side}` : ''}`}>
                <span className="sim-chat-who">{who(m)}</span>
                <span className="sim-chat-text">{m.text}</span>
              </div>
            ))}
          </div>
          <div className="sim-chat-quick">
            {QUICK.map(([ko, en]) => (
              <button key={ko} type="button" className="sim-chat-chip" onClick={() => send(t(ko, en))}>
                {t(ko, en)}
              </button>
            ))}
          </div>
          {err && <p className="sim-chat-err">{t('보내지 못했어요. 다시 보내 주세요.', "Couldn't send. Try again.")}</p>}
          {!bar && form}
        </section>
      )}
      {!open && bubble && (
        <button type="button" className={`sim-chat-bubble ${bubble.side ? `sim-chat-${bubble.side}` : ''}`} onClick={() => setOpen(true)}>
          <b>{who(bubble)}</b> {bubble.text}
        </button>
      )}
      {bar ? (
        <div className="sim-chat-bar">
          {fab}
          {form}
        </div>
      ) : (
        fab
      )}
    </div>,
    document.body,
  )
}
