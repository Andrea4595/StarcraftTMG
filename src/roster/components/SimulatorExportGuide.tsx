import type { Rule } from '../../types'
import { useLang, localize } from '../../LangContext'

type FieldDoc = { field: string; desc: Rule }

const UNIT_FIELDS: FieldDoc[] = [
  { field: 'name', desc: { ko: '유닛 이름 (한글/영문)', en: 'Unit name (Korean/English)' } },
  {
    field: 'unit_type',
    desc: { ko: '유닛 슬롯 분류 (Hero/Core/Elite/Support/Other)', en: 'Unit slot type (Hero/Core/Elite/Support/Other)' },
  },
  { field: 'model_count', desc: { ko: '이 로스터에 포함된 모형 수', en: 'Number of models included in this roster' } },
  {
    field: 'base_mm',
    desc: { ko: '미니어처 베이스의 실제 물리 크기 (가로/세로, mm)', en: 'Physical size of the miniature base (width/depth, mm)' },
  },
  {
    field: 'base_shape',
    desc: {
      ko: "베이스 모양 — 'circle'(원형), 'oval'(타원형), 'cross'(base_mm 크기의 가로·세로 막대가 중앙에서 겹친 십자형, 예: 밤까마귀)",
      en: "Base shape — 'circle', 'oval', or 'cross' (horizontal and vertical bars of base_mm size crossing at the center, e.g. Raven)",
    },
  },
  {
    field: 'stat',
    desc: {
      ko: '보호막/이동력·대형/회피/방어/체력/크기 등 전체 특성. 해당 특성이 없는 유닛은 null',
      en: 'All stats such as shield, speed/formation, evade, armor, health and size. null if the unit lacks that stat',
    },
  },
  {
    field: 'tags',
    desc: {
      ko: '유닛 분류 태그 (생체/경장갑/지상 등, 한글/영문)',
      en: 'Unit classification tags (Biological, Light, Ground, etc., Korean/English)',
    },
  },
  {
    field: 'is_displacement',
    desc: {
      ko: '유닛 자체가 위치 변환(DISPLACEMENT) 키워드를 지니는지',
      en: 'Whether the unit itself has the DISPLACEMENT keyword',
    },
  },
  {
    field: 'ranges',
    desc: {
      ko: '거리(inch)와 상시 표시 여부(always_show)로 이루어진 범위 표시기 가이드라인 목록',
      en: 'List of range indicator guidelines, each a distance (inches) and whether it is always shown (always_show)',
    },
  },
  {
    field: 'abilities',
    desc: {
      ko: '보유한 룰/무기 능력 전체 목록. 이름, 설명, 무기 특성, 업그레이드로 얻었는지(is_upgrade)를 포함',
      en: 'Full list of rule and weapon abilities, including name, description, weapon stats and whether it came from an upgrade (is_upgrade)',
    },
  },
  {
    field: 'squad_tiers',
    desc: {
      ko: '이 유닛의 전체 스쿼드 등급 목록 (모형 수 범위 오름차순) — 각 등급은 model_min/model_max(모형 수 범위), supply(인구수), pts(광물 비용). 게임 중 모형이 줄어들 때 이 목록에서 해당하는 등급을 찾아 인구수를 실시간으로 갱신하는 데 쓴다',
      en: "All squad tiers of this unit (ascending by model count) — each tier has model_min/model_max (model count range), supply, and pts (mineral cost). Use it to find the matching tier and update supply live as models are lost during a game",
    },
  },
  {
    field: 'squad_tier_index',
    desc: {
      ko: '로스터에서 선택한 스쿼드 등급이 squad_tiers 중 몇 번째(0-based)인지 — 배치 시 초기 상태',
      en: 'Index (0-based) into squad_tiers of the squad tier chosen in the roster — the initial state at deployment',
    },
  },
  {
    field: 'supply_override',
    desc: {
      ko: '보급품 한도 계산 시 squad_tiers의 supply 대신 이 값을 대입해 취급해야 하면 그 값(더하는 보정치가 아니라 대입값), 아니면 null. 예: 의무관이 "고급 의무관 시설"을 장착하면 0',
      en: 'If supply limit calculations should use this value instead of the squad_tiers supply, that value (a replacement, not a modifier); otherwise null. e.g. 0 when a Medic equips "Advanced Medic Facilities"',
    },
  },
  {
    field: 'specialists',
    desc: {
      ko: '이 유닛이 장착한 업그레이드 중 SPECIALIST 키워드를 가진 무기가 있으면 그 무기 이름 목록 (한글/영문)',
      en: "Names of weapons with the SPECIALIST keyword among this unit's equipped upgrades (Korean/English)",
    },
  },
  {
    field: 'summoned_by',
    desc: {
      ko: '다른 카드/유닛의 능력으로 자동 소환되어 로스터에 추가된 유닛이면 그 출처 정보(source_name: 출처 카드/유닛 이름, ability_name: 소환을 일으킨 능력 이름), 수동으로 추가한 유닛이면 null',
      en: "If the unit was added automatically by another card's or unit's ability, its source (source_name: name of the source card/unit, ability_name: name of the summoning ability); null if added manually",
    },
  },
]

