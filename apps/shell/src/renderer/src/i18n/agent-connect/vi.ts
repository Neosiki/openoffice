import type { zh } from './zh'

export const vi = {
  title: 'Dùng GenOffice từ các chương trình AI khác',
  who: 'Ở đây, các chương trình AI khác dùng GenOffice.',
  desc: 'Các chương trình AI như Claude Desktop, Claude Code và Codex tạo, đọc và sửa tài liệu bằng GenOffice. Nhấn [Kết nối] để thêm GenOffice vào tệp cài đặt của chương trình đó.',
  empty:
    'Không tìm thấy chương trình AI nào trên máy tính này. Hãy cài một chương trình, chạy nó một lần rồi mở lại trang này, hoặc dùng “Tự thiết lập” bên dưới.',
  stateConnected: 'Đã kết nối',
  stateNotConnected: 'Chưa kết nối',
  stateUpdate: 'Đã kết nối · có bản cập nhật',
  stateOccupied: 'Một chương trình khác đang dùng cùng tên (ieumoffice)',
  stateManual: 'Ứng dụng không sửa được tệp cài đặt này, bạn cần tự thêm mục',
  connect: 'Kết nối',
  disconnect: 'Ngắt kết nối',
  update: 'Cập nhật',
  replace: 'Thay thế',
  copySnippet: 'Sao chép mục cần thêm',
  confirmConnect: 'Sẽ thêm mục GenOffice vào {path}.',
  confirmConnectSkill: 'Sẽ thêm mục GenOffice vào {path} và cài kỹ năng vào {skills}.',
  confirmReplace:
    'Tên này hiện đang khởi chạy {command}. Khi thay thế, mục này sẽ khởi chạy GenOffice.',
  confirmDisconnect: 'Sẽ xóa mục GenOffice khỏi {path}. Kỹ năng vẫn được giữ nguyên.',
  doneRestart: 'Đã kết nối. Hãy thoát hẳn {app} rồi mở lại để thấy các công cụ của GenOffice.',
  doneNewChat:
    'Đã kết nối. Mở cuộc trò chuyện mới (hoặc cửa sổ mới) trong {app} để thấy các công cụ của GenOffice.',
  doneRemoved: 'Đã xóa GenOffice khỏi {app}.',
  failed: 'Không thay đổi được: {error}',
  checkTitle: 'Kiểm tra kết nối',
  checkDesc:
    'Khởi chạy máy chủ GenOffice một lần giống như chương trình AI vẫn làm, để xem nó có phản hồi không.',
  checkRun: 'Kiểm tra',
  checkRunning: 'Đang kiểm tra…',
  checkOk: 'Máy chủ GenOffice có phản hồi · {n} công cụ',
  checkTimeout: 'Không có phản hồi trong 30 giây. Nếu máy tính đang bận, hãy thử lại sau ít phút.',
  checkFailed: 'Không khởi chạy được máy chủ: {detail}',
  tryTitle: 'Thử nói câu đầu tiên',
  tryDesc: 'Mở cuộc trò chuyện mới trong chương trình đã kết nối và thử nói:',
  guideLink: 'Xem hướng dẫn cho từng chương trình',
  manualToggle: 'Tự thiết lập',
  manualDesc: 'Dùng khi chương trình không có trong danh sách hoặc khi bạn muốn tự nhập cài đặt.',
  manualSkillTitle: 'Chỉ cài kỹ năng',
  manualMcpTitle: 'Sao chép cài đặt MCP',
} satisfies Record<keyof typeof zh, string>
