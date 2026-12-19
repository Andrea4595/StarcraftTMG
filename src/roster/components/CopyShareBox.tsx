import { useState, type ReactNode } from 'react'
import { useT } from '../../LangContext'

/**
 * 내보낼 글(링크·텍스트·시드)을 보여 주고 '복사'·'공유' 버튼을 붙인 상자.
 * 링크 공유, 텍스트로 내보내기, 다른 빌더용 시드 창이 함께 쓴다.
 */
export function CopyShareBox({
  desc,
  value,
  rows,
  copyLabel,
  share,
  fieldClassName,
}: {
  desc: ReactNode
  value: string
  /** 있으면 여러 줄 칸(textarea), 없으면 한 줄 칸 */
  rows?: number
  copyLabel: string
  /** 있으면 휴대폰 공유 시트 버튼을 붙인다. url이면 링크로, 아니면 글로 넘긴다 */
  share?: { title: string; asUrl?: boolean }
  fieldClassName?: string
}) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const canShare = !!share && typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch (err) {
      console.error(err)
    }
  }

  const doShare = async () => {
    if (!share) return
    try {
      await navigator.share(share.asUrl ? { title: share.title, url: value } : { title: share.title, text: value })
    } catch (err) {
      // 사용자가 공유 시트를 취소한 경우 등은 조용히 무시한다
      if ((err as Error)?.name !== 'AbortError') console.error(err)
    }
  }

  const fieldClass = `roster-share-url ${fieldClassName ?? ''}`
  return (
    <>
      <p className="roster-share-desc">{desc}</p>
      {rows ? (
        <textarea className={fieldClass} readOnly rows={rows} value={value} onFocus={(e) => e.currentTarget.select()} />
      ) : (
        <input className={fieldClass} readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
      )}
      <div className="roster-export-result-actions">
        <button type="button" className="btn" onClick={copy}>
          {copied ? t('복사됨 ✓', 'Copied ✓') : copyLabel}
        </button>
        {canShare && (
          <button type="button" className="btn" onClick={doShare}>
            {t('공유', 'Share')}
          </button>
        )}
      </div>
    </>
  )
}
