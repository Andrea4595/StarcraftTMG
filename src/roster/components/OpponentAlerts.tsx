import { useMemo, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { RaceData, Roster } from '../../types'
import { useLang, useLocalize, useT } from '../../LangContext'
import { PhaseBadge } from '../../components/card/PhaseBadge'
import { phaseLabel } from '../../components/card/gameTerms'
import { Modal } from './Modal'
import { TimingEffectList } from './RoundGuideModal'
import { opponentAlerts, type OpponentReaction } from '../opponentAlerts'
import type { RoundTiming } from '../roundTimingEffects'
import '../roundGuide.css'
import '../opponentAlerts.css'

const TIMING_LABEL: Record<RoundTiming, [ko: string, en: string]> = {
  start: ['라운드 시작 시', 'Start of the Round'],
  movementEnd: ['이동 단계 종료 시', 'End of the Movement Phase'],
  assaultEnd: ['공세 단계 종료 시', 'End of the Assault Phase'],
  end: ['라운드 종료 시', 'End of the Round'],
}

/** 반응형 능력 한 줄. 누르면 능력 전문이 펼쳐진다 */
function ReactionRow({ item, resource }: { item: OpponentReaction; resource: string }) {
  const localize = useLocalize()
  const t = useT()
  const [open, setOpen] = useState(false)
  const kindLabel = item.kind === 'card' ? t('전술 카드', 'Tactical card') : t('유닛', 'Unit')
  return (
    <li className={`round-guide-mine-item round-guide-mine-${item.kind}`}>
      <button type="button" className="opp-alert-row" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="round-guide-mine-name">
          <span className="round-guide-mine-source" title={kindLabel}>
            {localize(item.source)}
          </span>
          {item.count > 1 && <span className="round-guide-mine-count">×{item.count}</span>}
          <span className="round-guide-mine-ability">{localize(item.ability.name)}</span>
        </span>
        {item.ability.cost !== 0 && (
          <span className="opp-alert-cost">
            {item.ability.cost} {resource}
          </span>
        )}
        <span className={`opp-alert-chevron ${open ? 'is-open' : ''}`} aria-hidden>
          ›
        </span>
      </button>
      {open && <div className="round-guide-mine-text">{localize(item.ability.rule)}</div>}
    </li>
  )
}

/**
 * 상대 로스터에서 내가 알아 둘 것만 모은 창: 반응형 능력(단계별), 라운드·단계 시점 효과, 은신·잠복·공중 유닛.
 * 파괴된 상대 유닛은 빠진다
 */
export function OpponentAlertsModal({
  race,
  roster,
  mine = false,
  onClose,
}: {
  race: RaceData
  roster: Roster
  /** 내 로스터의 것을 볼 때. 제목과 설명만 다르다 */
  mine?: boolean
  onClose: () => void
}) {
  const t = useT()
  const localize = useLocalize()
  const { lang } = useLang()
  const alerts = useMemo(() => opponentAlerts(race, roster), [race, roster])
  const resource = race.resourceLabel.abbr

  return (
    <Modal
      title={mine ? t('내 주의 포인트', 'My reminders') : t('상대 주의 포인트', 'Opponent watch-outs')}
      onClose={onClose}
      className="modal-panel-narrow"
    >
      <p className="opp-alert-desc">
        {mine
          ? t(
              `${roster.name}에서 상대 차례에 쓸 수 있거나 라운드 중 따로 처리할 것만 모았어요. 파괴된 유닛은 빠집니다.`,
              `What ${roster.name} can use on your opponent's turn or must resolve at set times. Destroyed units are left out.`,
            )
          : t(
              `${roster.name}에서 내 차례에 끼어들거나 라운드 중 따로 일어나는 것만 모았어요. 파괴된 유닛은 빠집니다.`,
              `What ${roster.name} can do on your turn or at set times in the round. Destroyed units are left out.`,
            )}
      </p>
      {alerts.total === 0 && <div className="game-ref-empty">{t('따로 알아 둘 것이 없습니다.', 'Nothing to watch out for.')}</div>}

      {alerts.reactions.length > 0 && (
        <section className="opp-alert-section">
          <h3 className="opp-alert-heading">
            {t('반응형 능력', 'Reactions')}
            <span className="opp-alert-sub">
              {mine ? t('상대 차례에 쓸 수 있어요', "Usable on your opponent's turn") : t('내 차례에 끼어들 수 있어요', 'Can interrupt your turn')}
            </span>
          </h3>
          {alerts.reactions.map((g) => (
            <div key={g.phase} className="opp-alert-group">
              <div className="opp-alert-group-title">
                <PhaseBadge phase={g.phase} tone="reaction" />
                {phaseLabel(g.phase, lang)}
              </div>
              <ul className="round-guide-mine-list">
                {g.items.map((r) => (
                  <ReactionRow key={r.key} item={r} resource={resource} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {alerts.timing.length > 0 && (
        <section className="opp-alert-section">
          <h3 className="opp-alert-heading">{t('시점 효과', 'Timed effects')}</h3>
          {alerts.timing.map((g) => (
            <div key={g.timing} className="opp-alert-group">
              <div className="opp-alert-group-title">{t(...TIMING_LABEL[g.timing])}</div>
              <TimingEffectList effects={g.items} />
            </div>
          ))}
        </section>
      )}

      {alerts.stealth.length > 0 && (
        <section className="opp-alert-section">
          <h3 className="opp-alert-heading">
            {t('은신·잠복·공중', 'Hidden, Burrowed, Flying')}
            <span className="opp-alert-sub">
              {mine ? t('상대 원거리 공격을 피하기 좋아요', 'Harder for ranged attacks to target') : t('원거리 공격 대상이 제한돼요', 'Limits your ranged targets')}
            </span>
          </h3>
          <ul className="round-guide-mine-list">
            {alerts.stealth.map((s) => (
              <li key={s.key} className="round-guide-mine-item round-guide-mine-unit">
                <div className="round-guide-mine-name">
                  <span className="round-guide-mine-source">{localize(s.source)}</span>
                  {s.count > 1 && <span className="round-guide-mine-count">×{s.count}</span>}
                  {s.flying && <span className="opp-alert-tag">{t('공중', 'Flying')}</span>}
                  {s.stealthAbilities.map((n) => (
                    <span key={n.en} className="opp-alert-tag">
                      {localize(n)}
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Modal>
  )
}

/**
 * 주의(⚠) 아이콘 버튼. 누르면 주의 포인트 창을 연다. 알아 둘 것이 없으면 숨긴다.
 * 상대 표시 옆에는 상대 로스터의 것을, 플레이 화면 머리줄(mine)에는 내 로스터의 것을 띄운다
 */
export function OpponentAlertsButton({ race, roster, mine = false }: { race: RaceData; roster: Roster; mine?: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const total = useMemo(() => opponentAlerts(race, roster).total, [race, roster])
  if (total === 0) return null
  const label = mine ? t('내 주의 포인트', 'My reminders') : t('상대 주의 포인트', 'Opponent watch-outs')
  return (
    <>
      <button
        type="button"
        className={mine ? 'btn my-alert-button' : 'btn opp-alert-button'}
        onClick={() => setOpen(true)}
        title={label}
        aria-label={label}
      >
        <TriangleAlert size={18} strokeWidth={2} aria-hidden />
      </button>
      {open && <OpponentAlertsModal race={race} roster={roster} mine={mine} onClose={() => setOpen(false)} />}
    </>
  )
}