const TOKEN_FIELDS: FieldDoc[] = [
  {
    field: 'name',
    desc: {
      ko: '토큰 이름 (한글/영문) — 역장, 점막 종양, 그림자 등',
      en: 'Token name (Korean/English) — Force Field, Creep Tumor, Shade, etc.',
    },
  },
  { field: 'base_mm', desc: { ko: '토큰의 실제 물리 베이스 크기 (mm)', en: 'Physical base size of the token (mm)' } },
  {
    field: 'is_displacement',
    desc: { ko: '이 토큰이 위치 변환(DISPLACEMENT) 키워드를 지니는지', en: 'Whether this token has the DISPLACEMENT keyword' },
  },
  {
    field: 'ranges',
    desc: {
      ko: '거리(inch)와 상시 표시 여부(always_show)로 이루어진 범위 표시기 가이드라인 목록',
      en: 'List of range indicator guidelines, each a distance (inches) and whether it is always shown (always_show)',
    },
  },
]

const TACTICAL_CARD_FIELDS: FieldDoc[] = [
  { field: 'name', desc: { ko: '카드 이름 (한글/영문)', en: 'Card name (Korean/English)' } },
  {
    field: 'is_faction_card',
    desc: {
      ko: '로스터에 항상 하나 포함되는 진영 카드인지, 별도로 선택한 전술 카드인지',
      en: 'Whether this is the faction card (always exactly one per roster) or a separately chosen tactical card',
    },
  },
  { field: 'count', desc: { ko: '이 로스터에 같은 카드가 몇 장 포함됐는지', en: 'How many copies of this card the roster includes' } },
  {
    field: 'gas_cost',
    desc: {
      ko: '이 카드를 로스터에 포함시키는 데 든 가스 비용. 진영 카드처럼 비용이 없으면 null',
      en: 'Gas cost of including this card in the roster. null if it has no cost, like a faction card',
    },
  },
  {
    field: 'resource',
    desc: {
      ko: '이 카드가 소모될 때 얻는 종족 자원의 양. 단위는 최상위 resource_label 참고',
      en: 'Amount of race resource gained when this card is used. See the top-level resource_label for the unit',
    },
  },
  {
    field: 'slots',
    desc: { ko: '이 카드가 제공하는 유닛 슬롯 (unit_type별 count)', en: 'Unit slots this card provides (count per unit_type)' },
  },
  { field: 'abilities', desc: { ko: '이 카드가 지닌 능력 전체 목록', en: 'Full list of abilities on this card' } },
]

