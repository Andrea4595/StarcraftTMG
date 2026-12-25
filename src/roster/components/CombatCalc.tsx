import { useMemo, useState, type ReactNode } from 'react'
import type { RaceData, Roster, Rule, UnitCard, WeaponProfile } from '../../types'
import { useLang, localize, useT, type Lang } from '../../LangContext'
import { raceNameLabel, abilityTypeLabel } from '../../components/card/gameTerms'
import { localizeTag } from '../../components/card/tagLabels'
import { findUnit, unitActiveAbilities, weaponModelCount } from '../rosterCalc'
import { useOpponent } from '../opponent'
import { computeAttack, type AttackResult } from '../combatCalc'
import {
  buildAttack,
  collectEffectOptions,
  templateBonus,
  unitWeapons,
  weaponKeyword,
  KEYWORD_FIELDS,
  type CalcBuild,
  type CalcSetup,
  type CalcUnit,
  type EffectOption,
  type FieldState,
  type ManualMods,
  type ModField,
  type Situation,
} from '../combatEffects'
import type { AttackEffect } from '../../data/attackEffects'
import '../combatCalc.css'
import { Stepper } from '../../components/Stepper'

/** 고를 수 있는 유닛 하나. key로 고른 상태를 기억한다 */
interface PickOption {
  key: string
  group: string
  label: string
  calc: CalcUnit
  /** 처음 고를 때 넣는 모형 수 */
  models: number
  /** 그 무기를 든 모형 수가 유닛 모형 수와 다를 때 (전문가 무기 1기, 야생 변이 3기 → 소총 3기) */
  weaponModels?: (weaponId: string) => number | undefined
}

/** 공격 모형 수 처음 값: 그 무기를 든 모형만 (없으면 1) */
function startAttackers(o: PickOption | undefined, weaponId: string | undefined): number {
  if (!o) return 1
  const n = weaponId !== undefined ? o.weaponModels?.(weaponId) : undefined
  return Math.max(1, Math.min(o.models, n ?? o.models))
}

const NO_SITUATION: Situation = { burst: false, lockedIn: false, longRangeModels: 0, templateModels: 1 }

function rosterOptions(group: string, race: RaceData, roster: Roster, lang: Lang, keyPrefix: string): PickOption[] {
  const out: PickOption[] = []
  for (const entry of roster.units) {
    if (entry.dead) continue
    const unit = findUnit(race, entry.unitId)
    if (!unit) continue
    const tierIndex = entry.spawnedTierIndex ?? entry.reserveTierIndex ?? entry.squadTierIndex
    const tier = unit.squad[tierIndex]
    const models = tier?.modelMax ?? 1
    const pick = { ...entry, squadTierIndex: tierIndex }
    out.push({
      key: `${keyPrefix}:${entry.id}`,
      group,
      label: `${localize(unit.name, lang)} ×${models}`,
      calc: { unit, abilities: unitActiveAbilities(unit, entry), entryId: entry.id, roster: { race, roster }, resource: race.resourceLabel.abbr },
      models,
      weaponModels: (weaponId) => weaponModelCount(unit, pick, weaponId),
    })
  }
  return out
}

function catalogOptions(races: RaceData[], lang: Lang): PickOption[] {
  const out: PickOption[] = []
  for (const race of races) {
    const units = [...race.units].sort((a, b) => localize(a.name, lang).localeCompare(localize(b.name, lang)))
    for (const unit of units) {
      out.push({
        key: `all:${race.id}:${unit.id}`,
        group: raceNameLabel(race.name, lang),
        label: localize(unit.name, lang),
        // 전체 카드에서 고르면 업그레이드를 모두 고를 수 있게 둔다
        calc: { unit, abilities: [...unit.abilities, ...unit.upgrades.map((u) => u.ability)], resource: race.resourceLabel.abbr },
        models: unit.squad[0]?.modelMax ?? 1,
      })
    }
  }
  return out
}

/** 수정치처럼 부호가 의미 있는 값: +1, −2 */
const signedText = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : String(v))

