import { useMemo, useState } from 'react'
import type { RaceData, Roster } from '../../types'
import { Modal } from '../../components/Modal'
import { buildRosterText } from '../rosterText'
import { useLang, useT } from '../../LangContext'

/** 로스터를 평문으로 보여주고 복사·공유하게 하는 모달. 내보내기 모달의 '텍스트로 복사' 옵션에서 띄운다 */
export function RosterTextModal({ race, roster, onClose }: { race: RaceData; roster: Roster; onClose: () => void }) {
  const t = useT()
  const { lang } = useLang()
  const text = useMemo(() => buildRosterText(race, roster, lang), [race, roster, lang])
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch (err) {
      console.error(err)
    }
  }

  const share = async () => {
    try {
      await navigator.share({ title: roster.name, text })
    } catch (err) {
      // 사용자가 공유 시트를 취소한 경우 등은 조용히 무시한다
      if ((err as Error)?.name !== 'AbortError') console.error(err)
    }
  }

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  return (
    <Modal title={t('텍스트로 내보내기', 'Export as Text')} onClose={onClose}>
      <div className="roster-share">
        <p className="roster-share-desc">
          {t('메신저나 디스코드에 그대로 붙여 넣을 수 있는 글자 목록입니다.', 'A plain list you can paste into a chat or Discord.')}
        </p>
        <textarea
          className="roster-share-url roster-text-export"
          readOnly
          rows={Math.min(16, text.split('\n').length + 1)}
          value={text}
          onFocus={(e) => e.currentTarget.select()}
        />
        <div className="roster-export-result-actions">
          <button type="button" className="btn" onClick={copy}>
            {copied ? t('복사됨 ✓', 'Copied ✓') : t('텍스트 복사', 'Copy text')}
          </button>
          {canShare && (
            <button type="button" className="btn" onClick={share}>
              {t('공유', 'Share')}
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
