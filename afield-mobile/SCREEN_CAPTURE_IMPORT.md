# 스크린샷·화면 녹화에서 장소 후보 찾기

출처(Instagram, 샤오홍슈, YouTube, TikTok·더우인, 블로그·웹, 기타)와 상관없이 스크린샷 여러 장이나 화면 녹화를 올리면 화면 글자에서 장소 후보를 찾는다.

## 흐름
1. 저장 탭 → `스크린샷·화면 녹화에서 장소 찾기` → 출처 선택, 이미지·영상 선택, 링크·제목·메모(선택), 글자 붙여넣기(선택).
2. 저장하는 즉시 원본을 `documentDirectory/capture-sources/<id>/`에 보관한다.
   - 스크린샷: 원본 파일 그대로 복사.
   - 화면 녹화: 기기에서 1.5초 간격(최대 24장면, 긴 영상은 균등 분산)으로 프레임을 뽑아 보관한다. 영상 파일은 사진 앱에 그대로 있으므로 복제하지 않는다.
3. 업로드용으로 긴 변 1280px JPEG(품질 0.7)만 만들어 Worker `POST /extract-places`로 보낸다. 보관된 원본은 바뀌지 않는다.
4. 응답은 앱에서 다시 검증한 뒤(`normalizeExtraction`) 게시물의 `확인 필요` 후보(kind `screen`)로만 저장한다. 장소 목록·일정에는 자동 반영하지 않는다. 사용자가 고르면 기존 Instagram 흐름(`confirmCandidates`)으로 `needs_confirmation` 장소가 된다.
5. 서버가 없거나 실패하면 원본은 남고 상태(`unavailable`/`failed`)와 이유를 표시한다. 게시물 화면에서 `다시 인식` 가능.

서버 없이도 되는 경로: iOS 사진 앱 `텍스트 인식`으로 복사한 글을 붙여 넣으면 기존 캡션 파서로 기기에서 후보를 만든다.

## 데이터 (모두 optional, 기존 데이터 호환)
- `InspirationPost.platform` — 없으면 Instagram.
- `InspirationPost.capture` — `{ kind, media[{id, uri(file://), frameAtMs?}], note, createdAt, videoDurationMs?, screenText?, extraction{status, at?, message?} }`.
- `ExtractedCandidate.kind`에 `screen`, `confidence`에 `low`, `evidence`·`mediaIds` 추가. 로더 검증기를 이에 맞게 넓혔다(`validSourceFields`, `validCandidate`).

## 서버: Claude 전용 Worker `afield-claude-ai`
ChatGPT가 관리하는 `travel-ai` Worker와 섞이지 않도록 별도 Worker로 분리했다. 다른 기능(/plan, /places-match 등)은 계속 travel-ai를 쓴다.
- 코드: `worker-proposals/afield-claude-ai.js` (파일 하나, npm 패키지 없음, 대시보드 편집기에 그대로 붙여넣기).
- 주소: `https://afield-claude-ai.luckyjungheywon.workers.dev` — `GET /health`, `POST /extract-places`.
- Secret: `OPENAI_API_KEY` 하나. 선택 변수 `EXTRACT_MODEL`(기본 `gpt-6.2-sol`, 예: 더 싼 `gpt-6-luna`).
- OpenAI Responses API, 이미지 `detail: "high"`, JSON schema(strict) 출력, `store: false`.
- 이미지 최대 24장, 장당 base64 1.5MB 이하, 이미지·메모 속 글은 지시가 아닌 데이터로 취급.
- 배포 전에는 앱이 404를 받아 "서버 미연결"로 표시한다.

## 음성 인식 (이번 범위 아님, 제안)
Expo Go에서는 영상에서 오디오만 뽑을 수 없어 영상 전체를 올려야 한다(수십 MB). 서버에서 Whisper류로 받아쓰기 → 같은 추출 프롬프트에 텍스트로 넣는 방식이 가능하지만 업로드 크기·시간·비용이 커진다. 화면 글자 인식으로 놓치는 사례가 실제로 많을 때 2단계로 검토한다.

## 검증 상태
- 단위 테스트: `tests/capture.test.cjs`, 저장/복원은 `tests/store.test.cjs`.
- Worker 핸들러: OpenAI 호출을 가짜 fetch로 바꿔 요청·응답 형태와 입력 검증만 확인. 실제 API 호출과 인식 정확도는 미검증.
- 실기기(사진 선택, 프레임 추출, 이미지 축소)는 미검증.