function Switch({ on, onChange, disabled = false, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`calc-switch ${on ? 'is-on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!on)}
    />
  )
}

/** 효과 수치를 짧은 글로 (예: '정밀(3)', '최종 피해 −2') */
function effectSummary(e: AttackEffect, lang: Lang): string {
  const ko = lang === 'ko'
  const parts: string[] = []
  const m = e.mods ?? {}
  const sign = (n: number) => (n > 0 ? `+${n}` : `−${-n}`)
  if (m.precision) parts.push(ko ? `정밀(${m.precision})` : `PRECISION (${m.precision})`)
  if (m.crit) parts.push(ko ? `치명타(${m.crit})` : `CRITICAL HIT (${m.crit})`)
  if (m.roa) parts.push(ko ? `타수 ${sign(m.roa)}` : `RoA ${sign(m.roa)}`)
  if (m.hitMod) parts.push(ko ? `명중 ${sign(m.hitMod)}` : `Hit ${sign(m.hitMod)}`)
  if (m.antiEvade) parts.push(ko ? `회피 억제(${m.antiEvade})` : `ANTI-EVADE (${m.antiEvade})`)
  if (m.armourMod) parts.push(ko ? `방어 ${sign(m.armourMod)}` : `Armour ${sign(m.armourMod)}`)
  if (m.tough) parts.push(ko ? `강인함(${m.tough})` : `TOUGH (${m.tough})`)
  if (m.dodge) parts.push(ko ? `경감(${m.dodge})` : `DODGE (${m.dodge})`)
  if (m.evade) parts.push(ko ? '회피 굴림' : 'Evade Roll')
  if (m.evadeMod) parts.push(ko ? `회피 ${sign(m.evadeMod)}` : `Evade ${sign(m.evadeMod)}`)
  if (m.reduce) {
    const per = e.reducePerModel ? (ko ? '모형마다 ' : 'per model ') : ''
    const floor = e.reduceMin1 ? (ko ? ' (최소 1)' : ' (min 1)') : ''
    parts.push(ko ? `최종 피해 ${per}−${m.reduce}${floor}` : `Total Damage ${per}−${m.reduce}${floor}`)
  }
  if (m.concentrated) parts.push(ko ? `점사(${m.concentrated})` : `CONCENTRATED FIRE (${m.concentrated})`)
  if (e.damage !== undefined) parts.push(ko ? `피해 ${e.damage}` : `Damage ${e.damage}`)
  if (e.damageFromTargetSize) parts.push(ko ? '피해 = 대상 크기' : 'Damage = target Size')
  if (e.damageMax !== undefined) parts.push(ko ? `받는 피해 특성 최대 ${e.damageMax}` : `Attacking Damage max ${e.damageMax}`)
  if (e.pierce) parts.push(ko ? `${localizeTag(e.pierce.tag, lang)}(${e.pierce.value}) 관통` : `PIERCE ${e.pierce.tag} (${e.pierce.value})`)
  if (e.surge) parts.push(ko ? `상성 ${e.surge.types.map((t) => localizeTag(t, lang)).join('·')} ${e.surge.die}` : `Surge ${e.surge.types.join('/')} ${e.surge.die}`)
  if (e.evadeFixed !== undefined) parts.push(ko ? `회피 ${e.evadeFixed}+ 고정` : `Evade fixed ${e.evadeFixed}+`)
  return parts.join(', ')
}

const pct = (p: number) => {
  const v = p * 100
  if (v > 0 && v < 1) return '<1%'
  if (v < 100 && v > 99) return '>99%'
  return `${Math.round(v)}%`
}
const num = (n: number) => (Math.round(n * 10) / 10).toFixed(1)

export function CombatCalc({ races, roster }: { races: RaceData[]; roster: Roster }) {
  const t = useT()
  const { lang } = useLang()
  const race = races.find((r) => r.id === roster.raceId)
  const opponent = useOpponent(races, roster)

  const options = useMemo(() => {
    const mine = race ? rosterOptions(t('이 로스터', 'This roster'), race, roster, lang, 'mine') : []
    const opp = opponent ? rosterOptions(t('상대 로스터', 'Opponent roster'), opponent.race, opponent.roster, lang, 'opp') : []
    return [...mine, ...opp, ...catalogOptions(races, lang)]
  }, [race, roster, opponent, races, lang, t])
  const attackerOptions = options.filter((o) => unitWeapons(o.calc.abilities).length > 0)

  const [attackerKey, setAttackerKey] = useState<string>(() => attackerOptions[0]?.key ?? '')
  const [targetKey, setTargetKey] = useState<string>(() => (options.find((o) => o.key.startsWith('opp:')) ?? options.find((o) => o.key.startsWith('all:')))?.key ?? '')
  const attackerPick = attackerOptions.find((o) => o.key === attackerKey) ?? attackerOptions[0]
  const targetPick = options.find((o) => o.key === targetKey) ?? options[0]

  const [weaponId, setWeaponId] = useState<string | null>(null)
  const [attackers, setAttackers] = useState<number>(() => startAttackers(attackerPick, attackerPick ? unitWeapons(attackerPick.calc.abilities)[0]?.id : undefined))
  const [visible, setVisible] = useState<number>(() => targetPick?.models ?? 1)
  const [marker, setMarker] = useState(0)
  const [shielded, setShielded] = useState(true)
  const [situation, setSituation] = useState<Situation>(NO_SITUATION)
  const [toggles, setToggles] = useState<Record<string, boolean>>({})
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [manual, setManual] = useState<ManualMods>({})

  const pickAttacker = (key: string) => {
    const o = attackerOptions.find((x) => x.key === key)
    setAttackerKey(key)
    setWeaponId(null)
    setAttackers(startAttackers(o, o ? unitWeapons(o.calc.abilities)[0]?.id : undefined))
    setSituation(NO_SITUATION)
  }
  const pickTarget = (key: string) => {
    const o = options.find((x) => x.key === key)
    setTargetKey(key)
    setVisible(o?.models ?? 1)
    setMarker(0)
    setShielded(true)
  }
  /** 공격·대상 바꾸기: 대상이 무기가 없는 유닛이면 바꿀 수 없다 */
  const canSwap = !!targetPick && attackerOptions.some((o) => o.key === targetPick.key)
  const swap = () => {
    if (!attackerPick || !targetPick || !canSwap) return
    const a = attackerPick
    const b = targetPick
    setAttackerKey(b.key)
    setTargetKey(a.key)
    setWeaponId(null)
    setAttackers(visible)
    setVisible(attackers)
    setMarker(0)
    setShielded(true)
    setSituation(NO_SITUATION)
  }

  const weapons = attackerPick ? unitWeapons(attackerPick.calc.abilities) : []
  const weapon = weapons.find((w) => w.id === weaponId) ?? weapons[0]

  const attackOptions = useMemo(
    () => (attackerPick && weapon && targetPick ? collectEffectOptions('attack', attackerPick.calc, weapon, targetPick.calc.unit) : []),
    [attackerPick, weapon, targetPick],
  )
  const defendOptions = useMemo(
    () => (attackerPick && weapon && targetPick ? collectEffectOptions('defend', targetPick.calc, weapon, targetPick.calc.unit) : []),
    [attackerPick, weapon, targetPick],
  )
  const isOn = (o: EffectOption) => toggles[o.id] ?? o.effect.defaultOn ?? false
  const countOf = (o: EffectOption) => counts[o.id] ?? o.perModelMax ?? 1

  if (!attackerPick || !targetPick || !weapon) {
    return <p className="calc-empty">{t('공격할 수 있는 유닛이 없어요.', 'No unit with a weapon to pick.')}</p>
  }

  const setupWith = (flip?: string): CalcSetup => ({
    attacker: attackerPick.calc.unit,
    weapon,
    attackers,
    target: targetPick.calc.unit,
    visible,
    marker,
    shielded,
    situation,
    active: [...attackOptions, ...defendOptions]
      .filter((o) => (o.id === flip ? !isOn(o) : isOn(o)))
      .map((option) => ({ option, count: countOf(option) })),
    manual,
  })

  const build = buildAttack(setupWith())
  const result = computeAttack(build.input)
  const deltaOf = (o: EffectOption) => computeAttack(buildAttack(setupWith(o.id)).input).expectedKills - result.expectedKills

  const target = targetPick.calc.unit
  const attackerUnit = attackerPick.calc.unit

  return (
    <div className="calc">
      <AttackerCard
        options={attackerOptions}
        pick={attackerPick}
        onPick={pickAttacker}
        weapons={weapons}
        weapon={weapon}
        onWeapon={(id) => {
          setWeaponId(id)
          setAttackers(startAttackers(attackerPick, id))
          setSituation(NO_SITUATION)
        }}
        attackers={attackers}
        setAttackers={setAttackers}
        situation={situation}
        setSituation={setSituation}
        build={build}
        lang={lang}
      />
      <div className="calc-swap-row">
        <button type="button" className="btn calc-swap" onClick={swap} disabled={!canSwap}>
          ⇅ {t('공격·대상 바꾸기', 'Swap attacker and target')}
        </button>
      </div>
      <TargetCard
        options={options}
        pick={targetPick}
        onPick={pickTarget}
        visible={visible}
        setVisible={setVisible}
        marker={marker}
        setMarker={setMarker}
        shielded={shielded}
        setShielded={setShielded}
        lang={lang}
      />
      <Notes weapon={weapon} attacker={attackerUnit} target={target} build={build} lang={lang} />

      <section className="calc-card">
        <div className="calc-card-head">
          <span>{t('능력', 'Abilities')}</span>
          <span className="calc-card-head-note">{t('조건이 맞는 것만 켜세요', 'Turn on what applies')}</span>
        </div>
        <EffectGroup
          title={t('공격하는 쪽', 'Attacking side')}
          options={attackOptions}
          isOn={isOn}
          countOf={countOf}
          setOn={(o, v) => setToggles((s) => ({ ...s, [o.id]: v }))}
          setCount={(o, v) => setCounts((s) => ({ ...s, [o.id]: v }))}
          deltaOf={deltaOf}
          lang={lang}
        />
        <EffectGroup
          title={t('대상 쪽', 'Target side')}
          options={defendOptions}
          isOn={isOn}
          countOf={countOf}
          setOn={(o, v) => setToggles((s) => ({ ...s, [o.id]: v }))}
          setCount={(o, v) => setCounts((s) => ({ ...s, [o.id]: v }))}
          deltaOf={deltaOf}
          lang={lang}
        />
        <p className="calc-note">
          {t(
            '이 유닛·로스터의 능력과 전술 카드 중 공격 결과를 바꾸는 것만 보여요. 분류가 안 맞는 능력은 숨겨요. 거리·점막 같은 조건은 직접 보고 켜세요.',
            'Only abilities and tactical cards that change the attack are listed, and ones whose tags do not match are hidden. Check range, creep and other conditions yourself.',
          )}
        </p>
      </section>

      <ManualCard build={build} manual={manual} setManual={setManual} evadePossible={build.evade.possible} lang={lang} />

      <ResultCard result={result} build={build} lang={lang} />
      {/* 값을 바꾸는 동안 늘 보이도록 본문 아래쪽에 붙어 있는 요약 */}
      <ResultSummary result={result} models={build.input.models} lang={lang} />
    </div>
  )
}

function UnitSelect({ options, value, onChange, label }: { options: PickOption[]; value: string; onChange: (key: string) => void; label: string }) {
  const groups: { name: string; items: PickOption[] }[] = []
  for (const o of options) {
    const last = groups.at(-1)
    if (last && last.name === o.group) last.items.push(o)
    else groups.push({ name: o.group, items: [o] })
  }
  return (
    <select className="calc-select" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {groups.map((g) => (
        <optgroup key={g.name} label={g.name}>
          {g.items.map((o) => (
            <option key={o.key} value={o.key}>{o.label}</option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <span className="calc-stat">
      {label} <b>{value}</b>
    </span>
  )
}

function AttackerCard({ options, pick, onPick, weapons, weapon, onWeapon, attackers, setAttackers, situation, setSituation, build, lang }: {
  options: PickOption[]
  pick: PickOption
  onPick: (key: string) => void
  weapons: WeaponProfile[]
  weapon: WeaponProfile
  onWeapon: (id: string) => void
  attackers: number
  setAttackers: (n: number) => void
  situation: Situation
  setSituation: (s: Situation) => void
  build: CalcBuild
  lang: Lang
}) {
  const t = useT()
  const s = weapon.stat
  const template = templateBonus(weapon)
  const burst = weaponKeyword(weapon, 'BURST FIRE')
  const locked = weaponKeyword(weapon, 'LOCKED IN')
  const longRange = weaponKeyword(weapon, 'LONG RANGE')
  const kw = s.keyword.map((k) => `${k.name}${k.suffix ? ` ${k.suffix}` : ''}`).join(', ')
  return (
    <section className="calc-card">
      <div className="calc-card-head">
        <span>{t('공격', 'Attacker')}</span>
      </div>
      <UnitSelect options={options} value={pick.key} onChange={onPick} label={t('공격하는 유닛', 'Attacking unit')} />
      <div className="calc-chips" role="radiogroup" aria-label={t('무기', 'Weapon')}>
        {weapons.map((w) => (
          <button
            type="button"
            role="radio"
            aria-checked={w.id === weapon.id}
            key={w.id}
            className={`calc-chip ${w.id === weapon.id ? 'is-on' : ''}`}
            onClick={() => onWeapon(w.id)}
          >
            {localize(w.name, lang)}
          </button>
        ))}
      </div>
      <div className="calc-stats">
        <Stat label={t('사거리', 'RNG')} value={s.rng === 'E' ? 'E' : `${s.rng}"`} />
        <Stat label={t('타수', 'RoA')} value={String(s.roa)} />
        <Stat label={t('명중', 'HIT')} value={s.hit} />
        <Stat
          label={t('상성', 'Surge')}
          value={build.surge.types.length > 0 && build.surge.die !== '-' ? `${build.surge.types.map((x) => localizeTag(x, lang)).join('·')} ${build.surge.die}` : '-'}
        />
        <Stat label={t('피해', 'DMG')} value={s.dmg} />
      </div>
      {kw && <div className="calc-kw">{kw}</div>}
      {template !== null ? (
        <div className="calc-row">
          <span>{t('템플릿에 덮인 대상 모형', 'Target models under the template')}</span>
          <Stepper max={99} value={situation.templateModels} min={1} onChange={(v) => setSituation({ ...situation, templateModels: v })} label={t('덮인 모형', 'Covered models')} />
        </div>
      ) : (
        <div className="calc-row">
          <span>{t('공격하는 모형', 'Attacking models')}</span>
          <Stepper max={99} value={attackers} min={1} onChange={setAttackers} label={t('공격하는 모형', 'Attacking models')} />
        </div>
      )}
      {burst && (
        <div className="calc-row">
          <span>{t(`대상이 ${burst.suffix?.split(' ')[0] ?? ''} 이내 (집중 포화)`, `Target within ${burst.suffix?.split(' ')[0] ?? ''} (BURST FIRE)`)}</span>
          <Switch on={situation.burst} onChange={(v) => setSituation({ ...situation, burst: v })} label="BURST FIRE" />
        </div>
      )}
      {locked && s.rng !== 'E' && (
        <div className="calc-row">
          <span>{t('대상이 정지한 상태 (정지 사격)', 'Target is Stationary (LOCKED IN)')}</span>
          <Switch on={situation.lockedIn} onChange={(v) => setSituation({ ...situation, lockedIn: v })} label="LOCKED IN" />
        </div>
      )}
      {longRange && template === null && (
        <div className="calc-row">
          <span>
            {t('기본 사거리 밖에서 쏘는 모형', 'Models beyond base range')}
            <small>{t('장거리 사격: 명중 −1로 따로 굴려요', 'LONG RANGE: rolled separately at −1 to hit')}</small>
          </span>
          <Stepper value={Math.min(situation.longRangeModels, attackers)} max={attackers} onChange={(v) => setSituation({ ...situation, longRangeModels: v })} label={t('장거리 모형', 'Long range models')} />
        </div>
      )}
    </section>
  )
}

