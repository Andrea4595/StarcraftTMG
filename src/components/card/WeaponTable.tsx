import type { WeaponProfile } from '../../types'
import './weaponCount.css'
import { Stepper } from '../Stepper'
import { KeywordList } from './KeywordText'
import { useLang, useLocalize, useT } from '../../LangContext'
import { localizeTag } from './tagLabels'
import { WEAPON_HEADERS, forLine } from './gameTerms'
import { RelatedAbilities, type RelatedAbilityTarget } from './RelatedAbilities'


/** 사거리 칸. 시뮬레이터에서 능력이 사거리를 무시하게 하면(연계 타격·폭격) 사거리를 999로 바꿔 두므로 '무시'로 보인다 */
function rangeText(rng: number | 'E', lang: 'ko' | 'en'): string | number {
  return rng === 999 ? (lang === 'ko' ? '무시' : 'Ignored') : rng
}

export interface WeaponRow {
  weapon: WeaponProfile
  /** 이 무기가 대체/강화하는 기본 무기 이름. 없으면 FOR 줄 자체를 표시하지 않는다 */
  for?: string
  /** 업그레이드로 제공되는 무기일 때만 지정 (미네랄 비용 표시) */
  ptsLabel?: string
  /** 지정하면 PTS 셀이 이 업그레이드를 켜고 끄는 버튼이 된다 */
  interactive?: {
    active: boolean
    onToggle: () => void
    /** '원하는 모형만' 업그레이드가 켜져 있을 때 고른 모형 수 (수 조절 버튼) */
    count?: { value: number; max: number; onChange: (n: number) => void }
  }
  /** 다른 활성화된 업그레이드가 이 무기를 대체해 봉인했음을 표시. 선택되지 못한 업그레이드와 같은 스타일로 어둡게 표시한다 */
  sealed?: boolean
  /** 일부 모형만 다른 무기로 바꿔 든 기본 무기일 때, 아직 이 무기를 든 모형 수 (예: 야생 변이 3기 → 소총 3기) */
  carriers?: number
  /** 이 무기를 이름으로 언급(강화)하는, 같은 유닛의 다른 어빌리티 */
  referencedBy?: RelatedAbilityTarget[]
  /** 지정하면 행 전체를 눌러 이 콜백을 호출한다 (연관 어빌리티 목록에 무기 스탯을 요약해서 보여줄 때만 쓴다) */
  onClick?: () => void
  /**
   * 연관 어빌리티 목록에 무기 스탯을 요약해서 보여줄 때만 true. FOR 줄과 (재귀 방지를 위해) 강화
   * 목록을 생략해 군더더기를 줄인다.
   */
  compact?: boolean
  /**
   * 지정하면 마우스를 올리면 true, 벗어나면 false를 알린다 (시뮬레이터: 판에 사거리 표시).
   * 터치는 탭할 때마다 켜고 끈다 (hoverOn이 지금 켜져 있는지). 안의 버튼(키워드 칩 등)을 누른 탭은 무시
   */
  onHover?: (on: boolean) => void
  /** onHover로 켜져 있으면 true: 그 무기 줄을 강조한다 */
  hoverOn?: boolean
}

