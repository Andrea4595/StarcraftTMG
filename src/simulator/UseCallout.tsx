/**
 * 상대(AI·친구)가 반응형 능력·카드 능력을 쓴 순간 판 위에 잠깐 뜨는 작은 창.
 * 누가 무엇을 썼는지, 효과 한 줄, 소모된 전술 카드(살짝 눕고 어두워지는 모습).
 */
import { useEffect, useRef } from 'react'
import type { HitShow, UseShow } from '../engine'
import { useT } from '../LangContext'

/** onOk가 있으면 '확인' 버튼을 눌러야 넘어간다 (사람이 두는 판). 없으면 잠깐 떴다 저절로 사라진다 (AI끼리 구경) */
export function UseCallout({ use, sideName, onOk }: { use: UseShow; sideName: string; onOk?: () => void }) {
  const t = useT()
  const okRef = useRef<HTMLButtonElement>(null)
  // PC: 바로 Enter로 넘길 수 있게 (화면은 움직이지 않게)
  useEffect(() => {
    okRef.current?.focus({ preventScroll: true })
  }, [])
  const source = t(use.source.ko, use.source.en)
  const name = t(use.name.ko, use.name.en)
  return (
    <div className={`sim-use-callout sim-use-${use.side} ${onOk ? 'has-ok' : ''}`} role="status" aria-live="polite">
      {use.spent.length > 0 && (
        <span className="sim-use-cards" aria-hidden="true">
          {use.spent.map((c, i) => (
            <span key={c.key} className="sim-use-card" style={{ animationDelay: `${450 + i * 150}ms` }}>
              <span className="sim-use-card-name">{t(c.name.ko, c.name.en)}</span>
            </span>
          ))}
        </span>
      )}
      <span className="sim-use-body">
        <span className="sim-use-head">
          <span className="sim-use-kind">{use.kind === 'reaction' ? t('반응', 'Reaction') : use.kind === 'card' ? t('카드', 'Card') : t('능력', 'Ability')}</span>
          <b>
            {sideName} · {source === name ? name : `${source} · ${name}`}
          </b>
        </span>
        <span className="sim-use-summary">{t(use.summary.ko, use.summary.en)}</span>
        {use.spent.length > 0 && (
          <span className="sim-use-spent">
            {t('소모', 'Exhausted')}: {use.spent.map((c) => t(c.name.ko, c.name.en)).join(', ')}
          </span>
        )}
      </span>
      {onOk && (
        <button ref={okRef} type="button" className="sim-use-ok" onClick={onOk}>
          {t('확인', 'OK')}
        </button>
      )}
    </div>
  )
}

const PHASE_KO: Record<string, [string, string]> = { movement: ['이동', 'Movement'], assault: ['공세', 'Assault'], combat: ['전투', 'Combat'] }

/**
 * 공격 굴림이 아닌 명중·피해 (단계 끝 추적 미사일·사이오닉 폭풍·부식성 담즙, 능력·카드·토큰).
 * 주사위 창이 없으니 누가 무엇으로 누구를 맞혔는지, 굴린 뒤엔 결과까지 판 위에 잠깐 띄운다.
 */
export function HitCallout({ hit, src, target, sideName }: { hit: HitShow; src: string | null; target: string; sideName: string | null }) {
  const t = useT()
  const label = t(hit.label.ko, hit.label.en)
  const ph = hit.phaseEnd ? PHASE_KO[hit.phaseEnd] : null
  const kind = ph ? t(`${ph[0]} 단계 끝`, `End of ${ph[1]}`) : t('피해', 'Damage')
  const res = hit.stage === 'result'
  const what = hit.x !== undefined ? t(`명중 ${hit.x}(${hit.dmg})`, `HITS ${hit.x} (${hit.dmg})`) : t(`피해 ${hit.dmg}`, `${hit.dmg} damage`)
  const out = !res
    ? t(`${target}에 ${what}`, `${what} on ${target}`)
    : `${hit.detail ? `${t(hit.detail.ko, hit.detail.en)} → ` : ''}${
        hit.destroyed
          ? t(`${target} 파괴`, `${target} destroyed`)
          : hit.total
            ? t(`${target} 피해 ${hit.total}${hit.removed ? `, ${hit.removed}기 제거` : ''}`, `${target} takes ${hit.total}${hit.removed ? `, ${hit.removed} removed` : ''}`)
            : t(`${target} 피해 없음`, `${target} takes no damage`)
      }`
  return (
    <div className={`sim-use-callout sim-hit-callout ${hit.side ? `sim-use-${hit.side}` : ''} ${res && (hit.destroyed || hit.removed) ? 'is-kill' : ''}`} role="status" aria-live="polite">
      <span className="sim-use-body">
        <span className="sim-use-head">
          <span className={`sim-use-kind ${ph ? 'is-phase-end' : ''}`}>{kind}</span>
          <b>{[sideName, src, label].filter(Boolean).join(' · ')}</b>
        </span>
        <span className="sim-use-summary">{out}</span>
      </span>
    </div>
  )
}
