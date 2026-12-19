import { useState } from 'react'
import { Check, Lightbulb, Minus, MessageCircleQuestion } from 'lucide-react'
import { useAuth } from '../AuthContext'
import { useT, useLang } from '../LangContext'
import { Modal } from '../components/Modal'
import { FEEDBACK_TEXT_MAX, submitFeedback } from '../roster/feedback'
import { LESSONS } from './lesson/registry'
import type { ReviewItem } from './practiceReview'

/** 게임 종료 화면의 '연습 판 돌아보기': 튜토리얼 네 장에서 배운 것을 이번 판에서 썼는지 + 장 다시 하기 + 궁금했던 점 묻기 */
export function PracticeReview({ items, onLesson }: { items: ReviewItem[] | null; onLesson: (i: number) => void }) {
  const t = useT()
  const { lang } = useLang()
  const [asking, setAsking] = useState(false)
  const [sent, setSent] = useState(false)
  return (
    <section className="sim-review" aria-label={t('연습 판 돌아보기', 'Practice game review')}>
      <h4>{t('연습 판 돌아보기', 'Practice game review')}</h4>
      {!items ? (
        <p className="sim-help">{t('이번 판을 돌아보는 중…', 'Reviewing this game…')}</p>
      ) : (
        <ul className="sim-review-list">
          {items.map((it) => {
            const l = LESSONS[it.lesson]
            return (
              <li key={it.lesson} className={`sim-review-item is-${it.tone}`}>
                <span className="sim-review-icon" aria-hidden>
                  {it.tone === 'good' ? <Check size={15} /> : it.tone === 'tip' ? <Lightbulb size={15} /> : <Minus size={15} />}
                </span>
                <div className="sim-review-body">
                  <b>{l ? (lang === 'en' ? l.title.en : l.title.ko) : ''}</b>
                  <p>{lang === 'en' ? it.en : it.ko}</p>
                  {it.tone === 'tip' && l && (
                    <button type="button" className="sim-review-again" onClick={() => onLesson(it.lesson)}>
                      {t('이 장 다시 해 보기', 'Replay this chapter')}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {sent ? (
        <p className="sim-help">{t('알려 주셔서 고마워요. 다음 튜토리얼에 반영할게요.', 'Thanks! We will use it to improve the tutorial.')}</p>
      ) : (
        <button type="button" className="btn sim-review-ask" onClick={() => setAsking(true)}>
          <MessageCircleQuestion size={16} aria-hidden /> {t('궁금했던 점 알려 주기', 'Tell us what was unclear')}
        </button>
      )}
      {asking && (
        <PracticeSurvey
          onClose={() => setAsking(false)}
          onSent={() => {
            setAsking(false)
            setSent(true)
          }}
        />
      )}
    </section>
  )
}

type Level = 'easy' | 'fair' | 'hard'

/** 다섯 갈래 질문 (사용자 2026-12-19). 답은 제보와 같은 feedback/ 모음으로 (시뮬레이터 출처) */
const QUESTIONS: { key: string; ko: [string, string]; en: [string, string] }[] = [
  { key: 'rules', ko: ['규칙 이해', '아직 헷갈리는 규칙이 있었나요?'], en: ['Rules', 'Any rule still confusing?'] },
  { key: 'ui', ko: ['화면과 조작', '찾기 어려웠던 버튼이나 창이 있었나요?'], en: ['Screen and controls', 'Any button or window hard to find?'] },
  { key: 'flow', ko: ['튜토리얼 흐름', '너무 빠르거나 지루했던 장이 있었나요?'], en: ['Tutorial pace', 'Any chapter too fast or too slow?'] },
  { key: 'more', ko: ['더 알고 싶은 것', '다음에 배우고 싶은 전략이나 유닛이 있나요?'], en: ['What next', 'Strategies or units you want to learn next?'] },
]

function PracticeSurvey({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const t = useT()
  const { lang } = useLang()
  const { user } = useAuth()
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [level, setLevel] = useState<Level | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(false)
  const levelName: Record<Level, [string, string]> = { easy: ['쉬웠어요', 'Easy'], fair: ['적당했어요', 'About right'], hard: ['어려웠어요', 'Hard'] }
  const filled = QUESTIONS.some((q) => answers[q.key]?.trim()) || !!level
  const send = async () => {
    if (!filled || sending) return
    setSending(true)
    setError(false)
    const lines = ['[연습 판 설문]']
    for (const q of QUESTIONS.slice(0, 3)) if (answers[q.key]?.trim()) lines.push(`${q.ko[0]}: ${answers[q.key].trim()}`)
    if (level) lines.push(`AI 대전 난이도: ${levelName[level][0]}`)
    if (answers.more?.trim()) lines.push(`더 알고 싶은 것: ${answers.more.trim()}`)
    try {
      await submitFeedback({
        category: 'other',
        text: lines.join('\n').slice(0, FEEDBACK_TEXT_MAX),
        files: [],
        author: user ? { uid: user.uid, name: user.displayName } : null,
        canUpload: false,
      })
      onSent()
    } catch (e) {
      console.error(e)
      setError(true)
      setSending(false)
    }
  }
  const field = (q: (typeof QUESTIONS)[number]) => {
    const [label, ask] = lang === 'en' ? q.en : q.ko
    return (
      <label key={q.key} className="sim-survey-q">
        <b>{label}</b>
        <span>{ask}</span>
        <textarea rows={2} maxLength={400} value={answers[q.key] ?? ''} onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value })} />
      </label>
    )
  }
  return (
    <Modal
      title={t('궁금했던 점', 'What was unclear')}
      onClose={onClose}
      className="modal-panel-narrow"
      footer={
        <div className="sim-survey-foot">
          {error && <p className="sim-survey-error">{t('보내지 못했어요. 잠시 뒤 다시 해 주세요.', 'Could not send. Please try again.')}</p>}
          <button type="button" className="btn sim-primary" disabled={!filled || sending} onClick={() => void send()}>
            {sending ? t('보내는 중…', 'Sending…') : t('보내기', 'Send')}
          </button>
        </div>
      }
    >
      <p className="sim-help">{t('한 칸만 채워도 돼요. 답은 튜토리얼을 고치는 데 써요.', 'Fill in any of these. We use the answers to improve the tutorial.')}</p>
      <div className="sim-survey">
        {QUESTIONS.slice(0, 3).map(field)}
        <div className="sim-survey-q">
          <b>{t('AI 대전', 'AI game')}</b>
          <span>{t('AI 난이도는 어땠나요?', 'How hard was the AI?')}</span>
          <div className="sim-survey-chips" role="radiogroup">
            {(Object.keys(levelName) as Level[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={level === k} className={`sim-survey-chip ${level === k ? 'is-on' : ''}`} onClick={() => setLevel(level === k ? null : k)}>
                {lang === 'en' ? levelName[k][1] : levelName[k][0]}
              </button>
            ))}
          </div>
        </div>
        {field(QUESTIONS[3])}
      </div>
    </Modal>
  )
}
