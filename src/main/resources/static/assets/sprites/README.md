# 스프라이트 시트 교체 가이드

`manifest.json` 이 **없으면** 코드로 합성한 도트 캐릭터(`js/render/pixelComposer.js`)가 그려집니다.
`manifest.example.json` 을 `manifest.json` 으로 복사하고 PNG 를 넣으면, **등록한 파츠만** PNG 로 바뀝니다.
코드는 고칠 필요가 없습니다.

## 시트 규격
- 프레임: 64×96 px, 앵커(발밑 중앙) = (32, 92)
- 행(위→아래): `down`, `left`, `right`, `up`
- 열(왼→오): `0 idle`, `1~4 walk`, `5 cheers`  → 시트 하나 = 384×384 px
- 레이어마다 시트 1장: `{slot}/{partId}/{layer}`
  - body: `base`(다리·몸), `head`(얼굴)
  - hair: `back`(머리 뒤로 가는 부분), `front`(앞머리·정수리)
  - outfit: `base` (팔 포함)
  - prop: `base`
- `tint` 를 지정한 시트는 **밝은 회색조**로 그리세요. 아바타 색(`hairColor`/`outfitColor`)이 multiply 로 입혀집니다.

## 검수
서버 실행 후 `http://localhost:8080/dev/gallery.html` 에서 모든 파츠 × 방향 × 포즈를 한 번에 확인할 수 있습니다.
