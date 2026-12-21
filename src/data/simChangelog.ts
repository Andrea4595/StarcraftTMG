import type { ChangelogEntry } from './changelog'

/**
 * 시뮬레이터 업데이트 소식(시뮬레이터 준비 화면의 '업데이트 소식'). 로스터 앱의 changelog.ts와 같은 모양이다.
 * 시뮬레이터에서 사용자에게 보이는 변화를 main에 병합할 때 맨 위 날짜 묶음에 한 줄씩 더한다
 * (없으면 새 날짜 묶음을 맨 위에). 맨 위 날짜가 바뀌면 버튼에 '새 소식' 점이 뜬다.
 */
export const SIM_CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-21',
    items: [
      { ko: 'AI가 테스트 판 👎 평가를 반영: 공중 유닛엔 목표물 고정을 안 걸고, 경계 사격만 남은 자동 포탑은 웬만하면 그냥 둬요', en: 'AI learns from 👎 ratings: no Target Lock on air units, and Auto-Turrets with only Overwatch left are usually left alone' },
      { ko: 'AI가 그림자 토큰·사형 선고·공허 감옥을 의미 있을 때만 씀 (👎 평가 반영)', en: 'The AI uses Shadow tokens, Death Sentence and Void Prison only when they matter (from 👎 ratings)' },
      { ko: "패스는 두 번 눌러야 확정 (첫 탭은 '한 번 더 눌러 패스')", en: "Pass needs two taps (the first shows 'Tap again to pass')" },
      { ko: '공성 전차 등이 전개하며 지나간 덤불을 부수며 등장', en: 'Units like Siege Tanks crush bushes they pass through when deploying' },
      { ko: '밤까마귀끼리 같은 자리에 겹쳐 놓이지 않게', en: 'Ravens no longer stack on the same spot' },
      { ko: "연구 시설 판 새로: 큼직한 정문과 여러 모양 외벽, 엄폐 벽, 초소 고지대 위 마커, 임무별 고정 배치", en: 'Research Facility redone: big gates and varied outer walls, cover walls, markers on outpost elevated terrain, fixed layouts per mission' },
      { ko: '접근 지점은 바깥으로 2″쯤 내려오는 큼직한 계단으로, 고지대 조각은 회전만 하고 뒤집지 않음', en: 'Access points are large stairs stepping about 2″ out; elevated pieces rotate but are never mirrored' },
      { ko: "예비로 돌아간 모형은 점선 자리와 '↩ 예비로'로 표시", en: "Models returned to Reserve show a dashed spot and '↩ to Reserve'" },
      { ko: '다시 보기: 지도 오른쪽 위에 라운드 막대와 지금 단계 아이콘', en: 'Replay: round bar and current phase icon at the top right of the map' },
      { ko: 'AI 생각 시간 줄임', en: 'The AI thinks faster' },
    ],
  },
  {
    date: '2026-12-20',
    items: [
      { ko: '분할 정복: 득점 단계와 전장에 4분면마다 양쪽 인구수·우세를 보여 주고, AI는 마커 대신 4분면 승부를 보고 움직여요', en: 'Divide and Conquer: scoring and the board show each quarter’s supply and who leads, and the AI plays for quarters instead of markers' },
      { ko: '판의 모형 베이스에 유닛 사진 (한 모형만 둥글게 잘라서)', en: 'Model bases on the board show the unit photo, cropped to one figure' },
      { ko: "로스터 '🎲 무작위': 게임 시작 때 준비된 로스터 중 하나를 무작위로", en: "Roster '🎲 Random': a prepared roster is picked at random when the game starts" },
      { ko: '폭발 템플릿: 사거리·시야 밖이라 목표점이 될 수 없는 모형은 흐리게 보이고, 누르면 다른 모형에 씌우지 않고 이유를 알려 줘요', en: "Blast templates: models you can't aim at (out of range or sight) are dimmed, and tapping one tells you why instead of aiming elsewhere" },
      { ko: '파괴 드론·화염 벽을 놓을 때 범위 미리 보기', en: 'Range preview when placing Interference Drones and Fire Walls' },
      { ko: '은신한 대상에는 충격 창 대신 한 줄로 알림', en: 'Impacts against Hidden targets show a one-line notice instead of the impact window' },
      { ko: '탐지된 은신 유닛 배지에 빨간 빗금과 탐지 이유', en: 'Detected Hidden units get a red-striped badge with the reason' },
      { ko: '로스트 템플 공식 고지대 조각(긴 경사로)과 판 가장자리에 붙인 배치', en: 'Official Lost Temple elevated pieces (long ramps), placed against the board edges' },
      { ko: "AI 추천과 AI가 방금 둔 수에 👍👎와 코멘트를 남길 수 있어요 (AI 개선에 써요)", en: "Rate AI suggestions and the AI's last move with 👍👎 and a comment (used to improve the AI)" },
      { ko: 'AI가 생각하는 동안 어떤 후보와 이유를 따져 보는지 화면에 보여 줘요', en: 'While the AI thinks, the screen shows which options and reasons it is weighing' },
      { ko: '지형을 위에서 본 모양으로: 덤불 부쉬, 지붕 없는 폐허, 컨테이너·나무 상자 더미·연료 탱크, 벽 윗면', en: 'Terrain drawn as seen from above: bushes, roofless ruins, containers, crate stacks, fuel tanks, wall tops' },
      { ko: '테마마다 어울리는 지형 디자인: 로스트 템플·아이어는 사암·금·파란 보석의 프로토스 신전, 코프룰루는 불탄 차량과 조립식 테란 건물, 정유 기지는 강철과 경고 노랑, 연구 시설은 밝은 패널', en: 'Terrain styled per theme: Protoss temples in sandstone, gold and blue gems (Lost Temple, Aiur), burnt vehicles and modular Terran buildings (Koprulu), steel and warning yellow (Refinery), bright panels (Research Facility)' },
      { ko: '로스트 템플을 실제 게임 사진과 공식 지형 도색처럼: 얇고 긴 무너진 벽, 비스듬한 고지대, 가운데 큰 신전, 오벨리스크·수정 분화구', en: 'Lost Temple laid out and painted like real games and the official terrain: long broken walls, angled elevated terrain, a large central temple, obelisks and crystal craters' },
      { ko: '실제 크기(약 15.6″×7.8″) 큰 고지대와 둘을 붙인 ㄱ·ㅗ자 고지대, 아이어 밀림에 거대 바위·나무 숲', en: 'Full-size elevated terrain (about 15.6″×7.8″) and joined L/T shapes; Aiur jungle gets huge boulders and tree groves' },
      { ko: '접근 지점은 계단·출입구로 조각마다 하나 (붙인 고지대는 둘), 바위는 둥근 돌무더기로', en: 'Access points drawn as stairs and doorways, one per piece (two on joined pieces); rocks drawn as rounded rubble' },
      { ko: '무작위 로스터는 진영에 맞는 영웅과 부대로', en: 'Random rosters use heroes and units that fit the faction' },
      { ko: '전장 꾸밈: 지형에 그림자·입체 명암·재질(금속 지붕, 바위 면, 나무 상자, 부쉬 잎 등)과 테마별 바닥 질감', en: 'Battlefield look: terrain gets shadows, shading and materials (metal roofs, rock facets, wooden crates, leafy bushes) plus a ground texture per theme' },
      { ko: "새 지형 테마 '연구 시설': 문이 여러 개인 외벽 안에 방·건물, 금 간 벽은 부수고 들어갈 수 있음", en: "New terrain theme 'Research Facility': rooms and buildings inside an outer wall with several doors; cracked walls can be broken through" },
      { ko: '무작위 로스터에 극단적인 테마 로스터 14개와 종족별 무작위', en: 'Random rosters: 14 extreme themed rosters plus random by race' },
      { ko: "'탑승 준비 됐나요?'를 교전 중인 유닛에도 쓸 수 있고, AI는 결정적인 순간에 씀", en: "'Ready for Pickup?' works on Engaged units, and the AI saves it for key moments" },
      { ko: '반응 불가 무기에 막힌 반응을 주사위 창과 기록에 알려 줌', en: 'Reactions blocked by no-reaction weapons are noted in the dice window and the log' },
      { ko: '판에 놓는 능력이 무엇을 하는지 선택 목록에 표시', en: 'The choice list explains what place-on-board abilities do' },
      { ko: 'AI가 자동 포탑을 돌격 길목에 놓아 돌격을 막음', en: 'The AI places Auto-Turrets in charge lanes to block charges' },
    ],
  },
  {
    date: '2026-12-19',
    items: [
      { ko: '베타 공개: 로스터 화면 위쪽 🧪 베타 기능에서 들어올 수 있음', en: 'Beta launch: open it from 🧪 Beta features at the top of the roster screen' },
      { ko: "준비 화면에 업데이트 소식과 '업데이트 확인' 버튼", en: "Update news and a 'Check for update' button on the setup screen" },
      { ko: '튜토리얼: 네 장(선공·상성·마커 점수·반응) + 5장 AI와 연습 한 판, 버튼에 책 아이콘', en: 'Tutorial: four chapters (first turn, matchups, marker scoring, reactions) plus chapter 5, a practice game vs the AI; book icon on its button' },
      { ko: 'AI와 연습 한 판이 끝나면 튜토리얼 기준으로 돌아보기', en: 'A short review after a practice game vs the AI, based on the tutorial' },
      { ko: '잃을 모형을 직접 고름', en: 'You pick which models are removed as casualties' },
      { ko: '근접 공격을 교전 중인 여러 적에게 나눠 배정 (규칙 8.8.1)', en: 'Melee attacks can be split across engaged enemies (rule 8.8.1)' },
      { ko: 'AI가 생각하는 동안에도 화면이 멈추지 않음', en: "The screen no longer freezes while the AI thinks" },
      { ko: '화염 벽·역장 방벽·화염 템플릿을 자리와 방향을 골라 직접 놓기', en: 'Place Fire Wall, Force Field and flamer templates yourself, choosing spot and direction' },
      { ko: '이동·돌격 고를 때 위험 범위(화염 벽·경계 사격 등)를 붉은색으로 표시', en: 'Danger zones (Fire Wall, overwatch fire…) shown in red when picking a move or charge' },
      { ko: '상대가 카드·반응 능력을 쓰면 확인을 눌러야 넘어감', en: "When the opponent uses a card or reaction ability, you press OK to continue" },
      { ko: '다시 보기 창을 화면 가득', en: 'Replay window fills the screen' },
      { ko: '설정에서 고른 언어를 기기에 기억', en: 'The language you pick in settings is remembered on this device' },
      { ko: '고르는 중이 아닐 때 판의 유닛을 누르면 상세 정보 창', en: "Tap a unit on the board when you're not choosing to see its details" },
      { ko: '추천 칸에 AI가 그 수를 고른 이유(기대 피해·상성·돌격 확률 등)', en: 'The tip box explains why the AI suggests a move (expected damage, matchup, charge odds…)' },
      { ko: '주사위 창: 정밀·상성 테두리와 피해 상한 안내', en: 'Dice window: precision and matchup borders, damage cap note' },
      { ko: '다시 보기·대전방 링크가 로스터 화면으로 열리던 문제 고침', en: 'Fixed replay and room links opening the roster screen' },
      { ko: "추천 칸에 '추천대로 두기': 추천한 수를 한 번에 실행", en: "'Play the tip' in the tip box runs the suggested move in one tap" },
      { ko: '상대가 공격·반응·카드 능력을 쓰면 판에서 비추고 작은 창으로 알림', en: 'When the opponent attacks or uses a reaction or card ability, the board highlights it with a small notice' },
      { ko: '돌격 선언 반응 창에 필요 거리·확률, 판에 돌격 길 표시', en: 'Charge reaction window shows the distance needed and the odds; the charge path is drawn on the board' },
      { ko: '사격·돌격으로 못 고르는 적은 판 위 그 자리에 이유 표시', en: "Enemies you can't shoot or charge show why, right on the board" },
      { ko: '새 판 시작 때 임무·전장 카드를 크게 보여 줌', en: 'Mission and deployment cards are shown large when a new game starts' },
      { ko: '다시 보기 링크 공유: 링크를 열면 바로 전체 화면 재생', en: 'Share a replay link that opens straight into full-screen playback' },
    ],
  },
]
