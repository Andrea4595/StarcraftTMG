import { useState } from 'react'
import { Modal } from './Modal'
import { useT } from '../../LangContext'

/** Document/credit.txt의 내용을 그대로 옮김 */
const CREDIT_ITEMS: { label: [string, string]; value: [string, string] }[] = [
  { label: ['제작', 'Created by'], value: ['세탁기', '세탁기'] },
  { label: ['룰 한글 번역', 'Korean rules translation'], value: ['자원이 부족합니다 (마로카니, 런빌드카, Kms, 사이엔)', '자원이 부족합니다 (마로카니, 런빌드카, Kms, 사이엔)'] },
  { label: ['이전 번역', 'Previous translation'], value: ['정의진 (이전 버전까지 함께해주셨습니다)', '정의진 (contributed through earlier versions)'] },
  { label: ['폰트', 'Font'], value: ['Pretendard', 'Pretendard'] },
  { label: ['문의', 'Contact'], value: ['4595jmg@gmail.com', '4595jmg@gmail.com'] },
]

export function CreditButton() {
  const [open, setOpen] = useState(false)
  const t = useT()

  return (
    <>
      <button
        type="button"
        className="btn roster-icon-btn"
        onClick={() => setOpen(true)}
        aria-label={t('크레딧', 'Credits')}
        title={t('크레딧', 'Credits')}
      >
        <span className="roster-icon roster-icon-credit" aria-hidden="true" />
      </button>

      {open && (
        <Modal title={t('크레딧', 'Credits')} onClose={() => setOpen(false)} className="modal-panel-narrow">
          <div className="credit-modal">
            <p className="credit-modal-notice">
              {t(
                '이 앱은 Archon Studio가 Blizzard Entertainment의 IP로 제작한 스타크래프트 미니어처 게임에 대한 팬심으로 만든 비공식 팬 프로젝트이며,',
                'This app is an unofficial fan project made out of love for the StarCraft miniatures game produced by Archon Studio under Blizzard Entertainment’s IP,',
              )}
              <br />
              {t(
                '두 회사와는 무관하게 비영리 목적으로만 운영됩니다.',
                'is not affiliated with either company, and is run on a non-commercial basis only.',
              )}
            </p>
            <dl className="credit-modal-list">
              {CREDIT_ITEMS.map((item) => (
                <div className="credit-modal-item" key={item.label[0]}>
                  <dt>{t(...item.label)}</dt>
                  <dd>{t(...item.value)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Modal>
      )}
    </>
  )
}
