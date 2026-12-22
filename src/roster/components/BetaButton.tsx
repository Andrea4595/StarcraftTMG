import { useState } from 'react'
import { BookOpen, FlaskConical } from 'lucide-react'
import type { ReactNode } from 'react'
import { Modal } from '../../components/Modal'
import { useT } from '../../LangContext'
import { readLocalPref, writeLocalPref } from '../localPrefs'
import '../beta.css'

/** 이 기기에서 마지막으로 본 베타 기능 목록의 id들. 새 항목이 생기면 버튼에 점을 띄운다 */
const SEEN_STORAGE_KEY = 'tmg-beta-seen'

interface BetaFeature {
  id: string
  title: { ko: string; en: string }
  /** 설명. {tutorial} 자리에는 시뮬레이터의 튜토리얼 버튼 모양(책 아이콘 + 글자)이 들어간다 */
  desc: { ko: string; en: string }
  href: string
}

/** 베타로 먼저 공개하는 기능. 정식으로 들어가면 여기서 빼고 업데이트 소식에 적는다 */
const BETA_FEATURES: BetaFeature[] = [
  {
    id: 'simulator',
    title: { ko: '규칙 엔진 시뮬레이터', en: 'Rules engine simulator' },
    desc: {
      ko: "내 로스터로 AI와 실제 규칙대로 한 판 둬요. 링크를 보내 사람끼리 두는 멀티 대전도 있지만, 시뮬레이터 안에서도 아직 실험 중인 기능이에요. 처음이면 위쪽 {tutorial}부터 해 보세요.",
      en: "Play a full game by the rules against the AI with your roster. Multiplayer by link is there too, but it is still experimental even within the simulator. New? Start with {tutorial} at the top.",
    },
    href: `${import.meta.env.BASE_URL}engine/`,
  },
]

/** 설명 글의 {tutorial}을 튜토리얼 버튼 모양으로 바꾼다 */
function renderDesc(text: string, tutorialLabel: string): ReactNode {
  const [before, after] = text.split('{tutorial}')
  if (after === undefined) return text
  return (
    <>
      {before}
      <span className="beta-inline-btn">
        <BookOpen size={13} aria-hidden="true" />
        {tutorialLabel}
      </span>
      {after}
    </>
  )
}

const ALL_IDS = BETA_FEATURES.map((f) => f.id).join(',')

/** 헤더의 '베타 기능' 버튼. 아직 만드는 중인 기능을 모아 보여 주는 창을 연다 */
export function BetaButton() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(() => readLocalPref(SEEN_STORAGE_KEY))
  const seenIds = new Set((seen ?? '').split(','))
  const hasNew = BETA_FEATURES.some((f) => !seenIds.has(f.id))

  const openModal = () => {
    setOpen(true)
    writeLocalPref(SEEN_STORAGE_KEY, ALL_IDS)
    setSeen(ALL_IDS)
  }

  const label = t('베타 기능', 'Beta features')
  return (
    <>
      <button
        type="button"
        className="btn roster-icon-btn changelog-btn"
        onClick={openModal}
        aria-label={hasNew ? t('베타 기능 (새 기능 있음)', 'Beta features (new)') : label}
        title={label}
      >
        <FlaskConical size={17} aria-hidden="true" />
        {hasNew && <span className="changelog-btn-dot" aria-hidden="true" />}
      </button>
      {open && (
        <Modal title={label} onClose={() => setOpen(false)}>
          <div className="beta">
            <p className="beta-intro">
              {t(
                '아직 만들고 있는 기능을 먼저 써 볼 수 있어요. 규칙이 틀리거나 불편한 점이 있으면 앱 정보 › 피드백으로 알려 주세요. 기능은 예고 없이 바뀌거나 빠질 수 있어요.',
                'Try features that are still being built. If a rule is wrong or something is awkward, tell us in About › Feedback. Features may change or go away without notice.',
              )}
            </p>
            {BETA_FEATURES.map((f) => (
              <section className="beta-item" key={f.id}>
                <div className="beta-item-text">
                  <h3 className="beta-item-title">
                    {t(f.title.ko, f.title.en)}
                    <span className="beta-tag">beta</span>
                  </h3>
                  <p className="beta-item-desc">{renderDesc(t(f.desc.ko, f.desc.en), t('튜토리얼', 'Tutorial'))}</p>
                </div>
                <a className="btn beta-open" href={f.href}>
                  {t('열기', 'Open')}
                </a>
              </section>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
