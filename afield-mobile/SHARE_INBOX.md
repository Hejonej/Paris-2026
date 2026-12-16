# SNS 공유 → 보관함 → 장소 검토

제품 원칙: **Discover anywhere. Save instantly. Plan when you're ready.**

## 흐름
1. Instagram·샤오홍슈 등에서 **공유하기 → Afield** (개발/설치형 빌드) 또는 **링크 복사 → Afield 보관함 → ‘복사한 링크 붙여넣기’** (Expo Go 포함 모든 버전).
2. 받은 즉시 보관함에 저장하고 끝. 여행·날짜·주소를 묻지 않음. 저장 화면에서 ◀ 원래 앱으로 복귀.
3. 나중에 보관함에서 몰아서 확인: 게시물별 장소 후보를 고르고 **내 보관함(여행 미정)** 또는 **특정 여행의 가고 싶은 곳**으로 저장. ‘장소 아님’, 되돌리기, 다음 게시물로 이어가기.
4. 내 보관함 장소는 여행을 만든 뒤 칩 한 번으로 여행에 연결 (장소는 보관함에도 남음).
5. 여행에 들어간 장소는 기존 흐름 그대로 `needs_confirmation`(주소 미확인) → 기존 주소 확인 화면에서 확인.

## 무엇을 읽을 수 있나
| 받은 것 | 처리 |
| --- | --- |
| 링크만 (Instagram 대부분) | `link_only`. SNS 페이지를 열거나 스크래핑하지 않음 → “스크린샷 추가” 요청 |
| 제목+링크 (샤오홍슈 공유 문구) | 공유 문구(复制本条信息… 등) 제거 후 제목을 **불확실** 후보로 |
| 여러 줄 글 | 기존 캡션 파서(`extractCandidates`)로 후보 |
| 이미지·영상 (공유 시트 또는 나중에 추가) | 기기에 사본 저장 → 기존 Claude 전용 Worker `/extract-places`로 화면 글자 인식 |

텍스트만 AI로 읽는 기능은 Worker 변경이 필요해 이번 범위 밖.

## 저장
- 새 키 `afield:inbox:v1` = `{ version: 1, items: InboxItem[], library: LibraryPlace[] }`. 여행 키 `afield:sprint2:trips:v1`은 보관함이 쓰지 않음.
- 보관함 로드 실패 시 쓰기를 멈춤(저장된 원본을 빈 값으로 덮지 않음).
- 여행 저장은 여행 쪽 성공 후에만 보관함에 ‘저장함’ 기록. 같은 게시물·장소를 두 번 저장해도 중복 없음.

## 백업·옮기기
Expo Go(개발 서버), Expo Go(게시본), 설치형 앱은 저장 공간이 서로 달라 데이터가 자동으로 이어지지 않음
(이 앱은 EAS projectId가 없어 개발 서버가 익명 scopeKey를 씀). Chapters 하단 **백업·다른 버전으로 옮기기**:
- 내보내기: 여행 전체(삭제한 챕터 포함)+보관함을 JSON 파일로 공유 시트에 전달. 기존 데이터는 읽기만 함.
- 가져오기: 더하기만 함. 같은 id·다른 내용의 여행은 `(백업)` 사본으로 추가, 손대지 않은 예시 여행만 교체. 사진 파일 경로는 옮겨지지 않음.

## 공유 버튼 (네이티브)
- `expo-share-intent@5.1.1` (SDK 54용). Expo Go에서는 훅이 꺼지고 네이티브 모듈이 없으면 무시 → 같은 코드가 Expo Go에서도 동작.
- app.json: `ios.bundleIdentifier`/`android.package` = `com.hejonej.afield`, 공유 확장 이름 `Afield Share`, App Group `group.com.hejonej.afield`.
- 검증: 클라우드(Linux)에서 `expo prebuild --no-install` 성공(iOS `AfieldShare` 타깃·App Group 엔타이틀먼트, Android SEND/SEND_MULTIPLE 인텐트 필터 생성). **실제 iOS/Android 빌드와 실기기 공유는 미검증.**
- iOS 확장은 `afield://dataUrl=…`로 앱을 열고, `src/app/+native-intent.tsx`가 보관함으로 보냄. `ShareIntentBridge`가 내용을 저장하고 `/share` 확인 화면을 띄움.

### 설치형 빌드 만들기 (사용자 준비 후)
1. Apple Developer Program 가입(개인, US$99/년) — 아이폰 설치용. Android만이면 불필요.
2. `npm i -g eas-cli && eas login && eas init` (projectId가 app.json에 들어감; README FAQ대로 eas.json을 둬서 자동 appExtensions 설정을 피함).
3. `eas build --profile preview --platform ios` (내부 배포, 기기 UDID 등록) / Android는 `--platform android`로 APK.
4. 예전 Expo Go에서 **백업 내보내기** → 새 앱에서 **백업 가져오기**.

`expo prebuild`가 “Config sync failed … reading 'path'”로 실패하면 expo-share-intent README의 xcode 패치(patch-package)를 적용.

## 무료로 Mac 없이 Expo Go에서 쓰기 (EAS Update, 2026-12-13 사용자 결정: 유료 계정 없이)
공유하기 버튼은 보류하고, 링크 복사 → 붙여넣기로 씁니다.
1. **먼저 백업**: 평소처럼 Mac에서 `npm start` → 아이폰 Expo Go → Chapters 맨 아래 ‘백업·다른 버전으로 옮기기’ → 내보내기 → ‘파일에 저장’.
2. `npx eas-cli@latest login` (무료 Expo 계정).
3. `npm run publish:go` — 처음엔 Expo 프로젝트를 만들고 app.json에 projectId·updates.url을 적은 뒤 `go` 채널로 게시하고 Expo Go 링크를 출력.
4. 아이폰 Expo Go에서 같은 계정으로 로그인 → 링크 또는 expo.dev Updates의 QR로 열기 → 백업 가져오기.
- `runtimeVersion`은 Expo Go가 받는 `exposdk:54.0.0`. 나중에 설치형 빌드를 만들 땐 다시 정해야 함.
- 2026-05부터 Expo Go는 내 계정(또는 소속 조직) 프로젝트의 업데이트만 엶.
- projectId가 생긴 뒤에는 Mac 개발 서버도 로그인 상태면 같은 저장 공간을 쓸 수 있으나(코드상 scopeKey 동일), 기존 익명 공간의 데이터는 백업으로만 옮겨짐. 실기기 미검증.

## 쇼핑템
- 보관함 ‘쇼핑템’ 탭: 직접 추가(사진 최대 6장·상품·브랜드·파는 곳·메모·여행), 동그라미로 구매완료, 여행별 필터.
- 사진은 기기 안 사본(`shopping-photos/`)으로 저장, 백업 파일에는 경로만 들어가 다른 설치본에선 안 열림.
- ‘스크린샷에서 찾기’ / 게시물의 ‘이 스크린샷에서 쇼핑템 찾기’: Worker `POST /extract-products`(최대 8장) → 사용자가 고른 것만 저장, 찾은 스크린샷이 상품 사진이 됨. Worker 재배포 전에는 404 → 사진만 붙인 새 쇼핑템 입력칸을 열어 줌.
- 저장: `afield:inbox:v1`의 선택 필드 `shopping`, 게시물 후보를 옮기면 `InboxItem.shopped`.
