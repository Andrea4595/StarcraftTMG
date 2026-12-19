import { useEffect } from 'react'
import { useRosterStore } from '../RosterContext'
import { useT } from '../../LangContext'
import { dismissTopToast, showTopToast } from '../../components/TopToast'

/** 이 시간 동안 되돌리기를 띄워 둔다 */
const UNDO_MS = 7000
const UNDO_KEY = 'roster-undo'

/** 로스터를 지운 직후 화면 위쪽 알림(TopToast)으로 '되돌리기'를 잠깐 띄운다. 그리는 건 알림이 하므로 이 컴포넌트는 아무것도 그리지 않는다 */
export function RosterUndoToast() {
  const store = useRosterStore()
  const t = useT()
  const deleted = store.lastDeleted

  useEffect(() => {
    if (!deleted) {
      // 되돌렸거나 다른 곳에서 치웠으면 알림도 닫는다
      dismissTopToast(UNDO_KEY)
      return
    }
    // 알림에 넘기는 함수들은 지금 렌더의 것: undoDelete는 지금 지운 로스터를 되살린다
    showTopToast({
      key: UNDO_KEY,
      lines: [t(`'${deleted.name}' 삭제됨`, `Deleted '${deleted.name}'`)],
      action: { label: t('되돌리기', 'Undo'), onClick: store.undoDelete },
      ms: UNDO_MS,
      onClose: store.dismissDeleted,
    })
    // 지운 로스터가 바뀔 때만 다시 띄운다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleted])

  return null
}
