import { useMemo } from 'react'
import type { RaceData, Roster } from '../../types'
import { Modal } from '../../components/Modal'
import { buildRosterText } from '../rosterText'
import { useLang, useT } from '../../LangContext'
import { CopyShareBox } from './CopyShareBox'

/** 로스터를 평문으로 보여주고 복사·공유하게 하는 모달. 내보내기 모달의 '텍스트로 복사' 옵션에서 띄운다 */
export function RosterTextModal({ race, roster, onClose }: { race: RaceData; roster: Roster; onClose: () => void }) {
  const t = useT()
  const { lang } = useLang()
  const text = useMemo(() => buildRosterText(race, roster, lang), [race, roster, lang])

  return (
    <Modal title={t('텍스트로 내보내기', 'Export as Text')} onClose={onClose}>
      <div className="roster-share">
        <CopyShareBox
          desc={t('메신저나 디스코드에 그대로 붙여 넣을 수 있는 글자 목록입니다.', 'A plain list you can paste into a chat or Discord.')}
          value={text}
          rows={Math.min(16, text.split('\n').length + 1)}
          fieldClassName="roster-text-export"
          copyLabel={t('텍스트 복사', 'Copy text')}
          share={{ title: roster.name }}
        />
      </div>
    </Modal>
  )
}