function TargetCard({ options, pick, onPick, visible, setVisible, marker, setMarker, shielded, setShielded, lang }: {
  options: PickOption[]
  pick: PickOption
  onPick: (key: string) => void
  visible: number
  setVisible: (n: number) => void
  marker: number
  setMarker: (n: number) => void
  shielded: boolean
  setShielded: (v: boolean) => void
  lang: Lang
}) {
  const t = useT()
  const u = pick.calc.unit
  const st = u.stat
  return (
    <section className="calc-card">
      <div className="calc-card-head">
        <span>{t('대상', 'Target')}</span>
      </div>
      <UnitSelect options={options} value={pick.key} onChange={onPick} label={t('대상 유닛', 'Target unit')} />
      <div className="calc-stats">
        <Stat label={t('방어', 'ARM')} value={st.arm} />
        <Stat label={t('회피', 'EVA')} value={st.eva} />
        <Stat label={t('체력', 'HP')} value={st.hp} />
        {st.shld !== null && <Stat label={t('보호막', 'SHLD')} value={st.shld} />}
        {st.siz !== null && <Stat label={t('크기', 'SIZ')} value={st.siz} />}
      </div>
      <div className="calc-kw">{u.tags.filter((tag) => tag.name !== 'Unique').map((tag) => localizeTag(tag.name, lang)).join(' · ')}</div>
      <div className="calc-row">
        <span>{t('보이는 모형', 'Visible models')}</span>
        <Stepper max={99} value={visible} min={1} onChange={setVisible} label={t('보이는 모형', 'Visible models')} />
      </div>
      <div className="calc-row">
        <span>{t('피해 마커', 'Damage markers')}</span>
        <Stepper max={99} value={marker} onChange={setMarker} label={t('피해 마커', 'Damage markers')} />
      </div>
      {st.shld !== null && st.shld > 0 && (
        <div className="calc-row">
          <span>
            {t('보호막 가동 상태', 'Shielded')}
            <small>{t(`첫 모형 체력 +${st.shld}`, `First model HP +${st.shld}`)}</small>
          </span>
          <Switch on={shielded} onChange={setShielded} label={t('보호막 가동', 'Shielded')} />
        </div>
      )}
    </section>
  )
}

