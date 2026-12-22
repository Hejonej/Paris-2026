# Expo Go 게시 (Mac 없이)

- GitHub Actions `.github/workflows/publish-go.yml`이 `eas update --channel go`(iOS·Android)를 실행해요.
- 조건: 저장소 Secret `EXPO_TOKEN` (Expo 계정 prin0323의 액세스 토큰).
- 실행: `claude/**` 브랜치에 커밋 메시지에 `[publish-go]`가 들어간 커밋을 푸시하거나, Actions 탭에서 직접 실행.
- 프로젝트 ID·runtimeVersion(exposdk:54.0.0)은 워크플로가 app.json에 넣어요. 저장소 app.json은 그대로예요.
- 아이폰 링크: exp://u.expo.dev/32bfe8fb-4bf5-4554-986b-5526201dde72?runtime-version=exposdk%3A54.0.0&channel-name=go
