[English](README.md) · [한국어](README.ko.md) · [中文](README.zh.md)

# 비디오 플레이리스트

트랙 목록을 하나의 연속된 비디오로 렌더하는 model-compose 워크플로와 브라우저 에디터입니다. 트랙마다 yt-dlp가 지원하는 사이트의 링크를 넣거나 오디오 파일이나 비디오 파일을 올리면 됩니다.

## 빠른 시작

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install model-compose pedalboard pyloudnorm
cd video-to-playlist
python -m pip install -r scripts/requirements.txt
python -m playwright install chromium
model-compose up
```

model-compose가 띄우는 `python`에 같은 패키지가 있도록 명령을 모두 한 가상 환경에서 실행하고 Windows에서는 `.venv\Scripts\activate`로 활성화합니다.

`model-compose up`은 Node.js 22.18 이상인지 확인하고 마지막 설치 뒤로 `ui/package-lock.json`이 바뀌었으면 `ui/`에 에디터 패키지를 설치하고 시작하기 전에 `ui/dist/`를 빌드합니다. 빌드가 실패하면 오류를 출력하고 마지막으로 성공한 `ui/dist/`를 그대로 둡니다. 에디터는 http://localhost:8080, HTTP API는 http://localhost:8080/api에서 열리고 핫 리로드되는 에디터는 http://localhost:5173에서 돌아갑니다. Node.js, `ffmpeg`, Chrome, `deno`처럼 따로 설치할 것은 `필수 요구사항`을 확인합니다.

## 구조

| 경로 | 내용 |
| :---: | --- |
| `model-compose.yml` | 워크플로, 컴포넌트, 빌드한 에디터도 제공하는 HTTP 서버(`8080`), Vite 개발 서버(`5173`) |
| `ui/index.html` | 에디터 페이지 |
| `ui/src/` | React·TypeScript 에디터 앱, 트랙 목록·미리보기·색 선택·렌더 실행·WebSocket 클라이언트 |
| `ui/src/shared/` | 에디터와 템플릿이 함께 읽는 화면 비율·스펙트럼 밴드 수·색 역할·커버 사용 여부·기본 색 |
| `ui/src/templates/` | 프레임 템플릿과 템플릿이 공유하는 런타임 |
| `ui/design/` | 에디터(`tide`)와 `orbit` 템플릿의 디자인 토큰과 폰트 |
| `ui/dist/` | 빌드한 에디터와 렌더가 여는 단일 파일 템플릿 |
| `ui/.output/` | 올린 파일, 커버, 완성된 비디오 |
| `.output/` | 내려받은 오디오와 중간 오디오 |

## 개요

`render-playlist`가 `tracks` 리스트를 받아 트랙마다 오디오를 준비하고 클립으로 렌더한 뒤 하나로 이어붙입니다. 트랙 하나를 다루는 일은 비공개 서브워크플로인 `resolve-source`와 `render-track`이 맡습니다.

```text
tracks
  │
  ▼
resolve-sources        트랙마다 resolve-source, 한 번에 하나씩
  │
  ▼
attach-sources         준비하지 못한 트랙 제외, track_index 부여
  │
  ▼
render-tracks          트랙마다 render-track, 동시에 RENDER_CONCURRENCY개, 순서 유지
  │
  ▼
check-failed-tracks    렌더하지 못한 클립 제외, 하나도 없으면 실패
  │
  ▼
check-track-count ─┬─► merge ────────────┬─► publish
                   └─► use-single-clip ──┘
```

- `merge` → 클립이 두 개 이상일 때 `video-mixer`로 이어붙이기
- `use-single-clip` → 클립이 하나일 때 그대로 사용
- `publish` → `result-store`로 `ui/.output/<task_id>.mp4`에 저장하고 `path`와 `url` 반환

### 트랙 렌더

```text
check-cover ─► process-cover | skip-cover ──────────────────┐
                                                            │
normalize-audio ─► encode-audio ─► fanout-audio             │
                                   ├─► extract-spectrum ────┤
                                   │                        ▼
                                   │                 compose-frames
                                   │                        │
                                   │                        ▼
                                   └─────────────────────► encode
