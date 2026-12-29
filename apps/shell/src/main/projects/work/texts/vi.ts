import type { WorkTexts } from './en'

export const vi: WorkTexts = {
  note: {
    started: 'Đã bắt đầu viết {count} tài liệu.',
    made: 'Đã tạo {name}.',
    madeAsHwpx: 'Đã tạo {name}. Không tạo được tệp .hwp nên đây là tệp .hwpx.',
    asking: 'Có {count} câu hỏi về {name}.',
    stopped: '{count} tài liệu đã dừng.',
    allMade: 'Đã tạo xong tất cả tài liệu mới: {count}.',
    answerFailed: 'Không viết được câu trả lời cuối.',
  },
  shell: {
    closingMessage: 'AI vẫn đang viết tài liệu.',
    closingDetail:
      'Còn {count} tài liệu. Nếu đóng bây giờ, việc viết sẽ dừng lại và bạn có thể tiếp tục vào lần mở ứng dụng sau.',
    stopAndClose: 'Dừng và đóng',
    keepWriting: 'Viết tiếp',
    notifyAsking: 'Có câu hỏi về {name}.',
    notifyStopped: 'Đã dừng: {names}',
    notifyFinished: 'Đã tạo xong tất cả tài liệu mới: {names}',
    moreNames: '{names} và {count} tài liệu nữa',
  },
}
