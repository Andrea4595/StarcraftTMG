import { useState } from 'react'
import { ThumbsDown, ThumbsUp } from 'lucide-react'
import { useT } from '../LangContext'
import type { AiVote } from './aiRating'

/**
 * 추천 카드·'방금' 띠 아래 한 줄: 👍👎를 누르면 코멘트 칸(선택)이 열리고, 보내면 판 상황과 함께 남긴다.
 * 같은 수에는 한 번만 (보낸 뒤에는 고맙다는 말만).
 */
export function AiRate({ label, onSend }: { label: string; onSend: (vote: AiVote, comment: string) => Promise<void> }) {
  const t = useT()
  const [vote, setVote] = useState<AiVote | null>(null)
  const [comment, setComment] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  if (state === 'sent')
    return (
      <div className="sim-rate sim-rate-done" role="status">
        {t('고마워요! AI를 고치는 데 쓸게요', 'Thanks! This helps improve the AI')}
      </div>
    )
  const send = async () => {
    if (!vote) return
    setState('sending')
    try {
      await onSend(vote, comment)
      setState('sent')
    } catch {
      setState('error')
    }
  }
  return (
    <div className="sim-rate">
      <div className="sim-rate-row">
        <span className="sim-rate-label">{label}</span>
        <button type="button" className={`sim-rate-btn ${vote === 'up' ? 'on' : ''}`} aria-pressed={vote === 'up'} aria-label={t('좋아요', 'Good')} onClick={() => setVote('up')}>
          <ThumbsUp size={15} aria-hidden />
        </button>
        <button type="button" className={`sim-rate-btn ${vote === 'down' ? 'on' : ''}`} aria-pressed={vote === 'down'} aria-label={t('별로예요', 'Bad')} onClick={() => setVote('down')}>
          <ThumbsDown size={15} aria-hidden />
        </button>
      </div>
      {vote && (
        <div className="sim-rate-form">
          <textarea
            className="sim-rate-input"
            rows={2}
            maxLength={1500}
            value={comment}
            placeholder={vote === 'up' ? t('어떤 점이 좋았나요? (선택)', 'What was good? (optional)') : t('어떻게 두는 게 나았을까요? (선택)', 'What would have been better? (optional)')}
            onChange={(e) => setComment(e.target.value)}
            // 판 단축키(Esc 등)로 새지 않게
            onKeyDown={(e) => e.stopPropagation()}
          />
          <div className="sim-rate-actions">
            {state === 'error' && <span className="sim-rate-err">{t('못 보냈어요. 다시 눌러 주세요', 'Could not send. Try again')}</span>}
            <button type="button" className="btn" onClick={() => { setVote(null); setComment(''); setState('idle') }}>
              {t('취소', 'Cancel')}
            </button>
            <button type="button" className="btn sim-primary" disabled={state === 'sending'} onClick={() => void send()}>
              {state === 'sending' ? t('보내는 중…', 'Sending…') : t('보내기', 'Send')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
