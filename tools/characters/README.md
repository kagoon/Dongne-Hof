# 캐릭터 그림 → 아틀라스

그림 시트에서 배경을 지우고 캐릭터별로 잘라 `static/assets/characters/characters.webp` + `characters.json` 을 만든다.
필요: Python 3, `opencv-python`, `pillow`, `numpy`. 작업 폴더 하나에서 순서대로 실행한다.

```bash
python3 cut.py                                   # 서 있는 그림 시트들(스크립트 안 SHEETS 경로) → cut_<id>.png
python3 cut_walk.py <걷기 4컷 시트.png> m1 right # 걷기 4컷 → cut_m1_w0..3.png (마지막 인자: 그림이 보는 방향)
python3 atlas.py                                 # 전부 묶어 characters.webp / characters.json 생성
```

걷기 시트 조건: 한 장에 한 캐릭터의 4컷(내딛기 → 모으기 → 반대발 내딛기 → 모으기), 모두 같은 방향·같은 크기, 순백 배경, 그림자 없음.
손님 캐릭터를 늘리면 서버 화이트리스트(`cloudflare/src/util.js` 의 `GUEST_SPRITE`, Spring `AvatarCatalog`)도 함께 고친다.
