import type { Ability, RaceData, Roster, RosterUnitEntry, UnitCard } from '../../types'
import { Search } from 'lucide-react'
import { useRosterStore } from '../RosterContext'
import {
  FIRE_LABEL,
  abilitySelectionRefFor,
  MELEE_LABEL,
  summonSourceLabel,
  unitAbilityChipEntries,
  unitActiveAbilities,
  unitEntryMineralCost,
  unitForLabelResolver,
  unitFactionMismatch,
  unitMeleeWeaponEntries,
  unitRangedWeaponEntries,
  unitRequiredFactionCardId,
  upgradeExclusiveWith,
} from '../rosterCalc'
import { StatBoxes } from '../../components/card/StatBoxes'
import { KeywordList } from '../../components/card/KeywordText'
import { localizeTag } from '../../components/card/tagLabels'
import { useLang, useLocalize, useT } from '../../LangContext'
import { AbilityChipsRow, type AbilitySelectionRef, type UpgradeToggleRef, type WeaponSummaryInput } from './AbilityChipsRow'
import { SquadTierSelector } from './SquadTierSelector'
import { AbilitiesSection } from '../../components/card/AbilitiesSection'
import { SkullIcon, SupplyMarks } from './GameStatusPanel'
import { WaveBadge } from '../../components/card/WaveBadge'
import { CardArt } from '../../components/card/CardArt'
import { cardImageFocus, cardImageUrl } from '../../components/card/cardImages'
import { CardChangedBadge } from './RosterCardChanges'

const isNonSummaryWeapon = (a: Ability) => !(a.kind === 'weapon' && (a.phase === 'Assault' || a.phase === 'Combat'))

