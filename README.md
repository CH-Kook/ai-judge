# AI 시민 포스터 심사단

가상 시민 다수결 투표 시뮬레이터. 정적 사이트(`index.html`) 한 장으로 동작합니다.

## 키 없이도 되는 기능
투표·인구 분포·포스터 업로드(이미지/PDF)·내장 심사평은 **API 키 없이** 전부 작동합니다.
키가 필요한 것은 "AI 분석", "AI 심층 심사평" 두 버튼뿐입니다.

## API 키 보안 — 두 가지 방식

> 핵심 원칙: **GitHub에 올라가는 파일 어디에도 키를 적지 않는다.**
> 정적 사이트(GitHub Pages)는 코드가 전부 공개되므로, 키를 코드에 넣으면 그 순간 유출입니다.

### 방식 A. 내 키 직접 입력 (설정 0, 기본값)
`index.html`의 `CONFIG.PROXY_URL`을 비워 둔 상태. 사용자가 화면에서 **본인** 키를 입력합니다.
키는 그 탭의 메모리에만 있고 새로고침하면 사라집니다(저장소·localStorage·URL 어디에도 안 남음).
선생님 혼자 쓰거나, 학생이 각자 키를 쓸 때 적합합니다.

### 방식 B. 프록시 (수업용 권장) — 키가 서버에만 존재
학생에게 키를 주지 않고 쓰려면 Cloudflare Worker(무료 플랜 가능)를 한 번 배포합니다.

1. [Google AI Studio](https://aistudio.google.com/apikey)에서 **이 프로젝트 전용 키**를 새로 발급
   - 결제 연동 시 **월 예산 한도/알림**을 꼭 설정 (아래 '진짜 방어선' 참고)
2. 터미널에서:
   ```bash
   cd worker
   # wrangler.toml 의 ALLOWED_ORIGINS 를 본인 Pages 주소(https://아이디.github.io)로 수정
   npx wrangler deploy
   npx wrangler secret put GEMINI_API_KEY     # 키 붙여넣기 (파일에 저장되지 않음)
   npx wrangler secret put CLASS_CODE         # 선택: 수업 코드 (아는 사람만 사용)
   ```
3. 배포 후 나온 주소(`https://poster-judge-proxy.○○.workers.dev`)를 `index.html`의
   `CONFIG.PROXY_URL`에 넣고 커밋.  이 주소는 공개돼도 괜찮습니다(키가 아니므로).

Worker가 막아 주는 것: 허용된 사이트 외 출처 차단 · 모델 화이트리스트 · 요청 크기/출력 토큰 상한 ·
이미지 형식 제한 · IP당 호출 제한 · 수업 코드(선택) · 임의 옵션(tools 등) 전달 차단.

### 진짜 방어선 (중요)
출처(Origin) 검사는 브라우저에서만 의미가 있고, 악의적인 스크립트는 흉내 낼 수 있습니다.
IP 제한도 Worker 인스턴스 단위의 보조 장치입니다. 그래서 최종 방어는 아래 둘입니다.
- **Google 쪽 예산/할당량 상한** (키 하나가 새도 청구액이 한도를 넘지 않게)
- **수업 코드(CLASS_CODE)** 를 쓰고, 수업이 끝나면 코드를 바꾸거나 키를 폐기(rotate)

## 키를 실수로 올렸다면
커밋을 지워도 기록에 남습니다. **즉시 AI Studio에서 그 키를 삭제/재발급**하세요.

## 배포 (GitHub Pages)
저장소 Settings → Pages → Branch: `main` / root. `.gitignore`가 `.env`, `.dev.vars` 등을 막아 줍니다.
