import { useEffect, type CSSProperties } from 'react'
import { useRosterStore } from '../RosterContext'
import { useT } from '../../LangContext'

/** 이 시간 동안 되돌리기를 띄워 둔다 */
const UNDO_MS = 7000

/** 로스터를 지운 직후 화면 아래에 잠깐 뜨는 '되돌리기' 안내 */
export function RosterUndoToast() {
  const store = useRosterStore()
  const t = useT()
  const deleted = store.lastDeleted
  const { dismissDeleted } = store

  useEffect(() => {
    if (!deleted) return
    const timer = window.setTimeout(dismissDeleted, UNDO_MS)
    return () => window.clearTimeout(timer)
    // dismissDeleted는 매 렌더마다 새로 만들어지지만 하는 일은 같다. 지운 로스터가 바뀔 때만 타이머를 다시 건다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleted])

  if (!deleted) return null
  return (
    <div className="roster-undo-toast" role="status">
      <span className="roster-undo-toast-text">
        {t(`'${deleted.name}' 삭제됨`, `Deleted '${deleted.name}'`)}
      </span>
      <button type="button" className="roster-undo-toast-btn" onClick={store.undoDelete}>
        {/* 되돌릴 수 있는 남은 시간. 지운 로스터가 바뀌면 key로 새로 그려 처음부터 다시 줄어든다 */}
        <svg
          key={deleted.rosters[0].id}
          className="roster-undo-ring"
          viewBox="0 0 20 20"
          aria-hidden="true"
          style={{ '--undo-ms': `${UNDO_MS}ms` } as CSSProperties}
        >
          <circle className="roster-undo-ring-track" cx="10" cy="10" r="8" />
          <circle className="roster-undo-ring-fill" cx="10" cy="10" r="8" pathLength={100} />
        </svg>
        {t('되돌리기', 'Undo')}
      </button>
    </div>
  )
}
