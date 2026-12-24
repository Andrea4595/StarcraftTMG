import { useEffect, useRef, useState } from 'react'
import { DiceLadder } from './DiceLadder'
import { ladderFromRoll, type LadderStep } from './diceLadderData'
import { AutoFill } from './DiceOverlay'
import { WeaponTable } from '../components/card/WeaponTable'
import { StatBoxes } from '../components/card/StatBoxes'
import { localizeTag } from '../components/card/tagLabels'
import { RuleRefButton } from '../components/RuleRefButton'
import { useLang, useLocalize, useT } from '../LangContext'
import { josa, particle } from '../korean'
import { getUnit, reactionSpent, type AttackRoll, type Game } from '../engine'
import '../roster/components/diceHelper.css'

const ROLL_MS = 750
/** 앞 단계 주사위를 옮기는 애니메이션 시간 */
const CARRY_MS = 750

type Step = 'cards' | 'hit' | 'surge' | 'defense' | 'evade' | 'damage'
const ALL_STEPS: Step[] = ['cards', 'hit', 'surge', 'defense', 'evade', 'damage']

/**
 * 공격 한 번을 명중 → 상성 → 방어 → 회피 → 피해 순서로 한 단계씩 보여 준다(8.7.4).
 * 주사위 하나하나가 어느 칸(실패 / 바로 피해 / 방어 굴림으로 / 막음 / 피해)으로 가는지 눈으로 따라갈 수 있게 한다.
 */
/** 필요한 단계만 보여 준다: 남은 주사위가 없으면 거기서 공격이 끝난다 */
function stepsOf(roll: AttackRoll): Step[] {
  const steps: Step[] = ['cards', 'hit']
  if (roll.hits > 0 && roll.kind !== 'impact' && (roll.surge || roll.critical || roll.dodged)) steps.push('surge')
  if (roll.defDice.length > 0) steps.push('defense')
  if (roll.evade && roll.evade.dice.length > 0) steps.push('evade')
  if (roll.damageDice > 0) steps.push('damage')
  return steps
}

export type GateStep = 'defense' | 'evade' | 'damage'
/** 창이 다시 열릴 때 이어 볼 자리: 몇 번째 단계까지 왔고 어느 반응 시점을 이미 물었는지 */
export interface AttackDiceAt {
  step: number
  asked: GateStep[]
}

