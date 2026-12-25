# 지인 테스트용 웹 버전 (afield-test)

Expo Go는 2026-05-12부터 소유자나 조직 멤버만 앱을 열 수 있고, 앱스토어의 Expo Go는 SDK 58만 지원해요(이 앱은 54).
그래서 지인은 사파리로 여는 웹 버전을 써요. 설치·가입·애플 개발자 계정이 필요 없어요.

- 여는 곳: `https://afield-test.luckyjungheywon.workers.dev/?code=<초대 코드>` → 홈 화면에 추가
- 배포: `claude/**` 브랜치 커밋 메시지에 `[deploy-test]` (`.github/workflows/deploy-test.yml`)
- 아이폰 앱(go 채널)과 따로예요. 저장 공간도 달라서 서로의 여행이 보이지 않아요.
- 초대 코드는 저장소에 해시만 있어요. 한 사람을 막으려면 `afield-test.js`의 `PEOPLE`에서 줄을 지우고 다시 배포해요.
- 사람별 한도는 `LIMITS`(테스트 전체 동안, 다시 채워지지 않음). Durable Object 하나가 보내기 전에 세요.
- 의견과 사용량: `/results?key=<결과 코드>`

## 웹에서만 다른 것 (`src/web`, `metro.config.js`가 웹에서만 바꿔 끼움)
지도는 OpenStreetMap, 시각은 브라우저의 시각 칸, 저장은 IndexedDB, 사진은 Cache Storage(`public/sw.js`)예요.
걸음 수, 발자취 그림 공유, 다른 앱의 공유하기로 받기, 진동은 안 돼요.
