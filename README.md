# 동네호프.io — 1단계 MVP

링크 하나로 3초 만에 들어와, 심야식당 분위기의 2D 호프집에서 아바타로 걷고 건배하고 수다 떠는 실시간 웹 광장.

![홀](docs/hall.png)

## 조작

| 입력 | 동작 |
|---|---|
| 왼쪽 클릭 / 탭 | 그 자리로 걸어가기(테이블은 돌아감). 문을 누르면 걸어가서 열기, 스탠딩 테이블을 누르면 둘레의 빈 자리에 서기 |
| 오른쪽 클릭 / 길게 누르기 | 대상별 메뉴: 다른 손님(짠·따라주기·하이파이브·인사·말 걸기), 나(웃기·박수·춤·졸기, 손에 든 소품 바꾸기), 카운터(주문·말 걸기), 문 |
| Enter | 채팅창으로 커서 이동. 빈 채로 Enter 또는 Esc 를 누르면 빠져나옴 |
| 왼쪽 벽 "나가는 문" | 확인(예/아니오) 후 홀에서는 가게 밖으로, 별실에서는 홀로 |
| 새로고침 | 브라우저가 한 번 확인하고, 진행해도 같은 자리·같은 방으로 복귀 |
| 배포·순간 끊김 | 손님 조작 없이 같은 자리로 재접속. 새 버전이 올라왔으면 화면도 스스로 갱신(입력 중이면 끝날 때까지 대기) |

## 백엔드가 둘입니다

| | 위치 | 상태 |
|---|---|---|
| **Cloudflare Workers + Durable Objects** | `cloudflare/` | 현재 배포 대상. 상시 서버 없음. [배포 방법](cloudflare/README.md) |
| Spring Boot + STOMP | 저장소 루트 (`src/`) | 나중에 EC2 로 옮길 때 사용. [AWS 템플릿](infra/README.md) |

프론트(`src/main/resources/static`)는 하나이고, `/api/enter` 응답의 `transport` 값(`ws` 또는 없음=STOMP)을 보고 알아서 붙습니다.

## 실행 (Spring)

```bash
# JDK 17+ / Gradle 8.x (IntelliJ에서 build.gradle 열기 → Gradle 프로젝트로 import 해도 됩니다)
gradle bootRun                                   # 마스터 입장 비활성, 알바 상시 근무
DONGHOF_MASTER_SECRET='충분히-긴-비밀값' gradle bootRun   # 마스터 입장 활성
```

- 손님: http://localhost:8080
- 마스터: http://localhost:8080/?master=1
- 초대 링크: http://localhost:8080/?invite=ABCD2345 (방 안의 🔗 버튼으로 복사)
- 파츠 검수용 갤러리: http://localhost:8080/dev/gallery.html
- 브라우저 두 개(또는 시크릿 창)로 열면 서로 보입니다.

> 저장소에 Gradle Wrapper 는 포함하지 않았습니다. 필요하면 로컬에서 `gradle wrapper` 한 번 실행하세요.

## 패키지 구조

```
io.donghof
├─ core/      순수 Java 도메인 (Spring 의존 0) ─ 단위 테스트 대상
│   Player, Avatar, AvatarCatalog, Room(홀/별실), VenueState(가게 전체 상태),
│   MasterSession(마스터↔알바), DishCache, TokenBucket, PasswordHasher, TextSanitizer
├─ config/    WebSocketConfig(STOMP), AppConfig(빈·스레드풀), DonghofProperties
├─ ws/        StompAuthInterceptor, StompEventListener, GameMessageController, Commands, ServerEvent
├─ service/   Broadcaster, SpaceService, CounterService, DishService, MasterAuthService, VenueSweeper
├─ ai/        AlbaAiClient ← ScriptedAlbaAi / DishGenerator ← PlaceholderDishGenerator / DishRepository
└─ web/       EntryController(REST 입장·룸목록), DishImageController, ApiExceptionHandler

static/
├─ js/catalog.js                  파츠 ID·라벨·팔레트 (서버 AvatarCatalog 와 1:1)
├─ js/render/avatarRenderer.js    슬롯×레이어 순서만 아는 렌더러
├─ js/render/spriteSheetSource.js PNG 시트 PartSource (manifest 기반)
├─ js/render/characterSource.js   통짜 캐릭터 그림(아틀라스) — 현재 기본. 걷기 4컷까지 준비된 캐릭터만 올림(추가 방법: tools/characters/README.md)
├─ assets/characters/             characters.webp + characters.json (그림 추가 시 서버 화이트리스트도 함께 수정)
├─ js/render/pixelComposer.js     도트(픽셀 아트) 합성기 — 그림을 못 불러올 때의 예비. 4방향·걷기·건배 프레임 합성
├─ js/render/placeholderSource.js 벡터 도형 PartSource (예비. /dev/gallery.html?vector 로 확인)
├─ js/render/scenes.js            홀/별실 배경(오프스크린 캐시)
├─ js/game.js  js/net.js  js/main.js  js/sound.js
└─ assets/sprites/                시트 넣는 곳 (README 참고)
```

