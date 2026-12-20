# Cloudflare 배포 (Workers + Durable Objects)

상시 서버 없이 운영하는 백엔드입니다. 프론트는 Spring 과 같은 `src/main/resources/static` 을 그대로 서빙합니다.

```
브라우저 ─ HTTPS ─▶ Worker(무상태) ─┬─ 정적 프론트 (assets)
                                    ├─ /api/*  입장·별실 목록·요리 이미지
                                    └─ /ws?space=…  ─▶ Space 객체 (공간마다 1개, 웹소켓 보유)
                                                        hall · r-xxxx · r-yyyy …
                               Lobby 객체 (1개): 토큰 서명 키, 별실 등록부, 초대 코드
```

| Spring 쪽 | 여기서는 |
|---|---|
| `VenueState` + `Room` 락 | `Space` 객체가 이벤트를 하나씩 처리 → 락 없음. 정원 확인~입장 확정 구간만 `await` 금지 |
| STOMP 개인 큐 팬아웃 | 그 공간에 연결된 소켓에만 전송. 방을 옮기면 소켓 자체가 바뀜 |
| 메모리 상태 | 접속자는 소켓 attachment, 방 설정·요리 캐시·주문서는 객체 storage(SQLite) |
| `VenueSweeper` 스케줄러 | 객체 알람(빈 방 5분 폐쇄, 마스터 15초 유예, 미인증 소켓 30초 정리) |
| 1회성 세션 토큰 | Lobby 가 HMAC 서명한 토큰(12시간). 서명 키는 첫 실행 때 자동 생성 |
| `DONGHOF_MASTER_SECRET` | Worker 시크릿 `MASTER_SECRET` |

## 로컬 실행·테스트

```bash
cd cloudflare
npm install
npm run dev -- --var MASTER_SECRET:local-test-secret-123   # http://localhost:8787
npm test                                                    # 다른 터미널에서. 로컬 전용(홀을 30명으로 채움)
```

## 배포

```bash
cd cloudflare
npx wrangler login
npx wrangler deploy                      # https://dongne-hof.<계정>.workers.dev
npx wrangler secret put MASTER_SECRET    # (선택) 마스터 입장 활성화. 12자 이상 권장
```
마스터 입장 주소는 `/?master=1` 입니다.

Cloudflare 대시보드에서 이 저장소를 Worker 에 연결해 두면(루트 디렉터리 `cloudflare`) `main` 에 푸시할 때마다 자동으로 배포됩니다.

GitHub Actions 로 자동 배포하려면 저장소에 다음을 넣습니다.
- Secrets: `CLOUDFLARE_API_TOKEN`(Workers 편집 권한), `CLOUDFLARE_ACCOUNT_ID`
- Variables: `CLOUDFLARE_DEPLOY` = `true`

## 비용을 좌우하는 것
- 객체는 메시지가 없으면 휴면하고, 휴면 중에는 실행 시간이 과금되지 않습니다. 타이머(`setInterval`)를 넣으면 휴면이 깨지니 주기 작업은 알람으로만 하세요.
- 클라이언트의 30초 `ping` 은 자동 응답이라 객체를 깨우지 않습니다.
- 받는 웹소켓 메시지 20개가 요청 1건으로 계산되고, 보내는 메시지는 과금되지 않습니다.

## Spring 판과 다른 점 (알고 쓰기)
- 우클릭 상호작용(`act`), 소품 바꾸기(`prop`), 새로고침 복귀(`hello.resume`)는 이쪽에만 있습니다. Spring 판에서는 메뉴는 뜨지만 동작하지 않고, 새로고침하면 입장 화면으로 돌아갑니다.
- 마스터는 홀(카운터)에만 있을 수 있습니다.
- 별실 안에서는 카운터 배지(마스터/알바)가 입장 시점 기준이고, 중간에 바뀌어도 갱신되지 않습니다.
- 마스터에게 주문한 뒤 다른 공간으로 옮기면 그 요리는 전달되지 않습니다.
- 비밀번호 실패 횟수와 레이트리밋은 객체 메모리에 있어, 방이 휴면했다 깨면 초기화됩니다(공격 중에는 휴면하지 않음).
- 별실 비밀번호는 솔트+SHA-256 으로 보관합니다. 4자리라 해시 강도보다 시도 제한이 실질 방어입니다.
