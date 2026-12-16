import { useEffect, useRef, useState } from 'react'
import { DieFace } from '../roster/components/DiceHelperModal'
import { WeaponTable } from '../components/card/WeaponTable'
import { StatBoxes } from '../components/card/StatBoxes'
import { localizeTag } from '../components/card/tagLabels'
import { RuleRefButton } from '../components/RuleRefButton'
import { useLang, useLocalize, useT } from '../LangContext'
import { josa, particle } from '../korean'
import { getUnit, type AttackRoll, type Game } from '../engine'
import '../roster/components/diceHelper.css'

const ROLL_MS = 750
/** 앞 단계 주사위를 옮기는 애니메이션 시간 */
const CARRY_MS = 750

/** 굴리는 동안 눈이 계속 바뀌다가 멈추는 주사위 한 줄. 멈추면 큰 눈부터 정렬한다 */
function RollingRow({ values, tone, dimBelow, still, delay = 0 }: { values: number[]; tone?: 'def' | 'surge'; dimBelow?: number; still?: boolean; delay?: number }) {
  const [rolling, setRolling] = useState(!still)
  /** 앞 단계 주사위가 옮겨지는 동안은 굴리기 전 '?'로 둔다 */
  const [waiting, setWaiting] = useState(!still && delay > 0)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (still) return
    let iv = 0
    const start = window.setTimeout(() => {
      setWaiting(false)
      iv = window.setInterval(() => setTick((n) => n + 1), 70)
    }, delay)
    const to = window.setTimeout(() => {
      setRolling(false)
      window.clearInterval(iv)
    }, delay + ROLL_MS)
    return () => {
      window.clearTimeout(start)
      window.clearInterval(iv)
      window.clearTimeout(to)
    }
  }, [still, delay])
  const shown = rolling ? values.map((_, i) => ((tick * 7 + i * 3) % 6) + 1) : [...values].sort((a, b) => b - a)
  if (waiting)
    return (
      <div className="sim-dice-row">
        {values.map((_, i) => (
          <span key={i} className={`sim-die ${tone ? `sim-die-${tone}` : ''} is-blank`}>
            <span className="sim-die-q">?</span>
          </span>
        ))}
      </div>
    )
  return (
    <div className="sim-dice-row">
      {shown.map((v, i) => (
        <span
          key={i}
          className={`sim-die ${tone ? `sim-die-${tone}` : ''} ${rolling ? 'is-rolling' : ''} ${!rolling && dimBelow !== undefined && v < dimBelow ? 'is-miss' : ''}`}
        >
          <DieFace value={v} />
        </span>
      ))}
    </div>
  )
}

function Dice({ values, tone, blank, fly }: { values: number[]; tone?: 'def' | 'surge'; blank?: boolean; fly?: boolean }) {
  return (
    <div className="sim-dice-row">
      {values.map((v, i) => (
        <span
          key={i}
          className={`sim-die ${tone ? `sim-die-${tone}` : ''} ${blank ? 'is-blank' : ''} ${fly ? 'is-fly' : ''}`}
          style={fly ? { animationDelay: `${i * 45}ms` } : undefined}
        >
          {blank ? <span className="sim-die-q">?</span> : <DieFace value={v} />}
        </span>
      ))}
    </div>
  )
}

function Bin({ tone, title, note, children }: { tone: 'miss' | 'ok' | 'dmg' | 'save' | 'next'; title: string; note?: string; children?: React.ReactNode }) {
  return (
    <div className={`sim-bin sim-bin-${tone}`}>
      <div className="sim-bin-head">
        <b>{title}</b>
        {note && <span>{note}</span>}
      </div>
      {children}
    </div>
  )
}

type Fate = 'stay' | 'drop' | 'up' | 'held' | 'down'
interface CarryDie {
  v: number
  tone?: 'def' | 'surge'
  fate: Fate
}

/**
 * 단계를 넘어갈 때 앞 단계 주사위가 어디로 가는지 짧게 보여 준다.
 * 버리는 주사위는 아래 '버림' 칸으로 내리고(drop), 방어를 건너뛰는 주사위는 위로 밀어 두고(up, held),
 * 피해가 되는 주사위는 한 줄로 모은다(down).
 */