## 핵심 설계 결정

### 1. 입장 흐름 (무가입)
`POST /api/enter {nickname, avatar, inviteCode?}` → 정원 확보 + 1회성 토큰 발급 → STOMP `CONNECT` 헤더 `token` → `/user/queue/events` 구독 → `/app/hello` 로 스냅샷 수신.
30초 안에 WS 로 넘어오지 않으면 자리를 회수합니다(빈 자리 선점 방지). 연결이 끊기면 자리를 바로 비웁니다.

### 2. 동시성 (홀 30명 / 별실 4~6명)
- 정원 체크와 입장은 `Room` 모니터 안에서 원자적으로 → 동시 200명 입장 테스트에서 정확히 30명만 통과.
- 한 플레이어의 공간 이동/퇴장은 `Player` 모니터로 직렬화 → "두 방에 동시에 존재"하는 상태가 없음.
- 락 순서는 항상 Player → Room. Room 안에서 Player 락을 잡지 않으므로 데드락이 없습니다.
- 빈 별실은 5분 뒤 `retired` 표시 후 제거. 폐쇄 이후의 입장 시도는 실패하므로 "닫히는 중 입장" 경쟁이 없습니다.
- 마스터는 정원에 포함하지 않습니다.

### 3. 브로드캐스트 = 개인 큐 팬아웃 (보안)
공간별 `/topic` 을 쓰지 않고, 서버가 **현재 멤버 목록**으로 각자의 `/user/queue/events` 에 보냅니다.
`/topic` 방식이면 방을 나간 클라이언트가 예전 구독을 유지해 대화를 엿들을 수 있기 때문입니다.
인터셉터가 `/user/queue/**` 이외 구독을 거부합니다. 공간당 최대 30명이라 팬아웃 비용은 무시할 수준입니다.

### 4. 별실 비밀번호 / 초대 링크
- 비밀번호: 숫자 4자리, PBKDF2 해시만 보관. 4자리는 경우의 수가 1만 개뿐이라 **시도 제한이 필수**입니다:
  플레이어당 5회 실패 시 1분 잠금 + 방 전체 20회 실패 시 5분 잠금(닉네임을 바꿔 재입장하는 우회 차단).
- 초대 코드: 8자리(혼동 문자 제외 32진), `SecureRandom`. **초대 링크를 가진 사람은 비번 없이 입장**합니다(링크 자체가 비밀).
- 초대 링크로 들어오면 홀을 거치지 않고 별실로 바로 입장하므로 홀 정원과 무관합니다.
- 룸 목록 API 에는 초대 코드를 절대 넣지 않고, 방 멤버의 스냅샷에만 포함합니다.

### 5. 서버 권위 + 레이트리밋
이동 목표는 서버가 공간 경계로 클램프해 확정 좌표를 브로드캐스트(장애물 판정은 클라이언트).
플레이어별 토큰 버킷: 이동 8/s, 채팅 1/s(버스트 4), 주문·방 생성 0.2/s(버스트 3), 건배 쿨다운 3초. 메시지 크기 8KB 제한.

### 6. 카운터: 마스터 ↔ 알바
- 마스터 로그인: 환경변수 비밀값과 SHA-256 다이제스트를 `MessageDigest.isEqual` 로 비교(타이밍 공격 방지), IP당 분당 5회. 비밀값이 없으면 마스터 입장 자체가 꺼집니다.
- 마스터 연결이 끊겨도 15초 유예 후 알바로 전환(새로고침 깜빡임 방지). 그 사이 쌓인 주문은 알바가 이어받습니다.
- 마스터 모드: 주문이 마스터 주문서로 → 마스터가 멘트를 붙여 서빙. 알바 모드: 알바가 즉시 접수·서빙.

