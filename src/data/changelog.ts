/**
 * 앱 업데이트 소식(헤더의 앱 정보 버튼 → 업데이트 소식 탭). 사용자에게 보이는 변화만 날짜별로 짧게 적는다.
 * 새 기능·수정을 main에 병합할 때 맨 위 날짜 묶음에 한 줄씩 더한다 (없으면 새 날짜 묶음을 맨 위에 만든다).
 * 날짜는 병합한 날(YYYY-MM-DD). 가장 위 묶음의 날짜가 바뀌면 헤더 버튼에 '새 소식' 점이 뜬다.
 * 포인트 패치는 kind: 'points'를 붙인다.
 * 카드 데이터가 바뀐 것은 '카드 업데이트'(cardChanges.ts)가 따로 알려 주므로, 여기서는 '앱' 변화를 다룬다.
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
    date: '2026-12-20',
    items: [
      { ko: '시뮬레이터: 로스트 템플 배치를 실제 게임 사진처럼: 얇고 긴 무너진 벽(양 끝 첨탑), 비스듬히 놓이는 고지대, 오벨리스크·수정 분화구·작은 바위, 녹색 바닥에 돌길 무늬', en: 'Simulator: Lost Temple layout now follows real game photos: long thin ruined walls with end spires, diagonal high ground, obelisks, crystal craters and small rocks, green ground with flagstones' },
      { ko: '시뮬레이터: 로스트 템플을 공식 지형 도색처럼: 사암 벽돌 고지대에 풀 덮인 윗면·파란 문양 판·긴 돌계단, 회청색 돌에 황토 얼룩과 밝은 이끼, 파란 수정 줄, 연두 풀 부쉬', en: 'Simulator: Lost Temple now looks like the official painted terrain: sandstone-brick high ground with grassy tops, blue glyph panels and longer stone stairs, blue-grey stone with ochre and bright moss, blue crystal inlays, lime-green bushes' },
      { ko: '시뮬레이터: 코프룰루 폐허 고지대를 3″ 칸 조립식 테란 건물(패널 지붕·그레이팅, 계단)로 바꾸고 환풍기·그레이팅 패드·안테나 소품 추가', en: 'Simulator: Koprulu high ground is now modular 3″-grid Terran blocks (panel roofs, grates, stairs), plus fan, grate pad and antenna props' },
      { ko: '시뮬레이터: 로스트 템플·아이어에서 노랑·검정 빗금을 없애고 접근 지점 문턱은 사암·금 띠, 바리케이드는 돌 난간으로', en: 'Simulator: no more yellow-black hazard stripes on Lost Temple/Aiur; access sills are sandstone with a gold band and barricades are stone rails' },
      { ko: '시뮬레이터: 로스트 템플에 유선형 프로토스 고지대(초승달·렌즈·캡슐·물방울)와 판 가운데 접근 지점 2개짜리 큰 신전, 아이어 밀림에 크기 3 거대 바위·크기 2 나무 숲·부쉬를 더 많이', en: 'Simulator: flowing Protoss high ground (crescent, lens, capsule, teardrop) and a big central temple with two access points on Lost Temple; huge size-3 boulders, size-2 tree lines and more bushes in the Aiur Jungle' },
      { ko: '시뮬레이터 고지대 접근 지점을 공식 지형처럼 조각마다 하나로 (붙인 고지대는 둘)', en: 'Simulator high ground now has one access point per piece like the official terrain (two on joined high ground)' },
      { ko: '시뮬레이터: 실제 크기(약 15.6″×7.8″) 큰 고지대와 둘을 붙인 ㄱ·ㅗ자 고지대가 로스트 템플·아이어·코프룰루·정유 기지 판에 나옴', en: 'Simulator: full-size high ground (about 15.6″×7.8″) and joined L/T-shaped high ground now appear on Lost Temple, Aiur, Koprulu and Refinery boards' },
      { ko: '시뮬레이터 지형을 테마마다 어울리는 색·디자인으로: 로스트 템플·아이어는 사암·금·파란 보석의 프로토스 신전(석판·기둥 밑동), 코프룰루 잔해는 불탄 차량, 정유 기지는 강철과 경고 노랑, 연구 시설은 밝은 패널과 청록 띠', en: 'Simulator terrain now matches each theme: Protoss temples in sandstone, gold and blue crystals on Lost Temple/Aiur (slabs, pillar stumps), burnt-out cars as Koprulu rubble, steel and hazard yellow in the Refinery, bright panels with teal stripes in the Research Facility' },
      { ko: '베이스 크기 바로잡음: 감염된 해병·감염된 부대원 40mm, 갑충탄 50mm', en: 'Base sizes corrected: Infested Marine / Infested Trooper 40mm, Scarabs 50mm' },
      { ko: '시뮬레이터 접근 지점을 계단과 출입구로, 바위를 둥근 돌무더기(금·이끼·자갈)로 그림', en: 'Simulator access points now look like stairs and hatches, and rocks like rounded boulders with cracks, moss and stones' },
      { ko: '시뮬레이터 지형을 위에서 본 모양으로: 덤불 부쉬, 지붕 없는 폐허, 컨테이너·나무 상자 더미·연료 탱크, 벽 윗면, 아이어·로스트 템플 신전 지붕. 비스듬한 도로 옆 고지대도 도로 방향으로', en: 'Simulator terrain drawn as seen from above: leafy bushes, roofless ruins, containers, crate stacks and fuel tanks, wall tops, temple roofs on Aiur/Lost Temple. High ground beside tilted roads now follows the road' },
      { ko: '시뮬레이터 전장 꾸밈: 지형에 그림자·입체 명암·재질(금속 지붕, 바위 면, 나무 상자, 부쉬 잎 등)과 테마별 바닥 질감', en: 'Simulator battlefield look: terrain gets shadows, shading and materials (metal roofs, rock facets, wooden crates, leafy bushes) plus a ground texture per theme' },
      { ko: '시뮬레이터 판의 모형 베이스에 유닛 사진이 보임 (한 모형만 둥글게 잘라서)', en: 'Simulator board: model bases now show the unit photo, cropped to one figure' },
      { ko: "시뮬레이터: '탑승 준비 됐나요?'를 교전 중인 유닛에도 쓸 수 있고, AI가 묶인 유닛 빼내기·마지막 라운드 마커 잡기 같은 결정적인 순간에 씀", en: "Simulator: 'Ready for Pickup?' now works on Engaged units, and the AI saves it for key moments (pulling a pinned unit out, grabbing a marker in the last round)" },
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
      { ko: '간소화 로스터와 시뮬레이터 시작 화면의 업그레이드를 낮은 녹색 버블로', en: 'Upgrades in the simple roster and the simulator start screen are now slim green bubbles' },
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
