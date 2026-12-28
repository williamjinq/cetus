export const ko = {
  "search.placeholder": "설정 검색…",
  "search.clear": "검색 지우기",
  "search.empty": "일치하는 설정이 없습니다",

  "page.title": "설정",

  "group.general": "일반",
  "group.intelligence": "인텔리전스",
  "group.inputCapture": "입력 및 캡처",
  "group.app": "앱",
  "group.data": "데이터",
  "nav.general": "일반",
  "general.title": "일반",
  "general.description": "언어 및 앱 기본 설정.",
  "general.autoSortConversations.label": "활성 채팅을 맨 위로 이동",
  "general.autoSortConversations.description":
    "새 메시지가 오면 채팅 순서를 변경합니다. 끄면 생성 순서를 유지하고 새 채팅이 맨 위에 표시됩니다.",
  "general.autoUpdate.label": "자동 업데이트",
  "general.autoUpdate.description":
    "업데이트를 백그라운드에서 내려받아 종료할 때 적용합니다. 자리를 비웠고 실행 중인 작업이 없으면 조용히 재시작해 적용합니다.",
  "general.confirmQuit.label": "종료 전 확인",
  "general.confirmQuit.description":
    "Cmd+Q로 Cetus를 종료하기 전에 확인하여 실수로 실행 중인 에이전트를 중단하지 않도록 합니다.",
  "general.keepAwake.label": "작업 중 Mac 깨어 있게 유지",
  "general.keepAwake.description":
    "에이전트 턴이나 회의 녹음이 진행되는 동안 시스템 잠자기를 막습니다. 화면은 평소처럼 꺼지고 잠기며, 덮개를 닫으면 여전히 잠자기 상태가 됩니다.",
  "nav.slash-commands": "슬래시 명령",
  "nav.launcher": "런처",
  "nav.screen": "화면 컨텍스트",
  "nav.appearance": "모양",
  "nav.notifications": "알림",
  "nav.permissions": "권한",
  "nav.archived": "보관된 대화",


  "notifications.title": "알림",
  "notifications.description":
    "백그라운드 작업이 완료되거나 사용자의 입력이 필요할 때 데스크톱 알림을 받습니다. 장시간 실행되는 보드의 에이전트 작업에 유용합니다.",
  "notifications.enable.label": "알림 사용",
  "notifications.enable.description":
    "모든 데스크톱 알림의 마스터 스위치입니다.",
  "notifications.blocked":
    "시스템에서 알림이 차단되었습니다. OS 설정에서 Cetus의 알림을 허용하세요.",
  "notifications.recheck": "다시 확인",
  "notifications.notifyAbout": "알림 받을 항목",
  "notifications.behavior": "동작",
  "notifications.mute.label": "Cetus가 활성 상태일 때 음소거",
  "notifications.mute.description": "창이 백그라운드에 있을 때만 알립니다.",
  "notifications.event.task_finished.label": "작업 완료",
  "notifications.event.task_finished.description":
    "에이전트 실행이 완료되었습니다 — 대화 답변, 보드 작업 또는 예약된 자동화(성공 또는 오류 여부와 관계없이).",
  "notifications.event.awaiting_input.label": "입력이 필요함",
  "notifications.event.awaiting_input.description":
    "에이전트가 프롬프트에 대한 답변을 기다리고 있습니다.",

  "launcher.title": "빠른 런처",
  "launcher.description":
    "어디서든 플로팅 패널을 불러와 세션을 시작합니다 — 필요하면 화면 스크린샷을 컨텍스트로 첨부할 수 있습니다.",
  "launcher.needAccessibility":
    "런처가 시스템 전체에서 ⌘ 제스처를 감지하려면 손쉬운 사용 권한이 필요합니다.",
  "launcher.grantAccess": "권한 부여",
  "launcher.openSettings": "설정 열기",
  "launcher.accessibilityGranted": "● 손쉬운 사용 권한이 부여됨",
  "launcher.needScreenRecording":
    "스크린샷에는 화면 기록 권한이 필요합니다 — 권한이 없으면 Cetus는 화면의 창이 아닌 배경화면만 캡처할 수 있습니다.",
  "launcher.screenRecordingGranted": "● 화면 기록 권한이 부여됨",
  "launcher.macOnly": "전역 ⌘ 제스처는 macOS에서만 사용할 수 있습니다.",
  "launcher.enable.label": "빠른 런처 사용",
  "launcher.enable.description":
    "트리거: {gesture}. Cetus가 백그라운드에 있어도 작동합니다.",
  "launcher.startup.label": "시작 시 실행",
  "launcher.startup.description":
    "로그인할 때 Cetus를 트레이에서 자동으로 시작합니다.",
  "launcher.gesture.doubleCmd": "⌘ 두 번 누르기",
  "launcher.gesture.bothCmd": "양쪽 ⌘ 키 누르고 있기",
  "launcher.gesture.label": "트리거 제스처",
  "launcher.gesture.description": "어디서든 패널을 불러오는 방법입니다.",
  "launcher.gesture.opt.both": "양쪽 ⌘",
  "launcher.gesture.opt.bothOpt": "양쪽 ⌥",
  "launcher.gesture.opt.double": "⌘ 두 번 누르기",
  "launcher.gesture.opt.off": "끄기",
  "launcher.gesture.opt.doubleOpt": "오른쪽 ⌥ 두 번 누르기",
  "launcher.fn.plain.label": "빠른 실행",
  "launcher.fn.plain.description": "런처를 엽니다(스크린샷 없음).",
  "launcher.fn.shot.label": "빠른 실행 + 스크린샷",
  "launcher.fn.shot.description":
    "화면 영역을 선택해 첨부한 뒤(클릭 = 전체 화면) 런처를 엽니다.",
  "launcher.summon.label": "Cetus 불러오기",
  "launcher.summon.description":
    "Cetus를 앞으로 가져오는 전역 단축키입니다. 다른 데스크톱에 있으면 그쪽으로 전환합니다.",
  "launcher.summon.placeholder": "단축키 설정",
  "launcher.summon.recording": "키를 누르세요…",
  "launcher.summon.clear": "단축키 지우기",
  "launcher.session.label": "기본 세션",
  "launcher.session.description":
    "새 대화를 시작하거나 가장 최근 대화를 이어갑니다.",
  "launcher.session.opt.new": "새로 만들기",
  "launcher.session.opt.last": "최근",
  "launcher.screenshot.label": "기본적으로 스크린샷",
  "launcher.screenshot.description":
    "패널을 열 때마다 화면을 컨텍스트로 캡처합니다. 실행할 때마다 개별적으로 전환할 수도 있습니다.",

  "appearance.title": "모양",
  "appearance.description":
    "Cetus 전체에서 사용하는 테마와 글꼴을 설정합니다. 변경 사항은 즉시 적용됩니다.",
  "appearance.theme.label": "테마",
  "appearance.theme.description":
    "시스템 모양을 따르거나 라이트 또는 다크로 고정합니다.",
  "appearance.permaLayers.label": "부드러운 호버 렌더링",
  "appearance.permaLayers.description":
    "호버 페이드를 전용 합성 레이어에 유지하여 소수 배율에서 행이 흔들리지 않게 합니다. 그래픽 메모리를 추가로 사용하며, 비교를 위해 끌 수 있습니다.",

  "screen.title": "화면 컨텍스트",
  "screen.description":
    "화면을 주기적으로 캡처하고 온디바이스(Apple Vision OCR)로 읽어, 에이전트가 사용자가 무엇을 작업했는지 떠올릴 수 있게 합니다. 이미지와 텍스트는 Mac에 머물며 업로드되지 않습니다.",
  "screen.macOnly":
    "화면 캡처는 macOS에 맞춰 조정되었습니다. 온디바이스 OCR은 Apple Vision을 사용합니다.",
  "screen.browse": "캡처된 프레임 보기",
  "screen.enable.label": "화면 캡처 사용",
  "screen.enable.description":
    "기본값은 꺼짐입니다. 켜면 Cetus가 백그라운드에서 타이머에 따라 화면을 캡처합니다.",
  "screen.interval.label": "캡처 간격",
  "screen.interval.description":
    "캡처 사이의 초입니다. 거의 동일한 프레임은 자동으로 건너뜁니다.",
  "screen.interval.unit": "초",
  "screen.retention.label": "기록 보관 기간",
  "screen.retention.description":
    "오래된 프레임은 디스크에서 삭제됩니다. 0으로 설정하면 영구 보관됩니다.",
  "screen.retention.unit": "일",
  "screen.ocr.label": "온디바이스로 텍스트 읽기(OCR)",
  "screen.ocr.description":
    "Apple Vision으로 화면의 텍스트를 추출해 에이전트가 검색할 수 있게 합니다. 로컬에서 실행됩니다.",
  "screen.excluded.label": "제외할 앱",
  "screen.excluded.description":
    "쉼표로 구분된 앱 이름 또는 번들 ID입니다. 이 앱들이 맨 앞에 있는 동안에는 캡처를 건너뜁니다(예: 1Password, 메시지).",
  "screen.frames.one":
    "{count}개 프레임 캡처됨 · 캡처가 처음 실행될 때 macOS가 화면 기록 권한을 요청합니다.",
  "screen.frames.other":
    "{count}개 프레임 캡처됨 · 캡처가 처음 실행될 때 macOS가 화면 기록 권한을 요청합니다.",

  "archived.title": "보관된 대화",
  "archived.description":
    "사이드바에서 보관한 대화입니다. 하나를 복원해 되돌리거나 모두 지워 공간을 확보할 수 있습니다 — 삭제는 영구적입니다.",
  "archived.loading": "불러오는 중…",
  "archived.empty": "보관된 대화가 없습니다.",
  "archived.count.one": "보관된 대화 {count}개",
  "archived.count.other": "보관된 대화 {count}개",
  "archived.deleteAllPrompt": "{count}개를 모두 삭제할까요?",
  "archived.deleting": "삭제 중…",
  "archived.deleteAll": "모두 삭제",
  "archived.untitled": "제목 없음",
  "archived.archivedOn": "{date}에 보관됨",
  "archived.restore": "복원",
  "archived.deleteAria": "대화 삭제",
  "archived.range": "{count}개 중 {from}–{to}",
  "archived.previousPage": "이전 페이지",
  "archived.nextPage": "다음 페이지",

};