### 7. AI 요리 + 캐싱
`DishService`: 메뉴명 정규화(공백·구두점 제거, NFC, 소문자) → 캐시 키 → 적중 시 즉시, 미스 시 **single-flight**
(같은 메뉴를 열 명이 동시에 주문해도 생성 호출은 1번). 생성은 전용 `aiExecutor` 에서 돌아 메시지 스레드를 막지 않습니다.
1단계 생성기는 메뉴명 해시로 결정적인 SVG 접시를 그립니다(사용자 텍스트는 SVG 에 넣지 않음).

## 교체 지점 (2단계)

| 무엇 | 인터페이스 | 할 일 |
|---|---|---|
| 알바 LLM | `ai.AlbaAiClient` | LLM 구현체 추가 후 `@Primary`. 손님 입력은 데이터로 감싸 프롬프트 인젝션 차단, 2~3초 타임아웃, 실패 시 `ScriptedAlbaAi` 폴백 |
| 요리 이미지 AI | `ai.DishGenerator` | 이미지 API → S3 업로드 → CDN URL 반환. 메뉴명 금칙어/안전 필터 추가 |
| 요리 캐시 영속화 | `ai.DishRepository` | JPA 엔티티 구현(build.gradle 주석 해제) |
| 캐릭터 그림 | `static/assets/sprites/manifest.json` | PNG 시트 등록만 하면 해당 파츠 자동 교체 |
| 다중 인스턴스 | `core.VenueState`, STOMP 브로커 | Redis 상태 저장소 + 외부 STOMP 브로커(RabbitMQ) relay |

## STOMP 프로토콜

클라이언트 → 서버 (`/app/...`)

| 목적지 | 페이로드 |
|---|---|
| `/hello` | `{}` 구독 직후 1회 |
| `/move` | `{x, y}` |
| `/chat` | `{text}` 최대 80자 |
| `/cheers` | `{}` |
| `/order` | `{dish}` 최대 20자 |
| `/room.create` | `{name, capacity(4~6), password?}` |
| `/room.join` | `{roomId, password?}` 또는 `{inviteCode}` |
| `/room.leave` | `{}` |
| `/master.serve` | `{orderId, comment?}` (마스터 전용) |

서버 → 클라이언트 (`/user/queue/events`, `{type, data, ts}`):
`snapshot`, `player.join`, `player.leave`, `player.move`, `chat`, `cheers`, `npc.say`, `counter`,
`order.ack`, `order.new`, `order.done`, `dish.served`, `room.created`, `error` — 상세는 `ws/ServerEvent.java` 주석.

## 이번 단계에서 내린 해석 (확인 필요)
- **홀 정원 30명 = 홀에 실제로 있는 손님 수.** 별실로 가면 홀 자리가 비고, 홀이 꽉 차면 별실에서 홀로 돌아오기가 거절됩니다.
- 상태는 **서버 메모리**(단일 인스턴스). 재시작하면 별실·요리 캐시가 사라집니다.
- 마스터 인증은 공유 비밀값 1개. 운영 전 계정 + TOTP 로 바꾸는 걸 권합니다.
- 프론트는 빌드 없는 Vanilla JS(ES 모듈 + JSDoc). TypeScript 전환은 Vite 도입 시 같이.

## 검증한 것 / 못 한 것
- `core` 패키지 단위 테스트 6개(`VenueStateTest`) 통과: 동시 입장 정원, 마스터 정원 제외, 비번/초대/만석, 무차별 대입 잠금, 빈 방·미접속 회수, 이동 클램프.
- 프론트는 동일 프로토콜의 목 서버로 브라우저 2개(데스크톱·모바일 세로) 입장 → 이동 → 채팅 → 주문·서빙 → 건배 → 별실 생성·입장까지 확인.
- Spring 계층(`config/ws/service/web`)은 작업 환경에서 Maven Central 접근이 막혀 **컴파일·기동을 확인하지 못했습니다.** GitHub Actions 의 `build` 워크플로가 첫 검증입니다.
- Cloudflare 판은 로컬 workerd(`wrangler dev`)에서 통합 테스트 5개(`cloudflare/test/smoke.mjs`)와 브라우저 2개 시나리오를 통과했습니다. 실제 Cloudflare 계정 배포는 아직입니다.
