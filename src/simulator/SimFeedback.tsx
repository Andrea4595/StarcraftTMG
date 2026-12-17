import { useAuth } from '../AuthContext'
import { useT } from '../LangContext'
import { Modal } from '../roster/components/Modal'
import { FeedbackTab } from '../roster/components/FeedbackTab'
import { useMyFeedback } from '../roster/feedback'

/** 설정 메뉴의 '제보하기': 로스터 앱의 피드백 탭을 그대로 띄운다 (같은 feedback/ 모음) */
export function SimFeedbackModal({ onClose }: { onClose: () => void }) {
  const t = useT()
  const { user } = useAuth()
  const threads = useMyFeedback(user?.uid ?? null)
  return (
    <Modal title={t('제보하기', 'Send feedback')} onClose={onClose} className="modal-panel-narrow">
      <FeedbackTab threads={threads} />
    </Modal>
  )
}