/** 상성 적용 여부, 대상 유형이 안 맞는 무기 등 짧은 안내 */
function Notes({ weapon, attacker, target, build, lang }: { weapon: WeaponProfile; attacker: UnitCard; target: UnitCard; build: CalcBuild; lang: Lang }) {
  const t = useT()
  const tags = new Set(target.tags.map((x) => x.name))
  const flying = tags.has('Flying')
  const notes: string[] = []
  if (weapon.stat.tgt === 'Ground' && flying) notes.push(t('이 무기는 지상 대상만 공격할 수 있어요.', 'This weapon can only target Ground units.'))
  if (weapon.stat.tgt === 'Flying' && !flying) notes.push(t('이 무기는 공중 대상만 공격할 수 있어요.', 'This weapon can only target Flying units.'))
  if (weapon.stat.rng === 'E' && flying) notes.push(t('공중 유닛은 근접전 공격의 대상이 될 수 없어요.', 'Flying units cannot be targeted by close combat attacks.'))
  if (attacker === target) notes.push(t('공격과 대상이 같은 유닛이에요.', 'Attacker and target are the same unit.'))
  const surgeTypes = build.surge.types.map((x) => localizeTag(x, lang)).join('·')
  if (build.surge.types.length > 0 && build.surge.die !== '-') {
    notes.push(
      build.surge.applies
        ? t(`대상이 ${surgeTypes}이라 상성이 적용돼요.`, `Target is ${build.surge.types.join('/')}, so surge applies.`)
        : t(`대상이 ${surgeTypes}이 아니라 상성은 버려요.`, `Target is not ${build.surge.types.join('/')}, so surge is discarded.`),
    )
  }
  if (notes.length === 0) return null
  return (
    <ul className="calc-notes">
      {notes.map((n) => <li key={n}>{n}</li>)}
    </ul>
  )
}