export function WeaponTable({ rows }: { rows: WeaponRow[] }) {
  const localize = useLocalize()
  const { lang } = useLang()
  const h = (k: keyof typeof WEAPON_HEADERS) => WEAPON_HEADERS[k][lang]
  const t = useT()
  const showPts = rows.some((r) => r.ptsLabel !== undefined)
  /** 고른 모형 수 조절 버튼 (이름 아래에 붙는다) */
  const countStepper = (row: WeaponRow) => {
    const c = row.interactive?.count
    if (!c) {
      if (row.carriers === undefined) return null
      return (
        <div className="card-weapon-count">
          <span className="card-weapon-count-label">{t('드는 모형', 'Models')}</span>
          <span className="card-weapon-count-fixed">{row.carriers}</span>
        </div>
      )
    }
    const name = localize(row.weapon.name)
    return (
      <div className="card-weapon-count" onClick={(e) => e.stopPropagation()}>
        <span className="card-weapon-count-label">{t('고른 모형', 'Models')}</span>
        <Stepper
          size="sm"
          value={c.value}
          min={1}
          max={c.max}
          onChange={c.onChange}
          label={t(`${name} 고른 모형`, `Models with ${name}`)}
          display={
            <>
              {c.value}
              <span className="card-weapon-count-max">/ {c.max}</span>
            </>
          }
        />
      </div>
    )
  }
  const columnCount = 9 + (showPts ? 1 : 0)
  return (
    <div className="card-weapon-table-wrap">
    <table className="card-weapon-table">
      <thead className="card-weapon-thead">
        <tr>
          <th className="card-weapon-name-col">{h('name')}</th>
          <th>{h('rng')}</th>
          <th>{h('tgt')}</th>
          <th>{h('roa')}</th>
          <th>{h('hit')}</th>
          <th>{h('surge')}</th>
          <th>{h('sdie')}</th>
          <th>{h('dmg')}</th>
          <th className="card-weapon-keyword-col">{h('keyword')}</th>
          {showPts && <th className="card-weapon-pts-col">PTS</th>}
        </tr>
      </thead>
      <tbody>
        {rows.flatMap((row, i) => {
          const hasRelated = !row.compact && (row.referencedBy?.length ?? 0) > 0
          const hasKeywords = row.weapon.stat.keyword.length > 0
          const showFor = !row.compact && row.for !== undefined
          const rowClass = (extra: string[]) =>
            [
              (row.interactive && !row.interactive.active) || row.sealed ? 'card-weapon-row-dim' : '',
              row.onClick ? 'card-weapon-row-clickable' : '',
              row.onHover ? 'card-weapon-row-hoverable' : '',
              row.hoverOn ? 'card-weapon-row-hover-on' : '',
              ...extra,
            ]
              .filter(Boolean)
              .join(' ')
          /*
            좁은 폭(.card-weapon-table-wrap 컨테이너 쿼리)에서만 보이는 이름 줄과 열 제목 줄. 넓은
            폭에서는 숨고 대신 메인 행의 NAME 칸과 표 맨 위 머리글이 보인다. 좁은 폭에서는 무기마다
            이름 아래에 열 제목을 붙여, 무기가 여러 개여도 각 수치가 무엇인지 바로 읽히게 한다
          */
          const pts =
            row.ptsLabel === undefined ? (
              ''
            ) : row.interactive ? (
              <button
                type="button"
                className={`card-pts-badge card-pts-toggle ${row.interactive.active ? 'card-pts-toggle-active' : ''}`}
                onClick={row.interactive.onToggle}
              >
                {row.ptsLabel}
              </button>
            ) : (
              row.ptsLabel
            )
          const hoverProps = row.onHover
            ? {
                onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && row.onHover!(true),
                onPointerLeave: (e: React.PointerEvent) => e.pointerType === 'mouse' && row.onHover!(false),
                onPointerUp: (e: React.PointerEvent) => {
                  if (e.pointerType === 'mouse' || (e.target as HTMLElement).closest('button')) return
                  row.onHover!(!row.hoverOn)
                },
              }
            : {}
          const nameRow = (
            <tr key={`row-${i}-name`} className={rowClass(['card-weapon-stack-name-row'])} onClick={row.onClick} {...hoverProps}>
              <td colSpan={columnCount}>
                <span className="card-weapon-name">{localize(row.weapon.name)}</span>
                {showFor && <span className="card-weapon-for">{forLine(row.for ?? '', lang)}</span>}
                {row.ptsLabel !== undefined && <span className="card-weapon-stack-pts">{pts}</span>}
              </td>
            </tr>
          )
          const labelRow = (
            <tr key={`row-${i}-labels`} className={rowClass(['card-weapon-stack-label-row'])} onClick={row.onClick} {...hoverProps}>
              <td className="card-weapon-name-col" />
              <td>{h('rng')}</td>
              <td>{h('tgt')}</td>
              <td>{h('roa')}</td>
              <td>{h('hit')}</td>
              <td className="card-weapon-surge-col">{h('surge')}</td>
              <td>{h('sdie')}</td>
              <td>{h('dmg')}</td>
              <td className="card-weapon-keyword-col" />
              {showPts && <td className="card-weapon-pts-col" />}
            </tr>
          )
          const mainRow = (
            <tr
              key={`row-${i}`}
              className={rowClass([
                'card-weapon-main-row',
                hasRelated ? 'card-weapon-row-has-related' : '',
                hasKeywords ? 'card-weapon-row-has-keywords' : '',
              ])}
              onClick={row.onClick}
              {...hoverProps}
            >
              <td className="card-weapon-name-col">
                <div className="card-weapon-name">{localize(row.weapon.name)}</div>
                {showFor && <div className="card-weapon-for">{forLine(row.for ?? '', lang)}</div>}
              </td>
              <td>{rangeText(row.weapon.stat.rng, lang)}</td>
              <td>{localizeTag(row.weapon.stat.tgt, lang)}</td>
              <td>{row.weapon.stat.roa}</td>
              <td>{row.weapon.stat.hit}</td>
              <td className="card-weapon-surge-col">
                {row.weapon.stat.surge.length > 0
                  ? row.weapon.stat.surge.map((s) => localizeTag(s, lang)).join(', ')
                  : '-'}
              </td>
              <td>{row.weapon.stat.sDie}</td>
              <td>{row.weapon.stat.dmg}</td>
              <td className="card-weapon-keyword-col">
                <KeywordList keywords={row.weapon.stat.keyword} chips />
              </td>
              {showPts && <td className="card-weapon-pts-col">{pts}</td>}
            </tr>
          )
          /* 좁은 폭에서만 보이는 키워드 줄 (키워드가 있을 때만, 오른쪽 정렬) */
          const keywordRow = hasKeywords && (
            <tr
              key={`row-${i}-keywords`}
              className={rowClass(['card-weapon-stack-keyword-row', hasRelated ? 'card-weapon-row-has-related' : ''])}
              onClick={row.onClick}
              {...hoverProps}
            >
              <td colSpan={columnCount}>
                <KeywordList keywords={row.weapon.stat.keyword} chips />
              </td>
            </tr>
          )
          /* 고른 모형 수 조절 줄: 무기 스탯 아래에 붙는다 (넓은 폭·좁은 폭 모두) */
          const countRow = (row.interactive?.count || row.carriers !== undefined) && (
            <tr key={`row-${i}-count`} className={rowClass(['card-weapon-count-row', hasRelated ? 'card-weapon-row-has-related' : ''])}>
              <td colSpan={columnCount}>{countStepper(row)}</td>
            </tr>
          )
          const weaponRows = [nameRow, labelRow, mainRow, ...(keywordRow ? [keywordRow] : []), ...(countRow ? [countRow] : [])]
          if (!hasRelated) return weaponRows
          return [
            ...weaponRows,
            <tr key={`row-${i}-related`} className="card-weapon-related-row">
              <td colSpan={columnCount}>
                <div className="card-weapon-related-fit">
                  <RelatedAbilities items={row.referencedBy ?? []} />
                </div>
              </td>
            </tr>,
          ]
        })}
      </tbody>
    </table>
    </div>
  )
}
