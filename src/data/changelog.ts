/**
 * 앱 업데이트 소식(헤더의 앱 정보 버튼 → 업데이트 소식 탭). 사용자에게 보이는 변화만 날짜별로 짧게 적는다.
 * 새 기능·수정을 main에 병합할 때 맨 위 날짜 묶음에 한 줄씩 더한다 (없으면 새 날짜 묶음을 맨 위에 만든다).
 * 날짜는 병합한 날(YYYY-MM-DD). 가장 위 묶음의 날짜가 바뀌면 헤더 버튼에 '새 소식' 점이 뜬다.
 * 포인트 패치는 kind: 'points'를 붙인다.
 * 카드 데이터가 바뀐 것은 '카드 업데이트'(cardChanges.ts)가 따로 알려 주므로, 여기서는 '앱' 변화를 다룬다.
 * 시뮬레이터(/engine) 변화는 여기에 적지 않는다: 시뮬레이터 자체 업데이트 소식(simChangelog.ts)에 적는다.
 */
export interface ChangelogItem {
  ko: string
  en: string
  /** 'points' = 포인트(광물·가스 비용) 업데이트. 글자색을 바꿔 눈에 띄게 한다 */
  kind?: 'points'
}

export interface ChangelogEntry {
  date: string
  items: ChangelogItem[]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-27',
    items: [
      { ko: "게임 모드: 유닛을 전개할 때마다 위쪽에 지금 인구수와 이번 라운드 보급품 한도·잔여 보급품을 잠깐 보여 줘요", en: "Game mode: each time you deploy a unit, a notice at the top briefly shows your Supply against this round's Supply Limit and what's left" },
      { ko: "유닛 선택 창: 유닛 이름 오른쪽 돋보기를 누르면 넣기 전에 그 유닛의 프로필(능력치·무기·능력)을 볼 수 있어요", en: "Select Units: tap the magnifier next to a unit's name to see its profile (stats, weapons, abilities) before adding it" },
    ],
  },
  {
    date: '2026-12-25',
    items: [
      { ko: "감염된 해병: 야생 변이를 고른 모형은 감염된 가우스 소총을 쏘지 않아요. 소총 아래에 아직 소총을 든 모형 수가 나오고, 모든 모형이 야생 변이(또는 미사일 발사기)를 들면 소총 프로필이 빠져요. 전투 계산기도 그 무기를 든 모형 수로 시작해요", en: "Infested Marine: models with Wild Mutation no longer fire the Infested C-14 Rifle. The rifle shows how many models still carry it, and it disappears when every model takes Wild Mutation (or a missile launcher). The combat calculator starts from the number of models carrying that weapon" },
    ],
  },
  {
    date: '2026-12-24',
    items: [
      { ko: "게임 모드의 보급품 한도 초과 알림이 '고급 의무관 시설'을 단 의무관을 0으로 세요 (예전엔 의무관 인구수까지 더해 한도를 넘었다고 잘못 알렸어요)", en: "The game-mode Supply Limit warning now counts Medics with Advanced Medic Facilities as 0 (it used to add their Supply and warn wrongly)" },
      { ko: "내보내기 메뉴에서 더는 쓰이지 않는 연동 데이터(JSON) 내려받기와 그 안내를 뺐어요", en: "Removed the unused data (JSON) download and its guide from the export menu" },
      { ko: "주의 포인트(⚠) 창의 '내 로스터' 탭에서 시점 효과를 뺐어요. 내 시점 효과는 라운드 진행 안내(?)에서 단계별로 봐요. 상대 탭에는 그대로 있어요", en: "The Reminders (⚠) window's 'Mine' tab no longer lists timed effects; see yours by phase in the round guide (?). The opponent tab still shows them" },
      { ko: "공유 링크로 받은 로스터는 바로 '공유받은 로스터'에 들어가요. 로스터 목록 창의 '공유받은 로스터' 탭에서 게임 모드 상대로 쓰거나, 내 로스터로 옮기거나, 지울 수 있어요", en: "Rosters received by share link now go straight to 'Shared with me'. From that tab in the roster list you can use one as a game-mode opponent, move it to your rosters, or delete it" },
      { ko: '일부 로스터 공유 링크가 \'올바르지 않은 링크\'로 나오던 문제를 고쳤어요', en: 'Fixed some roster share links being reported as invalid' },
    ],
  },
  {
    date: '2026-12-23',
    items: [
      { ko: '폰·태블릿·비전 프로처럼 손가락이나 시선으로 누르는 기기에서 유닛·전술 카드 선택의 + / − 버튼과 닫기 버튼을 크게 했어요', en: 'On touch and gaze devices (phones, tablets, Vision Pro) the + / − buttons in unit and tactical card pickers and the close buttons are bigger' },
      { ko: '자가라 무리어미의 크기별 선택지를 한 줄씩 목록으로 보여 줘요', en: "Zagara's Broodmother now lists its per-Size choices one per line" },
    ],
  },
  {
    date: '2026-12-22',
    items: [
      { ko: '헤더에 설정 버튼 추가: 화면 테마(밝게·어둡게·기기 설정)와 언어(Ko·En)를 여기서 골라요', en: 'New Settings button in the header: pick the theme (Light, Dark, System) and language (Ko, En) there' },
    ],
  },
  {
    date: '2026-12-20',
    items: [
      { ko: '베이스 크기 바로잡음: 감염된 해병·감염된 부대원 40mm, 갑충탄 50mm', en: 'Base sizes corrected: Infested Marine / Infested Trooper 40mm, Scarabs 50mm' },
      { ko: '위쪽에 베타 기능(🧪) 버튼: 만들고 있는 기능을 먼저 써 볼 수 있음 (첫 기능: 내 로스터로 AI와 규칙대로 한 판)', en: 'New Beta features (🧪) button at the top: try features still being built (first up: a full game by the rules against the AI with your roster)' },
    ],
  },
  {
    date: '2026-12-18',
    items: [
      { ko: '보유 모형 창에서 \'텍스트로 내려받기\': 모든 종족의 보유 모형 목록을 텍스트 파일로 받음', en: "Owned models window: 'Download as text' saves your owned model list for every race as a text file" },
      { ko: '빌더 능력 칩에 마우스를 올리면 설명창이 뜸. 업그레이드 칩은 눌러서 바로 적용/해제, 설명창을 누르면 자세히 (폰은 칩을 누르면 설명창)', en: 'Hovering an ability chip in the builder shows its text; click an upgrade chip to add/remove it, click the popup for details (on phones, tap the chip)' },
      { ko: '임무·전장 카드 목록의 \'보기\' 버튼을 줄 오른쪽 돋보기 칸으로', en: "The 'View' button in mission and deployment card lists is now a magnifier area at the right of each row" },
      { ko: '+/− 숫자 버튼, 고르기 버튼 줄, 창 위쪽 탭을 화면마다 같은 모양으로 맞춤', en: 'Number +/− buttons, choice button rows and window tabs now look the same everywhere' },
      { ko: '플레이 화면 \'초기화\'는 브라우저 확인 창 대신 위쪽 알림에서 한 번 더 눌러 확인', en: "Play screen 'Reset' now asks for confirmation in the top notice instead of a browser dialog" },
      { ko: '웨이브 4까지 모두 출시되어 카드의 \'Wave N\' 표시를 뗌', en: "All of Wave 4 is out, so cards no longer show the 'Wave N' badge" },
      { ko: '로스터 목록 창에서 광물 한도(500/1000/2000)로도 골라 볼 수 있음. 정렬 버튼은 빼고 늘 최근 수정 순', en: 'The roster list window can now filter by mineral limit (500/1000/2000); the sort buttons are gone and it always lists recently edited first' },
      { ko: '알림을 화면 위쪽 한 가지 모양으로 통일: 마우스를 올리면 멈추고 ×로 닫음 (로스터 삭제 되돌리기도 위쪽으로)', en: 'Notices now share one style at the top: hover to pause, × to close (roster delete Undo moved up too)' },
      { ko: '카드 업데이트 안내는 로스터 위 상자 대신 열 때 한 번 알림으로 (카드의 \'업데이트\' 표시는 그대로)', en: "Card update notes now show once as a notice when you open the roster, instead of a box (the 'Updated' marks stay)" },
      { ko: '유닛·전술 카드 선택 창에서 회색 +를 누르면 왜 못 넣는지 알려 줌', en: "Tapping a greyed-out + in the unit or tactical card picker now tells you why" },
      { ko: '로스터의 유닛 카드: 이름 왼쪽 돋보기(또는 이름)를 누르면 유닛 상세, 비용은 오른쪽 ✕ 옆으로 (아래 \'유닛 상세\' 줄은 뺌)', en: "Unit cards: tap the magnifier (or the name) for unit details; cost moved right next to ✕ (the 'Unit details' row is gone)" },
      { ko: '유닛 상세 창과 게임 중 유닛 창: 겹치던 이름과 상자 한 겹을 빼서 더 넓게', en: 'Unit detail and in-game unit windows: dropped the repeated name and one box layer for more room' },
      { ko: '광물·가스 게이지: 칸을 누르면 말풍선으로 이름과 비용', en: 'Mineral/Gas gauges: tap a block to see its name and cost in a bubble' },
      { ko: '간소화 로스터의 업그레이드를 낮은 녹색 버블로', en: 'Upgrades in the simple roster are now slim green bubbles' },
      { ko: '로스터 편집 화면 양옆의 세로 테두리를 빼고, 폰에서는 카드가 화면 폭을 더 넓게 씀', en: 'Removed the side borders around the roster editor; on phones the cards now use more of the screen width' },
      { ko: '빈 메모는 \'+ 메모\' 버튼으로 접고, 게임 화면의 \'전체 갱신\'은 소모한 카드가 있을 때만', en: "Empty notes fold into a '+ Note' button, and 'Refresh all' shows only when cards are spent" },
      { ko: '라운드·승점 창의 고정 안내문을 줄이고, 다음 라운드·보급품 한도 초과·특수 승리 조건 충족 때 알림으로 알려 줌', en: 'Fewer fixed hints in the Round & VP window; notices pop up on next round, going over the Supply Limit, or meeting the special winning condition' },
    ],
  },
  {
    date: '2026-12-17',
    items: [
      { ko: '굴림 대결(주사위 창·게임 준비)을 규칙서 3.2대로 각자 2D6을 굴려 합으로 비교', en: 'Roll-offs (dice window and game setup) now roll 2D6 each and compare totals, per rulebook 3.2' },
      { ko: '로스터에서 고를 수 없는 모형 수 칸(예: 저글링 6기)을 누르면 이유와 규칙서 링크가 위쪽에 잠깐 뜸', en: "Tapping a squad size you can't field (e.g. 6 Zerglings) briefly shows why, with rulebook links" },
    ],
  },
  {
    date: '2026-12-16',
    items: [
      { ko: '야생 변이처럼 모형마다 고르는 업그레이드: 능력·사격 창에서도 고른 모형 수를 바꿀 수 있음', en: 'Per-model upgrades like Wild Mutation: change the model count from the ability and weapon windows too' },
      { ko: '키워드 창의 \'나오는 카드\' 목록은 처음엔 접어 둠 (▶를 눌러 펼침)', en: "The keyword window's card list now starts collapsed (tap ▶ to expand)" },
    ],
  },
  {
    date: '2026-12-15',
    items: [
      { ko: '로스터 목록 창에서 종족별로 골라 보고, 이름·메모로 찾을 수 있음', en: 'The roster list window can now filter by race and search by name or memo' },
      { ko: '키워드 창에 그 키워드가 나오는 유닛·카드를 전 종족에서 모아 보여 줌 (누르면 카드 상세)', en: 'Keyword windows now list every unit and card (all races) where the keyword appears; tap one to see the card' },
      { ko: '상단 검색에서 능력·무기 이름도 찾아, 카드별 설명을 바로 볼 수 있음', en: "Top search now finds ability and weapon names, showing each card's own text" },
      { ko: '게임 화면 머리줄 ⚠ 버튼: 내 로스터와 상대의 반응형 능력, 라운드·단계 시점 효과, 은신·잠복 유닛을 모아 보기', en: 'New ⚠ button in the play mode header: reactions, timed effects and Hidden/Burrowed units for your roster and your opponent' },
      { ko: '보유 모형: 감염된 골리앗·공성전차는 테란 골리앗·공성전차 모형으로 셈 (두 종족이 보유 수를 함께 씀)', en: 'Owned models: Infested Goliaths and Siege Tanks count as Terran Goliath and Siege Tank models (shared between both races)' },
    ],
  },
  {
    date: '2026-12-14',
    items: [
      { ko: '앱 정보 창에 피드백 탭 추가: 버그·제안을 보내고, 이름을 걸고 보낸 피드백에는 답변을 받아요 (익명도 가능, 로그인하면 이미지 첨부)', en: 'New Feedback tab in About: send bugs or ideas and get replies to feedback sent with your name (anonymous also OK; sign in to attach images)' },
      { ko: '카드 한국어 문구를 커뮤니티 번역 1.2판에 맞춤 (웨이브 4 카드 공식 번역 반영: 파괴자·갑충탄, 스투코프의 부대 등)', en: 'Korean card text updated to community translation v1.2 (Wave 4 cards now use the official Korean names)' },
      { ko: "'하늘에서 쏟아지는 불벼락' 임무: 파괴 공작 행동은 점령 중인 모든 임무 마커에서 가능하도록 수정", en: "Fire from the Sky: the Sabotage action can be used at any Controlled Mission Marker" },
      { ko: '보유 모형: 감염된 부대원은 감염된 해병과 같은 모형으로 셈', en: 'Owned models: Infested Troopers count as Infested Marine models' },
      { ko: '보유 모형: 갑충탄 3종은 같은 모형으로 셈 (파괴자 하나에 하나만 필요)', en: 'Owned models: all three Scarabs share one model (one per Reaver)' },
      { ko: '감염된 해병의 야생 변이: 전문가 무기를 들지 않은 모형 수만큼 골라 비용을 낼 수 있게 함', en: "Infested Marine's Wild Mutation: pick it for as many models as aren't carrying a Specialist weapon, paying per model" },
      { ko: '라운드 진행 안내: 이동·공세 단계 종료 시 효과 항목 추가 (이번 게임에서 처리할 능력도 함께 표시)', en: 'Round guide: End of the Movement/Assault Phase effects, with the matching abilities in this game' },
    ],
  },
  {
    date: '2026-12-13',
    items: [
      { ko: '전적: 내 종족을 고르면 내 진영 카드로도 걸러 보기', en: 'Game history: after picking your race, filter by your faction too' },
      { ko: '전적의 게임 기록에서 임무·전장을 누르면 그 카드 내용 보기', en: 'Tap the mission or deployment in a game record to see that card' },
      { ko: '앱 정보 버튼 추가: 업데이트 소식, FAQ, 크레딧을 한곳에서 볼 수 있어요', en: "New About button: What's new, FAQ and credits in one place" },
      { ko: '전투 계산기: 플레이 화면 주사위 창의 계산 탭에서 공격 한 번의 평균 처치 수와 확률 보기', en: 'Combat calculator: a Calculate tab in the play mode dice window shows average kills and odds for one attack' },
      { ko: '플레이 화면 라운드·승점 줄 옆 ? 버튼으로 라운드 진행 안내 (단계별 확인할 것, 이번 게임의 라운드 시작·종료 시 효과 모아 보기)', en: 'Round guide from the ? button by the round/VP bar in play mode (what to check each phase, plus this game’s start/end of round effects)' },
      { ko: '로스터 경고를 누르면 해당 유닛·카드로 이동', en: 'Tap a roster warning to jump to its unit or card' },
      { ko: '앱 업데이트로 카드 내용이 바뀌면 로스터에 카드 업데이트 알림 표시', en: 'Rosters flag cards whose data changed in an app update' },
    ],
  },
  {
    date: '2026-12-12',
    items: [
      { ko: '상대의 로스터 공유 링크를 열면 바로 대전 시작', en: "Open an opponent's shared roster link straight into a game" },
      { ko: '플레이 화면에 라운드·승점 카운터', en: 'Round and VP counters in play mode' },
      { ko: '게임 기록(전적) 남기기와 결과 보기', en: 'Game history: record finished games and view results' },
      { ko: '로스터 복제, 삭제 되돌리기, 텍스트 내보내기', en: 'Duplicate rosters, undo delete, plain-text export' },
      { ko: '로스터 탭을 목록 창으로 (고정·정렬)', en: 'Roster tabs became a roster list window (pin, sort)' },
      { ko: '로스터 메모', en: 'Roster memo' },
      { ko: '보유 모형 체크: 가진 모형으로 로스터를 짤 수 있는지 표시', en: 'Owned models check: see if your models cover a roster' },
      { ko: '게임 준비의 굴림 대결을 주사위로 굴리기', en: 'Roll the game setup roll-off with dice' },
      { ko: '전술 카드 목록이 스크롤 때 헤더 위로 비치던 문제 수정', en: 'Fixed tactical cards showing over the header while scrolling' },
    ],
  },
  {
    date: '2026-12-11',
    items: [
      { ko: '임무·전장 카드와 게임 준비 드래프트', en: 'Mission and deployment cards, plus the pre-game draft' },
      { ko: '플레이 화면 주사위 (주사위 하나, 굴림 대결, 공격)', en: 'Dice in play mode (single die, roll-off, attack)' },
      { ko: '로스터 편성 규칙 위반 경고', en: 'Roster building rule warnings' },
      { ko: 'FAQ가 다루는 능력·키워드에 표시', en: 'Abilities and keywords covered by the FAQ are marked' },
      { ko: '검색: 룰북 본문·목차 번호까지 검색, 룰북에 그림 추가', en: 'Search covers rulebook text and section numbers; rulebook pictures added' },
      { ko: '앱 용어를 한국어 규칙서 표기로 통일 (발동형·지속형·반응형, 전개, 갱신 등)', en: 'Korean terms now match the Korean rulebook' },
      { ko: '프로토스 자원 약어를 공식 표기 PE로', en: 'Protoss resource abbreviation is now PE' },
      { ko: '새로고침해도 플레이 화면 유지', en: 'Play mode stays open after a refresh' },
      { ko: '좁은 화면 무기 표 정리, 상세 내보내기 무기 표 스크롤바 문제 수정', en: 'Cleaner weapon tables on phones; fixed a scrollbar in detailed export' },
    ],
  },
  {
    date: '2026-12-10',
    items: [
      { ko: '플레이 화면 새 단장: 나란히 보기, 상태 패널 고정, 유닛·전술 카드 버튼 격자', en: 'Play mode redesign: side-by-side view, pinned status panel, unit and card button grid' },
      { ko: '플레이 화면 버블을 누르면 아래에 정보 표시, 사망·복귀 아이콘', en: 'Tap a play mode bubble for details; destroyed and return icons' },
      { ko: '상세 창 정리: 폰에 맞춘 무기 표, 누를 수 있는 키워드', en: 'Cleaner detail windows: phone-friendly weapon tables, tappable keywords' },
      { ko: '진영 카드 전용 선택 창, 전술 카드 선택 창 정리', en: 'Separate faction card picker; tidier tactical card picker' },
      { ko: '다른 로스터 빌더(scarmybuilder.kr)용 내보내기', en: 'Export for another roster builder (scarmybuilder.kr)' },
      { ko: '내보내기 메뉴를 2열 타일로', en: 'Export menu laid out as a 2-column grid' },
      { ko: '라이트 모드 색 다듬기', en: 'Light mode colour fixes' },
    ],
  },
  {
    date: '2026-12-08',
    items: [
      { ko: '영문 화면 전면 지원', en: 'Full English UI' },
      { ko: '새 로스터 만들 때 이름 입력 단계', en: 'Name step when creating a roster' },
      { ko: '광물 예산 500/1000/2000 버튼', en: 'Mineral budget presets: 500 / 1000 / 2000' },
    ],
  },
  {
    date: '2026-12-01',
    items: [
      { ko: '게임 레퍼런스를 플레이 모드로 이름 변경', en: 'Game reference renamed to Play mode' },
      { ko: '공유를 내보내기 메뉴로 합침', en: 'Sharing moved into the export menu' },
    ],
  },
  {
    date: '2026-11-27',
    items: [
      { ko: '커뮤니티 한글 번역 v1.1 적용, FAQ 추가', en: 'Community Korean translation v1.1 and FAQ added' },
      { ko: 'Wave 4 카드 추가, 점막·바이러스 카드 규칙 반영', en: 'Wave 4 cards; creep and virus card rules' },
      { ko: '로스터 공유 링크', en: 'Roster share links' },
      { ko: '미네랄·가스 예산 게이지, 유닛 타입 순 자동 정렬', en: 'Mineral and gas budget gauges; units sorted by type' },
    ],
  },
  {
    date: '2026-11-19',
    items: [
      { ko: '플레이 모드: 전술 카드 소모, 사망 표시, 서플라이 합계', en: 'Play mode: spend tactical cards, mark destroyed, supply total' },
      { ko: '폰에서 당겨서 새로고침 막기', en: 'Pull-to-refresh disabled on phones' },
    ],
  },
  {
    date: '2026-10-16',
    items: [{ ko: '다른 기기에서 지운 로스터가 로그인 때 되살아나던 문제 수정', en: 'Fixed rosters deleted on another device coming back on sign-in' }],
  },
  {
    date: '2026-10-13',
    items: [
      { ko: 'Wave 3 카드 21종 추가', en: '21 Wave 3 cards added' },
      { ko: '포인트 패치 반영', en: 'Points update applied', kind: 'points' },
    ],
  },
  {
    date: '2026-09-24',
    items: [{ ko: 'Wave 2 포인트 반영', en: 'Wave 2 points applied', kind: 'points' }],
  },
  {
    date: '2026-09-09',
    items: [{ ko: '소환 유닛 자동 추가', en: 'Summoned units are added automatically' }],
  },
  {
    date: '2026-09-02',
    items: [{ ko: 'Wave 2 카드 추가', en: 'Wave 2 cards added' }],
  },
  {
    date: '2026-08-25',
    items: [{ ko: '홈 화면에 앱으로 설치(PWA), 새 앱 아이콘', en: 'Install as an app (PWA); new app icon' }],
  },
  {
    date: '2026-08-21',
    items: [
      { ko: '카드·키워드 한글화 완성, 새 글꼴, 룰 텍스트 키워드 강조', en: 'Korean cards and keywords complete; new font; keyword highlights' },
      { ko: 'Google 로그인과 로스터 동기화', en: 'Google sign-in and roster sync' },
      { ko: '크레딧 창', en: 'Credits window' },
    ],
  },
  {
    date: '2026-08-17',
    items: [{ ko: '룰북 키워드 13개 추가', en: '13 rulebook keywords added' }],
  },
]