function EffectGroup({ title, options, isOn, countOf, setOn, setCount, deltaOf, lang }: {
  title: string
  options: EffectOption[]
  isOn: (o: EffectOption) => boolean
  countOf: (o: EffectOption) => number
  setOn: (o: EffectOption, v: boolean) => void
  setCount: (o: EffectOption, v: number) => void
  deltaOf: (o: EffectOption) => number
  lang: Lang
}) {
  const t = useT()
  return (
    <div className="calc-effects">
      <div className="calc-sub-head">{title}</div>
      {options.length === 0 && <p className="calc-none">{t('적용할 능력 없음', 'Nothing to apply')}</p>}
      {options.map((o) => {
        const on = isOn(o)
        const d = deltaOf(o)
        // 켜져 있으면 끌 때의 변화를 뒤집어 '켜서 얻는 변화'로 보여 준다
        const gain = on ? -d : d
        const deltaText = Math.abs(gain) < 0.005
          ? t('변화 없음', 'No change')
          : `${gain > 0 ? '+' : '−'}${Math.abs(gain).toFixed(2)}${t('기', '')}`
        const cost = o.ability.cost
        return (
          <div key={o.id} className={`calc-effect ${on ? 'is-on' : ''}`}>
            <Switch on={on} onChange={(v) => setOn(o, v)} label={localize(o.abilityName, lang)} />
            <div className="calc-effect-body">
              <div className="calc-effect-name">
                <span className={`calc-who ${o.side === 'attack' ? 'is-attack' : 'is-defend'}`}>{localize(o.sourceName, lang)}</span>
                {localize(o.abilityName, lang)}
                {o.isTactical && <span className="calc-tag">{t('전술', 'Tactical')}</span>}
                {o.ability.type === 'Reaction' && <span className="calc-tag">{abilityTypeLabel('Reaction', lang)}</span>}
                {cost !== 0 && <span className="calc-tag">{cost} {o.resource}</span>}
              </div>
              <div className="calc-effect-text">
                {effectSummary(o.effect, lang)}
                {o.effect.when && <> · {localize(o.effect.when, lang)}</>}
              </div>
              {o.effect.reducePerModel && on && (
                <div className="calc-row calc-row-tight">
                  <span>{t('모형 수', 'Models')}</span>
                  <Stepper value={countOf(o)} min={1} max={o.perModelMax ?? 99} onChange={(v) => setCount(o, v)} label={t('모형 수', 'Models')} />
                </div>
              )}
            </div>
            <span className={`calc-delta ${Math.abs(gain) < 0.005 ? '' : gain > 0 ? 'is-up' : 'is-down'}`}>{deltaText}</span>
          </div>
        )
      })}
    </div>
  )
}

