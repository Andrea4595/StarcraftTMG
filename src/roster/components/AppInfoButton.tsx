import { useState } from 'react'
import { Megaphone } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { Tabs } from '../../components/Tabs'
import { CreditContent } from './CreditContent'
import { FeedbackTab } from './FeedbackTab'
import { useAuth } from '../../AuthContext'
import { hasUnreadReply, useMyFeedback, type FeedbackThread } from '../feedback'
import { FaqBrowserHeader, FaqBrowserList, useFaqBrowser } from '../../components/FaqModal'
import { useLang, useT } from '../../LangContext'
import { CHANGELOG, type ChangelogEntry } from '../../data/changelog'
import { readLocalPref, writeLocalPref } from '../localPrefs'
import '../changelog.css'

/** 이 기기에서 마지막으로 본 업데이트 소식의 날짜. 동기화하지 않는 화면 설정이다 */
const SEEN_STORAGE_KEY = 'tmg-changelog-seen'
const LATEST_DATE = CHANGELOG[0]?.date ?? ''

type AppInfoTab = 'faq' | 'changelog' | 'feedback' | 'credit'

function formatDate(date: string, lang: 'ko' | 'en'): string {
  const [y, m, d] = date.split('-').map(Number)
  if (lang === 'en') return new Date(y, m - 1, d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
  return `${y}년 ${m}월 ${d}일`
}

/**
 * 헤더의 '앱 정보' 버튼. FAQ, 업데이트 소식, 피드백, 크레딧을 탭으로 담은 창을 연다.
 * 마지막으로 본 뒤 새 소식이 있거나 내 피드백에 새 답변이 있으면 버튼에 점을 띄운다.
 */
export function AppInfoButton() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(() => readLocalPref(SEEN_STORAGE_KEY))
  /** 창을 연 순간의 '본 날짜'. 창을 여는 즉시 다 본 것으로 기록하지만, 무엇이 새것이었는지는 창 안에서 계속 보여 준다 */
  const [seenAtOpen, setSeenAtOpen] = useState<string | null>(null)
  const hasNew = seen === null || seen < LATEST_DATE
  const { user } = useAuth()
  const feedback = useMyFeedback(user?.uid ?? null)
  const hasReply = feedback.some(hasUnreadReply)
  const [replyAtOpen, setReplyAtOpen] = useState(false)

  const openModal = () => {
    setSeenAtOpen(seen)
    setReplyAtOpen(hasReply)
    setOpen(true)
    writeLocalPref(SEEN_STORAGE_KEY, LATEST_DATE)
    setSeen(LATEST_DATE)
  }

  const label = t('앱 정보', 'About')
  return (
    <>
      <button
        type="button"
        className="btn roster-icon-btn changelog-btn"
        onClick={openModal}
        aria-label={
          hasReply ? t('앱 정보 (피드백 새 답변 있음)', 'About (new feedback reply)') : hasNew ? t('앱 정보 (새 업데이트 소식 있음)', 'About (new updates)') : label
        }
        title={label}
      >
        <Megaphone size={17} aria-hidden="true" />
        {(hasNew || hasReply) && <span className="changelog-btn-dot" aria-hidden="true" />}
      </button>
      {open && (
        <AppInfoModal
          initialTab={replyAtOpen ? 'feedback' : seenAtOpen === null || seenAtOpen < LATEST_DATE ? 'changelog' : 'faq'}
          seenBefore={seenAtOpen}
          feedback={feedback}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function AppInfoModal({
  initialTab,
  seenBefore,
  feedback,
  onClose,
}: {
  initialTab: AppInfoTab
  seenBefore: string | null
  feedback: FeedbackThread[]
  onClose: () => void
}) {
  const t = useT()
  /** 보통은 FAQ로 열지만, 점을 보고 눌렀으면 피드백 답변 또는 업데이트 소식 탭으로 연다 */
  const [tab, setTab] = useState<AppInfoTab>(initialTab)
  const hasReply = feedback.some(hasUnreadReply)
  /** 탭을 오가도 FAQ 검색어와 펼친 문항이 남도록 상태를 여기에 둔다 */
  const faq = useFaqBrowser()
  const tabs: { id: AppInfoTab; label: string }[] = [
    { id: 'faq', label: 'FAQ' },
    { id: 'changelog', label: t('업데이트 소식', "What's new") },
    { id: 'feedback', label: t('피드백', 'Feedback') },
    { id: 'credit', label: t('크레딧', 'Credits') },
  ]

  return (
    <Modal
      title={t('앱 정보', 'About')}
      onClose={onClose}
      className="modal-panel-app-info"
      subHeader={
        <>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={tabs.map((item) => ({
              id: item.id,
              label: (
                <>
                  {item.label}
                  {item.id === 'feedback' && hasReply && <span className="app-info-tab-dot" aria-hidden="true" />}
                </>
              ),
            }))}
          />
          {tab === 'faq' && <FaqBrowserHeader faq={faq} />}
        </>
      }
    >
      {tab === 'changelog' && (
        <ChangelogList
          entries={CHANGELOG}
          seenBefore={seenBefore}
          note={t("카드 데이터가 바뀐 것은 로스터 화면의 '카드 업데이트' 상자에서 알려 드려요.", 'Card data changes are shown in each roster’s card update notice.')}
        />
      )}
      {tab === 'faq' && <FaqBrowserList faq={faq} />}
      {tab === 'feedback' && <FeedbackTab threads={feedback} />}
      {tab === 'credit' && <CreditContent />}
    </Modal>
  )
}

/** 날짜별 업데이트 소식 목록. 로스터 앱의 앱 정보 창과 시뮬레이터의 업데이트 소식 창이 같이 쓴다 */
export function ChangelogList({ entries, seenBefore, note }: { entries: ChangelogEntry[]; seenBefore: string | null; note?: string }) {
  const t = useT()
  const { lang } = useLang()
  const latest = entries[0]?.date ?? ''
  /** 처음 여는 기기는 전부가 새것이라 맨 위 날짜만 '새 소식'으로 표시한다 */
  const isNew = (date: string) => (seenBefore === null ? date === latest : date > seenBefore)

  return (
    <div className="changelog">
      {entries.map((entry) => (
        <section className="changelog-entry" key={entry.date}>
          <h3 className="changelog-date">
            {formatDate(entry.date, lang)}
            {isNew(entry.date) && <span className="changelog-new">{t('새 소식', 'New')}</span>}
          </h3>
          <ul className="changelog-items">
            {entry.items.map((item) => (
              <li key={item.ko} className={item.kind === 'points' ? 'changelog-item-points' : undefined}>
                {lang === 'en' ? item.en : item.ko}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {note && <p className="changelog-note">{note}</p>}
    </div>
  )
}
