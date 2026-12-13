import { useState } from 'react'
import { Megaphone } from 'lucide-react'
import { Modal } from './Modal'
import { useLang, useT } from '../../LangContext'
import { CHANGELOG } from '../../data/changelog'
import { readLocalPref, writeLocalPref } from '../localPrefs'
import '../changelog.css'

/** 이 기기에서 마지막으로 본 업데이트 소식의 날짜. 동기화하지 않는 화면 설정이다 */
const SEEN_STORAGE_KEY = 'tmg-changelog-seen'
const LATEST_DATE = CHANGELOG[0]?.date ?? ''

function formatDate(date: string, lang: 'ko' | 'en'): string {
  const [y, m, d] = date.split('-').map(Number)
  if (lang === 'en') return new Date(y, m - 1, d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
  return `${y}년 ${m}월 ${d}일`
}

/** 헤더의 '앱 업데이트 소식' 버튼. 마지막으로 본 뒤 새 소식이 있으면 점을 띄운다 */
export function ChangelogButton() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(() => readLocalPref(SEEN_STORAGE_KEY))
  /** 창을 연 순간의 '본 날짜'. 창을 여는 즉시 다 본 것으로 기록하지만, 무엇이 새것이었는지는 창 안에서 계속 보여 준다 */
  const [seenAtOpen, setSeenAtOpen] = useState<string | null>(null)
  const hasNew = seen === null || seen < LATEST_DATE

  const openModal = () => {
    setSeenAtOpen(seen)
    setOpen(true)
    writeLocalPref(SEEN_STORAGE_KEY, LATEST_DATE)
    setSeen(LATEST_DATE)
  }

  const label = t('앱 업데이트 소식', "What's new")
  return (
    <>
      <button
        type="button"
        className="btn roster-icon-btn changelog-btn"
        onClick={openModal}
        aria-label={hasNew ? t('앱 업데이트 소식 (새 소식 있음)', "What's new (new updates)") : label}
        title={label}
      >
        <Megaphone size={17} aria-hidden="true" />
        {hasNew && <span className="changelog-btn-dot" aria-hidden="true" />}
      </button>
      {open && <ChangelogModal seenBefore={seenAtOpen} onClose={() => setOpen(false)} />}
    </>
  )
}

function ChangelogModal({ seenBefore, onClose }: { seenBefore: string | null; onClose: () => void }) {
  const t = useT()
  const { lang } = useLang()
  /** 처음 여는 기기는 전부가 새것이라 맨 위 날짜만 '새 소식'으로 표시한다 */
  const isNew = (date: string) => (seenBefore === null ? date === LATEST_DATE : date > seenBefore)

  return (
    <Modal title={t('앱 업데이트 소식', "What's new")} onClose={onClose} className="modal-panel-narrow">
      <div className="changelog">
        {CHANGELOG.map((entry) => (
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
        <p className="changelog-note">
          {t("카드 데이터가 바뀐 것은 로스터 화면의 '카드 업데이트' 상자에서 알려 드려요.", 'Card data changes are shown in each roster’s card update notice.')}
        </p>
      </div>
    </Modal>
  )
}
