import { useState } from 'react'
import { Search } from 'lucide-react'
import type { Roster } from '../../types'
import {
  BATTLEFIELD_CARDS,
  MISSION_CARDS,
  SCALE_LABEL,
  findBattlefieldCard,
  findMissionCard,
  scaleForMineralCap,
  type EngagementScale,
  type PlayerColor,
} from '../../data/scenario'
import { useLocalize, useT } from '../../LangContext'
import { useRosterStore } from '../RosterContext'
import { Modal } from '../../components/Modal'
import { BattlefieldCardView, BattlefieldMap, MissionCardView, MissionStats } from './ScenarioViews'
import { ScenarioIcon } from './scenarioIcons'
import { isUnreleasedWave } from '../../components/card/WaveBadge'

export type ScenarioKind = 'mission' | 'battlefield'

/** 카드 상세 보기 대상 */
export type ScenarioDetail = { kind: ScenarioKind; id: string }

/** 임무/전장 카드 상세 창 */
export function ScenarioDetailModal({
  detail,
  scale,
  myColor,
  onClose,
}: {
  detail: ScenarioDetail
  scale: EngagementScale
  /** 색상이 정해진 게임이면 전장 영향권에 나/상대를 표시한다 */
  myColor?: PlayerColor
  onClose: () => void
}) {
  const localize = useLocalize()
  const t = useT()
  if (detail.kind === 'mission') {
    const card = findMissionCard(detail.id)
    if (!card) return null
    return (
      <Modal title={t('임무 카드', 'Mission Card')} onClose={onClose} className="modal-panel-narrow">
        <MissionCardView card={card} scale={scale} />
      </Modal>
    )
  }
  const card = findBattlefieldCard(detail.id)
  if (!card) return null
  const other: EngagementScale = scale === 'standard' ? 'skirmish' : 'standard'
  return (
    <Modal title={t('전장 카드', 'Deployment Card')} onClose={onClose} className="modal-panel-narrow">
      <BattlefieldCardView card={card} scale={scale} myColor={myColor} />
      <div className="scenario-other-side">
        {t('뒷면', 'Other side')} ({localize(SCALE_LABEL[other])}): {localize(card.sides[other].name)}
      </div>
    </Modal>
  )
}

/**
 * 임무 또는 전장 카드 목록에서 최대 max장을 고르는 목록. 줄을 누르면 고르거나 빼고, 오른쪽 돋보기로 카드 내용을 연다.
 * 로스터 편집과 게임 준비(상대 카드 직접 고르기) 양쪽에서 쓴다.
 */
