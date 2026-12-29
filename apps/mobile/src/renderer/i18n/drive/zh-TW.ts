import type { zh } from './zh'

export const zhTW = {
  driveTitle: 'Google 雲端硬碟',
  drivePick: '從 Google 雲端硬碟選擇',
  driveSearch: '在已選擇的檔案中搜尋',
  driveEmpty: '還沒有檔案。按一下「從 Google 雲端硬碟選擇」來選擇檔案。',
  driveNoMatches: '沒有符合的檔案。',
  driveLoadMore: '顯示更多',
  driveGoogle: 'Google 格式',
  driveReadOnly: '僅檢視',
  driveUnsupported: '此應用程式無法開啟這種檔案。',
  driveErrNotConnected: 'Google 雲端硬碟已中斷連結。請在設定中重新連結。',
  driveErrNotFound: '找不到檔案。它已被刪除，或此帳戶無法查看。',
  driveErrForbidden: '此帳戶沒有下載此檔案的權限。',
  driveErrTooLarge: '檔案太大，無法開啟。',
  driveErrRateLimit: 'Google 暫時限制了要求。請稍後再試。',
  driveErrNetwork: '無法連線到 Google 雲端硬碟。請檢查網路連線。',
  driveFailDenied: 'Google 未允許，因此無法連結。',
  driveFailScope: '未勾選雲端硬碟存取權，因此無法連結。請重新連結並勾選雲端硬碟項目。',
  driveFailTraining: '請先勾選上方關於模型訓練的項目。',
  driveConnect: '連結 Google 雲端硬碟',
  driveDisconnect: '中斷連結',
  driveExpired: 'Google 已結束連結：存取權已被撤銷或登入已過期。請重新連結。',
  driveAiAccess: '讓 AI 在雲端硬碟中尋找並閱讀檔案',
  driveTrainingTitle: '在 AI 中使用雲端硬碟檔案之前',
  driveTrainingAck: '我已在與雲端硬碟檔案搭配使用的 AI 帳戶中關閉模型訓練',
  driveAskChanged: '開啟「{name}」之後，它在 Google 雲端硬碟中被修改了。',
  driveAskReadOnly: '你沒有在 Google 雲端硬碟中編輯「{name}」的權限。',
  driveAskGone: '「{name}」已不在 Google 雲端硬碟中，或此帳戶無法查看。',
  driveOverwrite: '覆寫雲端硬碟中的檔案',
  driveCopy: '另存副本到雲端硬碟',
  driveCopySuffix: '副本',
  driveSavedOffice:
    '「{name}」是 Google 文件，因此保持原樣。你的變更已以「{copyName}」儲存到 Google 雲端硬碟。',
  driveSavedCopy: '你的變更已以「{copyName}」儲存到 Google 雲端硬碟。',
  driveFreeAi: '免費 AI 連結可能會用收到的內容進行訓練，因此不會傳送雲端硬碟檔案。請先選擇其他 AI',
  driveSolarFree:
    'Solar Free 的資料運用同意開啟期間，不會將 Google 雲端硬碟檔案傳送給它。請在 設定 → AI 中關閉同意，或選擇其他 AI',
  driveOffHint: '連接後可以開啟並儲存您選擇的檔案',
  driveNote: '這裡只顯示您在 Google 視窗中選擇的檔案。儲存後會重新上傳到雲端硬碟。',
  driveSaveOffice: '儲存為 Office 檔案',
  driveWaiting: '等待上傳',
  driveKeptHere: '僅儲存在此裝置上',
  driveAdded: '已加入清單的檔案：{count} 個',
  driveErrDisk: '無法將檔案儲存到此裝置。',
  driveNoPlay: '此裝置沒有 Google Play 服務，無法連接。',
  driveDesc:
    '開啟並編輯您在雲端硬碟中選擇的檔案，儲存後會重新上傳到雲端硬碟。應用程式只能看到您選擇的檔案。',
  driveTrainingBody:
    'Google 不允許把雲端硬碟檔案傳送給會用它們訓練模型的 AI。使用 ChatGPT 個人方案時，請在 設定 → 資料控制 的「為所有人改進模型」中關閉訓練。透過 API 金鑰使用的 AI 預設不會用於訓練。雲端硬碟檔案不會傳送給免費 AI。',
  driveAiAccessDesc:
    '只讀取您在這裡選擇的檔案，讀取的內容會傳送給您正在使用的 AI。它無法修改或刪除檔案。',
  driveConnection: '連接',
  driveDisconnectNote:
    '只中斷此裝置的連接，其他裝置的連接不受影響。若要完全撤銷應用程式的存取權，請在 Google 帳戶的第三方連結中刪除。',
  driveCopies: '此裝置上的副本',
  driveCopiesHint: '尚未上傳的文件不會刪除',
  driveClear: '清除',
  driveChangedTitle: '雲端硬碟中的檔案已變更',
  driveAskDetail: '您的變更已儲存在此裝置上。雲端硬碟要如何處理？',
  driveKeep: '僅儲存在此裝置',
  driveUploadFailed:
    '無法將「{name}」上傳到 Google 雲端硬碟。您的變更已儲存在此裝置上，應用程式會再試一次。',
  driveHelp1:
    '在 設定 → Google 雲端硬碟 中點選 [連結 Google 雲端硬碟]。請先確認有關 AI 訓練的項目。',
  driveHelp2:
    '在資料夾分頁中開啟 Google 雲端硬碟 並點選 [從 Google 雲端硬碟選擇]，會開啟 Google 視窗。應用程式只能看到您在其中選擇的檔案，選過的檔案之後可以直接從清單開啟。',
  driveHelp3:
    '儲存後，雲端硬碟中的檔案也會變更。沒有網路時會先儲存在此裝置上，之後由應用程式上傳。如果開啟後雲端硬碟中的檔案有變更，覆寫前會先詢問。',
  driveHelp4:
    'Google 文件、試算表和簡報會以 Office 檔案開啟。儲存時原始檔案保持不變，並在雲端硬碟中新建一個 Office 檔案。',
} satisfies Record<keyof typeof zh, string>