```

| 잡 | 하는 일 |
| :---: | --- |
| `normalize-audio` | 라우드니스 정규화 |
| `encode-audio` | MP3(`libmp3lame`, `192k`)로 인코딩 |
| `fanout-audio` | 같은 오디오를 스펙트럼용과 먹싱용으로 분기 |
| `extract-spectrum` | 프레임별 스펙트럼 추출, 밴드 `band_count`개, 주파수는 로그 스케일 |
| `check-cover` | `cover_image`가 있으면 `process-cover`로 커버 저장, 없으면 `skip-cover` |
| `compose-frames` | `scripts/compose_track.py`가 배경을 한 번 찍고 진행 막대는 상태(픽셀 너비와 시계 텍스트)마다 한 번씩 찍어 재사용하고 보정용으로 프레임 몇 장을 찍고 스펙트럼 캔버스는 바뀐 타일만 배치로 읽어 와 전부 Python에서 합성해 영상만 있는 H.264 MP4로 인코딩 |
| `encode` | 그 클립의 영상을 다시 인코딩하지 않고(`codec: copy`) 오디오와 함께 MP4로 먹싱 |

## 에디터

에디터는 링크를 내려받지 않고 세 워크플로로 기본값을 채웁니다. 렌더는 이 워크플로가 돌려준 서버 경로를 가리키므로 같은 파일을 두 번 올리지 않습니다.

| 워크플로 | 입력 | 하는 일 |
| :---: | :---: | --- |
| `resolve-link-defaults` | `url` | 링크에서 제목, 아티스트, 커버 읽기 |
| `resolve-file-defaults` | `file`, `format` | 파일을 `ui/.output/`에 보관하고 태그에서 제목과 아티스트 읽기 |
| `resolve-cover-defaults` | `cover_image` | 커버를 저장하고 미리보기와 렌더에 쓸 경로 반환 |

## 로그인

로그인 대기가 한 번에 하나만 생기도록 링크는 하나씩 내려받습니다.

- 먼저 브라우저 없이 내려받기
- 에러 메시지에 `sign in`, `--cookies`, `members only` 같은 문구 → 로그인한 세션이 필요하다고 판단
- 세션이 필요하면 그 링크로 Chrome 창을 열고 실행 중단
- 그 창에서 로그인하고 `Resume` 클릭 → 그 링크와 로그인이 끝난 페이지의 쿠키만 들고 다시 내려받기
- 다른 에러 → 한 번 더 시도, 그래도 실패하면 그 트랙 제외

## 템플릿

[`ui/src/templates/`](./ui/src/templates/)의 템플릿이 프레임이 어떻게 보이는지에 대한 유일한 진실 공급원입니다. 워크플로는 커버 아트, 팔레트, 스펙트럼만 넘길 뿐 픽셀 처리는 직접 하지 않습니다. 템플릿 하나는 그 템플릿을 고르는 `style` 값을 이름으로 쓰는 폴더이고 `npm run build`가 이를 `ui/dist/templates/<style>.html` 한 파일로 묶으며 렌더는 이 파일을 엽니다.

| 파일 | 역할 |
| :---: | --- |
| `<style>/index.html` | 마크업 |
| `<style>/<style>.css` | 스타일 |
| `<style>/<style>.ts` | 프레임마다 도는 그리기 스크립트 |

- 제공하는 `style` → `minimal`, `refined`, `monochrome`, `stacked`, `orbit`
- 템플릿은 다섯 가지 화면 비율(`16:9`, `4:3`, `1:1`, `3:4`, `9:16`)의 논리 스테이지를 기준으로 배치 → 공유 런타임이 렌더 해상도에 맞게 스케일링
- 에디터 미리보기도 같은 코드를 실행 → 실제 스펙트럼은 렌더할 때만 뽑으므로 합성 스펙트럼으로 대체
- 렌더는 빌드한 페이지를 읽음 → 템플릿을 고친 뒤 `ui/`에서 `npm run build`를 실행하거나 서비스를 다시 시작

### 템플릿 추가

1. 템플릿 폴더 하나를 새 이름으로 복사하고 안의 `.css`와 `.ts` 이름 변경
2. 복사한 `index.html`이 자기 `.css`와 `.ts`를 가리키게 수정
3. 복사한 `.ts`의 `STYLE_BAND_COUNTS.<old>`와 `STYLE_COLOR_ROLES.<old>` 참조를 새 이름으로 변경
4. `model-compose.yml`의 `style` 옵션 두 곳에 이름 등록
5. `ui/src/shared/constants.ts`의 스타일별 상수 `STYLE_BAND_COUNTS`, `STYLE_COLOR_ROLES`, `STYLE_USES_COVER`에 이름 등록 → 빌드와 개발 서버는 `STYLE_BAND_COUNTS`에서 스타일 목록을 읽음

## 색

팔레트(`primary`, `secondary`, `accent`, `text`)는 입력값일 뿐이고 `model-compose.yml`은 이걸 계산하지 않습니다.

- `tracks[]` 항목마다 자기 `colors` → 렌더는 받은 값을 그대로 넘기고 없으면 `ui/src/shared/constants.ts`의 중립 기본값 `DEFAULT_TRACK_COLORS` 사용
- 커버에서 팔레트를 뽑는 일은 전부 브라우저 안 → 에디터가 커버 색을 양자화해 팔레트를 제안하고 사용자가 그대로 쓰거나 수정
- 제출 시점의 값을 그대로 전송 ∴ 렌더가 자기 색을 계산하지 않아 미리보기와 어긋나지 않는 결과
- CLI에서는 추출을 직접 돌려 그 결과를 `colors`로 전달

## 라우드니스

링크와 파일은 출처마다 마스터링된 음량이 제각각이라 서로 다른 소스로 만든 플레이리스트는 클립이 바뀔 때마다 볼륨이 튑니다. 정규화는 기성 컴포넌트인 `loudness-normalizer`가 맡고 숫자보다 모드가 더 중요합니다. 지금 설정은 `mode: lufs`, `level: -14.0`, `true_peak_ceiling: -1.0`입니다.

| 모드 | 측정 | 추가 패키지 | 한계 |
| :---: | --- | :---: | --- |
| `lufs` | 진폭이 아닌 통합 라우드니스(ITU-R BS.1770), 게인을 트루 피크 상한 아래로 제한 | `pedalboard`, `pyloudnorm` | ✗ |
| 피크 제한을 건 `rms` | 진폭 | ✗, numpy만 사용 | 두 트랙이 실제로 들리는 크기까지는 못 맞추는 한계 |

## 준비사항

### 필수 요구사항

- model-compose 0.4.127 이상
- 에디터 빌드와 제공용으로 `PATH`에 Node.js 22.18 이상과 `npm`
- `PATH`에 `ffmpeg`와 `ffprobe`
- Playwright Chromium → `python -m playwright install chromium`
- 로그인이 필요한 링크용 Google Chrome
- YouTube 링크용으로 `PATH`에 `deno` 같은 JS 런타임
- `pedalboard`와 `pyloudnorm` → `python -m pip install pedalboard pyloudnorm`, `lufs` 모드에만 필요하고 대안은 `라우드니스` 참고
- `playwright`, `numpy`, `pillow` → `python -m pip install -r scripts/requirements.txt`, `scripts/compose_track.py`가 사용하고 `scripts/requirements-dev.txt`의 `pytest`와 `psutil`은 `scripts/` 테스트와 검증 하네스에만 필요

### 환경 구성

| 변수 | 기본값 | 설명 |
| :---: | :---: | --- |
| `RENDER_CONCURRENCY` | `2` | 동시에 렌더할 트랙 수, 트랙 하나의 프레임 합성이 해상도와 스타일에 따라 RAM을 약 1.2 GB에서 5.6 GB 쓰고(1080p `stacked`와 `orbit`은 5.1 GB에서 5.6 GB) 동시성을 늘리면 CPU보다 RAM이 먼저 부족하고 720p `stacked`와 `orbit` 트랙 둘을 동시에 돌렸을 때 최대 약 6.5 GB를 썼으며 1080p 트랙 둘은 측정하지 않음 |
| `COMPOSE_CANVAS_WORKERS` | `2` | 트랙 하나의 스펙트럼 캔버스를 그리는 브라우저 페이지 수, 페이지가 늘 때마다 메모리가 늘어남 |
| `COMPOSE_PATCH_WORKERS` | `4` | 트랙 하나의 진행 막대와 시계 텍스트를 캡처하는 브라우저 페이지 수, 페이지가 늘 때마다 메모리가 늘어남 |
| `COMPOSE_TIMEOUT` | `2h` | 트랙 하나가 프레임 합성에 쓸 수 있는 시간, 넘으면 model-compose가 중단 |
| `BROWSER_CHANNEL` | `chrome` | 로그인할 때 띄울 브라우저(`chrome`, `msedge` 등) |
| `BROWSER_PROFILE` | ✗ | 로그인 상태를 남겨 둘 브라우저 프로필의 절대 경로, 비우면 서비스가 꺼질 때 로그인도 함께 소멸 |

## 실행 방법

1. 서비스 시작

   ```bash
   model-compose up
   ```

2. 에디터 열기 → http://localhost:8080

   - 트랙 추가 → 링크 붙여넣기, 또는 오디오·비디오 파일 선택
   - 소스에 있는 만큼 제목, 아티스트, 커버, 팔레트 자동 입력
   - 원하는 값 수정 → 상단 바에서 스타일과 출력 설정 선택 → `영상 만들기` 클릭
   - 에디터나 템플릿 작업 중 → 대신 http://localhost:5173 열기, Vite가 `ui/`를 핫 리로드로 제공하고 `/api`와 `/.output`은 `8080` 포트로 전달
   - 서비스 없이 빌드 → `ui/`에서 `npm ci`와 `npm run build` 실행

3. 또는 HTTP로 렌더 실행

   `render-track`은 비공개라서 공개된 렌더 워크플로는 `render-playlist` 하나뿐이고 트랙 하나도 항목이 하나인 `tracks` 리스트로 보냅니다.

   ```bash
   curl -X POST http://localhost:8080/api/workflows/runs \
     -H 'Content-Type: application/json' \
     -d '{"workflow_id":"render-playlist","wait_for_completion":true,"output_only":true,
          "input":{"fps":30,"width":1080,"height":1920,
                   "tracks":[{"url":"https://www.youtube.com/watch?v=...",
                              "title":"Track Title","artist":"Artist Name"},
                             {"audio_path":"/path/to/track.mp3"}]}}'
   ```

   | 필드 | 위치 | 설명 |
   | :---: | :---: | --- |
   | `url` | `tracks[]` | yt-dlp가 지원하는 사이트의 링크, `audio_path`가 없으면 필수 |
   | `audio_path` | `tracks[]` | 서버가 직접 여는 오디오·비디오 파일 경로 |
   | `title`, `artist` | `tracks[]` | 선택, 기본값 `Untitled`, `Unknown Artist` |
   | `cover_image` | `tracks[]` | 선택, URL이 아닌 파일시스템 경로이고 생략하면 커버 아트 없이 렌더 |
   | `colors` | `tracks[]` | 선택, 그 트랙의 팔레트 |
   | `style` | `input` | 선택, `minimal`·`refined`·`monochrome`·`stacked`·`orbit` 중 하나이고 기본값 `minimal` |
   | `fps` | `input` | 선택, `24`·`30`·`60` 중 하나이고 기본값 `30` |
   | `width`, `height` | `input` | 선택, 기본값 `1280`, `720` |
   | `band_count` | `input` | 선택, 스펙트럼 밴드 수이고 기본값 `18` |

   - 응답 → 완성된 비디오의 `path`와 그 비디오를 제공하는 `url`
   - 로그인한 세션이 필요한 링크 → 태스크가 멈추므로 `wait_for_completion`을 끄고 실행한 뒤 로그인하고 `POST /api/tasks/<task_id>/resume`에 `{}`나 `{"answer":{"<interrupt id>":...}}`를 보내 재개

## 참고사항

- 각 사이트의 이용약관을 지키고 권리를 가진 오디오, 비디오, 커버만 사용
- 올린 파일, 커버, 비디오는 에디터가 HTTP로 제공할 수 있도록 `ui/.output/`에, 내려받은 오디오와 중간 오디오는 `.output/`에 저장
- `ui/.output/`과 `.output/`의 내용은 모두 `.gitignore` 대상이고 `ui/.output/.gitkeep`이 새로 클론해도 제공할 폴더를 유지
