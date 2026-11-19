# 💀 BEAT TRAP

> **비트 × 암기 × 반전 트랩** — Web Audio 프로시저럴 사운드와 글로벌 랭킹이 결합된 레트로 아케이드 리듬 웹게임  
> 🌐 **Live Play:** https://beattrapgame.com/

---

## 📌 프로젝트 소개

별도 설치나 로그인 없이 PC(방향키)와 모바일(대형 D-Pad 터치)에서 즉시 플레이할 수 있는 브라우저 리듬 게임입니다.  
배경 비트(4/4 킥 · 하이햇 · 베이스)에 맞춰 제시되는 화살표 리듬 패턴을 기억한 뒤, **💀 해골(정반대 방향 입력)** 트랩과 **`?` 블라인드**를 뚫고 정확히 입력해 높은 콤보와 랭크를 노리는 게임입니다.

---

## 🎮 주요 기능

- **비트 동기화 리듬 진행 (LISTEN → 3·2·1·GO! → INPUT)**
  - `132 BPM`에서 시작해 라운드 클리어 시 **최대 `260 BPM`**까지 부드럽게 가속
  - 4개 → 5개 → 최대 6개 길이의 음악적 리듬 패턴 (`0.5 / 1.0 / 1.5` 박자 간격)
  - 카운트다운(`3 · 2 · 1 · GO!`) 역시 배경 비트 정박/반박에 동기화
- **반전 기믹 & 정교한 판정**
  - **💀 해골 트랩**: 표시된 방향의 정반대 키 입력 (`←💀` → `→`), 암기 구간 이후에도 `?`로 숨겨지지 않음
  - **`?` 블라인드**: 일반 화살표 일부를 `4% ~ 12%` 확률로 숨김
  - BPM에 비례하는 동적 판정 허용치 (`Math.max(220, beatMs * 0.75)`)
- **C → B → A → S 콤보 랭크 & 타당 점수 시스템**
  - `RANK C` (0~9C: +1점/타) → `RANK B` (10~29C: +2점/타) → `RANK A` (30~59C: +3점/타) → `RANK S` (60C~: +4점/타)
  - 1회 광고 부활 시 기존 콤보·랭크 유지
- **글로벌 실시간 랭킹 & 인스타 스토리 공유 카드**
  - Cloudflare Workers(Functions) + Cloudflare D1(SQLite) 기반 TOP 20 리더보드 및 상위 `%` 산출
  - Canvas API로 `1080×1920` 세로형 기록 카드 PNG 즉시 생성/저장/공유
- **Zero-Asset Web Audio API 신스**
  - 외부 음원 파일 없이 오실레이터·노이즈 버퍼·필터만으로 신스 멜로디, 4/4 킥/하이햇/베이스라인 합성

---

## 🛠️ 기술 스택 & 아키텍처

| 영역 | 사용 기술 |
| :--- | :--- |
| **Frontend** | HTML5, CSS3 (Neo-Brutalism Retro Arcade UI), Vanilla JavaScript |
| **Audio** | Web Audio API (Procedural Synth & 16-step Beat Loop) |
| **Share Image** | HTML5 Canvas API (`1080×1920` PNG Blob / Web Share API) |
| **Backend / DB** | Cloudflare Pages Functions (`/api/leaderboard`) + Cloudflare D1 (SQLite) |
| **Hosting & SEO** | Cloudflare Pages, Custom Domain, `sitemap.xml`, `robots.txt`, `ads.txt`, `guide.html` |

```text
[Browser Client (index.html / game.js)]
   ├── Web Audio Synth & Beat Loop (132 ~ 260 BPM)
   ├── Local Best Integrity Check (hash signature in localStorage)
   └── POST/GET /api/leaderboard
          │
          ▼
[Cloudflare Pages Functions (functions/api/leaderboard.js)]
   ├── Input Validation (score <= 5000, max_combo <= 2000, hits <= 2500)
   ├── Run Proof Hash & Playtime Plausibility Check (duration_ms >= hits * 95)
   └── UPSERT & TOP 20 Query ──▶ [Cloudflare D1 Database]
```

---

## 🔧 핵심 트러블슈팅 & 개선 기록

1. **서버리스 랭킹 어뷰징 & 중복 등록 방어**
   - `localStorage` 최고점 변조를 막기 위해 검증 시그니처를 함께 저장하고, 서버 API(`POST /api/leaderboard`)에서 점수·최대 콤보·타수 기반 서명(`sig`) 및 최소 플레이 시간(`duration_ms`)을 검증했습니다.
   - 게임오버 화면에서 `랭킹 등록` 후 창을 닫고 `광고 보고 부활`을 눌러 점수를 더 쌓아 재등록할 수 있던 허점을 발견해, 랭킹 등록 성공 시 부활 권한을 잠그고 배경을 타이틀로 전환하도록 수정했습니다.
2. **유저 테스트 피드백 기반 게임성 피벗**
   - 초기 후반 3막에 넣었던 `90° 회전` 기믹이 고속 구간에서 직관성을 해친다는 피드백을 반영해 과감히 제거하고, `💀 해골` 규칙을 유지한 채 최대 BPM을 `+40%`(186 → 260 BPM) 상향·판정을 타이트하게 다듬어 리듬 본연의 몰입감을 높였습니다.
3. **고속 BPM 환경에서의 리듬 동기화**
   - `setTimeout` 체인 드리프트를 줄이기 위해 최근 킥(`onBeat`) 타임스탬프를 기준으로 `LISTEN` 시작 시점과 `0.5박자` 카운트다운을 정렬하고, 스텝 성공마다 기준 시각을 오프셋에 재정렬했습니다.

---

## 📁 파일 구성

```text
.
├── index.html                  # 메인 게임 UI, 모달, 메타 태그
├── style.css                   # 레트로 아케이드 UI 및 PC/모바일 반응형 스타일
├── game.js                     # 게임 로직 (난독화 배포 빌드)
├── guide.html                  # 상세 게임 방법 · 콤보/랭킹 공략 페이지
├── privacy.html                # 개인정보처리방침
├── ads.txt                     # Google AdSense 승인용 파일
├── robots.txt                  # 검색 엔진 크롤링 정책
├── sitemap.xml                 # 사이트맵
└── functions/
    └── api/
        └── leaderboard.js      # Cloudflare D1 실시간 랭킹 GET/POST API
```

---

## 📸 플레이 데모

> 🎬 *시연 GIF / 유튜브 플레이 영상 링크를 여기에 추가하면 포트폴리오 전달력이 더욱 높아집니다.*