interface ManualRowDef {
  field: ModField
  label: Rule
  hint: Rule
  side: 'attack' | 'defend'
  signed?: boolean
}

const STEP_GROUPS: { title: Rule; rows: ManualRowDef[]; evade?: boolean }[] = [
  {
    title: { ko: '1 명중 굴림', en: '1 Hit roll' },
    rows: [
      { field: 'hitMod', label: { ko: '명중 수정치', en: 'Hit modifier' }, hint: { ko: '명중 강화·약화, + 쪽이 쉬워요', en: 'BUFF/DEBUFF Hit, + is easier' }, side: 'attack', signed: true },
      { field: 'roa', label: { ko: '타수 추가 (모형당)', en: 'Extra RoA (per model)' }, hint: { ko: '타수 강화, 집중 포화, 정지 사격', en: 'BUFF RoA, BURST FIRE, LOCKED IN' }, side: 'attack', signed: true },
      { field: 'precision', label: { ko: '정밀', en: 'PRECISION' }, hint: { ko: '실패한 공격 주사위 X개를 명중으로', en: 'Up to X failed attack dice become hits' }, side: 'attack' },
    ],
  },
  {
    title: { ko: '2 상성·치명타', en: '2 Surge & critical hits' },
    rows: [
      { field: 'crit', label: { ko: '치명타', en: 'CRITICAL HIT' }, hint: { ko: '방어 주사위 X개를 바로 피해로', en: 'X armour dice become damage dice' }, side: 'attack' },
      { field: 'dodge', label: { ko: '경감', en: 'DODGE' }, hint: { ko: '상성·치명타로 옮기는 수 −X', en: 'Surge + critical moves −X' }, side: 'defend' },
    ],
  },
  {
    title: { ko: '3 방어 굴림', en: '3 Armour roll' },
    rows: [
      { field: 'armourMod', label: { ko: '방어 수정치', en: 'Armour modifier' }, hint: { ko: '방어 강화·약화, + 쪽이 방어에 유리', en: 'BUFF/DEBUFF Armour, + favours the target' }, side: 'defend', signed: true },
      { field: 'tough', label: { ko: '강인함', en: 'TOUGH' }, hint: { ko: '실패한 방어 X개를 성공으로', en: 'Up to X failed armour dice succeed' }, side: 'defend' },
    ],
  },
  {
    title: { ko: '4 회피 굴림', en: '4 Evade roll' },
    evade: true,
    rows: [
      { field: 'evadeMod', label: { ko: '회피 수정치', en: 'Evade modifier' }, hint: { ko: '+ 쪽이 회피에 유리', en: '+ favours the target' }, side: 'defend', signed: true },
      { field: 'antiEvade', label: { ko: '회피 억제', en: 'ANTI-EVADE' }, hint: { ko: '회피 굴림 −X', en: '−X to the evade roll' }, side: 'attack' },
    ],
  },
  {
    title: { ko: '5 피해', en: '5 Damage' },
    rows: [
      { field: 'damage', label: { ko: '피해 특성', en: 'Damage' }, hint: { ko: '관통이면 X로 바뀌어요', en: 'PIERCE changes it to X' }, side: 'attack' },
      { field: 'reduce', label: { ko: '최종 피해 감소', en: 'Total damage reduction' }, hint: { ko: '피해 배분 전에 빼요', en: 'Subtracted before allocation' }, side: 'defend' },
      { field: 'concentrated', label: { ko: '점사', en: 'CONCENTRATED FIRE' }, hint: { ko: '처치 상한 X기 (0 = 없음)', en: 'Kill at most X models (0 = none)' }, side: 'attack' },
    ],
  },
]