const USE_CASES: Rule[] = [
  {
    ko: 'base_mm으로 각 유닛/토큰 모형을 실제 크기 그대로 배치하는 시뮬레이터 제작',
    en: 'Build a simulator that places each unit/token model at its real size using base_mm',
  },
  {
    ko: 'stat.spd와 ranges 정보로 이동/대형/능력 사거리를 자동으로 표시',
    en: 'Automatically show movement, formation and ability ranges from stat.spd and ranges',
  },
  {
    ko: 'is_displacement로 변위 규칙이 적용되는 대상을 자동 판별',
    en: 'Automatically detect what the displacement rules apply to using is_displacement',
  },
  {
    ko: 'abilities의 설명 텍스트를 그대로 활용한 개인용 참고 카드/뷰어 제작',
    en: 'Build personal reference cards or viewers from the abilities description text',
  },
  {
    ko: 'tactical_cards의 resource/slots로 라운드별 자원·유닛 슬롯 현황을 함께 추적',
    en: 'Track resources and unit slots per round using resource/slots in tactical_cards',
  },
]

function FieldList({ fields }: { fields: FieldDoc[] }) {
  const { lang } = useLang()
  return (
    <dl className="export-guide-list">
      {fields.map((f) => (
        <div className="export-guide-item" key={f.field}>
          <dt>{f.field}</dt>
          <dd>{localize(f.desc, lang)}</dd>
        </div>
      ))}
    </dl>
  )
}

export function SimulatorExportGuide() {
  const { lang } = useLang()
  const en = lang === 'en'
  return (
    <div className="export-guide">
      <p className="export-guide-notice">
        {en
          ? '"Simulator data" exports the unit and token information in this roster as a single JSON file. If you build your own miniature deployment simulator, measuring aid or personal reference viewer, you can read this file and use the information below as is.'
          : '"시뮬레이터 연동 데이터"는 이 로스터에 포함된 유닛/토큰 정보를 JSON 파일 하나로 내보내는 기능입니다. 미니어처 배치 시뮬레이터, 거리 측정 보조 도구, 개인 참고용 뷰어 등을 직접 만드신다면 이 파일을 읽어 아래 정보를 그대로 활용하실 수 있습니다.'}
      </p>

      <h3 className="export-guide-section-title">{en ? 'Top-level structure' : '최상위 구조'}</h3>
      {en ? (
        <p className="export-guide-text">
          It consists of five parts: <code>roster_name</code> (roster name), <code>resource_label</code> (name of this
          race&apos;s card resource — Terran CP, Zerg BM, Protoss EN, etc.), <code>units</code> (unit list),{' '}
          <code>tokens</code> (tokens that units/cards place on the battlefield), and <code>tactical_cards</code> (the
          faction card and chosen tactical cards).
        </p>
      ) : (
        <p className="export-guide-text">
          <code>roster_name</code>(로스터 이름), <code>resource_label</code>(이 종족의 카드 자원 명칭 — 테란 CP, 저그
          BM, 프로토스 EN 등), <code>units</code>(유닛 목록), <code>tokens</code>(유닛/카드가 전장에 배치하는 토큰
          목록), <code>tactical_cards</code>(진영 카드와 선택한 전술 카드 목록) 다섯 부분으로 이루어져 있습니다.
        </p>
      )}

      <h3 className="export-guide-section-title">{en ? 'Units (units)' : '유닛 (units)'}</h3>
      <FieldList fields={UNIT_FIELDS} />

      <h3 className="export-guide-section-title">{en ? 'Tokens (tokens)' : '토큰 (tokens)'}</h3>
      <FieldList fields={TOKEN_FIELDS} />

      <h3 className="export-guide-section-title">
        {en ? 'Tactical/faction cards (tactical_cards)' : '전술/진영 카드 (tactical_cards)'}
      </h3>
      <FieldList fields={TACTICAL_CARD_FIELDS} />

      <h3 className="export-guide-section-title">{en ? 'Example uses' : '활용 예시'}</h3>
      <ul className="export-guide-bullets">
        {USE_CASES.map((u) => (
          <li key={u.ko}>{localize(u, lang)}</li>
        ))}
      </ul>

      <p className="export-guide-caution">
        {en
          ? 'Fields may be added or the structure may change in the future.'
          : '이 스키마는 앞으로 필드가 추가되거나 구조가 바뀔 수 있습니다.'}
      </p>
    </div>
  )
}
