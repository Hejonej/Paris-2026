# 항공권 캡처 → 항공편 자동 입력

여행 계획(plan) 1단계 "숙소·항공편·예약"의 항공편 칸 맨 위에 두 가지 입력 방법이 있어요.

1. **📷 항공권 캡처로 자동 입력**: 예약 화면 캡처(최대 4장)를 골라 Claude 전용 Worker
   `afield-claude-ai`의 `POST /extract-flights`로 보내요. 이미지는 1280px JPEG로 줄여 보내고, 원본은 저장하지 않아요.
2. **예약 내역 글자 붙여넣기**: 메일·앱 글자, 또는 캡처 사진에서 iOS 라이브 텍스트로 복사한 글을 붙여 넣으면
   휴대폰 안에서 읽어요(`parseFlightText`, 서버·비용 없음). Worker가 아직 업데이트되지 않았을 때도 쓸 수 있어요.

찾은 항공편은 바로 저장하지 않고 목록으로 보여 줘요. 각 항공편을 고르고 "여행지 도착 / 여행지 출발"을
확인한 뒤 "선택한 항공편 N개 추가"를 누르면 계획 조건에 저장돼요.

- 기본값: 여행 마지막 날 이후 출발 → 여행지 출발, 그 외 → 여행지 도착.
- 시간은 예약에 적힌 **현지 시각** 그대로 저장해요. 도착 날짜가 따로 없고 도착 시각이 더 이르면 다음 날로 봐요.
- 여행 날짜 밖의 항공편은 "입력 중"으로 저장돼요(계획 생성 오류 방지). 같은 편명·날짜는 다시 추가하지 않아요.
- 공항이 앱 목록에 있으면 목록 이름(예: `인천국제공항 · ICN`), 없으면 예약에 적힌 이름 + 코드로 저장해요.

## Worker 업데이트 (사용자가 Cloudflare 대시보드에서)

`worker-proposals/afield-claude-ai.js` 전체를 `afield-claude-ai` Worker 편집기에 붙여 넣고 Deploy.
Secret(OPENAI_API_KEY)·다른 Worker(travel-ai)는 바꾸지 않아요. 확인: `/health`의 routes에 `/extract-flights`가 보이면 완료.
Worker를 업데이트하기 전에는 캡처 버튼이 "서버가 아직 업데이트되지 않았어요"라고 안내하고 붙여넣기 칸을 열어 줘요.

코드: `src/flightCapture.ts`(순수 로직), `src/flightExtraction.ts`(Worker 호출), `src/flightImportUI.tsx`(화면).
테스트: `tests/flight-capture.test.cjs`, `tests/candidates-screen.test.cjs`의 planner flights 테스트.
