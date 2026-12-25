# 저장한 곳의 구글 사진

- 화면: 가고 싶은 곳, 저장한 곳. 목록에서는 일정에 넣은 곳 중 주소가 확인된 곳만 사진을 불러요(12-26 사용자, 조회 줄이기). 다른 곳은 종류 아이콘이고, 장소를 직접 열면 사진이 나와요. 사진이 없거나 늦거나 오프라인이면 종류 아이콘 그대로예요.
- 서버: Worker `POST /photos` (`{ places: [{ query, googlePlaceId? }], size: "thumb" | "large" }`, 한 번에 8곳). Google 키는 Worker에만 있어요.
- 요금(2026-12 공식 가격표): 장소 찾기와 사진 목록은 ID 전용 조회라 무료·무제한, 사진 한 장마다 Place Details Photos로 월 1,000장까지 무료, 그다음 1,000장당 $7. 앱은 기기에서 세어 월 900장에서 멈춰요(`MONTHLY_PHOTOS`).
- 서버 쪽 월 한도는 없어요. 확실한 상한은 Google Cloud의 할당량으로 걸어야 해요.
- 저장: Google 규정상 place id만 보관할 수 있어요. 사진과 사진 주소는 저장하지 않고 앱을 켜 둔 동안만 써요. `afield:placePhotos:v1`에는 id와 이번 달 장수만 있고 백업에는 들어가지 않아요.
- 표시: 큰 사진에는 작성자와 Google Maps 출처가 꼭 필요해요(`PlacePhotoLarge`).
