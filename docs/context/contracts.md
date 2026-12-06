# 계약 (Contracts)

> 3명이 각자 구현해도 이음새가 맞도록, 사람과 사람 사이를 오가는 **모든 데이터·함수·파일·저장 위치**의 모양과 규칙을 정한다.
> **계약이 코드보다 먼저다.** 계약과 다른 코드가 필요하면 코드를 고치기 전에 이 문서를 고치는 PR부터 올린다(9절).
> 설계 배경은 [design.md](design.md)와 [ai-design.md(PR #7)](https://github.com/lyw012012-cpu/appa-anjanda/pull/7), 실험으로 바뀔 값의 근거는 [design.md 6절](design.md#6-구현하면서-하는-실험).

## 0. 경계 지도

| 담당 (제안) | 영역 | 제공하는 계약 | 쓰는 계약 |
|---|---|---|---|
| **A** 앱: 알람·화면 | 예약·단계별 재생·결과 판정, 상태 질문·재확인, 이벤트·사용자 설정 저장, Firestore, 화면, 연결 | C5 알람 모듈, C6 결과 판정, C7 저장소, C10 연결 순서, C11 Firestore, C12 화면 상태 | C2, C3, C8, C9 |
| **B** 앱: 추천 | 소리 목록 로드, 습관화, 보상, 사람별 학습(밴딧), 3단계 순서, 시뮬레이션 | C2 로더 검사, C8 추천 모듈, C9 추천 설정 | C4, C7 |
| **C** AI | 소리 수집, 파이프라인(음향 특징·거슬림), 문제 근거 설문 | C1 원본 입력, C2 sounds.json, C3 소리 파일·자산 목록 | — |
| 공통 | — | C4 공유 타입, 1절 공통 규칙 | — |

```mermaid
flowchart LR
  subgraph C[AI 담당]
    C1[C1 sounds.csv + 원본] --> PIPE[파이프라인]
  end
  PIPE -->|C2 sounds.json| B8
  PIPE -->|C3 소리 파일 + sound-assets.ts| A5
  subgraph B[추천 담당]
    B8[C8 planAlarm / computeStats / fitBandit / stageRewards]
    B9[C9 recommendConfig]
  end
  subgraph A[알람 담당]
    A5[C5 알람 모듈<br/>단계별 재생 · 재확인] -->|C6 OccurrenceRecord| A10[C10 연결]
    A10 -->|C7 appendEvent| A7[C7 저장소<br/>이벤트 · 사용자 설정]
    A7 -->|C11 쓰기만| FS[(Firestore)]
    A10 --> A12[C12 화면 상태]
  end
  A7 -->|AlarmEvent 목록 · UserSettings| B8
  B8 -->|AlarmPlan| A10
  A10 -->|scheduleOccurrence| A5
```

## 1. 공통 규칙

| 항목 | 규칙 | 예 |
|---|---|---|
| 소리 ID | `^[a-z][a-z0-9_]{0,31}$`. 소문자·숫자·밑줄만. 한 번 쓴 ID는 다른 소리에 다시 쓰지 않는다. **하이픈 금지**(Android 리소스 이름에 쓸 수 없음) | `bell_01` |
| 알람 ID | `a_` + 8자리 소문자·숫자 | `a_k3f9x0qz` |
| 시각 | ISO 8601, **초까지, 기기 현지 오프셋 포함**. 문자열로 저장 | `2026-11-16T07:00:00+09:00` |
| 알람 시각(반복) | `HH:mm` 24시간 | `07:00` |
| 시간 길이 | **초**(정수 또는 소수). 이름 끝에 `Sec`. 설정값만 예외로 이름에 단위를 붙인다(`snoozeMin`) | `playedSec: 12.4` |
| 0~1 점수 | 소수 4자리로 반올림해 저장, 계산 중에는 반올림하지 않는다 | `0.4137` |
| 음량 | 0~1 소수(재생 볼륨 비율) | `0.62` |
| 이벤트 ID | `${alarmId}__${occurrenceAt}` (밑줄 2개) | `a_k3f9x0qz__2026-11-16T07:00:00+09:00` |
| 단계 | `1`(편안함)·`2`(대비)·`3`(낯섦)·`'safety'`(안전장치) | — |
| 이름 | 코드 식별자는 영어 camelCase, 화면 문구·주석은 한국어 | — |
| v1 알람 반복 | **매일 반복**만. 요일 선택은 다음 단계 | — |

## C1. 소리 원본 입력 (수집 → 파이프라인, C 내부)

- 위치: `ai/data/sounds/` 원본 파일, `ai/data/sounds.csv` 목록. 둘 다 **git 제외**(팀 드라이브 공유)
- `sounds.csv` 열 (UTF-8, 머리줄 있음)

| 열 | 형식 | 규칙 |
|---|---|---|
| `id` | 소리 ID | 1절 규칙 |
| `file` | 문자열 | `ai/data/sounds/` 기준 상대 경로. wav·mp3·ogg·flac |
| `title` | 문자열 | 화면에 보일 한국어 이름, 20자 이내 |
| `group` | `bell`·`melody`·`beep`·`nature`·`voice`·`other` | 사람이 듣고 붙인다. 계열마다 3개 이상 |
| `group_rep` | `0`·`1` | 처음 설정 화면에 보여 줄 계열 대표. 계열마다 정확히 1개 |
| `license` | 문자열 | `CC0`, `CC-BY-4.0`, `자체 제작` 등. 빈 칸이면 파이프라인이 거부 |
| `source_url` | 문자열 | 자체 제작이면 `-` |

세 쌍 비교(E1, 시간이 남으면):

| 파일 | 열 | 규칙 |
|---|---|---|
| `ai/data/triplets.csv` (git 제외) | `qid`·`anchor`·`a`·`b` | 소리 ID. 30문항. 같은 계열 안 문항과 다른 계열 문항을 섞는다. 전원이 같은 파일로 답한다 |
| `ai/data/triplet_answers.csv` (git 제외) | `rater`·`qid`·`choice` | `rater`는 `r1`·`r2`·`r3`(이름 대신). `choice`는 `a`·`b` |

## C2. `sounds.json` (파이프라인 → 앱)

- 위치: `app/src/data/sounds.json` (**커밋함**, 파이프라인 출력이며 사람이 손으로 고치지 않는다)
- 만드는 명령: `cd ai && python -m src.build_sounds --csv data/sounds.csv --app ../app`
- 타입은 C4의 `SoundLibrary`. 필드별 규칙:
- **특징 값은 모두 고정 기준으로 계산한다.** 소리 목록 기준으로 정규화하지 않는다. 소리를 추가해도 기존 소리의 값이 바뀌지 않아야 밴딧이 배운 가중치의 뜻이 유지된다(PR #9 댓글, PR #11)

| 필드 | 규칙 |
|---|---|
| `schemaVersion` | `2`. 아래 규칙이 깨지는 변경이면 올린다(9절) |
| `generatedAt` | 생성 시각(1절 시각 규칙) |
| `model.space` | `"yamnet"`·`"logmel"`·`"hand"`. 기본 `"yamnet"`(E1을 하면 바뀔 수 있음) |
| `model.embeddingDim` | 공간에 따라 `1024`·`64`·손 특징 수 (가짜 데이터는 `4`). 모든 `embedding` 길이와 같아야 함 |
| `model.simMedian` | 유사도 영점. 0 이상 1 미만. 습관화 일반화와 대비의 바닥값([design.md 4.3](design.md#43-익숙함-노출-기준)). **파이프라인은 고정 상수를 쓴다**: 지금 0.58(PR #7 6.2 합성 소리 36쌍의 중앙값), I-3 소리 수집 뒤 실제 목록의 쌍별 `max(0, 내적)` 중앙값으로 **한 번만** 다시 재서 고정한다. 필드로 남겨 두는 이유: 가짜 데이터(8절)는 0을 쓰고, 앱 로더는 범위만 검사한다 |
| `sounds` | 1개 이상. `id` 중복 없음. `id` 오름차순 정렬 |
| `sounds[].embedding` | 길이 `embeddingDim`, **L2 노름 1 ± 1e-3**, 소수 5자리 |
| `sounds[].sim520.emb·mel·hand` | 각각 0~1. 세 방식 모두 항상 채운다(어느 것을 쓸지는 C9 `sim520Method`). `emb`는 YAMNet 임베딩, `mel`은 평균을 뺀 로그 멜, `hand`는 **520 Hz와 가까운 정도**(기본음이 400·650 Hz일 때 0.5) **× 사각파 음색**(순음 0.5, 사각파 1). 기본음이 없으면 `hand` = 0 [가설] |
| `sounds[].pitch` | 0~1. 기본음 `f`의 100~4000 Hz 로그 눈금: `clip((log2 f − log2 100) / (log2 4000 − log2 100), 0, 1)`(520 Hz ≈ 0.447). 기본음이 잡힌 구간이 30% 미만이면 0.5(모름) |
| `sounds[].harshness` | 0~1. 날카로움(44.1 kHz 스펙트럼 중심, 100~8000 Hz 로그 눈금)과 거칠기(평균 크기 대비 15~300 Hz 떨림 깊이)를 0.5씩 섞은 원점수를, 차임 = 0·버저(3 kHz 사각파를 70 Hz로 100% 진폭 변조) = 1로 고정해 0~1로 자른다. 평균적 경향일 뿐 개인 혐오감이 아님 [가설, E6로 확인] |
| `sounds[].groupRep` | `sounds.csv`의 `group_rep` |
| `sounds[].durationSec` | 0보다 큼 |
| `sounds[].top3` | YAMNet 상위 3개 클래스 이름(영어 원문). 설명·검증용, 점수에 안 씀 |
| `sounds[].file` | C3의 파일 이름과 같음 |

**검사 책임:** 파이프라인이 쓰기 전에 위 규칙을 assert(C). 앱 로더 `loadSoundLibrary()`가 읽을 때 같은 규칙을 다시 검사하고, 어기면 어느 규칙을 어긴 어느 `id`인지 적은 `Error`를 던진다(B). 둘이 서로 다른 규칙을 검사하면 안 되므로 규칙은 이 표 하나다.

## C3. 소리 파일과 자산 목록 (파이프라인 → 앱)

| 산출물 | 위치 | 규칙 |
|---|---|---|
| 소리 파일 | `app/assets/sounds/<id>.<ext>` | 파이프라인이 변환해 복사. 기본: mp3, 모노, 44.1 kHz, **64 kbps 고정 비트레이트**, 30초 이하, 전체 10 MB 이하(30초 × 30개 ≈ 7 MB). I-1 결과로 확정(2026-11-22): 이 형식을 expo-audio가 앱 화면에서 재생하므로 네이티브 리소스로 옮기지 않는다. **음량을 맞춘다**: 앞뒤 무음을 자르고(삑-쉼 사이 쉼은 유지) **소리가 나는 구간만으로 잰** RMS를 −20 dBFS로 맞추되, 피크가 −1 dBFS를 넘으면 그만큼 낮춘다 [가설]. 깨우는 크기는 앱의 단계별 재생 음량이 정한다. 특징(임베딩·`sim520`·`pitch`·`harshness`)도 맞춘 파형으로 계산한다. **앱에 넣는 파일만은 그 뒤에 더 키운다**(2026-12-07): 소리 나는 구간 RMS **−12 dBFS**, 리미터(5 ms 창)로 피크 −1 dBFS 아래. 특징은 −20 dBFS 파형 그대로라 키워도 `sounds.json`은 바뀌지 않는다. 이유: 팀원이 며칠 써 보니 휴대폰 알람음보다 작고, 짧은 "띵" 소리는 반복해도 조용한 구간이 길었다(−20 dBFS는 보통 알람음보다 8~10 dB 작음). 원본 없이 앱 mp3를 다시 키우는 `build_sounds.py --remaster`도 둔다(mp3를 한 번 더 인코딩). **단 YAMNet 입력(`embedding`·`top3`·`sim520.emb`)은 맞춘 파형이 4초보다 짧으면 이어 붙여 4초로 반복한다**: 앱은 단계 동안 소리를 반복 재생하고(`sequence-player.ts` `loop`), YAMNet은 0.96초 창이라 짧은 소리는 무음을 채워 본다. `pitch`·`harshness`·`sim520.hand`·`sim520.mel`은 반복하지 않은 파형으로 계산한다(이어 붙인 경계가 기본음 검출을 흐림) |
| 자산 목록 | `app/src/data/sound-assets.ts` | 파이프라인이 생성. `export const soundAssets: Record<SoundId, number> = { bell_01: require('../../assets/sounds/bell_01.mp3'), ... }`. RN은 `require` 경로가 정적이어야 해서 손으로 쓰지 않고 생성한다 |

`sounds.json`의 모든 `id`가 `soundAssets`에 있어야 한다(로더가 검사).

## C4. 공유 타입

- 위치: `app/src/types/contracts.ts`. **이 문서의 코드 블록을 그대로 옮긴다.** 다른 파일에서 같은 모양의 타입을 새로 만들지 않고 여기서 import한다
- 기존 `app/src/stores/alarm-store.ts`의 `Alarm` 타입은 이 파일로 옮긴다

```ts
export type SoundId = string; // 1절 규칙
export type AlarmId = string; // 1절 규칙
export type IsoTime = string; // 1절 규칙
export type SoundGroup = 'bell' | 'melody' | 'beep' | 'nature' | 'voice' | 'other';
export type Sim520Method = 'emb' | 'mel' | 'hand';
export type SimSpace = 'yamnet' | 'logmel' | 'hand';
export type Stage = 1 | 2 | 3;

export interface Sound {
  id: SoundId;
  file: string;
  title: string;
  group: SoundGroup;
  groupRep: boolean;
  license: string;
  sourceUrl: string;
  durationSec: number;
  embedding: number[];
  sim520: Record<Sim520Method, number>;
  pitch: number; // 0 낮음 ~ 1 높음, 100~4000 Hz 로그 눈금 고정. 모르면 0.5
  harshness: number; // 0~1, 거슬림 추정(차임 0 · 버저 1 고정 기준)
  top3: string[];
}

export interface SoundLibrary {
  schemaVersion: 2;
  generatedAt: IsoTime;
  model: { space: SimSpace; embeddingDim: number; simMedian: number };
  sounds: Sound[];
}

export interface Alarm {
  id: AlarmId;
  time: string; // 'HH:mm', 매일 반복
  enabled: boolean;
}

/** 처음 설정과 "이 소리 빼기". C7 저장소에 둔다 */
export interface UserSettings {
  chosen: SoundId[]; // 처음 설정에서 고른 소리(0개 가능)
  excluded: SoundId[]; // "이 소리 빼기"
  startVolume: number; // 0~1, "이 크기면 깰 것 같나요?"로 정함
  gentleMode: boolean; // 대비 폭 축소, 재확인은 진동만 (MVP 밖이면 항상 false)
}

/** 밴딧 입력. [상수 1, 단계 위치 (stage−1)/2, pHabit, sim520, pitch] 순서 고정 */
export type Features = [number, number, number, number, number];

/** 한 단계의 계획 */
export interface StagePlan {
  stage: Stage;
  soundId: SoundId;
  volume: number; // 0~1
  features: Features; // 고를 때의 x(c, stage)
  predicted: number; // θ̃ · x, 이유 화면·분석용
}

export type PlanFallback = 'recent' | 'contrast' | 'habituated';

/** 알람 한 번의 계획 = 3단계 순서 + 이유 */
export interface AlarmPlan {
  stages: [StagePlan, StagePlan, StagePlan];
  weights: [number, number, number, number, number]; // 1·2단계에 쓴 θ̃ (3단계는 평균 μ로 고름)
  reason: string; // 이유 한 줄(C8 규칙 11)
  fallback: PlanFallback[]; // 조건을 푼 순서대로. 없으면 []
  seed: string;
  configVersion: number;
}

/** 실제로 재생된 구간 하나. 스누즈 뒤 같은 단계가 다시 나올 수 있다 */
export interface PlayedStage {
  stage: Stage | 'safety';
  soundId: SoundId | null; // safety는 라이브러리 기본음이라 null
  volume: number;
  startedAt: IsoTime;
  playedSec: number; // 이 구간에서 실제로 울린 시간
  end: 'next' | 'dismissed' | 'snoozed' | 'gave_up'; // next: 단계 시간이 끝나 다음으로, gave_up: 안전장치까지 끝남
  features: Features | null; // StagePlan에서 복사. safety는 null
}

export type StateAnswer = 'sleepy' | 'waking' | 'awake' | null; // 😴 🚶 ☀️, 무응답 null
export type RecheckResult = 'none' | 'pending' | 'responded' | 'no_response';

/** 알람 한 번(occurrence)의 기록. C5가 만들고 C10이 상태 질문·재확인을 채운다 */
export interface OccurrenceRecord {
  alarmId: AlarmId;
  occurrenceAt: IsoTime; // 예약된 시각(스누즈로 다시 울려도 처음 값 유지)
  endedAt: IsoTime;
  played: PlayedStage[]; // 재생 순서대로
  snoozeCount: number;
  dismissed: boolean; // 끝까지 못 끄면 false
  backfilled: boolean; // 앱이 꺼져 있어 나중에 소급 판정했나
}

export interface AlarmEvent extends OccurrenceRecord {
  schemaVersion: 2;
  eventId: string; // 1절 규칙
  plan: AlarmPlan | null; // 계획 없이 울린 경우 null
  state: StateAnswer;
  recheck: RecheckResult;
  appVersion: string; // app.json version
}

export interface SoundStat {
  soundId: SoundId;
  plays: number; // 이 소리가 재생된 구간 수
  habitStrength: number; // H, design.md 4.2
  pHabit: number; // 1 − exp(−H)
  habituated: boolean; // pHabit ≥ habituatedAt
  lastPlayedAt: IsoTime | null;
}

/** 사람별 학습 결과. 저장하지 않고 매번 기록에서 계산 */
export interface BanditModel {
  mean: [number, number, number, number, number]; // μ
  cov: number[][]; // Σ, 5×5
  n: number; // 학습에 쓴 구간 수
}
```

## C5. 알람 모듈 (A 제공, C10이 사용)

- 위치: `app/src/lib/alarm.ts`. 내부 구현(알람 라이브러리 + 앱 화면의 expo-audio 재생인지, 포그라운드 경로인지)은 I-1 결과로 바뀌어도 **아래 함수 모양은 바꾸지 않는다**([design.md AD4](design.md#3-아키텍처-결정))

```ts
/** 다음 울릴 시각. 순수 함수. now가 정확히 그 시각이면 내일 */
export function nextOccurrence(time: string, now: IsoTime): IsoTime;

/** 이 알람의 기존 예약을 지우고 at에 plan으로 새로 예약 */
export function scheduleOccurrence(alarm: Alarm, plan: AlarmPlan, at: IsoTime): Promise<void>;

export function cancelAlarm(alarmId: AlarmId): Promise<void>;

/** 알람 한 번이 끝날 때마다 한 번 호출(끔 / 끝까지 못 끔). 반환값은 구독 해제 함수 */
export function onOutcome(listener: (r: OccurrenceRecord) => void): () => void;

/** 끈 뒤 afterMin분 뒤 재확인. soft면 부드러운 소리, gentleMode면 진동만 */
export function scheduleRecheck(eventId: string, afterMin: number, soft: boolean): Promise<void>;

/** 재확인 결과. 응답 없음이면 그 시점에 다시 알람을 울린 뒤 호출 */
export function onRecheck(listener: (eventId: string, result: 'responded' | 'no_response') => void): () => void;

/** 앱 시작 시 호출. 앱이 꺼져 있는 사이 끝난 알람을 소급 판정 */
export function reconcile(now: IsoTime): Promise<OccurrenceRecord[]>;

export class AlarmError extends Error {
  code: 'permission_denied' | 'sound_missing' | 'schedule_failed';
}
```

- **재생 순서**: 1단계 → `stageSec` 동안 못 끄면 2단계 → 3단계 → 안전장치(라이브러리 기본 알람음, 최대 음량). 단계마다 `plan.stages[i].soundId`·`volume`으로 재생하고 `PlayedStage`를 남긴다
- **스누즈**: 지금 재생을 멈추고 `snoozeMin` 뒤 **2단계부터** 다시. `snoozeCount`가 `maxSnooze`를 넘으면 다음 울림은 3단계부터
- `scheduleOccurrence` 실패는 `AlarmError`로 던진다. `soundAssets`에 없는 `soundId`면 `sound_missing`
- 같은 occurrence에 대해 `onOutcome`은 **정확히 한 번**. `reconcile`이 돌려준 것과 `onOutcome`으로 보낸 것이 겹치면 안 된다
- **구현(PR #10)**: `react-native-alarm-scheduler`로 예약하고, 울리면 잠금 화면 위 앱 화면이 expo-audio로 단계를 재생한다. 그동안 라이브러리 기본 알람음은 hold(30초, 20초마다 연장)로 끄고, 모든 단계가 끝나면 hold를 풀어 **안전장치**로 울린다. 앱이 죽어 연장이 끊겨도 기본 알람음이 돌아온다. 재확인은 라이브러리의 followUp 알람이다.
- **I-1 결론(2026-11-22, 경로 ①)**: 실기기에서 정시 울림·잠금 화면 위 앱 화면(권한 모두 허용 시, 첫 실행에 요청)·1→2→3단계 소리 바꾸기·재확인·미디어 볼륨 0 모두 확인했다. 그래서 아래 대안 규칙은 쓰지 않는다. preview 10회 측정(E0)은 남음
- **미디어 볼륨 하한**: expo-audio는 미디어 볼륨으로 나와서 미디어 볼륨이 0이면 1~3단계가 무음이다(I-1 확인 4). 울리는 동안 미디어 볼륨을 **최대(1.0)**로 올리고, 앱 소리가 끝나면(끔·스누즈·안전장치) 원래 값으로 되돌린다(로컬 모듈 `app/modules/media-volume`, PR #41). 울리는 동안(1~3단계·재확인) 볼륨 버튼으로 줄여도 **1초 안에 최대로 되돌린다**(잠결에 줄이고 다시 자는 것을 막음, 2026-12-07). 안전장치는 라이브러리가 알람 볼륨을 같은 방식으로 고정한다. 1.0은 안전 규칙이라 C9 실험 값이 아니다. 단계별 음량(`volume`)은 그 위에서 곱해지므로 깨우는 크기는 단계별 음량만 정한다(C3). 2026-12-06 변경 전에는 0.5였다: 같은 때 라이브러리가 알람 볼륨을 최대로 고정해(`enforceVolume` 기본값) 안전장치 알람음보다 앱 소리가 훨씬 작았다(팀원 며칠 사용 보고 "알람이 크지 않다")
- **구현이 위 모양과 다른 곳(2026-11-22, PR #43)**:
  1. 네이티브 알람 ID는 울림마다 `${alarmId}_${예약 ms}`이고, 메타데이터 `{ alarmId, occurrenceAt }`로 우리 알람 ID와 예약 시각을 찾는다. 메타데이터의 `alarmId`로 지운다. `scheduleOccurrence`(다음 울림 예약)는 처음 울림(`relationship: primary`) 예약만 지우고, 지금 울리는 것·스누즈 대기(`deferred`)·재확인(`followUp`)은 남긴다(라이브러리 `getScheduledAlarmsAsync`가 이 셋도 돌려준다). `cancelAlarm`(끄기·삭제)은 셋 모두 지우고 C10의 스누즈 상태도 지운다
  5. **삭제(2026-11-30)**: 예약을 먼저 지우고(`cancelAlarm`), 성공한 뒤에만 알람 목록에서 뺀다. 지우기가 실패하면 목록에 남기고 오류를 보여 준다(목록에서만 사라지고 예약이 남아 울리는 것을 막음). `onAppStart`는 목록에 없는 우리 알람(메타데이터 `alarmId`)의 예약을 지운다(삭제 도중 앱이 꺼진 경우). 지금 울리는 것과 메타데이터 없는 예약은 건드리지 않는다
  2. `onOutcome`·`onRecheck` 구독은 쓰지 않는다. 결과는 울림 화면이 알기 때문에 화면이 C10 `handleOutcome`·`handleRecheck`를 직접 부른다. "정확히 한 번"은 화면의 `finished` 표시로 지킨다
  3. 스누즈는 화면이 C10의 `snooze`·`takeSnooze`로 지금까지의 `played`·`snoozeCount`를 맡겨 두었다가 다시 울릴 때 이어 받는다. 이벤트는 스누즈가 끝난 뒤 한 번만 만든다
  4. `reconcile`은 아직 빈 배열을 돌려준다(앱이 꺼진 사이 끝난 알람은 기록이 없음). 10절. **한계**: 화면이 안 열린 울림(앱 강제 종료, 권한 꺼짐)은 기록이 없어 학습에서 빠진다. 이런 울림은 대개 못 깬 경우라 기록은 "잘 깬 쪽"으로 치우칠 수 있다. 권한을 모두 허용하면 화면이 열리므로(I-1) 드물다고 보지만 횟수는 재지 않았다
- (쓰지 않음, I-1에서 됨) **I-1에서 단계별 소리 바꾸기가 안 되면**([ai-design.md](https://github.com/lyw012012-cpu/appa-anjanda/pull/7) 8절 대안): `plan.stages[0]`만 울리고(끌 때까지 반복), 2·3단계는 재생하지 않는다. 기록 모양은 같다(`played`에 1단계만). 이 경우 C8은 그대로 두고 화면에 "단계 재생 꺼짐"을 표시한다

## C6. 결과 판정 규칙 (A가 C5 안에서 적용)

| 상황 | `PlayedStage.end` | 그 뒤 |
|---|---|---|
| 이 단계의 `stageSec`이 끝날 때까지 끄지 않음 | `next` | 다음 단계 재생(3단계 뒤는 안전장치) |
| 이 단계에서 끄기 | `dismissed` | 알람 끝, `dismissed: true` |
| 이 단계에서 스누즈 | `snoozed` | `snoozeMin` 뒤 2단계부터(C5) |
| 안전장치가 `maxSec` 동안 울렸는데 못 끔 | `gave_up` | 알람 끝, `dismissed: false` |
| 앱이 꺼져 있어 위를 그때 못 봄 → 다음 실행의 `reconcile` | 알 수 있는 데까지 | `backfilled: true` |

- `playedSec`은 그 구간에서 실제로 울린 시간(스누즈·끄기로 끊기면 그때까지)
- 알람이 울리기 전에 끄거나(enabled false) 지우거나 시각을 바꾸면 그 occurrence는 **이벤트를 만들지 않는다**
- 보상과 노출은 B가 C8에서 계산한다. A는 `played`를 정확히 채운다

## C7. 저장소 (A 제공, B·C10이 사용)

- 위치: `app/src/stores/event-store.ts`, `app/src/stores/settings-store.ts` (Zustand + persist). 기기에 먼저 저장하고 이벤트만 Firestore에 올린다([design.md AD6](design.md#3-아키텍처-결정))

```ts
/** 같은 eventId면 덮어쓴다(멱등). 상태 질문·재확인 결과를 나중에 붙일 때도 이걸로 */
export function appendEvent(e: AlarmEvent): void;

/** occurrenceAt 오름차순. 반환 배열을 고치지 않는다 */
export function getEvents(): readonly AlarmEvent[];

/** 아직 안 올린 이벤트를 Firestore에 올린다(C11). 실패해도 던지지 않는다 */
export function syncPending(): Promise<{ synced: number; failed: number }>;

/** 시연용 초기화(개발 메뉴). 기기 기록만 지운다 */
export function clearEvents(): void;

export function getSettings(): UserSettings;
export function updateSettings(patch: Partial<UserSettings>): void;
```

- 로컬 저장소 키: `appa.events.v2`, `appa.settings.v1`. 업로드 여부는 저장소 안 `syncedIds`로만 관리하고 `AlarmEvent`에 넣지 않는다. 이미 있는 `eventId`를 덮어쓰면(상태 질문·재확인 결과를 붙일 때) 그 ID를 `syncedIds`에서 빼서 다시 올린다. 설정 기본값: `{ chosen: [], excluded: [], startVolume: 0.5, gentleMode: false }`
- 로컬 저장 기술: Zustand `persist` + `@react-native-async-storage/async-storage` [권장]. A가 뼈대 단계에서 `npx expo install`로 추가

## C8. 추천 모듈 (B 제공, C10·화면이 사용)

- 위치: `app/src/lib/recommend.ts`, `app/src/lib/sound-library.ts`. **모두 순수 함수**(시간·저장소·네트워크에 접근하지 않음)

```ts
/** sounds.json + soundAssets를 읽고 C2·C3 규칙 검사. 어기면 Error */
export function loadSoundLibrary(): SoundLibrary;

/** 소리별 습관화. 이벤트가 없는 소리도 plays 0으로 포함 */
export function computeStats(
  library: SoundLibrary,
  events: readonly AlarmEvent[],
  config: RecommendConfig,
  now: IsoTime, // 순수 함수라 시계를 직접 읽지 않고 받는다
): Record<SoundId, SoundStat>;

/** 재생된 구간마다 보상. safety 구간과 features가 null인 구간은 빠진다 */
export function stageRewards(e: AlarmEvent, config: RecommendConfig): { features: Features; reward: number }[];

/** 사람별 학습. occurrenceAt ≤ now인 이벤트의 stageRewards로 사후값 계산 */
export function fitBandit(events: readonly AlarmEvent[], config: RecommendConfig, now: IsoTime): BanditModel;

/** 알람 한 번의 3단계 계획 */
export function planAlarm(input: {
  library: SoundLibrary;
  events: readonly AlarmEvent[];
  settings: UserSettings;
  config: RecommendConfig;
  now: IsoTime;
  seed: string; // Thompson 표본·음량 흔들림용. C10은 `${alarmId}__${다음 occurrenceAt}`을 넘긴다
}): AlarmPlan;
```

**동작 규칙** (수식은 [design.md 4절](design.md#4-상세-설계))

1. 거리: `sim(a, a)` = 1. `a ≠ b`면 `simNormalize`가 `'median'`일 때 `clip((max(0, 내적) − m) / (1 − m), 0, 1)`, `m` = `library.model.simMedian`. `'none'`이면 `max(0, 내적)`
2. 습관화(**노출 기준**): `H(c) = Σ_구간 p exposureGain × (p.playedSec / stageSec) × sim(c, p.soundId) × exp(−Δ일 / tauDays)`. `p`는 모든 이벤트의 `played` 중 `soundId`가 있는 구간, `Δ일` = (`now` − `p.startedAt`)을 일 단위 소수로. `now`보다 뒤는 무시. 결과의 좋고 나쁨은 쓰지 않는다. `pHabit` = 1 − exp(−H), `habituated` = `pHabit ≥ habituatedAt`
3. 특징: `x(c, s) = [1, (s − 1)/2, pHabit(c), c.sim520[sim520Method], c.pitch]`. **앱은 특징을 다시 정규화하지 않는다**(파이프라인이 고정 기준으로 0~1을 만든다, C2)
4. 보상(재생된 구간마다, [ai-design.md](https://github.com/lyw012012-cpu/appa-anjanda/pull/7) 7.6):
   - `end`가 `next`: 0. 단, 그다음 구간에서 시작 후 `graceSec` 안에 `dismissed`면 **이 구간**을 끈 것으로 보고 `0.5 + 0.5 × exp(−playedSec / reward.tauSec)`를 주고, 그다음 구간은 학습에서 뺀다
   - `dismissed`: `0.5 + 0.5 × exp(−playedSec / reward.tauSec)`
   - `snoozed`: `reward.snoozed`
   - `dismissed: false`(끝까지 못 끔)인 이벤트: 모든 구간 0
   - `recheck`가 `'no_response'`(다시 잠듦): 끈 구간의 보상을 `reward.fellAsleep`으로 바꾼다
   - 상태 질문(`state`)은 보상에 쓰지 않는다
5. 사후값: `A = I / priorVar + Σ x xᵀ / noiseVar`, `cov = A⁻¹`, `mean = cov × (priorMean / priorVar + Σ x × reward / noiseVar)`. `x`는 구간의 `features`(그때 값)
6. 가중치 표본: `banditMode`가 `'mean'`이면 `θ̃ = mean`. `'thompson'`이면 `θ̃ = mean + L z`, `L`은 `cov`의 촐레스키 분해, `z`는 표준정규 5개. 난수는 `seed`의 FNV-1a 32비트 해시를 씨앗으로 한 mulberry32, 정규분포는 Box-Muller. **`Math.random` 금지**(M2). 같은 난수열에서 `z`를 먼저 뽑고 음량 흔들림을 뒤에 뽑는다
7. 후보 공통: 소리 목록 − `settings.excluded`. 거슬림 상한(`harshCap`)과 `excluded`는 **어떤 경우에도 풀지 않는다**
8. 1단계(편안함): 공통 후보 − 최근 `recentExclude`개 중 `harshness ≤ comfortCap`(부드러운 모드면 `comfortCap` 그대로)이고, `settings.chosen`이 있으면 `chosen`에 들거나 `max sim(c, chosen) ≥ prefMinSim`. `chosen`이 비면 이 조건 없음. `θ̃ · x(c, 1)`이 가장 큰 것
9. 2단계(대비): 공통 후보 − 최근 제외 − 1단계 소리 중 `harshness ≤ harshCap`이고 `sim(c, 1단계) ≤ contrastMaxSim`(부드러운 모드면 `contrastMaxSimGentle`). `θ̃ · x(c, 2)`가 가장 큰 것
10. 3단계(낯섦): 공통 후보 − 1·2단계 소리 중 `harshness ≤ harshCap`, `pHabit < habituatedAt`, 1·2단계와 각각 `sim ≤ contrastMaxSim`. **`mean · x(c, 3)`(표본 아님)** 이 가장 큰 것. 최근 제외는 적용하지 않는다
11. 후보가 비면 `recent` → `contrast` → `habituated` 순서로 조건을 하나씩 풀고 푼 것을 `fallback`에 순서대로 기록. 다 풀어도 비면 1단계 소리를 다시 쓴다
12. 음량: `vol(s) = min(maxVolume, startVolume × (1 + volumeStep)^(s − 1)) × (1 + volumeJitter × u)`, `u`는 −1~1 균등(같은 난수열), 결과를 0~`maxVolume`으로 자른다
13. 이유 한 줄: 이 사람의 `mean`에서 사전값과 가장 많이 달라진 특징(상수·단계 제외)을 골라 문장으로("저음에 잘 깨셨어요", "낯선 소리에 잘 깨셨어요", "520 Hz를 닮은 소리에 잘 깨셨어요"). 학습한 구간이 `reasonMinN`개 미만이면 "아직 배우는 중이에요: 처음 고른 소리와 520 Hz 닮음으로 골랐어요"
14. 점수가 같으면 `soundId` 오름차순으로 앞선 것
15. **결정적**: 같은 입력(`now`·`seed` 포함)이면 항상 같은 출력
16. 성능: 소리 50개 × 1024차원, 이벤트 500개에서 200 ms 이내(Q2)

## C9. 설정 (실험으로 바뀌는 값)

- 위치: `app/src/config.ts`. 값을 바꾸는 PR에는 근거 실험 결과 한 단락을 붙이고 `configVersion`을 1 올린다

```ts
export const alarmConfig = {
  stageSec: 30, // [가설]
  maxSec: 300, // 안전장치가 이 시간 동안 울리면 gave_up
  snoozeMin: 5,
  maxSnooze: 2,
  recheckSleepyMin: 3, // 😴
  recheckWakingMin: 7, // 🚶·무응답
} as const;

export interface RecommendConfig {
  configVersion: number;
  tauDays: number;
  exposureGain: number;
  habituatedAt: number;
  recentExclude: number;
  sim520Method: Sim520Method;
  simNormalize: 'none' | 'median';
  comfortCap: number;
  harshCap: number;
  prefMinSim: number;
  contrastMaxSim: number;
  contrastMaxSimGentle: number;
  volumeStep: number;
  volumeJitter: number;
  maxVolume: number;
  reward: { tauSec: number; graceSec: number; snoozed: number; fellAsleep: number };
  bandit: {
    mode: 'thompson' | 'mean';
    priorMean: [number, number, number, number, number]; // [상수, 단계, pHabit, 520 닮음, 음높이]
    priorVar: number;
    noiseVar: number;
  };
  reasonMinN: number;
}

export const recommendConfig: RecommendConfig = {
  configVersion: 2,
  tauDays: 3,
  exposureGain: 0.5,
  habituatedAt: 0.5,
  recentExclude: 3,
  sim520Method: 'hand', // E2
  simNormalize: 'median',
  comfortCap: 0.3,
  harshCap: 0.9,
  prefMinSim: 0.5,
  contrastMaxSim: 0.5,
  contrastMaxSimGentle: 0.7,
  volumeStep: 0.25,
  volumeJitter: 0.1,
  maxVolume: 0.9,
  reward: { tauSec: 10, graceSec: 5, snoozed: 0.3, fellAsleep: 0.2 },
  bandit: { mode: 'thompson', priorMean: [0.2, 0.3, -0.5, 0.5, 0], priorVar: 0.05, noiseVar: 0.04 },
  reasonMinN: 10,
};
```

모든 값은 [가설]이고 E5(I-13 시뮬레이션)에서 조정한다. 허용 범위:

| 값 | 허용 범위 |
|---|---|
| `stageSec` | 10~120 |
| `tauDays` | 0 초과, 30 이하 |
| `exposureGain` | 0 초과, 2 이하 |
| `habituatedAt`·`comfortCap`·`harshCap`·`prefMinSim`·`contrastMaxSim*`·`maxVolume` | 0~1 |
| `volumeStep` | 0~1, `volumeJitter` 0~0.3 |
| `reward.tauSec`·`graceSec` | 0 초과 |
| `reward.snoozed`·`fellAsleep` | 0 이상 0.5 미만 |
| `bandit.priorMean` | 각각 −1~1. 기본값은 "익숙할수록 나쁨, 520 닮을수록 좋음, 뒤 단계일수록 잘 깸, 음높이는 모름" |
| `bandit.priorVar`·`noiseVar` | 0 초과 |

`bandit.mode`는 앱에서 `'thompson'`, 계약 테스트(8절)와 시연 고정에서 `'mean'`을 쓴다. 거리 공간(`model.space`)은 설정이 아니라 `sounds.json`에 들어간다(C2).

## C10. 연결 순서 (A 제공)

- 위치: `app/src/stores/orchestrator.ts`. 저장소(C7)와 알람·추천(lib)을 함께 부르므로 stores 계층에 둔다([architecture](../architecture/README.md) 의존 방향). 화면과 앱 시작 코드는 이 함수들만 부른다

```ts
/** 알람 한 번 끝: 저장 → 다음 계획 → 재예약. 끈 경우 화면이 상태 질문을 띄운다 */
export function handleOutcome(r: OccurrenceRecord): Promise<void>;

/** 끈 뒤 "지금 어떠세요?" 답 → 이벤트에 state 붙임 → 재확인 예약 */
export function recordState(eventId: string, answer: StateAnswer): Promise<void>;

/** 재확인 결과 → 이벤트에 recheck 붙임(appendEvent 덮어쓰기). 다음 계획은 다시 하지 않는다 */
export function handleRecheck(eventId: string, result: 'responded' | 'no_response'): void;

/** 알람 추가·켜기·시각 변경·설정 변경 시: 계획 → 예약 */
export function armAlarm(alarm: Alarm): Promise<void>;

/** 앱 시작 시: reconcile → handleOutcome 반복 → syncPending */
export function onAppStart(): Promise<void>;
```

`handleOutcome` 순서와 실패 시 동작:

| 단계 | 할 일 | 실패하면 |
|---|---|---|
| 1 | 그 알람의 대기 중 계획(`pending[alarmId]`)을 꺼내 `plan`으로. 각 `PlayedStage.features`를 계획의 같은 단계에서 복사 | 없으면 `plan: null`, `features: null` |
| 2 | `AlarmEvent` 조립(`state: null`, `recheck: 'none'`) 후 `appendEvent`, `syncPending()`을 기다리지 않고 시작 | 업로드 실패는 무시, 다음 실행 때 다시 |
| 3 | `next = nextOccurrence(alarm.time, now)`, `planAlarm({ ..., settings: getSettings(), seed: \`${alarm.id}__${next}\` })` | 직전 계획 유지, 오류 기록 |
| 4 | `scheduleOccurrence(alarm, plan, next)` | 화면에 오류 띠. 알람은 `enabled` 유지 |
| 5 | `pending[alarmId] = plan` | — |

`recordState` 규칙: 😴 → `scheduleRecheck(eventId, recheckSleepyMin, soft: true)`, 🚶·무응답(`null`) → `recheckWakingMin`, ☀️ → 재확인 없음(`recheck: 'none'` 유지). 재확인을 예약하면 `recheck: 'pending'`. 상태 질문을 일정 시간(60초 [가설]) 안에 안 누르면 `null`로 처리한다.

- 대기 중 계획 저장소 키: `appa.pending.v2`. 알람 저장소 키: `appa.alarms.v1`
- **구현(2026-11-22, PR #43)**: `recordState`는 재확인을 예약하면서 지금 울림도 끝낸다(라이브러리가 끝내기와 다음 followUp 예약을 한 번에 함). ☀️면 재확인 없이 끝낸다. `planAlarm`(C8, B)이 던질 때만 쓰는 안전망으로 임시 계획(`fallbackPlan`: 제외·거슬림 상한을 지키고 최근에 안 쓴 소리, 2단계는 1단계와 임베딩이 가장 덜 닮은 소리, 3단계는 다른 계열)을 쓴다. 정상 입력에서 `planAlarm`은 던지지 않으므로(PR #45) 쓰이면 버그라는 뜻이라 `console.warn`을 남긴다. **표식**: 임시 계획의 `reason`은 `FALLBACK_REASON`("추천 모듈 준비 중")으로 시작한다. 분석에서는 `plan.reason.startsWith('추천 모듈 준비 중')`인 이벤트를 빼고, 이 기록으로 추천 효과를 말하지 않는다(전용 필드는 `AlarmEvent` 모양 변경이라 하지 않음). "다음부터 이 소리 빼기"를 누르면 대기 계획에서 그 소리가 든 단계만 새 계획의 같은 단계로 바꾸고(스누즈로 다시 울릴 때 안 나오게), 그 구간의 `features`는 계획과 소리가 같을 때만 복사한다(다르면 `null`)
- **앱 시작·울림 화면(2026-11-22, 전체 점검)**: 저장소 4개(`appa.events.v2`·`appa.pending.v2`·`appa.alarms.v1`·`appa.settings.v1`)를 다 읽은 뒤(`storesHydrated`)에 계획·스누즈 상태·알람 목록을 쓴다. 꺼진 앱이 알람으로 켜지면 읽기 전에 빈 값으로 계획을 새로 만들거나 다음 예약을 빠뜨리기 때문. `onAppStart`는 끝에 켜진 알람 중 처음 울림 예약이 없고 지금 울리지도 않는 것을 `armAlarm`한다(앱이 꺼진 채 기본 알람음으로 끝나 `handleOutcome`이 없었던 울림의 다음 예약 보충). 재확인 울림의 소리는 대기 계획(이미 다음 울림 것)이 아니라 그 이벤트 `plan`의 1단계 소리다
- 꺼진 알람(`enabled: false`)은 3~5를 하지 않는다

## C11. Firestore

구현: `app/src/lib/firebase.ts`(`ensureUid`, `uploadEvent`), 보안 규칙 `firestore.rules`(PR #10).

| 항목 | 내용 |
|---|---|
| 인증 | Firebase 익명 인증. 로그인 상태는 `getReactNativePersistence(AsyncStorage)`로 남아 앱을 다시 켜도 같은 uid |
| 경로 | `users/{uid}/events/{eventId}` |
| 문서 | `AlarmEvent` 필드 그대로. 시각 필드는 문자열 그대로 |
| 쓰기 | `setDoc`으로 덮어쓰기. `eventId`가 같으면 결과가 같다(멱등) |
| 읽기 | 앱은 Firestore를 읽지 않는다(추천은 기기 기록으로, M3 ESLint 규칙) |
| 설정 없음 | `app/.env`가 비어 있으면(`isFirebaseConfigured` 거짓) 업로드를 건너뛰고 기기 기록만으로 동작한다 |

보안 규칙 (`firestore.rules`, 콘솔에 반영됨):

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{uid}/events/{eventId} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
  }
}
```

- PR #10 프로토타입의 이벤트 ID(`${alarmId}_${Date.now()}`)와 문서 모양은 I-1 확인용이다. I-4·I-9에서 1절 이벤트 ID 규칙과 C4 `AlarmEvent`로 맞춘다
- 기획안·시연의 근거로 팀 기록을 내려받을 때는 Firebase 콘솔이나 Admin SDK(서비스 계정 키, **커밋 금지**)를 쓴다

## C12. 화면이 읽는 상태 (A 화면 ↔ B 추천)

| 화면에 보일 것 | 어디서 |
|---|---|
| 처음 설정: 라이브러리의 모든 소리를 계열별로 묶어 보여 주고(계열마다 `groupRep`인 소리를 맨 앞에) 고르기(서로 다른 계열 2개 이상 권장), 시작 음량 | `getLibrary().sounds`, `updateSettings` |
| 알람 목록·시각·켜짐 | `useAlarmStore` → `Alarm` |
| 다음 알람의 소리 3개와 음량 | `pending[alarmId].stages` → `title`·`volume` |
| 이유 한 줄 | `pending[alarmId].reason`(C8 규칙 13) |
| 알람 화면: 지금 단계, 끄기·스누즈·**이 소리 빼기** | C5 재생 상태, `updateSettings({ excluded })` |
| 끈 직후 "지금 어떠세요?" 😴 🚶 ☀️ | `recordState`. 끝까지 못 끈 알람에는 묻지 않는다 |
| 통계 화면(시연용): 소리별 `pHabit`, 이 사람의 경향(특징별 `mean`·학습량 `n`), 안전장치까지 간 비율 | `computeStats`, `fitBandit`, 이벤트 |
| 오류 띠 | `AlarmError.code`별 한국어 문구(A가 정함) |

## 8. 가짜 데이터 (먼저 시작하는 사람용)

- `app/src/data/sounds.fixture.json`: 아래 4개(`embeddingDim: 4`). C 파이프라인이 끝나기 전 B·A가 쓴다
- 이 데이터에 대한 **기대 결과가 곧 C8 계약 테스트**다

| id | group | embedding | sim520.hand | pitch | harshness |
|---|---|---|---|---|---|
| `beep_3k` | beep | [0.6, 0.8, 0, 0] | 0.6 | 1.0 | 0.8 |
| `melody_a` | melody | [0, 0, 1, 0] | 0.0 | 0.4 | 0.1 |
| `nature_a` | nature | [0, 0, 0.6, 0.8] | 0.2 | 0.6 | 0.1 |
| `square_520` | beep | [1, 0, 0, 0] | 1.0 | 0.0 | 0.5 |

(`emb`·`mel`은 `hand`와 같은 값, `top3`는 `[]`, `durationSec` 3, `license` `"자체 제작"`, `groupRep`는 `melody_a`·`nature_a`·`square_520`이 참. **`model.simMedian` = 0**: 실제 파이프라인 상수(0.58)가 아니라 테스트용 값이다. 0.58을 쓰면 `beep_3k`·`square_520` 유사도가 0.6에서 0.048로 줄어 아래 일반화 사례가 성립하지 않는다. 표의 `pitch`·`harshness`도 계산 규칙을 시험하기 위한 입력값이다. 2026-11-18 특징 정규화를 없앤 뒤 다시 계산했고, `hand`가 이미 0~1의 양 끝(0, 1)을 가져 기대값은 바뀌지 않았다)

설정: `recommendConfig` 기본값에서 `recentExclude: 1`, `bandit.mode: 'mean'`만 바꿈. 사용자 설정: `chosen: ['melody_a']`, `excluded: []`. `now` = `2026-11-16T07:00:00+09:00`. 아래 값은 파이썬으로 계산했고, 테스트는 소수 4자리로 반올림해 비교한다.

**가. 습관화** — 모두 `features: null`(학습에 안 씀)

| 이벤트 | `computeStats` 기대 결과 | 확인하는 규칙 |
|---|---|---|
| A: `square_520`이 11-14·11-15 07:00에 구간마다 60초씩 재생(노출 2) | `square_520` 0.7077, `beep_3k` 0.5219(한 번도 안 울렸는데 `habituated: true`), `melody_a`·`nature_a` 0 | 노출, **일반화** |
| A, `now` = `2026-11-30T07:00:00+09:00` | `square_520` 0.0115, `habituated: false` | **회복** |
| B: A와 같은 시각, 구간마다 30초(노출 1) | `square_520` 0.4593(`habituated: false`), `beep_3k` 0.3086 | 두 번으로는 익숙해짐이 아님 |
| C: `square_520`이 11-13·14·15에 30초씩 | `square_520` 0.5502(`habituated: true`), `beep_3k` 0.3808 | **반복 노출**로 익숙해짐 |

**나. 3단계 고르기** (사전값 `[0.2, 0.3, −0.5, 0.5, 0]`)

| 경우 | 기대 결과 | 확인하는 규칙 |
|---|---|---|
| 이벤트 A | 1단계 `nature_a`(0.3), 2단계 `beep_3k`(0.389), 3단계 `melody_a`(0.5), `fallback: ['contrast']` | 1단계: 최근 제외 + 거슬림 상한 + 선호(`melody_a`와 0.6) / 2단계: 1단계와 다름 / 3단계: 남은 후보가 1단계와 비슷해 대비를 풂 |
| 이벤트 없음, `recentExclude: 0` | 1단계 `nature_a`(0.3), 2단계 `square_520`(0.85), 3단계 `beep_3k`(0.8), `fallback: ['contrast']` | 첫 실행 |
| 이벤트 A, `excluded: ['nature_a']` | 1단계 `melody_a` | "이 소리 빼기" |
| 이벤트 A, `harshCap: 0.4` | 어떤 단계에도 `beep_3k`(0.8)·`square_520`(0.5)이 나오지 않는다 | 거슬림 상한은 풀지 않음 |

**다. 보상과 사람별 학습** — 이벤트 D: 알람 3번, 모두 `now` 이전. 특징은 `pHabit` 0일 때 값 `[1, 단계, pHabit, 520, 음높이]`.

| 이벤트 | 재생된 구간 | 보상 |
|---|---|---|
| D1 | 1단계 `melody_a` `[1, 0, 0, 0, 0.4]`, 5초에 `dismissed` | 0.8033 |
| D2 | 1단계 `beep_3k` `[1, 0, 0, 0.6, 1.0]` 30초 `next` → 2단계 `square_520` `[1, 0.5, 0, 1, 0]` 8초에 `dismissed` | 0, 0.7247 |
| D3 | D2와 같음 | 0, 0.7247 |

(2단계를 8초에 끈 것은 `graceSec` 5초보다 늦어 2단계의 공이다)

| 경우 | 기대 결과 | 확인하는 규칙 |
|---|---|---|
| `fitBandit(이벤트 D)` | `mean` = `[0.3639, 0.3104, −0.5000, 0.1972, −0.2664]`, `n` 5 | 보상, 사후값. 고음 소리로 못 일어난 사람 → 음높이 가중치가 음수(유형 ⑥) |
| 이벤트 없음, `priorMean`을 위 `mean`으로, `recentExclude: 0` | 1단계 `melody_a`(0.2573) — 사전값이면 `nature_a` | 학습이 고르는 소리를 바꾼다 |
| 1단계 30초 `next` → 2단계 시작 3초 뒤 `dismissed` | 1단계 보상 `0.5 + 0.5e^(−30/10)` = 0.5249, 2단계 구간은 학습에서 빠짐 | `graceSec` |
| D1에 `recheck: 'no_response'` | `melody_a` 구간 보상 0.2 | 다시 잠듦 |
| D2를 `dismissed: false`로 | 모든 구간 0 | 끝까지 못 끔 |

**라. Thompson** (`bandit.mode: 'thompson'`)

| 경우 | 기대 결과 |
|---|---|
| 같은 입력·같은 `seed`로 두 번 | 완전히 같은 `AlarmPlan`(소리·음량) |
| `seed`만 다르게 100번 | 모든 단계가 후보 규칙(7~10)을 지키고, 음량이 `0~maxVolume` 안 |
| 이벤트 A, `priorVar`를 `1e-9`로 | `'mean'`일 때와 같은 세 소리 |

## 9. 계약을 바꾸는 절차

1. 이 문서를 고치는 PR을 **코드보다 먼저** 올린다. 제목 접두어 `docs(contract):`
2. 승인은 필수가 아니다. 그 계약을 쓰는 사람(0절 표)에게 PR 링크를 공유하고, 반대 의견이 오면 머지 전에 맞춘다
3. `sounds.json`·`AlarmEvent` 모양이 깨지는 변경(필드 삭제·이름·의미 변경)은 `schemaVersion`을 올리고, 읽는 쪽이 옛 버전을 어떻게 처리할지 PR에 적는다. 선택 필드 추가는 올리지 않는다. (2026-11-18: 둘 다 2로 올렸다. 아직 만들어진 v1 파일·이벤트가 없어 옛 버전은 읽지 않는다)
4. 설정값 변경은 계약 변경이 아니다(C9 규칙만 따름)

## 10. 아직 열린 곳

| 항목 | 무엇에 달렸나 | 정해지면 고칠 곳 |
|---|---|---|
| 앱이 꺼진 사이 끝난 알람의 보충 기록(`reconcile`, `backfilled: true`). 라이브러리가 지난 울림 결과를 돌려주는지 확인 필요 | 시간이 남으면(A) | C5, C6 |
| E0 실기기 10회(맞는 소리 비율·지연·단계 전환·볼륨 0). 지금은 몇 회 확인뿐 | I-1 남은 측정 | C5 I-1 결론 |
| 거슬림의 0점·1점 기준 소리(3100 Hz 순음이 0.04로 차임과 거의 같게 나옴, PR #11) | 팀 거슬림 평가(E6) | C2 `harshness` |
| 520 닮음(`hand`)과 `pitch`가 같은 기본음에서 나와 함께 움직이는지. 합성 소리 6개에서 r = −0.63(기준 0.7 아래, PR #11). 실제 목록에서 다시 잰다. 또 `hand`는 400~650 Hz 밖이면 거의 0이라, 0인 소리가 많으면 520 가중치가 배울 것이 없다 | I-3 뒤 I-2 재실행, I-13 | C4 `Features`, C2 `hand` |
| `simMedian` 고정값 갱신(0.58 → 실제 목록 중앙값, 한 번만) | I-3 | C2 |
| 시뮬레이션 실행 방법(앱의 `planAlarm`을 그대로 불러야 함, 파이썬 재구현 금지) | I-13에서 B가 정함(jest 테스트 안에서 돌려 결과 파일을 쓰는 방식 [제안]) | design.md 5절 |