function Carry({
  dice,
  label,
  still,
  roll,
}: {
  dice: CarryDie[]
  label: string
  still: boolean
  /** 옮긴 뒤 이 칸에서 바로 굴릴 주사위. keep은 굴리지 않고 옆에 남겨 두는 주사위(따로 빼 둔 상성 피해) */
  roll?: { values: number[]; tone?: 'def' | 'surge'; keep: CarryDie[]; label: string }
}) {
  const t = useT()
  const hasRoll = !!roll
  const [rolling, setRolling] = useState(still && hasRoll)
  useEffect(() => {
    if (still || !hasRoll) return
    const to = window.setTimeout(() => setRolling(true), CARRY_MS)
    return () => window.clearTimeout(to)
  }, [still, hasRoll])
  if (!dice.length && !roll) return null
  if (still && !roll) return null
  const kept = dice.filter((d) => d.fate !== 'drop')
  const dropped = dice.filter((d) => d.fate === 'drop')
  const discard = dropped.length > 0 && (
    <div className="sim-carry-discard">
      <span className="sim-carry-discard-label">{t('버림', 'Discard')}</span>
      <div className="sim-dice-row">
        {dropped.map((d, i) => (
          <span key={i} className={`sim-die ${d.tone ? `sim-die-${d.tone}` : ''} ${still ? 'is-dropped' : 'sim-carry-drop'}`} style={still ? undefined : { animationDelay: `${150 + Math.min(i, 8) * 20}ms` }}>
            <DieFace value={d.v} />
          </span>
        ))}
      </div>
      <span className="sim-carry-discard-note">{t(`${dropped.length}개를 버려요`, `${dropped.length} discarded`)}</span>
    </div>
  )
  if (roll && (still || rolling))
    return (
      <div className="sim-carry">
        <span className="sim-carry-label">{roll.label}</span>
        <div className="sim-dice-row sim-carry-row">
          {roll.keep.map((d, i) => (
            <span key={`k${i}`} className={`sim-die ${d.tone ? `sim-die-${d.tone}` : ''} sim-carry-held`}>
              <DieFace value={d.v} />
            </span>
          ))}
          <RollingRow values={roll.values} tone={roll.tone} still={still} />
        </div>
        {discard}
      </div>
    )
  return (
    <div className="sim-carry">
      <span className="sim-carry-label">{label}</span>
      <div className="sim-dice-row sim-carry-row">
        {kept.map((d, i) => (
          <span key={i} className={`sim-die ${d.tone ? `sim-die-${d.tone}` : ''} sim-carry-${d.fate}`} style={{ animationDelay: `${150 + Math.min(i, 8) * 20}ms` }}>
            <DieFace value={d.v} />
          </span>
        ))}
      </div>
      {discard}
    </div>
  )
}

type Step = 'cards' | 'hit' | 'surge' | 'defense' | 'evade' | 'damage'

/**
 * 공격 한 번을 명중 → 상성 → 방어 → 회피 → 피해 순서로 한 단계씩 보여 준다(8.7.4).
 * 주사위 하나하나가 어느 칸(실패 / 바로 피해 / 방어 굴림으로 / 막음 / 피해)으로 가는지 눈으로 따라갈 수 있게 한다.
 */
