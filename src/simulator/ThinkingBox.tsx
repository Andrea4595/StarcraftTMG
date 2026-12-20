import { useRef } from 'react'
import { useLang, useLocalize, useT } from '../LangContext'
import { MARKER_BASE, alive, baseDist, markerLive, unitDist, type AiPlan, type AiThinkStep, type Game, type Model } from '../engine'
import { tipReasons } from './tipReason'

/**
 * 자동 상대가 생각하는 동안 지금 무엇을 따져 보는지 보여 준다 ('자동으로 고르는 중…' 아래).
 * 단계는 aiThink가 알린다 (화면에서는 Web Worker가 보낸다): 후보 만들기 → 눈에 띄는 수 → 판 복사본에서 상대 대응까지 돌려 보기 → 결정.
 * 후보마다 붙는 한 줄 이유는 '추천'과 같은 tipReasons.
 */
export function ThinkingBox({ game, steps }: { game: Game; steps: AiThinkStep[] }) {
  const t = useT()
  const { lang } = useLang()
  const localize = useLocalize()
  const name = (uid?: string) => {
    const u = uid ? game.units.find((x) => x.uid === uid) : undefined
    return u ? localize(u.card.name) : ''
  }
  /** 이동·전개 후보끼리 구분: 옮긴 뒤 가장 가까운 적과 거리 */
  const where = (uid: string, models: Model[]): string => {
    const u = game.units.find((x) => x.uid === uid)
    if (!u || !models.length) return ''
    const moved = { ...u, models }
    let best: { n: string; d: number } | null = null
    for (const e of game.units) {
      if (e.side === u.side || !e.onField || !alive(e)) continue
      const d = unitDist(moved, e)
      if (!best || d < best.d) best = { n: localize(e.card.name), d }
    }
    if (best) return t(` · ${best.n}까지 ${Math.max(0, Math.round(best.d))}″`, ` · ${Math.max(0, Math.round(best.d))}″ from ${best.n}`)
    // 적이 아직 판에 없으면 (첫 전개) 가장 가까운 마커
    let mk: { n: number; d: number } | null = null
    for (const m of game.config.markers) {
      if (!markerLive(game, m.n)) continue
      const d = Math.min(...models.map((x) => baseDist(x, u.base, { x: m.x, y: m.y }, MARKER_BASE)))
      if (!mk || d < mk.d) mk = { n: m.n, d }
    }
    return mk ? t(` · 마커 ${mk.n}까지 ${Math.max(0, Math.round(mk.d))}″`, ` · ${Math.max(0, Math.round(mk.d))}″ from marker ${mk.n}`) : ''
  }
  const label = (p: AiPlan): string => {
    switch (p.kind) {
      case 'shoot':
        return t(`${name(p.unit)} → ${name(p.target)} 사격 (${localize(p.weapon.name)})`, `${name(p.unit)} shoots ${name(p.target)} (${localize(p.weapon.name)})`)
      case 'melee':
        return t(`${name(p.unit)} → ${name(p.target)} 근접 공격 (${localize(p.weapon.name)})`, `${name(p.unit)} fights ${name(p.target)} (${localize(p.weapon.name)})`)
      case 'charge':
        return t(`${name(p.unit)} → ${(p.targets ?? [p.target]).map(name).join('·')} 돌격`, `${name(p.unit)} charges ${(p.targets ?? [p.target]).map(name).join(' + ')}`)
      case 'move':
        return t(`${name(p.unit)} 이동`, `${name(p.unit)} moves`) + where(p.unit, p.models)
      case 'deploy':
        return t(`${name(p.unit)} 전개`, `${name(p.unit)} deploys`) + where(p.unit, p.models)
      case 'hold':
        return t(`${name(p.unit)} 위치 사수`, `${name(p.unit)} holds`)
      case 'mission':
        return t(`${name(p.unit)} 임무 행동`, `${name(p.unit)} mission action`)
      case 'ability': {
        const o = p.option
        const tg = o.target && o.target !== o.unit ? name(o.target) : ''
        return `${name(o.unit)} · ${localize(o.ability.name)}${tg ? ` → ${tg}` : ''}`
      }
      case 'pass':
        return t('패스', 'Pass')
    }
  }
  // 후보마다 왜 따져 보는지 한 줄 ('추천'과 같은 이유). 같은 후보는 한 번만 계산
  // 후보(plan 객체)는 단계마다 새로 오므로 그 객체 기준으로 기억한다
  const reasons = useRef(new WeakMap<AiPlan, string>()).current
  const why = (p: AiPlan): string => {
    let r = reasons.get(p)
    if (r === undefined) {
      try {
        const first = tipReasons(game, p, localize)[0]
        r = first ? (lang === 'en' ? first.en : first.ko) : ''
      } catch {
        r = ''
      }
      reasons.set(p, r)
    }
    return r
  }
  if (!steps.length) return null
  const last = steps[steps.length - 1]
  const scored = steps.filter((s): s is Extract<AiThinkStep, { t: 'scored' }> => s.t === 'scored')
  const cur = [...steps].reverse().find((s): s is Extract<AiThinkStep, { t: 'try' }> => s.t === 'try')
  const now = (() => {
    switch (last.t) {
      case 'plan':
        return t(`움직일 수 있는 유닛 ${last.units}개의 이동·공격·능력 후보를 만드는 중`, `Listing moves, attacks and abilities for ${last.units} unit(s)`)
      case 'options':
        return last.top.length
          ? t(`후보 ${last.count}개 중 눈에 띄는 수: ${last.top.map(label).join(', ')}`, `${last.count} options; standing out: ${last.top.map(label).join(', ')}`)
          : t(`후보 ${last.count}개를 견주는 중`, `Weighing ${last.count} options`)
      case 'try':
      case 'scored':
        return cur ? t(`(${cur.i}/${cur.of}) ${label(cur.plan)}: 판을 복사해 상대 대응까지 돌려 보는 중`, `(${cur.i}/${cur.of}) ${label(cur.plan)}: playing it out with the reply`) : ''
      case 'close':
        return t(`${label(last.a)} / ${label(last.b)} 박빙이라 몇 번 더 굴려 보는 중`, `${label(last.a)} vs ${label(last.b)} is close, rolling a few more times`)
      case 'done':
        return t(`결정: ${label(last.plan)}`, `Decided: ${label(last.plan)}`)
    }
  })()
  const nowWhy = last.t === 'done' ? why(last.plan) : (last.t === 'try' || last.t === 'scored') && cur ? why(cur.plan) : ''
  // 줄마다 같은 이유면 (뻔한 말) 줄에서는 빼고, 다르면 보인다
  const rowWhy = new Set(scored.map((s) => why(s.plan))).size > 1
  const best = scored.length ? Math.max(...scored.map((s) => s.delta)) : 0
  const fmt = (d: number) => {
    const r = Math.round(d * 10) / 10
    return `${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}`
  }
  return (
    <div className="sim-think" aria-live="polite">
      <div className={`sim-think-now ${last.t === 'done' ? 'is-done' : ''}`}>
        <span className="sim-think-line">{now}</span>
        {nowWhy && <div className="sim-think-why">{nowWhy}</div>}
      </div>
      {scored.length > 0 && (
        <>
          <div className="sim-think-head">{t('돌려 본 결과 (상대 대응 뒤 판세 변화)', 'Played out (board change after the reply)')}</div>
          <ul className="sim-think-list">
            {[...scored]
              .sort((a, b) => b.delta - a.delta)
              .slice(0, 4)
              .map((s, i) => {
                const w = rowWhy ? why(s.plan) : ''
                return (
                  <li key={i} className={s.delta === best && scored.length > 1 ? 'is-best' : ''}>
                    <span className="sim-think-plan">
                      {label(s.plan)}
                      {w && <small>{w}</small>}
                    </span>
                    <span className={`sim-think-delta ${Math.round(s.delta * 10) >= 0 ? 'is-up' : 'is-down'}`}>{fmt(s.delta)}</span>
                  </li>
                )
              })}
          </ul>
        </>
      )}
    </div>
  )
}