export function UnitEntryRow({
  race,
  roster,
  unit,
  entry,
  onShowDetail,
  onSelectAbility,
  interactive = true,
  changed = false,
}: {
  race: RaceData
  roster: Roster
  unit: UnitCard
  entry: RosterUnitEntry
  /** 이 유닛의 상세 정보를 모달로 띄운다. 유닛 이름이나 그 왼쪽 돋보기를 누르면 호출된다 */
  onShowDetail: () => void
  onSelectAbility: (ref: AbilitySelectionRef) => void
  /**
   * 기본은 로스터 편집 화면 전용 동작: 미구매 업그레이드까지 포함한 모든 능력을 가격과 함께 보여주고,
   * 스쿼드 등급을 클릭해 바꿀 수 있으며, 제거/이동 버튼이 붙는다. false를 주면 플레이 모드 화면
   * 전용 읽기 전용 모드가 된다 — 지금 실제로 켜진 능력만, 가격 없이 보여주고, 스쿼드 등급은 지금
   * 값만 강조해 보여줄 뿐 바꿀 수 없으며, 제거/이동 버튼은 아예 나오지 않는다.
   */
  interactive?: boolean
  /** 앱 업데이트로 이 유닛 카드의 내용이 바뀌었고 아직 확인하지 않았으면 true ('업데이트' 표시) */
  changed?: boolean
}) {
  const store = useRosterStore()
  const t = useT()
  const localize = useLocalize()
  const { lang } = useLang()
  const cost = unitEntryMineralCost(unit, entry)
  const requiredFactionTag = unitRequiredFactionCardId(unit)
  const forFor = unitForLabelResolver(unit, localize)
  const rangedSummary = unitRangedWeaponEntries(unit, entry, localize)
  const meleeSummary = unitMeleeWeaponEntries(unit, entry, localize)
  const weaponSummaries: WeaponSummaryInput[] = [
    { entryId: entry.id, phase: 'Assault', label: FIRE_LABEL, entries: rangedSummary },
    { entryId: entry.id, phase: 'Combat', label: MELEE_LABEL, entries: meleeSummary },
  ]

  let nonWeaponSummaryAbilities: Ability[]
  let upgradeStateFor: ((ability: Ability) => 'active' | 'inactive' | undefined) | undefined
  let costFor: ((ability: Ability) => number | undefined) | undefined
  let upgradeToggleFor: ((ability: Ability) => UpgradeToggleRef | undefined) | undefined

  if (interactive) {
    const abilityEntries = unitAbilityChipEntries(unit, entry)
    nonWeaponSummaryAbilities = abilityEntries.map((e) => e.ability).filter(isNonSummaryWeapon)

    const upgradeStateByAbility = new Map<Ability, 'active' | 'inactive'>(
      abilityEntries
        .filter((e) => e.upgradeActive !== undefined)
        .map((e) => [e.ability, e.upgradeActive ? 'active' : 'inactive']),
    )
    const upgradeCostByAbility = new Map<Ability, number>(
      abilityEntries.filter((e) => e.upgradePts !== undefined).map((e) => [e.ability, e.upgradePts as number]),
    )
    const upgradeIndexByAbility = new Map<Ability, number>(unit.upgrades.map((u, i) => [u.ability, i]))

    upgradeStateFor = (ability) => upgradeStateByAbility.get(ability)
    costFor = (ability) => upgradeCostByAbility.get(ability)
    upgradeToggleFor = (ability) => {
      const i = upgradeIndexByAbility.get(ability)
      if (i === undefined) return undefined
      return { entryId: entry.id, upgradeIndex: i, pts: unit.upgrades[i].pts, exclusiveWith: upgradeExclusiveWith(unit, i) }
    }
  } else {
    // 플레이 모드는 칩 대신 능력 전체를 펼쳐 보여주므로 칩 목록이 필요 없다
    nonWeaponSummaryAbilities = []
  }

  /** 이 유닛을 추가한 뒤 팩션 카드를 바꿔서, 태그로 요구하던 팩션 카드가 더 이상 선택돼 있지 않은 상태 */
  const factionMismatch = unitFactionMismatch(unit, roster)
  /** 다른 택티컬 카드/유닛의 능력으로 자동 소환된 유닛이면 그 출처 이름. 수동으로 추가한 유닛은 undefined */
  const summonSource = entry.summonedBy
    ? summonSourceLabel(race, entry.summonedBy, entry.unitId, localize)
    : undefined

  return (
    <div
      className={`roster-entry card-art-has-side ${interactive ? '' : 'roster-entry-play'} ${factionMismatch ? 'roster-entry-faction-mismatch' : ''} ${!interactive && entry.dead ? 'roster-entry-dead' : ''}`}
    >
      <CardArt src={cardImageUrl(unit.id)} focus={cardImageFocus(unit.id)} className="card-art-side" />
      <div className="roster-entry-header">
        <div className="roster-entry-title">
          {/* 편집 화면: 이름 왼쪽 돋보기(또는 이름)를 누르면 유닛 상세. 게임 화면 창은 제목에 이름이 있어 여기서는 뺀다 */}
          {interactive && (
            <>
              <button
                type="button"
                className="roster-entry-detail-icon-btn"
                onClick={onShowDetail}
                aria-label={t('유닛 상세', 'Unit details')}
                title={t('유닛 상세', 'Unit details')}
              >
                <Search size={13} strokeWidth={2.4} aria-hidden="true" />
              </button>
              <button type="button" className="roster-entry-name roster-entry-name-btn" onClick={onShowDetail}>
                {localize(unit.name)}
              </button>
            </>
          )}
          {unit.isUnique && <span className="card-unique-badge">{lang === 'en' ? 'UNIQUE' : '유일'}</span>}
          <WaveBadge wave={unit.wave} />
          {changed && <CardChangedBadge />}
          {requiredFactionTag && <span className="card-faction-badge">{localizeTag(requiredFactionTag, lang)}</span>}
          <span className="roster-entry-tags">
            <KeywordList keywords={unit.tags.filter((t) => t.name !== 'Unique' && t.name !== requiredFactionTag)} />
          </span>
        </div>
        <div className="roster-entry-meta">
          <StatBoxes unit={unit} />
        </div>
        {/* 비용은 편집 화면에서만, 제거 버튼 왼쪽에 오른쪽 정렬 (게임 중에는 필요 없다). 소환 유닛은 비용 대신 출처 */}
        {interactive && (
          <span className="roster-entry-header-cost">
            {summonSource ? (
              <span className="roster-entry-summon-source">{summonSource}</span>
            ) : (
              <span className="roster-entry-cost">{cost}</span>
            )}
          </span>
        )}
        {interactive && !entry.summonedBy && (
          <button
            type="button"
            className="btn btn-danger roster-entry-remove"
            onClick={() => store.removeUnitEntry(roster.id, entry.id)}
            aria-label={t('제거', 'Remove')}
          >
            ✕
          </button>
        )}
      </div>

      {/* 플레이 모드의 스쿼드 줄(PlaySquadRow)은 유닛 창 맨 밑에 고정으로 따로 붙는다 */}
      {interactive && (
        <div className="roster-entry-squad-row">
          <SquadTierSelector roster={roster} unit={unit} entry={entry} interactive />
        </div>
      )}

      {interactive ? (
        <AbilityChipsRow
          abilities={nonWeaponSummaryAbilities}
          weaponSummaries={weaponSummaries}
          sourceId={unit.id}
          sourceLabel={localize(unit.name)}
          unitType={unit.type}
          entryId={entry.id}
          onSelectAbility={onSelectAbility}
          localize={localize}
          upgradeStateFor={upgradeStateFor}
          costFor={costFor}
          forFor={forFor}
          upgradeToggleFor={upgradeToggleFor}
          onToggleUpgrade={(u) => store.toggleUnitUpgrade(roster.id, u.entryId, u.upgradeIndex, u.exclusiveWith)}
          resourceLabel={race.resourceLabel.abbr}
        />
      ) : (
        /* 플레이 모드: 칩 대신 유닛 상세 모달처럼 지금 적용된 능력·무기를 페이즈별로 모두 펼쳐 보여준다 */
        <div className="game-card game-card-flat roster-entry-play-abilities">
          <AbilitiesSection
            unit={unit}
            abilities={unitActiveAbilities(unit, entry)}
            forNameOf={forFor}
            resourceLabel={race.resourceLabel.abbr}
            onSelectAbility={(ability) =>
              onSelectAbility(
                abilitySelectionRefFor(unit, ability, {
                  sourceId: unit.id,
                  sourceLabel: localize(unit.name),
                  unitType: unit.type,
                  entryId: entry.id,
                  localize,
                  interactive: false,
                }),
              )
            }
            showRelated={false}
            bare
          />
        </div>
      )}
    </div>
  )
}

