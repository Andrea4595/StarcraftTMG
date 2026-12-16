import { useMemo, useState } from 'react'
import { Modal } from '../../roster/components/Modal'
import { UNIT_TYPE_COLORS } from '../../roster/unitTypeColor'
import { useLang, useLocalize, useT } from '../../LangContext'
import { phaseLabel, raceNameLabel, unitTypeLabel } from './gameTerms'
import { PhaseBadge } from './PhaseBadge'
import { UnitCardView } from './UnitCardView'
import { TacticalCardView } from './TacticalCardView'
import { indexedCardKey, type AbilityHit, type IndexedCard } from './cardIndex'
import { WeaponTable } from './WeaponTable'
import { RuleAbilityBlock } from './RuleAbilityBlock'
import './keywordCards.css'

/** 이보다 많으면 처음엔 접어 두고 '보기' 버튼으로 편다. 정의와 FAQ를 밀어내지 않도록 */
const COLLAPSE_OVER = 12

export interface CardListRow {
  item: IndexedCard
  /** 카드 이름 아래 작은 글씨로 붙는, 이 카드 안에서 나오는 자리 설명 */
  detail?: string
}

/** 카드 하나를 읽기 전용으로 띄우는 창. 키워드·능력 창 위에 쌓인다 */
export function IndexedCardModal({ item, onClose }: { item: IndexedCard; onClose: () => void }) {
  const localize = useLocalize()
  return (
    <Modal title={localize(item.card.name)} onClose={onClose} className="modal-panel-narrow">
      {item.kind === 'unit' ? (
        <UnitCardView unit={item.card} resourceLabel={item.race.resourceLabel.abbr} />
      ) : (
        <TacticalCardView card={item.card} resourceLabel={item.race.resourceLabel} isFactionCard={item.isFactionCard} />
      )}
    </Modal>
  )
}

function cardKindLabel(item: IndexedCard, lang: 'ko' | 'en'): { text: string; color?: string } {
  if (item.kind === 'unit') return { text: unitTypeLabel(item.card.type, lang), color: UNIT_TYPE_COLORS[item.card.type] }
  if (item.isFactionCard) return { text: lang === 'en' ? 'Faction' : '진영' }
  return { text: lang === 'en' ? 'Tactical' : '전술' }
}

/**
 * 종족별로 묶은 카드 목록. 행을 누르면 그 카드 상세가 위에 뜬다.
 * 키워드 창의 '나오는 카드'와 능력 창의 '가진 카드'가 함께 쓴다.
 */
export function CardHolderList({
  title,
  rows,
  hideCount = false,
  collapsed = false,
}: {
  title: string
  rows: CardListRow[]
  /** 한 장뿐인 목록처럼 개수가 의미 없을 때 */
  hideCount?: boolean
  /** 장수와 상관없이 처음엔 접어 둔다 (제목 앞 ▶ 를 눌러 펼친다) */
  collapsed?: boolean
}) {
  const { lang } = useLang()
  const localize = useLocalize()
  /** 접어 두는 목록이면 제목 자체가 ▶/▼ 펼치기 버튼이 된다 */
  const collapsible = collapsed || rows.length > COLLAPSE_OVER
  const [expanded, setExpanded] = useState(!collapsible)
  const [open, setOpen] = useState<IndexedCard | null>(null)

  const byRace = useMemo(() => {
    const groups: { raceName: string; rows: CardListRow[] }[] = []
    for (const row of rows) {
      const name = row.item.race.race
      let group = groups.find((g) => g.raceName === name)
      if (!group) {
        group = { raceName: name, rows: [] }
        groups.push(group)
      }
      group.rows.push(row)
    }
    return groups
  }, [rows])

  if (rows.length === 0) return null

  return (
    <section className="card-holders">
      {collapsible ? (
        <h3 className="faq-linked-title card-holders-title">
          <button
            type="button"
            className="card-holders-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            <span className="card-holders-arrow" aria-hidden>
              {expanded ? '▼' : '▶'}
            </span>
            {title} {!hideCount && <span className="card-holders-count">{rows.length}</span>}
          </button>
        </h3>
      ) : (
        <h3 className="faq-linked-title card-holders-title">
          {title} {!hideCount && <span className="card-holders-count">{rows.length}</span>}
        </h3>
      )}
      {!expanded ? null : (
        byRace.map((group) => (
          <div key={group.raceName} className="card-holders-race">
            <div className="card-holders-race-name">{raceNameLabel(group.raceName, lang)}</div>
            <ul className="card-holders-list">
              {group.rows.map((row) => {
                const kind = cardKindLabel(row.item, lang)
                return (
                  <li key={indexedCardKey(row.item)}>
                    <button type="button" className="card-holders-row" onClick={() => setOpen(row.item)}>
                      <span className="card-holders-kind" style={kind.color ? { color: kind.color } : undefined}>
                        {kind.text}
                      </span>
                      <span className="card-holders-text">
                        <span className="card-holders-name">{localize(row.item.card.name)}</span>
                        {row.detail && <span className="card-holders-detail">{row.detail}</span>}
                      </span>
                      <span className="card-holders-chevron" aria-hidden>
                        ›
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))
      )}
      {open && <IndexedCardModal item={open} onClose={() => setOpen(null)} />}
    </section>
  )
}

/**
 * 상단 검색에서 고른 카드 하나의 능력·무기. 로스터·플레이 화면의 능력 상세 창(AbilityDetailModal)과
 * 같은 모양으로 그린다 (.game-card 안이라야 키워드 색 등 카드 스타일이 먹는다). 아래 행을 누르면 그 카드 전체를 본다.
 */
export function AbilityHitModal({ hit, onClose }: { hit: AbilityHit; onClose: () => void }) {
  const localize = useLocalize()
  const { lang } = useLang()
  const t = useT()
  const { ability, item, upgrade } = hit
  const unitType = item.kind === 'unit' ? item.card.type : undefined
  return (
    <Modal
      title={
        <span className="modal-title-row">
          <span className="modal-source-badge" style={{ color: unitType ? UNIT_TYPE_COLORS[unitType] : '#f0b429' }}>
            {unitType ? (lang === 'en' ? 'UNIT' : '유닛') : lang === 'en' ? 'TACTICAL' : '전술'}
          </span>
          {localize(item.card.name)}
        </span>
      }
      onClose={onClose}
      className="modal-panel-narrow"
    >
      <div className="game-card">
        <div className="card-phase-header">
          <PhaseBadge phase={ability.phase} />
          {phaseLabel(ability.phase, lang)}
        </div>
        <div className="card-phase-body card-ability-detail-body">
          {ability.kind === 'weapon' ? (
            <WeaponTable rows={[{ weapon: ability }]} />
          ) : (
            <RuleAbilityBlock ability={ability} resourceLabel={item.race.resourceLabel.abbr} />
          )}
        </div>
      </div>
      <CardHolderList
        title={t('카드', 'Card')}
        rows={[{ item, detail: upgrade ? t('업그레이드', 'Upgrade') : undefined }]}
        hideCount
      />
    </Modal>
  )
}
