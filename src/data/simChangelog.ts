import type { ChangelogEntry } from './changelog'

/**
 * 시뮬레이터 업데이트 소식(시뮬레이터 준비 화면의 '업데이트 소식'). 로스터 앱의 changelog.ts와 같은 모양이다.
 * 시뮬레이터에서 사용자에게 보이는 변화를 main에 병합할 때 맨 위 날짜 묶음에 한 줄씩 더한다
 * (없으면 새 날짜 묶음을 맨 위에). 맨 위 날짜가 바뀌면 버튼에 '새 소식' 점이 뜬다.
 */
export const SIM_CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-20',
    items: [
      { ko: '판의 모형 베이스에 유닛 사진 (한 모형만 둥글게 잘라서)', en: 'Model bases on the board show the unit photo, cropped to one figure' },
      { ko: "로스터 '🎲 무작위': 게임 시작 때 준비된 로스터 중 하나를 무작위로", en: "Roster '🎲 Random': a prepared roster is picked at random when the game starts" },
      { ko: "AI 추천과 AI가 방금 둔 수에 👍👎와 코멘트를 남길 수 있어요 (AI 개선에 써요)", en: "Rate AI suggestions and the AI's last move with 👍👎 and a comment (used to improve the AI)" },
      { ko: 'AI가 생각하는 동안 어떤 후보와 이유를 따져 보는지 화면에 보여 줘요', en: 'While the AI thinks, the screen shows which options and reasons it is weighing' },
      { ko: '지형을 위에서 본 모양으로 (덤불·폐허·컨테이너·연료 탱크 등), 테마마다 고지대와 신전·차량 디자인', en: 'Terrain drawn as seen from above (bushes, ruins, containers, fuel tanks…), with elevated terrain and themed designs per theme' },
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