/**
 * 플레이 모드의 스쿼드 줄. 상태마다 필요한 버튼만 보여준다.
 * - 예비 병력: 가로로 꽉 찬 [투입 □□] 버튼 하나. 투입하면 깔리는 서플라이를 보여주고, 모델을 잃은 채 복귀했으면
 *   잃은 만큼 ×를 붙인다(□×).
 * - 투입: 지금 등급 칩(로스터 등급부터 줄어드는 순서) · 사망 · 예비 병력으로 복귀.
 * - 사망: 가로로 꽉 찬 [사망] 버튼 하나. 다시 누르면 사망을 취소하고 예비 병력으로 돌아간다.
 */
export function PlaySquadRow({ roster, unit, entry }: { roster: Roster; unit: UnitCard; entry: RosterUnitEntry }) {
  const store = useRosterStore()
  const t = useT()

  if (entry.dead) {
    return (
      <div className="roster-entry-squad-row">
        <button
          type="button"
          className="roster-entry-dead-btn roster-entry-dead-btn-active roster-entry-play-wide-btn"
          aria-pressed
          onClick={() => store.toggleUnitDead(roster.id, entry.id)}
        >
          {t('파괴됨 (눌러서 취소)', 'Destroyed (tap to undo)')}
        </button>
      </div>
    )
  }

  if (entry.spawnedTierIndex === undefined) {
    const rosterSupply = unit.squad[entry.squadTierIndex]?.supply ?? 0
    const reserveTier = entry.reserveTierIndex !== undefined ? unit.squad[entry.reserveTierIndex] : undefined
    const supply = reserveTier ? Math.min(reserveTier.supply, rosterSupply) : rosterSupply
    return (
      <div className="roster-entry-squad-row">
        <button
          type="button"
          className="roster-entry-deploy-btn roster-entry-play-wide-btn"
          onClick={() => store.deployUnit(roster.id, entry.id)}
        >
          {t('전개', 'Deploy')}
          <SupplyMarks status="reserve" supply={supply} lost={rosterSupply - supply} />
        </button>
      </div>
    )
  }

  return (
    <div className="roster-entry-squad-row roster-entry-squad-row-deployed">
      <SquadTierSelector roster={roster} unit={unit} entry={entry} interactive={false} />
      {/* 사망·복귀는 스쿼드 칩이 많은 유닛(저글링 등)도 폰에서 한 줄에 들어가도록 글자 대신 아이콘으로 보여준다 */}
      <button
        type="button"
        className="roster-entry-dead-btn roster-entry-icon-btn"
        aria-pressed={false}
        aria-label={t('파괴', 'Destroyed')}
        title={t('파괴', 'Destroyed')}
        onClick={() => store.toggleUnitDead(roster.id, entry.id)}
      >
        <SkullIcon />
      </button>
      {/* 예비 병력으로 복귀: 전장을 떠날 뿐 파괴된 게 아니라서, 잃은 모델은 그대로 기억한다 */}
      <button
        type="button"
        className="roster-entry-return-btn roster-entry-icon-btn"
        aria-label={t('예비 병력으로 복귀', 'Return to reserve')}
        title={t('예비 병력으로 복귀', 'Return to reserve')}
        onClick={() => store.returnUnitToReserve(roster.id, entry.id)}
      >
        <ReturnIcon />
      </button>
    </div>
  )
}

/** '예비 병력으로 복귀' 버튼 아이콘: 왼쪽으로 꺾여 돌아가는 화살표 */
function ReturnIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 3.5 2.5 7 6 10.5" />
      <path d="M2.5 7h7a4 4 0 0 1 0 8H8" />
    </svg>
  )
}