function ManualCard({ build, manual, setManual, evadePossible, lang }: {
  build: CalcBuild
  manual: ManualMods
  setManual: (m: ManualMods) => void
  evadePossible: boolean
  lang: Lang
}) {
  const t = useT()
  const touched = Object.keys(manual).length > 0
  /**
   * 칸에는 계산에 쓰는 값을 보여 준다. 키워드 칸은 능력 값보다 낮출 수 없고(가장 높은 값만 쓰므로),
   * 수정치 칸은 능력 값에 직접 넣은 값을 더한다
   */
  const change = (field: ModField, f: FieldState, next: number) => {
    if (field === 'damage') {
      setManual({ ...manual, damage: Math.max(0, next) })
      return
    }
    if (KEYWORD_FIELDS.has(field)) {
      setManual({ ...manual, [field]: Math.max(0, next) })
      return
    }
    setManual({ ...manual, [field]: next - f.auto })
  }
  const minOf = (field: ModField, f: FieldState) => {
    if (field === 'damage' || field === 'reduce') return 0
    if (KEYWORD_FIELDS.has(field)) return f.auto
    return -5
  }
  return (
    <section className="calc-card">
      <div className="calc-card-head">
        <span>{t('직접 보정', 'Manual adjustments')}</span>
        <button type="button" className="calc-link" onClick={() => setManual({})} disabled={!touched}>
          {t('직접 넣은 값 지우기', 'Clear manual values')}
        </button>
      </div>
      {STEP_GROUPS.map((g) => (
        <div key={g.title.en} className="calc-step-group">
          <div className="calc-step-title">{localize(g.title, lang)}</div>
          {g.evade && (
            <div className="calc-row">
              <span>
                {t('회피 굴림 함', 'Target makes Evade Rolls')}
                <small>{t('교전 중인 대상에게 원거리 공격, 은신·잠복, 곡사(시야 밖), 능력', 'Ranged attack on an engaged target, HIDDEN/BURROWED, INDIRECT FIRE out of sight, abilities')}</small>
                {build.evade.sources.map((s) => (
                  <span key={s.en} className="calc-src">⚡ {localize(s, lang)}</span>
                ))}
                {!evadePossible && <small>{t('이 대상은 회피 특성이 없어요', 'This target has no Evade characteristic')}</small>}
              </span>
              <Switch
                on={build.evade.on}
                disabled={build.evade.auto || !evadePossible}
                onChange={(v) => setManual({ ...manual, evade: v })}
                label={t('회피 굴림', 'Evade roll')}
              />
            </div>
          )}
          {g.rows.map((row) => {
            const f = build.fields[row.field]
            const isSet = f.value !== (row.field === 'damage' ? f.auto : 0) || f.sources.length > 0
            return (
              <div key={row.field} className="calc-row calc-mod-row">
                <span>
                  {localize(row.label, lang)}
                  <span className={`calc-side ${row.side === 'attack' ? 'is-attack' : 'is-defend'}`}>
                    {row.side === 'attack' ? t('공격', 'Atk') : t('대상', 'Tgt')}
                  </span>
                  <small>{localize(row.hint, lang)}</small>
                  {f.sources.map((s) => (
                    <span key={s.label.en} className={`calc-src ${row.side === 'defend' ? 'is-defend' : ''}`}>
                      ⚡ {localize(s.label, lang)} {row.signed && s.value > 0 ? `+${s.value}` : s.value}
                    </span>
                  ))}
                </span>
                <Stepper
                  value={f.value}
                  min={minOf(row.field, f)}
                  max={99}
                  display={row.signed ? signedText(f.value) : undefined}
                  highlight={isSet}
                  onChange={(v) => change(row.field, f, v)}
                  label={localize(row.label, lang)}
                />
              </div>
            )
          })}
        </div>
      ))}
      <p className="calc-note">
        {t(
          '⚡는 무기 키워드나 켠 능력이 넣은 값이에요. 같은 키워드는 가장 높은 값만 쓰고, 수정치는 더해요 (룰북 11장, 3.4). 명중·방어·회피 수치는 2+~6+ 사이로 맞춰요.',
          '⚡ marks values from weapon keywords or abilities. The same keyword uses only its highest value; modifiers add up (rulebook 11, 3.4). Rolls stay between 2+ and 6+.',
        )}
      </p>
    </section>
  )
}

