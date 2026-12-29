import type { zh } from './zh'

export const ko = {
  driveTitle: 'Google 드라이브',
  drivePick: 'Google 드라이브에서 고르기',
  driveSearch: '고른 파일에서 검색',
  driveEmpty: '아직 고른 파일이 없습니다. “Google 드라이브에서 고르기”를 눌러 파일을 고르세요.',
  driveNoMatches: '일치하는 파일이 없습니다.',
  driveLoadMore: '더 보기',
  driveGoogle: 'Google 형식',
  driveReadOnly: '보기 전용',
  driveUnsupported: '이 앱에서 열 수 없는 형식입니다.',
  driveErrNotConnected: 'Google 드라이브 연결이 끊겼습니다. 설정에서 다시 연결하세요.',
  driveErrNotFound: '파일을 찾을 수 없습니다. 지워졌거나 이 계정으로는 볼 수 없습니다.',
  driveErrForbidden: '이 계정에는 이 파일을 내려받을 권한이 없습니다.',
  driveErrTooLarge: '파일이 너무 커서 열 수 없습니다.',
  driveErrRateLimit: 'Google이 요청을 잠시 막았습니다. 조금 뒤에 다시 시도하세요.',
  driveErrNetwork: 'Google 드라이브에 연결하지 못했습니다. 인터넷 연결을 확인하세요.',
  driveFailDenied: 'Google에서 허용하지 않아 연결하지 못했습니다.',
  driveFailScope:
    '드라이브 접근에 체크하지 않아 연결하지 못했습니다. 다시 연결하면서 드라이브 항목을 체크하세요.',
  driveFailTraining: '위의 모델 학습 항목에 먼저 체크하세요.',
  driveConnect: 'Google 드라이브 연결',
  driveDisconnect: '연결 끊기',
  driveExpired:
    'Google이 연결을 끝냈습니다. 접근 권한을 거두었거나 로그인이 만료됐습니다. 다시 연결하세요.',
  driveAiAccess: 'AI가 드라이브에서 파일을 찾아 읽기',
  driveTrainingTitle: '드라이브 파일을 AI와 쓰기 전에',
  driveTrainingAck: '드라이브 파일과 함께 쓰는 AI 계정에서 모델 학습을 껐습니다',
  driveAskChanged: '“{name}”을(를) 연 뒤에 Google 드라이브에서 누군가 고쳤습니다.',
  driveAskReadOnly: 'Google 드라이브에서 “{name}”을(를) 고칠 권한이 없습니다.',
  driveAskGone: '“{name}”이(가) Google 드라이브에 없거나, 이 계정으로는 볼 수 없습니다.',
  driveOverwrite: '드라이브의 파일 덮어쓰기',
  driveCopy: '드라이브에 사본으로 저장',
  driveCopySuffix: '사본',
  driveSavedOffice:
    '“{name}”은(는) Google 문서라서 그대로 두었습니다. 고친 내용은 Google 드라이브에 “{copyName}”(으)로 저장했습니다.',
  driveSavedCopy: '고친 내용을 Google 드라이브에 “{copyName}”(으)로 저장했습니다.',
  driveFreeAi:
    '무료 AI 연결은 받은 내용을 학습에 쓸 수 있어 드라이브 파일을 보내지 않습니다. 다른 AI를 먼저 고르세요',
  driveSolarFree:
    'Solar Free의 데이터 활용 동의를 켠 동안에는 Google 드라이브 파일을 Solar Free로 보내지 않습니다. 설정 → AI에서 동의를 끄거나 다른 AI를 고르세요',
  driveOffHint: '연결하면 고른 파일을 열고 저장할 수 있습니다',
  driveNote: 'Google 창에서 고른 파일만 여기에 보입니다. 저장하면 드라이브에 다시 올라갑니다.',
  driveSaveOffice: '저장하면 Office 파일로',
  driveWaiting: '올리기를 기다리는 중',
  driveKeptHere: '이 기기에만 저장됨',
  driveAdded: '목록에 더한 파일: {count}개',
  driveErrDisk: '파일을 이 기기에 저장하지 못했습니다.',
  driveNoPlay: '이 기기에는 Google Play 서비스가 없어 연결할 수 없습니다.',
  driveDesc:
    '드라이브에서 고른 파일을 열어 고치고, 저장하면 드라이브에 다시 올립니다. 앱은 고른 파일만 볼 수 있습니다.',
  driveTrainingBody:
    'Google은 드라이브 파일을 모델 학습에 쓰는 AI로 보내지 못하게 합니다. ChatGPT 개인 요금제는 설정 → 데이터 제어의 “모두를 위한 모델 개선”에서 학습을 끄세요. API 키로 쓰는 AI는 기본적으로 학습하지 않습니다. 무료 AI에는 드라이브 파일을 보내지 않습니다.',
  driveAiAccessDesc:
    '여기서 고른 파일만 읽고, 읽은 내용은 지금 쓰는 AI로 갑니다. 파일을 고치거나 지우지 못합니다.',
  driveConnection: '연결',
  driveDisconnectNote:
    '이 기기의 연결만 끊습니다. 다른 기기의 연결은 그대로입니다. 앱의 접근을 모두 거두려면 Google 계정의 서드 파티 연결에서 지우세요.',
  driveCopies: '이 기기의 사본',
  driveCopiesHint: '아직 올리지 못한 문서는 지우지 않습니다',
  driveClear: '비우기',
  driveChangedTitle: '드라이브의 파일이 바뀌었습니다',
  driveAskDetail: '고친 내용은 이 기기에 저장돼 있습니다. 드라이브는 어떻게 할까요?',
  driveKeep: '이 기기에만 저장',
  driveUploadFailed:
    '“{name}”을(를) Google 드라이브에 올리지 못했습니다. 고친 내용은 이 기기에 저장돼 있고, 앱이 다시 올려 봅니다.',
  driveHelp1:
    '설정 → Google 드라이브에서 [Google 드라이브 연결]을 누릅니다. 드라이브 파일을 AI와 쓸 때의 학습 항목을 먼저 확인합니다.',
  driveHelp2:
    '폴더 탭의 Google 드라이브에서 [Google 드라이브에서 고르기]를 누르면 Google 창이 열립니다. 앱은 거기서 고른 파일만 볼 수 있고, 한 번 고른 파일은 다음부터 목록에서 바로 엽니다.',
  driveHelp3:
    '저장하면 드라이브의 파일도 바뀝니다. 인터넷이 없으면 이 기기에 저장해 두었다가 앱이 다시 올립니다. 연 뒤에 드라이브의 파일이 바뀌었으면 덮어쓰기 전에 묻습니다.',
  driveHelp4:
    'Google 문서·스프레드시트·프레젠테이션은 Office 파일로 열립니다. 저장하면 원본은 그대로 두고 드라이브에 Office 파일을 새로 만듭니다.',
} satisfies Record<keyof typeof zh, string>
