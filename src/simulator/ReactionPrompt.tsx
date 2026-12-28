import { addMod, chargeOdds, getUnit, resourcesReady, type ChargeOdds, type Game, type ReactionOption, type Side, type Trigger } from '../engine'
import { useLocalize, useT } from '../LangContext'
import { josa } from '../korean'
import { Choice, DecisionCard, useCostLabel } from './Decision'
import { RuleRefButton } from '../components/RuleRefButton'
import { RACE_DATA } from './races'

/** 돌격 선언 반응: 지금 돌격이 닿을 확률 (대상이 여럿이면 함께). 돌격 선언이 아니면 null */
export function declaredChargeOdds(game: Game, trig: Trigger, g2: Game = game): ChargeOdds | null {
  if (trig.kind !== 'chargeDeclared') return null
  const unit = g2.units.find((u) => u.uid === trig.unit)
  if (!unit) return null
  const targets = (trig.targets ?? [trig.target]).map((t) => getUnit(g2, t))
  return chargeOdds(g2, unit, targets.length > 1 ? targets : targets[0])
}

/** 이 반응을 쓰면 돌격하는 유닛의 속도가 줄어드는지: 줄면 그 뒤의 확률 */
function oddsAfter(game: Game, trig: Trigger, o: ReactionOption): ChargeOdds | null {
  const m = o.effect.addMod
  if (trig.kind !== 'chargeDeclared' || !m || m.unit !== trig.unit || m.mod.stat !== 'spd' || !m.mod.debuff) return null
  return declaredChargeOdds(game, trig, addMod(game, m.unit, m.mod))
}

const pct = (p: number) => `${Math.round(p * 100)}%`

/** 돌격 거리 설명 한 줄: 몇 인치, 주사위 몇 이상 */
function chargeLine(o: ChargeOdds): { ko: string; en: string } {
  if (!Number.isFinite(o.need)) return { ko: '닿을 길이 없어요.', en: 'There is no path to reach.' }
  const need = o.need.toFixed(1)
  const base = { ko: `대표 모형이 ${need}″ 가야 닿아요 (속도 ${o.speed}″${o.bonus ? ` + 도약 ${o.bonus}″` : ''} + 돌격 주사위${o.dice === 2 ? ' 2개 중 높은 눈' : ''}).`, en: `Lead model must move ${need}″ (Speed ${o.speed}″${o.bonus ? ` + Leap ${o.bonus}″` : ''} + Charge die${o.dice === 2 ? ', best of 2' : ''}).` }
  if (o.face <= 1) return { ko: `${base.ko} 주사위와 상관없이 닿아요.`, en: `${base.en} Reaches whatever the roll.` }
  if (o.face > 6) return { ko: `${base.ko} 6이 나와도 못 닿아요.`, en: `${base.en} Cannot reach even on a 6.` }
  return { ko: `${base.ko} 주사위 ${o.face}+ 나오면 성공 (약 ${pct(o.p)}).`, en: `${base.en} Succeeds on ${o.face}+ (about ${pct(o.p)}).` }
}

/** 반응을 쓴 뒤의 돌격: 짧게 */
function afterLine(now: ChargeOdds, after: ChargeOdds): { ko: string; en: string } {
  if (after.face > 6) return { ko: `맞히면 속도 ${after.speed}″ → 돌격이 못 닿아요`, en: `If used: Speed ${after.speed}″ → charge can't reach` }
  if (after.face === now.face) return { ko: `맞혀도 필요한 눈은 그대로 ${Math.max(1, after.face)}+`, en: `Still needs ${Math.max(1, after.face)}+ if used` }
  const from = now.face <= 1 ? { ko: '무조건 닿음', en: 'auto' } : { ko: `${now.face}+`, en: `${now.face}+` }
  return { ko: `맞히면 속도 ${after.speed}″ → ${from.ko}에서 ${after.face}+ (${pct(now.p)} → ${pct(after.p)})`, en: `If used: Speed ${after.speed}″ → ${from.en} to ${after.face}+ (${pct(now.p)} → ${pct(after.p)})` }
}