export function AttackDice({ game, roll, onDone }: { game: Game; roll: AttackRoll; onDone: () => void }) {
  const t = useT()
  const { lang } = useLang()
  const localize = useLocalize()
  const attacker = getUnit(game, roll.attacker)
  const target = getUnit(game, roll.target)
  // 필요한 단계만 보여 준다: 남은 주사위가 없으면 거기서 공격이 끝난다
  const steps: Step[] = ['cards', 'hit']
  if (roll.hits > 0 && roll.kind !== 'impact' && roll.surge) steps.push('surge')
  if (roll.defDice.length > 0) steps.push('defense')
  if (roll.evade && roll.evade.dice.length > 0) steps.push('evade')
  if (roll.damageDice > 0) steps.push('damage')
  const num = (s: Step) => steps.indexOf(s)
  const [stepIndex, setStepIndex] = useState(0)
  /** 지금 보고 있는 탭. 이미 지나온 단계는 다시 눌러 볼 수 있고, 그때는 주사위를 다시 굴리지 않는다 */
  const [view, setView] = useState(0)
  /** 방금 넘어온 단계만 주사위를 굴리는 모습을 보여 준다 */
  const [fresh, setFresh] = useState(0)
  const still = view !== fresh
  const show = (s: Step) => steps[view] === s
  const actionsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (stepIndex === 0) return
    const to = window.setTimeout(() => actionsRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), ROLL_MS + CARRY_MS + 350)
    return () => window.clearTimeout(to)
  }, [stepIndex])

  const sortedHits = roll.hitDice.filter((v) => v >= roll.hitTarget).sort((a, b) => b - a)
  const misses = roll.hitDice.filter((v) => v < roll.hitTarget).sort((a, b) => b - a)
  const surgedDice = sortedHits.slice(sortedHits.length - roll.surged)
  const toDefense = sortedHits.slice(0, sortedHits.length - roll.surged)
  const saved = roll.defDice.filter((v) => v >= roll.armTarget).sort((a, b) => b - a)
  const unsaved = roll.defDice.filter((v) => v < roll.armTarget).sort((a, b) => b - a)
  const evadeOk = roll.evade ? roll.evade.dice.filter((v) => v >= roll.evade!.target).sort((a, b) => b - a) : []
  const evadeFail = roll.evade ? roll.evade.dice.filter((v) => v < roll.evade!.target).sort((a, b) => b - a) : []
  const roa = roll.perModel
  /** 이 단계로 넘어올 때 보여 줄 앞 단계 주사위 */
  const carry = (s: Step): CarryDie[] => {
    const prev = steps[steps.indexOf(s) - 1]
    const d = (vs: number[], fate: Fate, tone?: 'def' | 'surge'): CarryDie[] => vs.map((v) => ({ v, fate, tone }))
    if (prev === 'hit') {
      // 실패는 아래 버림 칸으로, 상성으로 바로 피해가 되는 명중은 위로
      if (s === 'surge') return [...d(toDefense, 'stay'), ...d(surgedDice, 'up'), ...d(misses, 'drop')]
      return [...d(sortedHits, 'stay'), ...d(misses, 'drop')]
    }
    // 다 쓴 상성 주사위도 버림 칸으로
    if (prev === 'surge') return [...d(surgedDice, 'held'), ...d(toDefense, 'stay'), ...(roll.surge ? d([Math.min(6, roll.surge.value)], 'drop', 'surge') : [])]
    if (prev === 'defense') return [...d(surgedDice, 'down'), ...d(unsaved, 'stay', 'def'), ...d(saved, 'drop', 'def')]
    if (prev === 'evade') return [...d(evadeFail, 'stay', 'def'), ...d(evadeOk, 'drop', 'def')]
    return []
  }
  const carryLabel: Partial<Record<Step, string>> = {
    surge: t('실패한 주사위는 버리고, 상성만큼 명중을 따로 빼 둬요', 'Misses discarded; Surge hits set aside'),
    defense: t('따로 빼 둔 주사위는 방어 없이 피해, 나머지가 방어 굴림으로', 'Set-aside dice skip Armour; the rest go to the Armour Roll'),
    evade: t('막은 주사위는 버리고, 피해 주사위를 모아요', 'Saved dice discarded; damage dice gathered'),
    damage: t('피해 주사위만 남겨요', 'Only damage dice remain'),
  }
  const rollIn: Partial<Record<Step, { values: number[]; tone?: 'def' | 'surge'; keep: CarryDie[]; label: string }>> = {
    defense: roll.defDice.length
      ? {
          values: roll.defDice,
          tone: 'def',
          keep: surgedDice.map((v) => ({ v, fate: 'held' })),
          label: surgedDice.length
            ? t('따로 빼 둔 주사위는 그대로 두고, 나머지를 방어 주사위로 굴려요', 'Set-aside dice stay; the rest are rolled as Armour dice')
            : t('방어 주사위로 굴려요', 'Rolled as Armour dice'),
        }
      : undefined,
    evade: roll.evade && roll.evade.dice.length ? { values: roll.evade.dice, tone: 'def', keep: [], label: t('피해 주사위마다 회피 주사위를 굴려요', 'Roll an Evade die for each damage die') } : undefined,
  }
  const carryRow = (s: Step) => <Carry key={`${s}${still}`} dice={carry(s)} label={carryLabel[s] ?? ''} still={still} roll={rollIn[s]} />
  const name = (u: typeof attacker) => localize(u.card.name)
  const weaponName = roll.weapon ? localize(roll.weapon.name) : roll.impact ? localize(roll.impact.name) : ''

  const stepLabel: Record<Step, string> = {
    cards: '',
    hit: roll.kind === 'impact' ? t('충격 굴림', 'Impact roll') : t('명중 굴림', 'Hit roll'),
    surge: t('상성 →', 'Surge →'),
    defense: t('방어 굴림 →', 'Armour roll →'),
    evade: t('회피 굴림 →', 'Evade roll →'),
    damage: t('피해 →', 'Damage →'),
  }
  const tabLabel: Record<Step, string> = {
    cards: t('준비', 'Setup'),
    hit: roll.kind === 'impact' ? t('충격', 'Impact') : t('명중', 'Hit'),
    surge: t('상성', 'Surge'),
    defense: t('방어', 'Armour'),
    evade: t('회피', 'Evade'),
    damage: t('피해', 'Damage'),
  }
  /** 탭에 붙는 그 단계의 결과 */
  const tabCount: Partial<Record<Step, string>> = {
    cards: `${roll.hitDice.length}${t('개', '')}`,
    hit: `${sortedHits.length}/${roll.hitDice.length}`,
    surge: `${roll.surged}`,
    defense: `${saved.length}/${roll.defDice.length}`,
    evade: roll.evade ? `${evadeOk.length}/${roll.evade.dice.length}` : undefined,
    damage: `${roll.totalDamage}`,
  }
  const last = stepIndex === steps.length - 1
  const atFront = view === stepIndex
  const nextText = last ? (roll.totalDamage > 0 ? t('피해 적용', 'Apply damage') : t('공격 끝내기', 'End attack')) : stepLabel[steps[stepIndex + 1]]
  /** 끝난 이유 (피해 단계까지 가지 않을 때) */
  const endNote =
    roll.damageDice > 0
      ? null
      : roll.hits === 0
        ? t('명중한 주사위가 없어 공격이 여기서 끝나요.', 'No hits, so the attack ends here.')
        : roll.evade && roll.evade.dice.length > 0
          ? t('모든 피해 주사위를 회피해서 공격이 여기서 끝나요.', 'Every damage die was evaded, so the attack ends here.')
          : t('모든 방어 주사위로 막아서 공격이 여기서 끝나요.', 'Every die was saved, so the attack ends here.')

  const hpText = target.card.stat.hp
  const killedAll = roll.removed >= target.models.length

  return (
    <div className="sim-dice">
      <div className="sim-dice-title">
        <span className={`sim-side-dot sim-side-${attacker.side}`} />
        {name(attacker)} {weaponName} → {name(target)}
      </div>
      {roll.kind === 'impact' && roll.impact && (
        <p className="sim-dice-note">
          {t(
            `돌격에 성공한 직후 '${weaponName}'의 충격(${roll.impact.x}) ${roll.impact.y}+ 효과가 발동해요. 전투열·지원열 모형마다 주사위 ${roll.impact.x}개, ${roll.impact.y} 이상이면 방어 주사위가 돼요. 상성은 없고 피해는 1이에요.`,
            `Right after a successful Charge, '${weaponName}' triggers IMPACT (${roll.impact.x}) ${roll.impact.y}+. Each model in the Fighting or Supporting Rank rolls ${roll.impact.x} dice; ${roll.impact.y}+ become Armour dice. No Surge, Damage 1.`,
          )}{' '}
          <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
        </p>
      )}

      {/* 단계 탭: 지금 단계만 보여 주고, 지나온 단계는 눌러서 다시 본다 */}
      <div className="sim-dice-tabs" role="tablist">
        {steps.map((st, i) => (
          <button
            key={st}
            type="button"
            role="tab"
            aria-selected={view === i}
            className={`sim-dice-tab ${view === i ? 'is-on' : ''} ${i <= stepIndex ? '' : 'is-later'}`}
            disabled={i > stepIndex}
            onClick={() => {
              setView(i)
              setFresh(-1)
            }}
          >
            {tabLabel[st]}
            {i <= stepIndex && tabCount[st] !== undefined && <small>{tabCount[st]}</small>}
          </button>
        ))}
      </div>

      {show('cards') && (
      <>
      {/* 무기와 대상 스탯 카드 */}
      <div className="sim-dice-cards">
        {roll.weapon && (
          <div className="game-card sim-mini-card">
            <div className="sim-mini-card-head">
              {name(attacker)} · {t('무기', 'Weapon')}
            </div>
            <WeaponTable rows={[{ weapon: roll.weapon }]} />
          </div>
        )}
        <div className="game-card sim-mini-card">
          <div className="sim-mini-card-head">
            {name(target)} · {target.card.tags.map((tag) => localizeTag(tag.name, lang)).join(' · ')}
          </div>
          <StatBoxes unit={target.card} />
        </div>
      </div>

      <div className="sim-dice-pool">
        {t(
          `공격 모형 ${roll.models}기 × ${roll.kind === 'impact' ? '충격' : '타수'} ${roa} = 주사위 ${roll.hitDice.length}개`,
          `${roll.models} attacking models × ${roll.kind === 'impact' ? 'Impact' : 'RoA'} ${roa} = ${roll.hitDice.length} dice`,
        )}
        {roll.kind === 'ranged' && <> · {t('사거리 안에 있는 모형만 굴려요', 'only models in range roll')}</>}
        {roll.kind === 'melee' && <> · {t('전투열과 지원열 모형만 굴려요', 'only Fighting and Supporting Rank models roll')}</>}
      </div>
      </>
      )}

      {show('hit') && (
        <section className="sim-step">
          <div className="sim-step-head">
            <span className="sim-step-num">{num('hit')}</span>
            {roll.kind === 'impact' ? t('충격 명중 굴림', 'Impact hit roll') : t('명중 굴림', 'Hit roll')}
            <em>{t(`${roll.hitTarget} 이상이면 명중`, `${roll.hitTarget}+ hits`)}</em>
          </div>
          <RollingRow key={`h${still}`} values={roll.hitDice} dimBelow={roll.hitTarget} still={still} />
          {roll.surge && (
            <div className="sim-surge-line">
              <span className="sim-die sim-die-surge">
                <DieFace value={Math.min(6, roll.surge.value)} />
              </span>
              <span>
                {t(
                  `상성 주사위(${roll.surge.die})도 함께 굴려 ${josa(String(roll.surge.value), '이/가')} 나왔어요.`,
                  `The Surge die (${roll.surge.die}) rolled with them: ${roll.surge.value}.`,
                )}
              </span>
            </div>
          )}
          <div className={`sim-bins ${still ? '' : 'sim-reveal'}`}>
            <Bin tone="ok" title={t(`명중 ${sortedHits.length}`, `${sortedHits.length} hits`)} note={t('방어 주사위가 돼요', 'become Armour dice')}>
              <Dice values={sortedHits} fly />
            </Bin>
            <Bin tone="miss" title={t(`실패 ${misses.length}`, `${misses.length} misses`)} note={t('버려요', 'discarded')}>
              <Dice values={misses} fly />
            </Bin>
          </div>
        </section>
      )}

      {show('surge') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          {carryRow('surge')}
          <div className="sim-step-head">
            <span className="sim-step-num">{num('surge')}</span>
            {t('상성', 'Surge')}
            <em>
              {roll.surge
                ? roll.surge.applies
                  ? t(`${name(target)}에게 맞는 상성 → 발동`, `matches ${name(target)} → triggers`)
                  : t('대상 분류와 안 맞아 무시', "doesn't match the target, ignored")
                : t('이 무기는 상성 주사위가 없어요', 'This weapon has no Surge die')}
            </em>
          </div>
          {roll.surge && (
            <div className="sim-surge-line">
              <span className="sim-die sim-die-surge">
                <DieFace value={Math.min(6, roll.surge.value)} />
              </span>
              <span>
                {t(
                  `명중 굴림 때 함께 굴린 상성 주사위(${roll.surge.die}): ${roll.surge.value}`,
                  `Surge die (${roll.surge.die}) rolled with the hits: ${roll.surge.value}`,
                )}
              </span>
            </div>
          )}
          {roll.surge && roll.weapon && (
            <p className="sim-dice-note">
              {roll.surge.applies
                ? t(
                    `무기의 상성 유형(${roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·')})${particle(roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·'), '이/가')} 대상의 분류와 맞아요. 상성 결과 ${roll.surge.value}만큼 명중이 방어 굴림을 건너뛰고 바로 피해가 돼요.`,
                    `The weapon's Surge type (${roll.weapon.stat.surge.join('/')}) matches the target. ${roll.surge.value} hits skip the Armour Roll and become damage.`,
                  )
                : t(
                    `무기의 상성 유형(${roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·')})${particle(roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·'), '이/가')} 대상 분류에 없어요. 상성 결과를 버려요.`,
                    `The target lacks the weapon's Surge type (${roll.weapon.stat.surge.join('/')}). The Surge result is discarded.`,
                  )}{' '}
              <RuleRefButton num="8.7.4">8.7.4</RuleRefButton>
            </p>
          )}
          <div className={`sim-bins ${still ? '' : 'sim-reveal'}`}>
            <Bin tone="dmg" title={t(`바로 피해 ${roll.surged}`, `${roll.surged} straight to damage`)}>
              <Dice values={surgedDice} fly />
            </Bin>
            <Bin tone="next" title={t(`방어 굴림으로 ${toDefense.length}`, `${toDefense.length} to Armour Roll`)} note={t(`${josa(name(target), '이/가')} 새로 굴려요`, `${name(target)} rolls them`)}>
              <Dice values={toDefense} tone="def" blank fly />
            </Bin>
          </div>
        </section>
      )}

      {show('defense') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          <div className="sim-step-head">
            <span className="sim-step-num">{num('defense')}</span>
            {t('방어 굴림', 'Armour roll')}
            <em>{t(`${name(target)} 방어 ${target.card.stat.arm} · 이상이면 막음`, `${name(target)} ARM ${target.card.stat.arm} · that or more saves`)}</em>
          </div>
          {carryRow('defense')}
          {!roll.defDice.length && <p className="sim-dice-note">{t('굴릴 방어 주사위가 없어요.', 'No Armour dice to roll.')}</p>}
          <div className={`sim-bins ${still ? '' : 'sim-reveal'}`}>
            <Bin tone="save" title={t(`막음 ${saved.length}`, `${saved.length} saved`)}>
              <Dice values={saved} tone="def" fly />
            </Bin>
            <Bin tone="dmg" title={t(`못 막음 ${unsaved.length}`, `${unsaved.length} failed`)} note={t('피해 주사위', 'damage dice')}>
              <Dice values={unsaved} tone="def" fly />
            </Bin>
          </div>
        </section>
      )}

      {show('evade') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          <div className="sim-step-head">
            <span className="sim-step-num">{num('evade')}</span>
            {t('회피 굴림', 'Evade roll')}
            <em>{roll.evade ? t(`회피 ${target.card.stat.eva}`, `EVA ${target.card.stat.eva}`) : t('건너뜀', 'skipped')}</em>
          </div>
          <p className="sim-dice-note">{lang === 'en' ? roll.evadeReason.en : roll.evadeReason.ko}</p>
          {carryRow('evade')}
          {roll.evade && roll.evade.dice.length > 0 && (
            <>
              <div className={`sim-bins ${still ? '' : 'sim-reveal'}`}>
                <Bin tone="save" title={t(`회피 ${evadeOk.length}`, `${evadeOk.length} evaded`)}>
                  <Dice values={evadeOk} tone="def" fly />
                </Bin>
                <Bin tone="dmg" title={t(`피해 ${evadeFail.length}`, `${evadeFail.length} damage`)}>
                  <Dice values={evadeFail} tone="def" fly />
                </Bin>
              </div>
            </>
          )}
        </section>
      )}

      {show('damage') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          {carryRow('damage')}
          <div className="sim-step-head">
            <span className="sim-step-num">{num('damage')}</span>
            {t('피해', 'Damage')}
            <em>
              {t(`피해 주사위 × 피해 ${roll.damagePer}`, `damage dice × Damage ${roll.damagePer}`)}
              {roll.pierce ? t(' (관통)', ' (PIERCE)') : ''}
            </em>
          </div>
          <div className={`sim-damage-sum ${still ? '' : 'sim-reveal'}`}>
            <b>
              {t(
                `피해 주사위 ${roll.damageDice}개 × ${roll.damagePer} = 피해 ${roll.totalDamage}`,
                `${roll.damageDice} damage dice × ${roll.damagePer} = ${roll.totalDamage} damage`,
              )}
            </b>
            {roll.priorMarker > 0 && (
              <span>{t(` + 이전 피해 마커 ${roll.priorMarker}`, ` + earlier damage marker ${roll.priorMarker}`)}</span>
            )}
            <p>
              {killedAll
                ? t(`${name(target)} 체력 ${hpText} → 모형 ${roll.removed}기를 모두 제거, 유닛이 파괴돼요.`, `${name(target)} HP ${hpText} → all ${roll.removed} models removed; the unit is destroyed.`)
                : t(
                    `${name(target)} 체력 ${hpText} → 모형 ${roll.removed}기 제거, ${target.models.length}기 → ${target.models.length - roll.removed}기${roll.newMarker ? `, 남은 피해 ${josa(String(roll.newMarker), '은/는')} 피해 마커로` : ''}.`,
                    `${name(target)} HP ${hpText} → ${roll.removed} models removed, ${target.models.length} → ${target.models.length - roll.removed}${roll.newMarker ? `; ${roll.newMarker} left over becomes a damage marker` : ''}.`,
                  )}
            </p>
            {roll.pierce && roll.weapon && (
              <p className="sim-dice-note">
                {t(
                  `관통: 대상이 ${josa(localizeTag('Armoured', lang), '이라/라')} 이 무기의 피해를 ${josa(String(roll.damagePer), '으로/로')} 취급해요.`,
                  `PIERCE: the target is Armoured, so this weapon's Damage counts as ${roll.damagePer}.`,
                )}
              </p>
            )}
            {roll.removed > 0 && (
              <p className="sim-dice-note">
                {t(
                  '어떤 모형을 뺄지는 방어자가 정해요. 여기서는 규칙(8.7.5)에 맞춰 자동으로 골라요.',
                  'The defender picks which models to remove. Here they are picked for you, following 8.7.5.',
                )}
              </p>
            )}
          </div>
        </section>
      )}

      {last && view === stepIndex && endNote && <p className="sim-dice-end sim-reveal">{endNote}</p>}
      <div className="sim-dice-actions" ref={actionsRef}>
        <button
          type="button"
          className="btn sim-primary"
          onClick={() => {
            if (!atFront) {
              setFresh(-1)
              return setView(stepIndex)
            }
            if (last) return onDone()
            setFresh(stepIndex + 1)
            setStepIndex(stepIndex + 1)
            setView(stepIndex + 1)
          }}
        >
          {atFront ? nextText : t('지금 단계로', 'Back to current step')}
        </button>
        {!last && atFront && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setFresh(steps.length - 1)
              setStepIndex(steps.length - 1)
              setView(steps.length - 1)
            }}
          >
            {t('결과까지', 'Skip to result')}
          </button>
        )}
      </div>
    </div>
  )
}
