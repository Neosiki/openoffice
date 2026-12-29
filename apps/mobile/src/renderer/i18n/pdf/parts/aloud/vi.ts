import type { zh } from './zh'

export const vi = {
  pdfAloudMenu: 'Đọc to',
  pdfAloudPrevious: 'Câu trước',
  pdfAloudNext: 'Câu sau',
  pdfAloudPlay: 'Đọc',
  pdfAloudPause: 'Tạm dừng',
  pdfAloudVoice: 'Giọng đọc',
  pdfAloudVoiceNumber: 'Giọng {language} {n}',
  pdfAloudClose: 'Đóng đọc to',
  pdfAloudNoText: 'Không có văn bản để đọc.',
  pdfAloudNoVoice:
    'Không có giọng {language} để đọc. Hãy tải xuống trong phần chuyển văn bản thành giọng nói ở cài đặt điện thoại.',
  pdfAloudNoEngine:
    'Điện thoại này không có tính năng chuyển văn bản thành giọng nói. Hãy kiểm tra cài đặt điện thoại.',
  pdfAloudRecording: 'Không thể đọc to khi đang ghi âm.',
  pdfAloudFailed: 'Không đọc được. Hãy thử lại.',
} as const satisfies Record<keyof typeof zh, string>