/** 단계 강조 이름 중 무기 카드 값 / 대상 카드 값 */
const WEAPON_HL = ['roa', 'hit', 'surge', 'sdie', 'dmg']
const TARGET_HL = ['shld', 'eva', 'arm', 'hp', 'tags']
export function AttackDice({
  game,
  roll,
  onDone,
  beforeStep,
  busy,
  autoMs,
  onView,
  noSkip,
  start,
  onStep,
}: {
  game: Game
  roll: AttackRoll
  onDone: () => void
  /** 보고 있는 단계가 바뀔 때 (튜토리얼 안내) */
  onView?: (step: Step) => void
  /** '결과까지' 버튼을 숨긴다 (튜토리얼: 한 단계씩) */
  noSkip?: boolean
  /** 자동 대 자동: 단계마다 버튼이 게이지처럼 차오르고 저절로 넘어간다 */
  autoMs?: number
  /** 다음 단계로 가기 직전에 반응을 묻는다. 반응으로 굴림이 바뀌면 새 굴림을 돌려준다 */
  beforeStep?: (step: GateStep, roll: AttackRoll) => Promise<AttackRoll | null>
  busy?: boolean
  /** 이 자리부터 다시 보여 준다 (반응이 낸 명중 X(Y) 창이 이 창을 잠깐 덮었다 돌아올 때) */
  start?: AttackDiceAt
  /** 단계를 넘어갈 때마다 (창이 내려가 있어도 불린다: 위의 이어 볼 자리를 남긴다) */
  onStep?: (at: AttackDiceAt) => void
}) {
  const t = useT()
  const { lang } = useLang()
  const localize = useLocalize()
  const attacker = getUnit(game, roll.attacker)
  const target = getUnit(game, roll.target)
  const steps = stepsOf(roll)
  /** 이미 물어본 반응 시점 (같은 시점을 두 번 묻지 않는다) */
  const askedRef = useRef<Set<GateStep>>(new Set(start?.asked))
  const [asking, setAsking] = useState(false)
  const num = (s: Step) => steps.indexOf(s)
  const [stepIndex, setStepIndex] = useState(start?.step ?? 0)
  /** 지금 보고 있는 탭. 이미 지나온 단계는 다시 눌러 볼 수 있고, 그때는 주사위를 다시 굴리지 않는다 */
  const [view, setView] = useState(start?.step ?? 0)
  const viewStep = steps[view] ?? 'cards'
  useEffect(() => onView?.(viewStep), [viewStep, onView])
  /** 방금 넘어온 단계만 주사위를 굴리는 모습을 보여 준다 */
  const [fresh, setFresh] = useState(start?.step ?? 0)
  /** 주사위가 다 멈춘 단계 (자동 넘김 게이지는 그때부터 찬다: 굴리는 동안 차 버리지 않게) */
  const [settled, setSettled] = useState(0)
  const [why, setWhy] = useState(() => localStorage.getItem('sim-dice-why') === '1')
  const toggleWhy = () => {
    localStorage.setItem('sim-dice-why', why ? '0' : '1')
    setWhy(!why)
  }
  const still = view !== fresh
  const show = (s: Step) => steps[view] === s
  const actionsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (stepIndex === 0) return
    const to = window.setTimeout(() => actionsRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), ROLL_MS + CARRY_MS + 350)
    return () => window.clearTimeout(to)
  }, [stepIndex])

  const hitOk = (v: number, i: number) => v >= (roll.hitTargets?.[i] ?? roll.hitTarget) || !!roll.precisionIdx?.includes(i)
  const sortedHits = roll.hitDice.filter((v, i) => hitOk(v, i)).sort((a, b) => b - a)
  const misses = roll.hitDice.filter((v, i) => !hitOk(v, i)).sort((a, b) => b - a)
  const surgedDice = sortedHits.slice(sortedHits.length - roll.surged)
  const toDefense = sortedHits.slice(0, sortedHits.length - roll.surged)
  const isSaved = (v: number, i: number) => v >= roll.armTarget || !!roll.toughIdx?.includes(i)
  const saved = roll.defDice.filter((v, i) => isSaved(v, i)).sort((a, b) => b - a)
  const unsaved = roll.defDice.filter((v, i) => !isSaved(v, i)).sort((a, b) => b - a)
  const evadeOk = roll.evade ? roll.evade.dice.filter((v) => v >= roll.evade!.target).sort((a, b) => b - a) : []
  const evadeFail = roll.evade ? roll.evade.dice.filter((v) => v < roll.evade!.target).sort((a, b) => b - a) : []
  const roa = roll.perModel
  const spills = roll.template?.spill ?? []
  const ladderData = ladderFromRoll(roll)
  const ladder = (s: Step) => {
    const prev = steps[view - 1]
    const at = view
    return <DiceLadder key={`${view}${still}`} data={ladderData} upTo={s as LadderStep} prev={prev && prev !== 'cards' ? prev : undefined} animate={!still} onSettled={() => setSettled((x) => Math.max(x, at))} />
  }
  /** 반응(향상된 방어막 등)으로 무기 피해가 깎였는지 */
  const capped = !!roll.weapon && roll.mods?.damageCap !== undefined && roll.damagePer < roll.weapon.stat.dmg
  const name = (u: typeof attacker) => localize(u.card.name)
  const weaponName = roll.hitsOf ? localize(roll.hitsOf) : roll.weapon ? localize(roll.weapon.name) : roll.impact ? localize(roll.impact.name) : ''

  const stepLabel: Record<Step, string> = {
    cards: '',
    hit: roll.hitsOf ? t('명중', 'Hits') : roll.kind === 'impact' ? t('충격 명중 굴림', 'Impact hit roll') : t('명중 굴림', 'Hit roll'),
    surge: t('상성 →', 'Surge →'),
    defense: t('방어 굴림 →', 'Armour roll →'),
    evade: t('회피 굴림 →', 'Evade roll →'),
    damage: t('피해 →', 'Damage →'),
  }
  const tabLabel: Record<Step, string> = {
    cards: t('준비', 'Setup'),
    hit: roll.hitsOf ? t('명중', 'Hits') : roll.kind === 'impact' ? t('충격', 'Impact') : t('명중', 'Hit'),
    surge: roll.surge || !roll.critical ? t('상성', 'Surge') : t('치명타', 'Crit'),
    defense: t('방어', 'Armour'),
    evade: t('회피', 'Evade'),
    damage: t('피해', 'Damage'),
  }
  /** 탭에 붙는 그 단계의 결과 */
  const tabCount: Partial<Record<Step, string>> = {
    cards: t(`주사위 ${roll.hitDice.length}`, `${roll.hitDice.length} dice`),
    hit: roll.hitsOf ? t(`바로 ${roll.hits}`, `auto ${roll.hits}`) : t(`성공 ${sortedHits.length}`, `${sortedHits.length} hit`),
    surge: t(`발동 ${roll.surged}`, `${roll.surged} triggered`),
    defense: t(`막음 ${saved.length}`, `${saved.length} saved`),
    evade: roll.evade ? t(`피함 ${evadeOk.length}`, `${evadeOk.length} evaded`) : undefined,
    damage: t(`합계 ${roll.totalDamage}`, `total ${roll.totalDamage}`),
  }
  /**
   * 다음 단계로 (toEnd면 결과까지). 그 사이에 반응 시점(방어 굴림 직전 → 회피 굴림 직전 → 피해를 받을 때)이
   * 있으면 먼저 묻는다. 반응으로 굴림이 바뀌면 단계 목록도 바뀌므로 단계 이름으로 다시 찾는다.
   */
  async function goNext(toEnd: boolean) {
    const asked = askedRef.current
    const go = (i: number) => {
      onStep?.({ step: i, asked: [...asked] })
      setFresh(i)
      setStepIndex(i)
      setView(i)
    }
    let r = roll
    let c = steps[stepIndex]
    for (;;) {
      const ns = stepsOf(r)
      const at = ns.indexOf(c)
      const next = ns[at + 1]
      const gate: GateStep | null =
        ((c === 'hit' && next !== 'surge') || c === 'surge') && r.hits > 0 && !asked.has('defense')
          ? 'defense'
          : next === 'evade' && !asked.has('evade')
            ? 'evade'
            : next === 'damage' && !asked.has('damage')
              ? 'damage'
              : null
      if (gate) {
        asked.add(gate)
        // 피해를 받을 때의 반응은 피해 탭(최종 피해)을 먼저 보여 준 뒤에 묻는다 (사용자 2026-12-24: 피해를 못 보고 골라야 했음)
        if (gate === 'damage') {
          go(at + 1)
          if (beforeStep) {
            setAsking(true)
            r = (await beforeStep(gate, r)) ?? r
            setAsking(false)
          }
          if (!toEnd) return
          c = 'damage'
          continue
        }
        if (beforeStep) {
          setAsking(true)
          r = (await beforeStep(gate, r)) ?? r
          setAsking(false)
        }
        continue
      }
      if (next === undefined) {
        if (!toEnd) return onDone()
        return go(at)
      }
      if (!toEnd) return go(at + 1)
      c = next
    }
  }

  /** 이 단계에서 쓴 반응형 능력 */
  const reactNotes = (st: 'target' | 'defense' | 'evade' | 'damage') => [
    ...(roll.mods?.used ?? [])
      .filter((u) => u.step === st)
      .map((u, i) => (
        <p key={`${st}${i}`} className="sim-react-note">
          <b>
            {t('반응', 'Reaction')} · {localize(u.source)} · {localize(u.name)}
          </b>{' '}
          {lang === 'en' ? u.en : u.ko}
        </p>
      )),
    ...(st === 'target' ? [] : blockedNotes(st)),
  ]
  /** 반응 불가(INSTANT) 무기라 묻지 않은 반응: 빠뜨린 줄 알지 않게 (사용자 2026-12-19). 대상 지정 때 막힌 것은 준비 단계에 */
  const blockedNotes = (st: 'target' | 'defense' | 'evade' | 'damage') =>
    (roll.mods?.blocked ?? [])
      .filter((u) => u.step === st)
      .map((u, i) => (
        <p key={`${st}x${i}`} className="sim-react-note sim-react-blocked">
          <b>
            {u.why === 'spent' ? t('반응 제한', 'Reaction limit') : t('반응 불가', 'INSTANT')} · {localize(u.source)} · {localize(u.name)}
          </b>{' '}
          {u.why === 'spent'
            ? t('이번 활성화에 반응을 이미 써서 못 써요', 'A Reaction was already used this Activation')
            : t('반응 불가 무기라 이 공격에는 쓸 수 없어요', 'Cannot be used against this INSTANT weapon')}
        </p>
      ))

  const last = stepIndex === steps.length - 1
  const atFront = view === stepIndex
  const nextText = last ? (roll.totalDamage > 0 ? t('피해 적용', 'Apply damage') : t('공격 끝내기', 'End attack')) : stepLabel[steps[stepIndex + 1]]
  /** 끝난 이유 (피해 단계까지 가지 않을 때) */
  const endNote =
    roll.damageDice > 0
      ? null
      : roll.hits === 0
        ? t(`명중한 주사위가 없어 ${spills.length ? '대상은 피해가 없어요' : '공격이 여기서 끝나요'}.`, spills.length ? 'No hits on the target.' : 'No hits, so the attack ends here.')
        : roll.evade && roll.evade.dice.length > 0
          ? t(`모든 피해 주사위를 회피해서 ${spills.length ? '대상은 피해가 없어요' : '공격이 여기서 끝나요'}.`, spills.length ? 'Every damage die was evaded; the target takes no damage.' : 'Every damage die was evaded, so the attack ends here.')
          : t(`모든 방어 주사위로 막아서 ${spills.length ? '대상은 피해가 없어요' : '공격이 여기서 끝나요'}.`, spills.length ? 'Every die was saved; the target takes no damage.' : 'Every die was saved, so the attack ends here.')

  /** 무기 프로필과 방어자 스탯. hl: 이번 단계에서 보는 값 (CSS로 해당 칸을 강조) */
  const statCards = (hl: string[], kw: string[] = [], focus = true) => {
    // 굴림 단계에서는 이번 단계에 쓰는 값이 있는 카드만, 나머지 칸은 흐리게 (준비 단계는 전부)
    const showWeapon = !focus || kw.length > 0 || hl.some((h) => WEAPON_HL.includes(h))
    const showTarget = !focus || hl.some((h) => TARGET_HL.includes(h))
    if (!showWeapon && !showTarget) return null
    return (
    <div className={`sim-dice-cards ${focus ? 'is-focus' : ''} ${hl.map((h) => `sim-hl-${h}`).join(' ')}`}>
      {roll.weapon && showWeapon && (
        <div
          className="game-card sim-mini-card"
          ref={(el) => {
            // 키워드 칩은 무기 키워드 순서대로 그려진다: 효과를 내는 칩에만 표시
            if (!el || !roll.weapon) return
            const names = roll.weapon.stat.keyword.map((k) => k.name)
            el.querySelectorAll('.card-keyword-chips').forEach((list) => Array.from(list.children).forEach((c, i) => c.classList.toggle('sim-kw-on', kw.includes(names[i]))))
          }}
        >
          <div className="sim-mini-card-head">
            {name(attacker)} · {t('무기', 'Weapon')}
          </div>
          <WeaponTable rows={[{ weapon: roll.weapon }]} />
        </div>
      )}
      {showTarget && <div className="game-card sim-mini-card">
        <div className="sim-mini-card-head">
          {name(target)}{'\u00a0·\u00a0'}
          <span className="sim-mini-card-tags">
            {target.card.tags.map((tag, i) => (
              <span key={tag.name}>
                {i > 0 && ' · '}
                <span className={roll.weapon?.stat.surge.some((s) => s === tag.name) ? 'sim-tag-match' : undefined}>{localizeTag(tag.name, lang)}</span>
              </span>
            ))}
          </span>
        </div>
        <StatBoxes unit={target.card} />
      </div>}
    </div>
    )
  }
  const stepHl: Record<Step, string[]> = {
    cards: [],
    hit: ['roa', 'hit', ...(!roll.surge && roll.weapon && roll.weapon.stat.surge.length ? ['surge', 'tags'] : [])],
    surge: [...(roll.surge ? ['surge', 'sdie', 'tags'] : [])],
    defense: ['arm'],
    evade: ['eva'],
    damage: ['dmg', 'hp', ...(target.card.stat.shld !== null ? ['shld'] : [])],
  }
  /** 이번 단계에서 실제로 효과를 내는 무기 키워드 (그 칩만 강조) */
  const stepKw: Record<Step, string[]> = {
    cards: [],
    hit: [...(roll.longRange ? ['LONG RANGE'] : []), ...(roll.burst ? ['BURST FIRE'] : [])],
    surge: roll.critical ? ['CRITICAL HIT'] : [],
    defense: [],
    evade: ['ANTI-EVADE'],
    damage: [...(roll.pierce ? ['PIERCE'] : []), ...(roll.concentrated !== undefined ? ['CONCENTRATED FIRE'] : [])],
  }
  const hpText = target.card.stat.hp
  const killedAll = roll.removed >= target.models.length

  return (
    <div className={`sim-dice${why ? ' show-why' : ''}`}>
      <div className="sim-dice-title">
        <span className={`sim-side-dot sim-side-${attacker.side}`} />
        {name(attacker)} {weaponName} → {name(target)}
        {roll.spill && <span className="sim-dice-spill-tag">{t('전이', 'Spillover')}</span>}
        <button type="button" className={`sim-why-btn${why ? ' on' : ''}`} onClick={toggleWhy} aria-pressed={why}>
          {t('설명', 'Why')}
        </button>
      </div>
      {roll.spill && (
        <p className="sim-dice-note keep">
          {t(
            `템플릿이 ${name(getUnit(game, roll.spill.of))} 옆의 ${name(target)} 모형 ${roll.spill.n}기도 덮었어요. 덮인 모형마다 주사위 1개로 따로 굴려요. 타수 수정치·상성·무기 키워드는 쓰지 않고, 방어·회피와 반응형 능력은 평소처럼이에요.${roll.spill.shield ? ` 수호 방패로 주사위 ${roll.spill.shield}개 적게.` : ''}`,
            `The template also covered ${roll.spill.n} ${name(target)} model(s) next to ${name(getUnit(game, roll.spill.of))}. Roll one die per covered model, separately: no RoA modifier, Surge or weapon keywords; Armour, Evade and Reactions work as usual.${roll.spill.shield ? ` Guardian Shield: ${roll.spill.shield} fewer.` : ''}`,
          )}{' '}
          <RuleRefButton num="8.7.6">8.7.6</RuleRefButton>
        </p>
      )}
      {roll.hitsOf && (
        <p className="sim-dice-note">
          {t(
            `'${weaponName}'의 명중 ${roll.hits}(${roll.damagePer})예요. 공격이 아니라서 명중 굴림 없이 바로 명중 ${roll.hits}개가 되고, 방어 굴림부터 해요. 상성은 없고 못 막은 주사위마다 피해 ${roll.damagePer}이에요.`,
            `'${weaponName}' is HITS ${roll.hits} (${roll.damagePer}). It is not an attack: no Hit Roll, ${roll.hits} automatic hits go straight to the Armour Roll. No Surge; each unsaved die deals ${roll.damagePer} damage.`,
          )}{' '}
          <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
        </p>
      )}
      {roll.kind === 'impact' && roll.impact && (
        <p className="sim-dice-note">
          {t(
            `돌격에 성공한 직후 '${weaponName}'의 충격(${roll.impact.x}) ${roll.impact.y}+ 효과가 발동해요. 전투열·지원열 모형마다 주사위 ${roll.impact.x}개, ${roll.impact.y} 이상이면 방어 주사위가 돼요. 상성은 없고 피해는 1이에요.`,
            `Right after a successful Charge, '${weaponName}' triggers IMPACT (${roll.impact.x}) ${roll.impact.y}+. Each model in the Fighting or Supporting Rank rolls ${roll.impact.x} dice; ${roll.impact.y}+ become Armour dice. No Surge, Damage 1.`,
          )}{' '}
          <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
        </p>
      )}

      {reactionSpent(game, target.side) && (
        <p className="sim-dice-note">
          {t(
            `${name(target)} 쪽은 이번 활성화에 이미 반응형 능력을 써서 이 공격에는 반응을 더 쓸 수 없어요 (활성화당 플레이어별 1회).`,
            `${name(target)}'s side already used a Reaction this activation, so no more Reactions against this attack (one per player per activation).`,
          )}{' '}
          <RuleRefButton num="10.4">10.4</RuleRefButton>
        </p>
      )}
      {/* 단계 탭: 지금 단계만 보여 주고, 지나온 단계는 눌러서 다시 본다 */}
      <div className="sim-dice-tabs" role="tablist">
        {ALL_STEPS.map((st) => {
          const i = steps.indexOf(st)
          // 이번 공격에 없는 단계도 자리는 지킨다 (탭이 공격마다 옮겨 다니지 않게). 지나간 뒤에야 '없음'
          if (i < 0) {
            const passed = last || ALL_STEPS.indexOf(steps[stepIndex]) > ALL_STEPS.indexOf(st)
            return (
              <button key={st} type="button" role="tab" aria-selected={false} className={`sim-dice-tab is-later${passed ? ' is-skip' : ''}`} disabled>
                {st === 'surge' ? t('상성', 'Surge') : tabLabel[st]}
                {passed && <small>{t('없음', 'none')}</small>}
              </button>
            )
          }
          return (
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
          )
        })}
      </div>

      {/* 주사위를 맨 위에, 나머지 설명은 그 아래 */}
      {viewStep !== 'cards' && ladder(viewStep)}

      {show('cards') && (
      <>
      {statCards([], [], false)}

      <div className="sim-dice-pool">
        {roll.hitsOf
          ? t(`명중 ${roll.hits}(${roll.damagePer}): 굴리지 않고 바로 명중 ${roll.hits}개`, `HITS ${roll.hits} (${roll.damagePer}): ${roll.hits} automatic hits`)
          : roll.spill
          ? t(`전이: 덮인 모형 ${roll.spill.n}기${roll.spill.shield ? ` − 수호 방패 ${roll.spill.shield}` : ''} = 주사위 ${roll.hitDice.length}개`, `Spillover: ${roll.spill.n} covered${roll.spill.shield ? ` − Guardian Shield ${roll.spill.shield}` : ''} = ${roll.hitDice.length} dice`)
          : roll.template?.kind === 'BT'
          ? t(
              `폭발 템플릿에 덮인 대상 모형 ${roll.template.covered}기 + ${roll.hitDice.length - roll.template.covered} = 주사위 ${roll.hitDice.length}개 (다른 유닛 모형은 안 셈)`,
              `${roll.template.covered} target models under the Blast Template + ${roll.hitDice.length - roll.template.covered} = ${roll.hitDice.length} dice (other units' models don't count)`,
            )
          : roll.template?.kind === 'FT'
          ? t(
              `화염 템플릿 ${roll.template.shapes.length}개에 덮인 대상 모형 ${roll.template.covered}기${roll.models ? ` + 템플릿 없는 모형 ${roll.models}기 × 타수 ${roa}` : ''}${roll.hitDice.length !== roll.template.covered + roll.models * roll.perModel ? ' (수정치 포함)' : ''} = 주사위 ${roll.hitDice.length}개`,
              `${roll.template.covered} target models under ${roll.template.shapes.length} Flamer Template(s)${roll.models ? ` + ${roll.models} other models × RoA ${roa}` : ''}${roll.hitDice.length !== roll.template.covered + roll.models * roll.perModel ? ' (incl. modifiers)' : ''} = ${roll.hitDice.length} dice`,
            )
          : t(
              `공격 모형 ${roll.models}기 × ${roll.kind === 'impact' ? '충격' : '타수'} ${roa} = 주사위 ${roll.hitDice.length}개`,
              `${roll.models} attacking models × ${roll.kind === 'impact' ? 'Impact' : 'RoA'} ${roa} = ${roll.hitDice.length} dice`,
            )}
        {roll.kind === 'ranged' && !roll.template && !roll.spill && <> · {t('사거리 안에 있는 모형만 굴려요', 'only models in range roll')}</>}
        {roll.kind === 'melee' && <> · {t('전투열과 지원열 모형만 굴려요', 'only Fighting and Supporting Rank models roll')}</>}
      </div>
      {blockedNotes('target')}
      </>
      )}

      {show('hit') && (
        <section className="sim-step">
          <div className="sim-step-head">
            <span className="sim-step-num">{num('hit')}</span>
            {roll.hitsOf ? t('명중', 'Hits') : roll.kind === 'impact' ? t('충격 명중 굴림', 'Impact hit roll') : t('명중 굴림', 'Hit roll')}
            <em>{roll.hitsOf ? t(`굴리지 않고 바로 ${roll.hits}개`, `${roll.hits} automatic`) : t(`${roll.hitTarget} 이상이면 명중`, `${roll.hitTarget}+ hits`)}</em>
          </div>
          {reactNotes('target')}
          {roll.notes?.map((n, i) => (
            <p key={`n${i}`} className="sim-react-note">
              {lang === 'en' ? n.en : n.ko}
            </p>
          ))}
          {roll.precisionIdx?.length ? (
            <p className="sim-dice-note">
              {t(`정밀: 실패한 주사위 ${roll.precisionIdx.length}개를 명중으로 쳐요.`, `PRECISION: ${roll.precisionIdx.length} failed dice count as hits.`)}{' '}
              <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
            </p>
          ) : null}
          {roll.template ? (
            <p className="sim-dice-note">
              {roll.template.kind === 'BT'
                ? t(
                    `폭발 템플릿: 대상 모형 ${roll.template.covered}기를 덮어 그 수에 타수 수정치를 더해 굴려요. 상성 주사위 대신 덮인 수가 상성 결과예요.${roll.template.spill.length ? ` 함께 덮인 다른 유닛 모형 ${roll.template.spill.reduce((n, x) => n + x.n, 0)}기(판에 점선 고리)는 이 주사위에 넣지 않고 전이로 따로 굴려요.` : ''}`,
                    `Blast Template: covers ${roll.template.covered} target models; dice = that + RoA modifier. Surge result = models covered.${roll.template.spill.length ? ` ${roll.template.spill.length} other units are resolved as Spillover.` : ''}`,
                  )
                : t(
                    `화염 템플릿 ${roll.template.shapes.length}개: 대상 모형 ${roll.template.covered}기를 덮어 그 모형들의 타수 대신 덮인 수만큼 굴려요.${roll.template.spill.length ? ` 함께 덮인 다른 유닛은 전이로 따로 굴려요.` : ''}`,
                    `${roll.template.shapes.length} Flamer Template(s) cover ${roll.template.covered} target models; those models roll that many dice instead of RoA.`,
                  )}{' '}
              <RuleRefButton num="8.7.6">8.7.6</RuleRefButton>
            </p>
          ) : null}
          {roll.lockedIn ? (
            <p className="sim-dice-note">{t(`정지 사격: 대상이 정지 상태라 주사위 ${roll.lockedIn}개를 더 굴려요.`, `LOCKED IN: the target is Stationary, ${roll.lockedIn} extra dice.`)}</p>
          ) : null}
          {!roll.surge && roll.weapon && roll.weapon.stat.surge.length > 0 && (
            <p className="sim-dice-note">
              {t(
                `무기의 상성 유형(${roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·')})${particle(roll.weapon.stat.surge.map((s) => localizeTag(s, lang)).join('·'), '이/가')} 대상 분류에 없어서 상성 주사위는 굴리지 않아요.`,
                `The target lacks the weapon's Surge type (${roll.weapon.stat.surge.join('/')}), so no Surge die is rolled.`,
              )}{' '}
              <RuleRefButton num="8.7.4">8.7.4</RuleRefButton>
            </p>
          )}
          {roll.surge && !roll.template && (
            <p className="sim-dice-note">
              {t(
                `빨간 주사위는 함께 굴린 상성 주사위(${roll.surge.die})예요: ${roll.surge.value}`,
                `The red die is the Surge die (${roll.surge.die}) rolled with them: ${roll.surge.value}`,
              )}
            </p>
          )}
          {(roll.longRange || roll.burst) && (
            <p className="sim-dice-note">
              {roll.burst ? t(`집중 포화: 대상이 가까워 주사위 ${roll.burst}개를 더 굴려요. `, `BURST FIRE: ${roll.burst} extra dice at close range. `) : ''}
              {roll.longRange
                ? t(
                    `장거리 사격: 기본 사거리 밖 모형이 굴린 마지막 ${roll.longRange}개는 명중 -1(${Math.min(6, roll.hitTarget + 1)} 이상)이에요.`,
                    `LONG RANGE: the last ${roll.longRange} dice come from models beyond normal range, -1 to hit (${Math.min(6, roll.hitTarget + 1)}+).`,
                  )
                : ''}{' '}
              <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
            </p>
          )}
          <p className={`sim-dice-sum ${still ? '' : 'sim-reveal'}`}>
            {roll.hitsOf ? t(`명중 ${roll.hits} · 모두 방어 굴림으로`, `${roll.hits} hits · all to Armour Roll`) : t(`명중 ${sortedHits.length} · 실패 ${misses.length}`, `${sortedHits.length} hits · ${misses.length} misses`)}
          </p>
        </section>
      )}

      {show('surge') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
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
          {roll.surge && roll.template && (
            <p className="sim-dice-note">
              {t(
                `${roll.template.kind === 'BT' ? '폭발' : '화염'} 템플릿은 상성 주사위를 굴리지 않아요. 덮인 대상 모형 수 ${roll.template.covered}기가 상성 결과예요${roll.surge.value > roll.template.covered ? ` (템플릿을 쓰지 않은 모형의 상성 주사위 ${roll.surge.value - roll.template.covered} 더해 ${roll.surge.value})` : ''}.`,
                `Templates don't roll a Surge die: the ${roll.template.covered} target models covered are the Surge result${roll.surge.value > roll.template.covered ? ` (+${roll.surge.value - roll.template.covered} from the other models' Surge die = ${roll.surge.value})` : ''}.`,
              )}{' '}
              <RuleRefButton num="8.7.6">8.7.6</RuleRefButton>
            </p>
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
          {roll.critical ? (
            <p className="sim-dice-note">
              {t(
                `치명타(${roll.critical}): 방어 굴림으로 갈 명중 ${roll.critical}개를 더 따로 빼 두고 바로 피해로 보내요.`,
                `CRITICAL HIT (${roll.critical}): ${roll.critical} more hits are set aside and go straight to damage.`,
              )}{' '}
              <RuleRefButton num="11">{t('11장', 'Part 11')}</RuleRefButton>
            </p>
          ) : null}
          <p className={`sim-dice-sum ${still ? '' : 'sim-reveal'}`}>
            {t(`빨간 테두리 ${roll.surged}개는 방어 없이 바로 피해 · 방어 굴림으로 ${toDefense.length}`, `${roll.surged} straight to damage · ${toDefense.length} to Armour Roll`)}
          </p>
        </section>
      )}

      {show('defense') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          <div className="sim-step-head">
            <span className="sim-step-num">{num('defense')}</span>
            {t('방어 굴림', 'Armour roll')}
            <em>
              {(() => {
                // 약화·강화로 바뀐 방어 수치는 실제 굴림 기준으로 (카드 값은 괄호에)
                const now = roll.armTarget >= 7 ? '-' : `${roll.armTarget}+`
                const card = String(target.card.stat.arm)
                const was = now !== card ? t(` (카드 ${card})`, ` (card ${card})`) : ''
                return t(`${name(target)} 방어 ${now}${was} · 이상이면 막음`, `${name(target)} ARM ${now}${was} · that or more saves`)
              })()}
            </em>
          </div>
          {reactNotes('defense')}
          {roll.dodged ? (
            <p className="sim-dice-note">
              {t(`경감(${roll.dodged}): 따로 빼 둔 주사위 ${roll.dodged}개를 방어 굴림으로 되돌렸어요.`, `DODGE (${roll.dodged}): ${roll.dodged} set-aside dice go back to the Armour Roll.`)}
            </p>
          ) : null}
          {roll.toughIdx?.length ? (
            <p className="sim-dice-note">
              {t(`강인함(${roll.toughIdx.length}): 실패한 방어 주사위 ${roll.toughIdx.length}개를 성공으로 쳐요.`, `TOUGH (${roll.toughIdx.length}): ${roll.toughIdx.length} failed Armour dice count as saves.`)}
            </p>
          ) : null}
          {!roll.defDice.length && <p className="sim-dice-note keep">{t('굴릴 방어 주사위가 없어요.', 'No Armour dice to roll.')}</p>}
          <p className={`sim-dice-sum ${still ? '' : 'sim-reveal'}`}>
            {t(`막음 ${saved.length} · 못 막음 ${unsaved.length}`, `${saved.length} saved · ${unsaved.length} failed`)}
            {surgedDice.length > 0 && t(` · 방어 없이 바로 피해 ${surgedDice.length}`, ` · ${surgedDice.length} skip Armour`)}
          </p>
        </section>
      )}

      {show('evade') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          <div className="sim-step-head">
            <span className="sim-step-num">{num('evade')}</span>
            {t('회피 굴림', 'Evade roll')}
            <em>{roll.evade ? (roll.evade.target >= 7 ? t('회피 불가', 'no Evade') : t(`${roll.evade.target} 이상이면 회피${`${roll.evade.target}+` !== target.card.stat.eva ? ' (회피 억제)' : ''}`, `${roll.evade.target}+ evades${`${roll.evade.target}+` !== target.card.stat.eva ? ' (ANTI-EVADE)' : ''}`)) : t('건너뜀', 'skipped')}</em>
          </div>
          <p className="sim-dice-note">{lang === 'en' ? roll.evadeReason.en : roll.evadeReason.ko}</p>
          {reactNotes('evade')}
          {roll.evade && roll.evade.dice.length > 0 && (
            <p className={`sim-dice-sum ${still ? '' : 'sim-reveal'}`}>
              {t(`회피 ${evadeOk.length} · 피해 ${evadeFail.length}`, `${evadeOk.length} evaded · ${evadeFail.length} damage`)}
            </p>
          )}
        </section>
      )}

      {show('damage') && (
        <section className={`sim-step ${still ? '' : 'has-carry'}`}>
          <div className="sim-step-head">
            <span className="sim-step-num">{num('damage')}</span>
            {t('피해', 'Damage')}
            <em>
              {t(`피해 주사위 × 피해 ${roll.damagePer}`, `damage dice × Damage ${roll.damagePer}`)}
              {roll.pierce && !capped ? t(' (관통)', ' (PIERCE)') : ''}
            </em>
          </div>
          {reactNotes('damage')}
          {capped && roll.weapon && roll.mods && (
            <p className="sim-react-note">
              <b>
                {t('피해 상한', 'Damage cap')}
                {roll.mods.damageCapBy ? ` · ${localize(roll.mods.damageCapBy)}` : ''}
              </b>{' '}
              {t(
                `무기 피해 ${josa(String(roll.weapon.stat.dmg), '을/를')} ${josa(String(roll.damagePer), '으로/로')} 쳐요.`,
                `weapon Damage ${roll.weapon.stat.dmg} counts as ${roll.damagePer}.`,
              )}
            </p>
          )}
          <div className={`sim-damage-sum ${still ? '' : 'sim-reveal'}`}>
            <b>
              {roll.reduced
                ? t(
                    `피해 주사위 ${roll.damageDice}개 × ${roll.damagePer} − ${roll.reduced} = 피해 ${roll.totalDamage}`,
                    `${roll.damageDice} damage dice × ${roll.damagePer} − ${roll.reduced} = ${roll.totalDamage} damage`,
                  )
                : t(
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
                : roll.removed === 0
                  ? t(
                      `${name(target)} 체력 ${hpText} → 모형은 그대로 ${target.models.length}기${roll.newMarker ? `, 피해 ${josa(String(roll.newMarker), '은/는')} 피해 마커로 남아요` : ''}.`,
                      `${name(target)} HP ${hpText} → no model removed (${target.models.length} left)${roll.newMarker ? `; ${roll.newMarker} stays as a damage marker` : ''}.`,
                    )
                  : t(
                      `${name(target)} 체력 ${hpText} → 모형 ${roll.removed}기 제거, ${target.models.length - roll.removed}기 남음${roll.newMarker ? `, 남은 피해 ${josa(String(roll.newMarker), '은/는')} 피해 마커로` : ''}.`,
                      `${name(target)} HP ${hpText} → ${roll.removed} models removed, ${target.models.length - roll.removed} left${roll.newMarker ? `; ${roll.newMarker} left over becomes a damage marker` : ''}.`,
                    )}
            </p>
            {roll.pierce && !capped && roll.weapon && (
              <p className="sim-dice-note">
                {t(
                  `관통: 대상이 ${josa(localizeTag('Armoured', lang), '이라/라')} 이 무기의 피해를 ${josa(String(roll.damagePer), '으로/로')} 취급해요.`,
                  `PIERCE: the target is Armoured, so this weapon's Damage counts as ${roll.damagePer}.`,
                )}
              </p>
            )}
            {roll.shieldBonus ? (
              <p className="sim-dice-note">
                {t(`보호막 ${roll.shieldBonus}: 첫 모형의 체력에 더해요.`, `Shield ${roll.shieldBonus}: added to the first model's HP.`)}
              </p>
            ) : null}
            {roll.concentrated !== undefined && (
              <p className="sim-dice-note">
                {t(
                  `점사(${roll.concentrated}): 이 공격으로는 모형을 ${roll.concentrated}기까지만 빼고, 남은 피해는 버려요.`,
                  `CONCENTRATED FIRE (${roll.concentrated}): at most ${roll.concentrated} models removed; leftover damage is discarded.`,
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
      {last && view === stepIndex && spills.length > 0 && (
        <p className="sim-dice-end sim-reveal">
          {t(
            `이어서 전이: ${spills.map((sp) => `${name(getUnit(game, sp.uid))} ${sp.n}기`).join(', ')}를 따로 굴려요. 그 유닛도 반응형 능력을 쓸 수 있어요.`,
            `Next, Spillover: ${spills.map((sp) => `${name(getUnit(game, sp.uid))} (${sp.n})`).join(', ')} rolled separately. Those units may use Reactions too.`,
          )}
        </p>
      )}
      {show('hit') && statCards(stepHl.hit, stepKw.hit)}
      {show('surge') && statCards(stepHl.surge, stepKw.surge)}
      {show('defense') && statCards(stepHl.defense, stepKw.defense)}
      {show('evade') && statCards(stepHl.evade, stepKw.evade)}
      {show('damage') && statCards(stepHl.damage, stepKw.damage)}
      <div className="sim-dice-actions" ref={actionsRef}>
        <button
          type="button"
          className={`btn sim-primary ${autoMs && atFront ? 'sim-auto-btn' : ''}`}
          disabled={busy || asking}
          onClick={() => {
            if (!atFront) {
              setFresh(-1)
              return setView(stepIndex)
            }
            void goNext(false)
          }}
        >
          {autoMs && atFront && !busy && !asking && settled >= stepIndex && <AutoFill key={stepIndex} ms={autoMs} onEnd={() => void goNext(false)} />}
          {atFront ? nextText : t('지금 단계로', 'Back to current step')}
        </button>
        {!last && atFront && !noSkip && (
          <button type="button" className="btn" disabled={busy || asking} onClick={() => void goNext(true)}>
            {t('결과까지', 'Skip to result')}
          </button>
        )}
      </div>
    </div>
  )
}
