# 캐릭터 그림 → 아틀라스

게임에 나오는 캐릭터는 `cuts/active.json` 에 적힌 것뿐이다. **걷기 4컷까지 준비된 캐릭터만** 올린다.
`cuts/` 에는 잘라 둔 그림이 있다: 서 있는 그림 `cut_<id>.png`(손님 c01~c30, 마스터 m1·m2, 알바 a1·a2), 걷기 `cut_<id>_w0..3.png`.

필요: Python 3, `opencv-python`, `pillow`, `numpy`.

## 캐릭터 추가 (걷기 4컷 시트를 받았을 때)

```bash
cd tools/characters/cuts
python3 ../cut_walk.py <걷기 4컷 시트.png> c07 left     # 마지막 인자: 그림이 보는 방향(left|right)
#  → cut_c07_w0..3.png 생성, walk.json 에 등록
#  서 있는 그림이 없는 새 캐릭터는 끝에 new 를 붙인다(두 번째 컷을 서 있는 그림으로도 씀): … c31 right new
#  active.json 의 guests(또는 masters)에 "c07" 추가
python3 ../atlas.py                                      # characters.webp / characters.json 생성
rm ../../../src/main/resources/static/assets/characters/characters.*.webp
cp characters.*.webp characters.json ../../../src/main/resources/static/assets/characters/   # 그림 이름에 해시가 붙는다
```

- Cloudflare 판은 `characters.json` 을 직접 읽으므로 서버 화이트리스트가 자동으로 따라간다.
- Spring 판은 `AvatarCatalog.GUEST_SPRITES` / `MASTER_SPRITES` 를 함께 고친다.

## 걷기 시트 조건
한 장에 한 캐릭터의 4컷(내딛기 → 모으기 → 반대발 내딛기 → 모으기), 모두 같은 방향·같은 크기.
8컷(4컷씩 두 줄, 윗줄 왼쪽부터 순서대로)이면 더 부드럽게 걷는다. 한 걸음에 걸리는 시간은 4컷과 같다.
캐릭터 높이 200px 이상, 순백 배경, 그림자 없음, 서 있는 그림과 같은 옷·소품.
작게 그린 시트(캐릭터 65px 안팎)는 확대하면 흐려져서 쓰지 않는다.

`cut.py` 는 처음 받은 서 있는 그림 시트 4장을 자를 때 쓴 스크립트다(경로가 스크립트 안에 고정).