/** 반응 시점을 한 줄로 */
function triggerText(trig: Trigger, name: (uid: string) => string, round = 0): { ko: string; en: string } {
  const t = triggerText0(trig, name, round)
  // 공격이 아닌 명중 X(Y)·피해: 어디서 온 피해인지 앞에 붙인다
  const of = 'roll' in trig && 'hitsOf' in trig.roll ? trig.roll.hitsOf : undefined
  return of ? { ko: `${of.ko}: ${t.ko}`, en: `${of.en}: ${t.en}` } : t
}
function triggerText0(trig: Trigger, name: (uid: string) => string, round: number): { ko: string; en: string } {
  switch (trig.kind) {
    case 'targeted':
      return trig.attack === 'ranged'
        ? { ko: `${josa(name(trig.attacker), '이/가')} ${name(trig.target)}에게 사격을 선언했어요.`, en: `${name(trig.attacker)} declares a Ranged Attack on ${name(trig.target)}.` }
        : { ko: `${josa(name(trig.attacker), '이/가')} ${name(trig.target)}에게 근접 공격을 선언했어요.`, en: `${name(trig.attacker)} declares a Close Combat Attack on ${name(trig.target)}.` }
    case 'beforeArmour':
      return {
        ko: `${josa(name(trig.roll.target), '이/가')} 방어 굴림을 하기 직전이에요 (방어 주사위 ${trig.roll.hits - trig.roll.surged}개, 따로 빼 둔 피해 ${trig.roll.surged}개).`,
        en: `${name(trig.roll.target)} is about to make an Armour Roll (${trig.roll.hits - trig.roll.surged} Armour dice, ${trig.roll.surged} set aside).`,
      }
    case 'beforeEvade':
      return { ko: `${josa(name(trig.roll.target), '이/가')} 회피 굴림을 하기 직전이에요.`, en: `${name(trig.roll.target)} is about to make an Evade Roll.` }
    case 'damage':
      return trig.roll.hitDice.length
        ? { ko: `굴림 결과 ${josa(name(trig.roll.target), '이/가')} 피해 ${josa(String(trig.roll.totalDamage), '을/를')} 받아요 (배분 전).`, en: `After the rolls, ${name(trig.roll.target)} suffers ${trig.roll.totalDamage} Damage (before allocation).` }
        : { ko: `${josa(name(trig.roll.target), '이/가')} 피해 ${josa(String(trig.roll.totalDamage), '을/를')} 받으려 해요 (배분 전).`, en: `${name(trig.roll.target)} is about to suffer ${trig.roll.totalDamage} Damage (before allocation).` }
    case 'attackDone':
      return { ko: `${name(trig.roll.attacker)}의 공격을 모두 처리했어요.`, en: `${name(trig.roll.attacker)}'s attack is fully resolved.` }
    case 'supplyReduced':
      return trig.destroyedOnly
        ? { ko: `${josa(name(trig.unit), '이/가')} 파괴됐어요.`, en: `${name(trig.unit)} was destroyed.` }
        : { ko: `${name(trig.unit)}의 현재 인구수가 줄었어요.`, en: `${name(trig.unit)}'s Current Supply was reduced.` }
    case 'chargeDeclared':
      return { ko: `${josa(name(trig.unit), '이/가')} ${name(trig.target)}에게 돌격을 선언했어요.`, en: `${name(trig.unit)} declares a Charge on ${name(trig.target)}.` }
    case 'chargeRolled':
      return {
        ko: `${name(trig.roll.unit)}의 돌격 거리 ${trig.roll.distance}″ — ${trig.roll.need.toFixed(1)}″가 필요해요.`,
        en: `${name(trig.roll.unit)} rolled ${trig.roll.distance}″ of Charge Distance; ${trig.roll.need.toFixed(1)}″ needed.`,
      }
    case 'chargeDone':
      return { ko: `${name(trig.unit)}의 돌격이 성공했어요.`, en: `${name(trig.unit)}'s Charge succeeded.` }
    case 'activationEnded':
      return { ko: `${josa(name(trig.unit), '이/가')} 활성화를 마쳤어요.`, en: `${name(trig.unit)} ended its Activation.` }
    case 'entered':
      return { ko: `${josa(name(trig.unit), '이/가')} 예비 병력에서 전장에 들어왔어요.`, en: `${name(trig.unit)} entered the battlefield from Reserves.` }
    case 'debuffed':
      return { ko: `${josa(name(trig.unit), '이/가')} 약화 효과를 받았어요.`, en: `${name(trig.unit)} received a DEBUFF.` }
    case 'moveEnded':
      return { ko: `${josa(name(trig.unit), '이/가')} 이동을 마쳤어요.`, en: `${name(trig.unit)} finished its move.` }
    case 'placed':
      return { ko: `${josa(name(trig.unit), '이/가')} 배치 효과를 마쳤어요.`, en: `${name(trig.unit)} resolved a PLACE effect.` }
    case 'roundStart':
      return { ko: `${round}라운드가 시작됐어요.`, en: `Round ${round} begins.` }
    case 'impactSplit':
      return {
        ko: `${josa(name(trig.unit), '이/가')} ${trig.targets.map(name).join('·')}에 함께 돌격했어요. 여러 대상과 교전한 모형의 충격을 어느 쪽에 줄지 골라요.`,
        en: `${name(trig.unit)} charged ${trig.targets.map(name).join(' and ')}. Choose where models Engaged with more than one target put their IMPACT hits.`,
      }
    case 'hiddenLost':
      return { ko: `${josa(name(trig.unit), '이/가')} 은신 상태를 잃었어요.`, en: `${name(trig.unit)} lost the HIDDEN Status.` }
  }
}

