import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ImagePlus, Plus, X } from 'lucide-react'
import { useAuth } from '../../AuthContext'
import { useLang, useT } from '../../LangContext'
import {
  FEEDBACK_IMAGES_MAX,
  FEEDBACK_TEXT_MAX,
  addFeedbackMessage,
  hasUnreadReply,
  markFeedbackSeen,
  submitFeedback,
  useFeedbackMessages,
  type FeedbackCategory,
  type FeedbackImage,
  type FeedbackStatus,
  type FeedbackThread,
} from '../feedback'
import '../feedback.css'

type View = { kind: 'list' } | { kind: 'new' } | { kind: 'thread'; id: string } | { kind: 'sentAnonymous' }

const CATEGORY_LABEL: Record<FeedbackCategory, [string, string]> = {
  bug: ['버그', 'Bug'],
  idea: ['제안', 'Idea'],
  other: ['기타', 'Other'],
}

const STATUS_LABEL: Record<FeedbackStatus, [string, string]> = {
  open: ['접수됨', 'Received'],
  reviewing: ['검토 중', 'Reviewing'],
  done: ['반영됨', 'Done'],
  declined: ['보류', 'On hold'],
}

function formatDateTime(date: Date | null, lang: 'ko' | 'en') {
  if (!date) return ''
  return date.toLocaleString(lang === 'en' ? 'en-US' : 'ko-KR', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/**
 * 앱 정보 창의 '피드백' 탭. 로그인했으면 내 피드백 목록이 먼저 보이고, 로그인하지 않았으면 바로 쓰기 화면이 보인다.
 */
export function FeedbackTab({ threads }: { threads: FeedbackThread[] }) {
  const { user } = useAuth()
  /** null = 자동: 목록이 늦게 도착해도 따라가도록, 고르기 전에는 그때그때 정한다 */
  const [picked, setPicked] = useState<View | null>(null)
  const hasList = !!user && threads.length > 0
  /** 새 답변이 하나뿐이면 곧장 그 피드백을 연다. 열자마자 읽음 처리되므로 처음 본 값을 붙잡아 둔다 */
  const [unreadAtOpen] = useState(() => {
    const unread = threads.filter(hasUnreadReply)
    return unread.length === 1 ? unread[0].id : null
  })
  const view: View = picked ?? (unreadAtOpen ? { kind: 'thread', id: unreadAtOpen } : hasList ? { kind: 'list' } : { kind: 'new' })
  const setView = setPicked

  if (view.kind === 'thread') {
    const thread = threads.find((th) => th.id === view.id)
    if (thread) return <FeedbackThreadView thread={thread} onBack={() => setView({ kind: 'list' })} />
  }
  if (view.kind === 'sentAnonymous') return <AnonymousSent onDone={() => setView(null)} />
  if (view.kind === 'new' || !hasList) {
    return (
      <FeedbackForm
        onCancel={hasList ? () => setView({ kind: 'list' }) : undefined}
        onSent={(id) => setView(id ? { kind: 'thread', id } : { kind: 'sentAnonymous' })}
      />
    )
  }
  return <FeedbackList threads={threads} onNew={() => setView({ kind: 'new' })} onOpen={(id) => setView({ kind: 'thread', id })} />
}

function FeedbackList({ threads, onNew, onOpen }: { threads: FeedbackThread[]; onNew: () => void; onOpen: (id: string) => void }) {
  const t = useT()
  const { lang } = useLang()
  return (
    <div className="feedback">
      <button type="button" className="btn feedback-primary-btn" onClick={onNew}>
        <Plus size={16} aria-hidden="true" />
        {t('새 피드백 보내기', 'Send new feedback')}
      </button>
      <h3 className="feedback-section-title">{t('내 피드백', 'My feedback')}</h3>
      <ul className="feedback-list">
        {threads.map((th) => (
          <li key={th.id}>
            <button type="button" className="feedback-list-item" onClick={() => onOpen(th.id)}>
              <span className="feedback-list-meta">
                <CategoryBadge category={th.category} />
                <StatusBadge status={th.status} />
                {hasUnreadReply(th) && <span className="feedback-new">{t('새 답변', 'New reply')}</span>}
                <span className="feedback-list-date">{formatDateTime(th.lastActivityAt, lang)}</span>
              </span>
              <span className="feedback-list-text">{th.text}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="feedback-note">{t('익명으로 보낸 피드백은 이 목록에 나오지 않아요.', 'Anonymous feedback is not listed here.')}</p>
    </div>
  )
}

function CategoryBadge({ category }: { category: FeedbackCategory }) {
  const t = useT()
  const [ko, en] = CATEGORY_LABEL[category] ?? CATEGORY_LABEL.other
  return <span className={`feedback-badge feedback-cat-${category}`}>{t(ko, en)}</span>
}

function StatusBadge({ status }: { status: FeedbackStatus }) {
  const t = useT()
  const [ko, en] = STATUS_LABEL[status] ?? STATUS_LABEL.open
  return <span className={`feedback-badge feedback-status feedback-status-${status}`}>{t(ko, en)}</span>
}

function FeedbackForm({ onCancel, onSent }: { onCancel?: () => void; onSent: (id: string | null) => void }) {
  const t = useT()
  const { user, signIn } = useAuth()
  const [category, setCategory] = useState<FeedbackCategory>('bug')
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [anonymous, setAnonymous] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isAnonymous = !user || anonymous

  const send = async () => {
    if (!text.trim() || sending) return
    setSending(true)
    setError(null)
    try {
      const id = await submitFeedback({
        category,
        text,
        files,
        author: isAnonymous || !user ? null : { uid: user.uid, name: user.displayName },
        canUpload: !!user,
      })
      onSent(id)
    } catch (err) {
      console.error(err)
      setError(t('보내지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'Could not send. Please try again in a moment.'))
      setSending(false)
    }
  }

  return (
    <div className="feedback">
      {onCancel && (
        <button type="button" className="feedback-back" onClick={onCancel}>
          <ChevronLeft size={16} aria-hidden="true" />
          {t('내 피드백', 'My feedback')}
        </button>
      )}
      <p className="feedback-intro">
        {t('버그나 바라는 점을 알려 주세요. 모아서 확인하고, 이름을 걸고 보낸 피드백에는 여기서 답변을 드려요.', 'Tell us about bugs or what you would like. We read everything, and reply here to feedback sent with your name.')}
      </p>

      <div className="feedback-cats" role="radiogroup" aria-label={t('종류', 'Type')}>
        {(Object.keys(CATEGORY_LABEL) as FeedbackCategory[]).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={category === c}
            className={`feedback-cat ${category === c ? 'is-active' : ''}`}
            onClick={() => setCategory(c)}
          >
            {t(...CATEGORY_LABEL[c])}
          </button>
        ))}
      </div>

      <MessageInput text={text} setText={setText} files={files} setFiles={setFiles} canAttach={!!user} rows={6} />

      {user ? (
        <label className="feedback-anon">
          <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
          <span>
            {t('익명으로 보내기', 'Send anonymously')}
            <small>{t('계정 정보를 남기지 않아요. 대신 답변을 받을 수 없어요.', 'No account info is saved, so you won’t get a reply.')}</small>
          </span>
        </label>
      ) : (
        <div className="feedback-login-hint">
          <span>{t('로그인하지 않으면 익명으로 보내져요. 로그인하면 답변을 받고 이미지도 첨부할 수 있어요.', 'Without signing in, feedback is sent anonymously. Sign in to get replies and attach images.')}</span>
          <button type="button" className="btn" onClick={signIn}>
            {t('Google 로그인', 'Sign in with Google')}
          </button>
        </div>
      )}

      {error && <p className="feedback-error">{error}</p>}
      <button type="button" className="btn feedback-primary-btn" disabled={!text.trim() || sending} onClick={send}>
        {sending ? t('보내는 중…', 'Sending…') : isAnonymous ? t('익명으로 보내기', 'Send anonymously') : t('보내기', 'Send')}
      </button>
    </div>
  )
}

/** 글 입력칸 + 이미지 첨부. 새 피드백과 추가 글에서 같이 쓴다 */
function MessageInput({
  text,
  setText,
  files,
  setFiles,
  canAttach,
  rows,
  placeholder,
}: {
  text: string
  setText: (v: string) => void
  files: File[]
  setFiles: (f: File[]) => void
  canAttach: boolean
  rows: number
  placeholder?: string
}) {
  const t = useT()
  const inputRef = useRef<HTMLInputElement>(null)
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])

  return (
    <div className="feedback-input">
      <textarea
        className="feedback-textarea"
        value={text}
        maxLength={FEEDBACK_TEXT_MAX}
        rows={rows}
        placeholder={placeholder ?? t('어떤 화면에서 무엇을 했을 때 어떻게 됐는지 적어 주시면 도움이 돼요.', 'Which screen, what you did, and what happened.')}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="feedback-input-row">
        {canAttach && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith('image/'))
                setFiles([...files, ...picked].slice(0, FEEDBACK_IMAGES_MAX))
                e.target.value = ''
              }}
            />
            <button type="button" className="btn feedback-attach" disabled={files.length >= FEEDBACK_IMAGES_MAX} onClick={() => inputRef.current?.click()}>
              <ImagePlus size={15} aria-hidden="true" />
              {t('이미지', 'Image')} {files.length}/{FEEDBACK_IMAGES_MAX}
            </button>
          </>
        )}
        <span className="feedback-count">
          {text.length}/{FEEDBACK_TEXT_MAX}
        </span>
      </div>
      {files.length > 0 && (
        <div className="feedback-thumbs">
          {previews.map((src, i) => (
            <div className="feedback-thumb" key={src}>
              <img src={src} alt="" />
              <button type="button" aria-label={t('이미지 빼기', 'Remove image')} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function AnonymousSent({ onDone }: { onDone: () => void }) {
  const t = useT()
  return (
    <div className="feedback feedback-sent">
      <p className="feedback-sent-title">{t('고마워요! 잘 받았어요.', 'Thanks! Got it.')}</p>
      <p className="feedback-note">{t('익명 피드백은 답변 없이 확인하고 반영 여부를 정해요.', 'Anonymous feedback is reviewed without a reply.')}</p>
      <button type="button" className="btn" onClick={onDone}>
        {t('확인', 'OK')}
      </button>
    </div>
  )
}

function FeedbackThreadView({ thread, onBack }: { thread: FeedbackThread; onBack: () => void }) {
  const t = useT()
  const { lang } = useLang()
  const messages = useFeedbackMessages(thread.id)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const unread = hasUnreadReply(thread)

  useEffect(() => {
    if (unread) markFeedbackSeen(thread.id)
  }, [unread, thread.id])

  const send = async () => {
    if (!text.trim() || sending) return
    setSending(true)
    setError(null)
    try {
      await addFeedbackMessage(thread.id, text, files)
      setText('')
      setFiles([])
    } catch (err) {
      console.error(err)
      setError(t('보내지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'Could not send. Please try again in a moment.'))
    }
    setSending(false)
  }

  return (
    <div className="feedback">
      <button type="button" className="feedback-back" onClick={onBack}>
        <ChevronLeft size={16} aria-hidden="true" />
        {t('내 피드백', 'My feedback')}
      </button>
      <div className="feedback-list-meta">
        <CategoryBadge category={thread.category} />
        <StatusBadge status={thread.status} />
      </div>
      <ol className="feedback-thread">
        <Bubble from="user" text={thread.text} images={thread.images} date={formatDateTime(thread.createdAt, lang)} />
        {messages?.map((m) => <Bubble key={m.id} from={m.from} text={m.text} images={m.images} date={formatDateTime(m.createdAt, lang)} />)}
      </ol>
      {!messages && <p className="feedback-note">{t('답변을 불러오는 중…', 'Loading replies…')}</p>}
      {messages && messages.every((m) => m.from !== 'admin') && (
        <p className="feedback-note">{t('확인 후 이곳에 답변을 드려요. 답변이 오면 앱 정보 버튼에 빨간 점이 떠요.', 'We will reply here. A red dot on the About button means a new reply.')}</p>
      )}
      <MessageInput text={text} setText={setText} files={files} setFiles={setFiles} canAttach rows={3} placeholder={t('덧붙일 내용', 'Add a message')} />
      {error && <p className="feedback-error">{error}</p>}
      <button type="button" className="btn feedback-primary-btn" disabled={!text.trim() || sending} onClick={send}>
        {sending ? t('보내는 중…', 'Sending…') : t('덧붙이기', 'Send')}
      </button>
    </div>
  )
}

function Bubble({ from, text, images, date }: { from: 'user' | 'admin'; text: string; images: FeedbackImage[]; date: string }) {
  const t = useT()
  return (
    <li className={`feedback-bubble feedback-bubble-${from}`}>
      <span className="feedback-bubble-head">
        {from === 'admin' ? t('개발자 답변', 'Developer') : t('나', 'Me')}
        <span>{date}</span>
      </span>
      <span className="feedback-bubble-text">{text}</span>
      {images.length > 0 && (
        <span className="feedback-bubble-images">
          {images.map((img) => (
            <a key={img.path} href={img.url} target="_blank" rel="noreferrer">
              <img src={img.url} alt="" loading="lazy" />
            </a>
          ))}
        </span>
      )}
    </li>
  )
}
