import { Fragment, type ReactNode } from 'react'
import type { Game } from '../engine/types'
import type { RuleAbility } from '../types/card'
import { RACE_DATA } from './races'
import { Modal } from '../roster/components/Modal'
import { RuleAbilityBlock } from '../components/card/RuleAbilityBlock'
import { PhaseBadge } from '../components/card/PhaseBadge'
import { phaseLabel } from '../components/card/gameTerms'
import { useLang } from '../LangContext'

/** 알림 글 속에서 눌러 볼 수 있는 능력 하나: 어느 카드(유닛·전술 카드)의 것인지까지 */
export interface TermHit {
  ability: RuleAbility
  source: { ko: string; en: string }
  res: string
}

/** 이 게임에 나온 유닛·전술 카드의 능력 이름 목록 (긴 이름 먼저: '도약'보다 '도약 공격'을 먼저 찾게) */
export function termIndex(g: Game, lang: string): { name: string; hit: TermHit }[] {
  const resOf = (race: string) => RACE_DATA.find((r) => r.race === race)?.resourceLabel.abbr ?? 'CP'
  const out = new Map<string, TermHit>()
  const add = (a: RuleAbility, source: { ko: string; en: string }, res: string) => {
    const name = (lang === 'en' ? a.name.en : a.name.ko || a.name.en).trim()
    if (name.length >= 2 && !out.has(name)) out.set(name, { ability: a, source, res })
  }
  for (const u of g.units) for (const a of u.card.abilities) if (a.kind === 'rule') add(a, u.card.name, resOf(g.config.players[u.side].race))
  for (const s of ['A', 'B'] as const) for (const c of g.cards?.[s] ?? []) for (const a of c.card.cardAbilities) add(a, c.card.name, resOf(g.config.players[s].race))
  return [...out.entries()].map(([name, hit]) => ({ name, hit })).sort((p, q) => q.name.length - p.name.length)
}

/** 글 속 능력 이름을 초록 밑줄 버튼으로 바꾼다. 누르면 onOpen */
export function linkTerms(text: string, index: { name: string; hit: TermHit }[], onOpen: (h: TermHit) => void): ReactNode {
  const parts: ReactNode[] = []
  let rest = text
  let k = 0
  while (rest) {
    let best: { at: number; name: string; hit: TermHit } | null = null
    for (const t of index) {
      const at = rest.indexOf(t.name)
      if (at >= 0 && (!best || at < best.at)) best = { at, ...t }
    }
    if (!best) break
    if (best.at > 0) parts.push(<Fragment key={k++}>{rest.slice(0, best.at)}</Fragment>)
    const hit = best.hit
    parts.push(
      <button
        key={k++}
        type="button"
        className="sim-term-link"
        onClick={(e) => {
          e.stopPropagation()
          onOpen(hit)
        }}
      >
        {best.name}
      </button>,
    )
    rest = rest.slice(best.at + best.name.length)
  }
  if (rest) parts.push(<Fragment key={k++}>{rest}</Fragment>)
  return parts
}

/** 알림에서 누른 능력의 카드 글 */
export function TermModal({ hit, onClose }: { hit: TermHit; onClose: () => void }) {
  const { lang } = useLang()
  const { ability } = hit
  return (
    <Modal title={lang === 'en' ? hit.source.en : hit.source.ko} onClose={onClose} className="modal-panel-narrow">
      <div className="game-card">
        <div className="card-phase-header">
          <PhaseBadge phase={ability.phase} />
          {phaseLabel(ability.phase, lang)}
        </div>
        <div className="card-phase-body card-ability-detail-body">
          <RuleAbilityBlock ability={ability} resourceLabel={hit.res} />
        </div>
      </div>
    </Modal>
  )
}