export function ReactionPrompt({
  game,
  side,
  sideName,
  trig,
  options,
  onPick,
}: {
  game: Game
  side: Side
  sideName: string
  trig: Trigger
  options: ReactionOption[]
  onPick: (o: ReactionOption | null) => void
}) {
  const t = useT()
  const localize = useLocalize()
  const cardCost = useCostLabel()
  const name = (uid: string) => localize(getUnit(game, uid).card.name)
  const what = triggerText(trig, name, game.round)
  const race = RACE_DATA.find((r) => r.race === game.config.players[side].race)
  const res = race?.resourceLabel.abbr ?? 'CP'
  const ready = resourcesReady(game, side)
  const odds = declaredChargeOdds(game, trig)
  /** 서로 다른 반응형 능력이 둘 이상: 하나를 고르면 나머지는 이번 활성화에 못 쓴다 (10.4) */
  const onlyOne = new Set(options.filter((o) => o.ability.type === 'Reaction').map((o) => `${o.unit ?? o.card}:${o.ability.id}`)).size > 1
  // 다중 대상 돌격의 충격 나누기: 반응이 아니라 돌격한 쪽의 선택 (8.7.7)
  if (trig.kind === 'impactSplit')
    return (
      <DecisionCard
        side={side}
        focus
        who={sideName}
        title={t('충격을 어떻게 나눌까요?', 'How to split IMPACT?')}
        hint={
          <>
            <b>{t(what.ko, what.en)}</b>{' '}
            {t('한 대상과만 교전한 모형은 그 대상에게 줘요. 숫자는 대상마다 충격을 주는 모형 수예요.', 'Models Engaged with only one target hit that target. Numbers are models per target.')}{' '}
            <RuleRefButton num="8.7.7">8.7.7</RuleRefButton>
          </>
        }
        footer={
          <button type="button" className="btn" onClick={() => onPick(null)}>
            {t('자동으로 나누기', 'Split automatically')}
          </button>
        }
      >
        {options.map((o) => (
          <Choice key={o.id} tone="reaction" label={localize(o.summary)} onClick={() => onPick(o)} />
        ))}
      </DecisionCard>
    )
  return (
    <DecisionCard
      side={side}
      focus
      who={sideName}
      title={options.some((o) => o.ability.type === 'Reaction') ? t('반응형 능력을 쓸까요?', 'Use a Reaction?') : t('능력을 쓸까요?', 'Use this ability?')}
      hint={
        <>
          <b>{t(what.ko, what.en)}</b>{' '}
          {odds && (
            <span className="sim-react-charge">
              {(() => {
                const l = chargeLine(odds)
                return t(l.ko, l.en)
              })()}{' '}
              {t('판의 점선이 돌격하는 길이에요.', 'The dashed line on the board is the charge path.')}
            </span>
          )}{' '}
          {t(`이 순간에만 쓸 수 있어요. 준비된 카드 자원 ${ready} ${res}.`, `Only usable right now. Ready resources: ${ready} ${res}.`)}{' '}
          {onlyOne && <b className="sim-react-one">{t('반응은 활성화마다 하나만 쓸 수 있어요.', 'Only one Reaction per Activation.')} </b>}
          <RuleRefButton num="10.4">10.4</RuleRefButton>
        </>
      }
      footer={
        <button type="button" className="btn" onClick={() => onPick(null)}>
          {t('쓰지 않기', "Don't use")}
        </button>
      }
    >
      {options.map((o) => (
        <Choice
          key={o.id}
          tone="reaction"
          ability={o.ability}
          label={localize(o.ability.name)}
          sub={(() => {
            const base = o.card ? localize(o.summary) : `${localize(o.summary)} · ${localize(o.sourceName)}`
            const after = odds && oddsAfter(game, trig, o)
            if (!after) return base
            const l = afterLine(odds, after)
            return (
              <>
                {base}
                <span className="sim-react-after">{t(l.ko, l.en)}</span>
              </>
            )
          })()}
          cost={cardCost(o.card ? o.sourceName : undefined, o.cost, res)}
          onClick={() => onPick(o)}
        >
          <details className="sim-react-rule">
            <summary>{t('카드 문장', 'Card text')}</summary>
            {localize(o.ability.rule)}
          </details>
        </Choice>
      ))}
    </DecisionCard>
  )
}
