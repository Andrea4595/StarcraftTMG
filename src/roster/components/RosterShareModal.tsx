import { useEffect, useState } from 'react'
import type { Roster } from '../../types'
import { Modal } from '../../components/Modal'
import { buildShareUrl } from '../rosterShare'
import { useT } from '../../LangContext'
import { CopyShareBox } from './CopyShareBox'

type ShareState =
  | { phase: 'generating' }
  | { phase: 'ready'; url: string }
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
        if (!cancelled) setState({ phase: 'ready', url })
      })
      .catch((err) => {
        console.error(err)
        if (!cancelled) setState({ phase: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [roster])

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
          <CopyShareBox
            desc={t(
              `이 링크를 받은 사람이 열면 '${roster.name}' 로스터가 그 사람의 앱에 자동으로 추가됩니다.`,
              `Anyone who opens this link will have the '${roster.name}' roster added to their app automatically.`,
            )}
            value={state.url}
            copyLabel={t('링크 복사', 'Copy link')}
            share={{ title: roster.name, asUrl: true }}
          />
        </div>
      )}
    </Modal>
  )
}
