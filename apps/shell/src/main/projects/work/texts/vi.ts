import type { WorkTexts } from './en'

export const vi: WorkTexts = {
  note: {
    started: 'Đã bắt đầu viết {count} tài liệu.',
    made: 'Đã tạo {name}.',
    madeAsHwpx: 'Đã tạo {name}. Không tạo được tệp .hwp nên đây là tệp .hwpx.',
    asking: 'Có {count} câu hỏi về {name}.',
    stopped: '{count} tài liệu đã dừng.',
    stoppedCannot: '{count} tài liệu đã dừng vì không thể sửa ở trạng thái hiện tại.',
    allMade: 'Đã tạo xong tất cả tài liệu mới: {count}.',
    startedChanging: 'Đã bắt đầu sửa {count} tài liệu.',
    changed: 'Đã sửa {count} chỗ trong {name}.',
    leftAsWritten: '{count} chỗ bạn đã tự sửa trong {name} được giữ nguyên.',
    nothingToChange: 'Không có gì cần sửa trong {name}.',
    allChanged: 'Đã sửa xong tất cả tài liệu: {count}.',
    allDone: 'Đã hoàn tất tất cả tài liệu: {count}.',
    waitsUnsaved: '{name} có thay đổi chưa lưu. AI đang đợi bạn lưu.',
    waitsHeld: 'Một chương trình khác đang mở {name}. AI đang đợi tệp được đóng.',
    waitsDetached: '{name} đang mở trong một cửa sổ riêng. AI đang đợi cửa sổ đó được đóng.',
    waitsAiBusy: 'AI đang trả lời trong thẻ của {name}. Việc này đợi đến khi trả lời xong.',
    waitsRecovery:
      '{name} có nội dung có thể khôi phục. Hãy mở tài liệu và chọn cách xử lý, sau đó AI sẽ tiếp tục.',
    waitsSameDocument: '{name} đang đợi một việc khác trên cùng tài liệu hoàn tất.',
    answerFailed: 'Không viết được câu trả lời cuối.',
    reflectOne: 'Cập nhật theo thay đổi trong {name}',
    reflectMany: 'Cập nhật theo thay đổi trong các tệp nguồn: {count}',
  },
  shell: {
    closingMessage: 'Một số tài liệu chưa xong.',
    closingDetail:
      'Còn {count} tài liệu. Nếu đóng bây giờ, việc này sẽ dừng lại và bạn có thể tiếp tục vào lần mở ứng dụng sau.',
    stopAndClose: 'Dừng và đóng',
    keepWriting: 'Tiếp tục làm',
    notifyAsking: 'Có câu hỏi về {name}.',
    notifyStopped: 'Đã dừng: {names}',
    notifyFinished: 'Đã tạo xong tất cả tài liệu mới: {names}',
    notifyDone: 'Đã hoàn tất tất cả tài liệu: {names}',
    moreNames: '{names} và {count} tài liệu nữa',
  },
}