export function ScenarioPickList({
  kind,
  scale,
  selected,
  onChange,
  max = 2,
}: {
  kind: ScenarioKind
  scale: EngagementScale
  selected: string[]
  onChange: (ids: string[]) => void
  max?: number
}) {
  const localize = useLocalize()
  const t = useT()
  const [detail, setDetail] = useState<ScenarioDetail | null>(null)
  const cards =
    kind === 'mission'
      ? MISSION_CARDS.map((c) => ({ id: c.id, name: localize(c.name), wave: c.wave }))
      : BATTLEFIELD_CARDS.map((c) => ({ id: c.id, name: localize(c.sides[scale].name), wave: c.wave }))
  const full = selected.length >= max
  return (
    <>
      <ul className="scenario-pick-list">
        {cards.map((c) => {
          const on = selected.includes(c.id)
          return (
            <li key={c.id}>
              <button
                type="button"
                className={`scenario-pick-row ${on ? 'scenario-pick-row-on' : ''}`}
                disabled={!on && full && max > 1}
                aria-pressed={on}
                onClick={() =>
                  onChange(on ? selected.filter((id) => id !== c.id) : max === 1 ? [c.id] : [...selected, c.id])
                }
              >
                <span className="scenario-pick-check">{on ? '✓' : ''}</span>
                {kind === 'battlefield' && <BattlefieldMap side={findBattlefieldCard(c.id)!.sides[scale]} compact />}
                <span className="scenario-pick-main">
                  <span className="scenario-pick-name">
                    <ScenarioIcon kind={kind} id={c.id} scale={scale} />
                    {c.name}
                    {isUnreleasedWave(c.wave) && <span className="scenario-wave-badge">Wave {c.wave}</span>}
                  </span>
                  {kind === 'mission' ? (
                    <MissionStats card={findMissionCard(c.id)!} scale={scale} />
                  ) : (
                    <span className="scenario-pick-sub">
                      {t('뒷면', 'Back')}:{' '}
                      {localize(findBattlefieldCard(c.id)!.sides[scale === 'standard' ? 'skirmish' : 'standard'].name)}
                    </span>
                  )}
                </span>
              </button>
              <button
                type="button"
                className="roster-entry-detail-icon-btn scenario-pick-view"
                onClick={() => setDetail({ kind, id: c.id })}
                aria-label={t('카드 보기', 'View card')}
                title={t('카드 보기', 'View card')}
              >
                <Search size={13} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      {detail && <ScenarioDetailModal detail={detail} scale={scale} onClose={() => setDetail(null)} />}
    </>
  )
}

/** 로스터 편집 화면의 '임무·전장 카드' 칸: 게임에 가져갈 임무 카드 2장과 전장 카드 2장 */
export function ScenarioCardsSection({ roster }: { roster: Roster }) {
  const store = useRosterStore()
  const localize = useLocalize()
  const t = useT()
  const scale = scaleForMineralCap(roster.mineralCap)
  const [picker, setPicker] = useState<ScenarioKind | null>(null)
  const [detail, setDetail] = useState<ScenarioDetail | null>(null)

  const rows: { kind: ScenarioKind; label: string; ids: string[] }[] = [
    { kind: 'mission', label: t('임무 카드', 'Mission Cards'), ids: roster.missionCardIds ?? [] },
    { kind: 'battlefield', label: t('전장 카드', 'Deployment Cards'), ids: roster.battlefieldCardIds ?? [] },
  ]

  const cardName = (kind: ScenarioKind, id: string) => {
    if (kind === 'mission') {
      const c = findMissionCard(id)
      return c ? localize(c.name) : id
    }
    const c = findBattlefieldCard(id)
    return c ? localize(c.sides[scale].name) : id
  }

  return (
    <>
      <div className="roster-section-title-row scenario-roster-divider">
        <span className="roster-section-title">{t('임무·전장 카드', 'Mission & Deployment')}</span>
        <span className="scenario-scale-badge">{localize(SCALE_LABEL[scale])}</span>
      </div>
      <div className="scenario-roster-rows">
        {rows.map((row) => (
          <div key={row.kind} className="scenario-roster-row">
            <span className="scenario-roster-label">
              {row.label} <span className="scenario-roster-count">{row.ids.length}/2</span>
            </span>
            <div className="scenario-roster-chips">
              {row.ids.map((id) => (
                <span key={id} className="roster-tactical-chip roster-tactical-chip-clickable scenario-roster-chip">
                  <span
                    className="roster-tactical-chip-header"
                    role="button"
                    tabIndex={0}
                    onClick={() => setDetail({ kind: row.kind, id })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setDetail({ kind: row.kind, id })
                    }}
                  >
                    <ScenarioIcon kind={row.kind} id={id} scale={scale} size={16} />
                    {cardName(row.kind, id)}
                    <button
                      type="button"
                      className="roster-tactical-chip-remove"
                      onClick={(e) => {
                        e.stopPropagation()
                        store.setScenarioCards(
                          roster.id,
                          row.kind,
                          row.ids.filter((x) => x !== id),
                        )
                      }}
                      aria-label={t(`${cardName(row.kind, id)} 제거`, `Remove ${cardName(row.kind, id)}`)}
                    >
                      ✕
                    </button>
                  </span>
                </span>
              ))}
              {row.ids.length < 2 && (
                <button type="button" className="btn" onClick={() => setPicker(row.kind)}>
                  {t('+ 고르기', '+ Choose')}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {picker && (
        <Modal
          title={
            picker === 'mission'
              ? t('임무 카드 고르기 (2장)', 'Choose Mission Cards (2)')
              : t('전장 카드 고르기 (2장)', 'Choose Deployment Cards (2)')
          }
          onClose={() => setPicker(null)}
          className="modal-panel-narrow"
        >
          <ScenarioPickList
            kind={picker}
            scale={scale}
            selected={picker === 'mission' ? (roster.missionCardIds ?? []) : (roster.battlefieldCardIds ?? [])}
            onChange={(ids) => store.setScenarioCards(roster.id, picker, ids)}
          />
        </Modal>
      )}
      {detail && <ScenarioDetailModal detail={detail} scale={scale} onClose={() => setDetail(null)} />}
    </>
  )
}
