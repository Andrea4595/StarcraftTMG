import { useEffect, useState } from 'react'
import type { Roster } from '../../types'
import { Modal } from '../../components/Modal'
import { buildShareUrl } from '../rosterShare'
import { useT } from '../../LangContext'

type ShareState =
  | { phase: 'generating' }
  | { phase: 'ready'; url: string; copied: boolean }
  | { phase: 'error' }

/**
 * 이 로스터를 그대로 담은 링크를 만들어 보여주는 모달. 받은 사람이 링크를 열면 앱이 자동으로 로스터를 추가한다.
 * 내보내기 모달(RosterExportButton)의 '로스터 링크 공유' 옵션에서 띄운다.
 */
export function RosterShareModal({ roster, onClose }: { roster: Roster; onClose: () => void }) {
  const [state, setState] = useState<ShareState>({ phase: 'generating' })
  const t = useT()

  useEffect(() => {
    let cancelled = false
    buildShareUrl(roster)
      .then((url) => {
        if (!cancelled) setState({ phase: 'ready', url, copied: false })
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setState({ phase: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [roster])

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setState({ phase: 'ready', url, copied: true })
    } catch (err) {
      console.error(err)
    }
  }

  const share = async (url: string) => {
    try {
      await navigator.share({ title: roster.name, url })
    } catch (err) {
      // 사용자가 공유 시트를 취소한 경우 등은 조용히 무시한다
      if ((err as Error)?.name !== 'AbortError') console.error(err)
    }
  }

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  return (
    <Modal title={t('로스터 공유', 'Share Roster')} onClose={onClose}>
      {state.phase === 'generating' && <div className="roster-export-status">{t('링크를 만드는 중입니다...', 'Creating link...')}</div>}
      {state.phase === 'error' && (
        <div className="roster-export-status roster-export-status-error">
          {t('링크 생성에 실패했습니다. 다시 시도해주세요.', 'Failed to create the link. Please try again.')}
        </div>
      )}
      {state.phase === 'ready' && (
        <div className="roster-share">
          <p className="roster-share-desc">
            {t(
              `이 링크를 받은 사람이 열면 '${roster.name}' 로스터가 그 사람의 앱에 자동으로 추가됩니다.`,
              `Anyone who opens this link will have the '${roster.name}' roster added to their app automatically.`,
            )}
          </p>
          <input
            className="roster-share-url"
            readOnly
            value={state.url}
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="roster-export-result-actions">
            <button type="button" className="btn" onClick={() => copy(state.url)}>
              {state.copied ? t('복사됨 ✓', 'Copied ✓') : t('링크 복사', 'Copy link')}
            </button>
            {canShare && (
              <button type="button" className="btn" onClick={() => share(state.url)}>
                {t('공유', 'Share')}
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