function ResultSummary({ result, models, lang }: { result: AttackResult; models: number; lang: Lang }) {
  const ko = lang === 'ko'
  const atLeastOne = 1 - (result.kills[0] ?? 0)
  const wipe = result.kills[models] ?? 0
  return (
    <div className="calc-summary">
      <div className="calc-summary-main">
        <span className="calc-summary-big">{num(result.expectedKills)}{ko ? '기' : ''}</span>
        <span className="calc-summary-label">{ko ? '평균 처치' : 'avg kills'}</span>
      </div>
      <div className="calc-summary-side">
        <span>{ko ? '1기 이상' : '1+ kill'} <b>{pct(atLeastOne)}</b> · {ko ? '전멸' : 'Wipe'} <b>{pct(wipe)}</b></span>
        <span>{ko ? '평균 피해' : 'Avg damage'} <b>{num(result.expectedDamage)}</b></span>
      </div>
    </div>
  )
}

function ResultCard({ result, build, lang }: { result: AttackResult; build: CalcBuild; lang: Lang }) {
  const t = useT()
  const st = result.stages
  const max = Math.max(1, st.attack)
  const rows: { label: string; value: number; kind?: 'surge' | 'final' }[] = [
    { label: t('공격 주사위', 'Attack dice'), value: st.attack },
    { label: t('명중', 'Hits'), value: st.hits },
  ]
  if (build.input.precision > 0) rows.push({ label: t('+정밀', '+Precision'), value: st.afterPrecision })
  if (st.moved > 0.0001) rows.push({ label: t('상성·치명타', 'Surge/crit'), value: st.moved, kind: 'surge' })
  rows.push({ label: t('방어 실패', 'Armour failed'), value: st.armourFailed })
  rows.push({ label: t('피해 주사위', 'Damage dice'), value: st.damageDice, kind: build.evadeTarget === null ? 'final' : undefined })
  if (build.evadeTarget !== null) rows.push({ label: t('회피 후', 'After evade'), value: st.afterEvade, kind: 'final' })
  const peak = Math.max(...result.kills, 0.0001)
  const targets: string[] = []
  if (build.hitTarget !== null) targets.push(`${t('명중', 'Hit')} ${build.hitTarget}+`)
  targets.push(`${t('방어', 'Armour')} ${build.armourTarget === null ? '-' : `${build.armourTarget}+`}`)
  targets.push(build.evadeTarget === null ? t('회피 굴림 없음', 'No evade roll') : `${t('회피', 'Evade')} ${build.evadeTarget}+`)
  targets.push(`${t('피해', 'Damage')} ${build.input.damage}`)
  return (
    <section className="calc-card">
      <div className="calc-card-head">
        <span>{t('결과', 'Result')}</span>
        <span className="calc-card-head-note">{t('평균, 룰북 8.7.4 순서', 'Averages, rulebook 8.7.4 order')}</span>
      </div>
      <div className="calc-funnel">
        {rows.map((r) => (
          <div key={r.label} className="calc-funnel-row">
            <span className="calc-funnel-label">{r.label}</span>
            <span className="calc-funnel-track">
              <i className={r.kind ? `is-${r.kind}` : ''} style={{ width: `${Math.min(100, (r.value / max) * 100)}%` }} />
            </span>
            <span className="calc-funnel-value">{num(r.value)}</span>
          </div>
        ))}
      </div>
      <p className="calc-note">{targets.join(' · ')}</p>
      <div className="calc-sub-head">{t('처치 모형 수 확률', 'Chance of models destroyed')}</div>
      <div className="calc-bars">
        {result.kills.map((p, k) => (
          <div key={k} className={`calc-bar ${k === 0 ? 'is-zero' : ''}`}>
            <em>{pct(p)}</em>
            <i style={{ height: `${Math.max(p > 0.0005 ? 2 : 1, Math.round((p / peak) * 60))}px` }} />
            <span>{k}{lang === 'ko' ? '기' : ''}</span>
          </div>
        ))}
      </div>
      <p className="calc-note">
        {t(`공격 뒤 남는 피해 마커 평균 ${num(result.expectedMarkerAfter)}`, `Average damage markers left: ${num(result.expectedMarkerAfter)}`)}
      </p>
      <div className="calc-warn">
        <b>{t('계산하지 않는 것', 'Not calculated')}</b>
        <span>
          {t(
            '시야·사거리·엄폐, 반응형 능력의 사용 여부, 꺼 둔 능력, 전이와 화염 템플릿, 명중 X(Y) 같은 자동 명중. 모형마다 체력이 같다고 보고 계산해요.',
            'Line of sight, range and cover, whether reactions are used, abilities left off, spillover and flamer templates, automatic HITS X (Y). All models are assumed to have the same HP.',
          )}
        </span>
      </div>
    </section>
  )
}
