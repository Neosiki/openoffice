import type { zh } from './zh'

export const vi = {
  driveTitle: 'Google Drive',
  drivePick: 'Chọn từ Google Drive',
  driveSearch: 'Tìm trong các tệp đã chọn',
  driveEmpty: 'Chưa có tệp nào. Nhấp “Chọn từ Google Drive” để chọn tệp.',
  driveNoMatches: 'Không có tệp phù hợp.',
  driveLoadMore: 'Xem thêm',
  driveGoogle: 'Định dạng Google',
  driveReadOnly: 'Chỉ xem',
  driveUnsupported: 'Ứng dụng này không mở được loại tệp này.',
  driveErrNotConnected: 'Google Drive đã bị ngắt kết nối. Hãy kết nối lại trong Cài đặt.',
  driveErrNotFound: 'Không tìm thấy tệp. Tệp đã bị xóa, hoặc tài khoản này không xem được.',
  driveErrForbidden: 'Tài khoản này không được phép tải tệp này xuống.',
  driveErrTooLarge: 'Tệp quá lớn để mở.',
  driveErrRateLimit: 'Google đang tạm giữ các yêu cầu. Hãy thử lại sau ít phút.',
  driveErrNetwork: 'Không thể kết nối đến Google Drive. Hãy kiểm tra kết nối Internet.',
  driveFailDenied: 'Không kết nối được vì Google không cho phép.',
  driveFailScope:
    'Không kết nối được vì chưa đánh dấu quyền truy cập Drive. Hãy kết nối lại và đánh dấu mục Drive.',
  driveFailTraining: 'Hãy đánh dấu mục về huấn luyện mô hình ở trên trước.',
  driveConnect: 'Kết nối Google Drive',
  driveDisconnect: 'Ngắt kết nối',
  driveExpired:
    'Google đã kết thúc kết nối: quyền truy cập bị thu hồi hoặc phiên đăng nhập đã hết hạn. Hãy kết nối lại.',
  driveAiAccess: 'Cho AI tìm và đọc tệp trong Drive',
  driveTrainingTitle: 'Trước khi dùng tệp Drive với AI',
  driveTrainingAck: 'Tôi đã tắt huấn luyện mô hình trong các tài khoản AI dùng với tệp Drive',
  driveAskChanged: '“{name}” đã bị thay đổi trên Google Drive sau khi bạn mở.',
  driveAskReadOnly: 'Bạn không có quyền chỉnh sửa “{name}” trên Google Drive.',
  driveAskGone: '“{name}” không còn trên Google Drive, hoặc tài khoản này không xem được.',
  driveOverwrite: 'Ghi đè trên Drive',
  driveCopy: 'Lưu bản sao vào Drive',
  driveCopySuffix: 'bản sao',
  driveSavedOffice:
    '“{name}” là tài liệu Google nên được giữ nguyên. Thay đổi của bạn đã được lưu vào Google Drive thành “{copyName}”.',
  driveSavedCopy: 'Thay đổi của bạn đã được lưu vào Google Drive thành “{copyName}”.',
  driveFreeAi:
    'Tệp Drive không được gửi cho kết nối AI miễn phí vì nó có thể dùng chúng để huấn luyện. Hãy chọn AI khác trước',
  driveSolarFree:
    'Trong khi đồng ý sử dụng dữ liệu của Solar Free đang bật, tệp Google Drive sẽ không được gửi tới Solar Free. Hãy tắt đồng ý trong Cài đặt → AI hoặc chọn AI khác',
  driveOffHint: 'Kết nối để mở và lưu các tệp bạn chọn',
  driveNote:
    'Ở đây chỉ hiện các tệp bạn đã chọn trong cửa sổ của Google. Khi lưu, tệp được tải lại lên Drive.',
  driveSaveOffice: 'lưu thành tệp Office',
  driveWaiting: 'đang chờ tải lên',
  driveKeptHere: 'chỉ lưu trên thiết bị này',
  driveAdded: 'Số tệp đã thêm vào danh sách: {count}',
  driveErrDisk: 'Không lưu được tệp vào thiết bị này.',
  driveNoPlay: 'Thiết bị này không có Dịch vụ Google Play nên không thể kết nối.',
  driveDesc:
    'Mở và sửa các tệp bạn chọn trong Drive; khi lưu, tệp được tải lại lên Drive. Ứng dụng chỉ thấy những tệp bạn chọn.',
  driveTrainingBody:
    'Google không cho phép gửi tệp Drive đến AI dùng chúng để huấn luyện mô hình. Với gói ChatGPT cá nhân, hãy tắt việc huấn luyện trong Cài đặt → Kiểm soát dữ liệu → “Cải thiện mô hình cho mọi người”. AI dùng bằng khóa API mặc định không huấn luyện. Tệp Drive không bao giờ được gửi cho AI miễn phí.',
  driveAiAccessDesc:
    'AI chỉ đọc các tệp bạn đã chọn ở đây, và nội dung đọc được gửi đến AI bạn đang dùng. AI không thể sửa hay xóa tệp.',
  driveConnection: 'Kết nối',
  driveDisconnectNote:
    'Chỉ ngắt kết nối thiết bị này; các thiết bị khác vẫn kết nối. Để thu hồi toàn bộ quyền truy cập, hãy xóa ứng dụng trong mục kết nối bên thứ ba của Tài khoản Google.',
  driveCopies: 'Bản sao trên thiết bị này',
  driveCopiesHint: 'Tài liệu chưa tải lên vẫn được giữ lại',
  driveClear: 'Xóa bản sao',
  driveChangedTitle: 'Tệp trong Drive đã thay đổi',
  driveAskDetail: 'Thay đổi của bạn đã lưu trên thiết bị này. Xử lý thế nào trong Drive?',
  driveKeep: 'Chỉ giữ trên thiết bị này',
  driveUploadFailed:
    'Không tải được “{name}” lên Google Drive. Thay đổi của bạn đã lưu trên thiết bị này và ứng dụng sẽ thử lại.',
  driveHelp1:
    'Vào Cài đặt → Google Drive và nhấn [Kết nối Google Drive]. Trước đó, hãy xác nhận mục về huấn luyện AI.',
  driveHelp2:
    'Trong thẻ thư mục, mở Google Drive và nhấn [Chọn từ Google Drive]: cửa sổ của Google hiện ra. Ứng dụng chỉ thấy những tệp bạn chọn ở đó, và chúng ở lại trong danh sách cho lần sau.',
  driveHelp3:
    'Khi lưu, tệp trong Drive cũng thay đổi. Nếu không có mạng, bản lưu ở lại trên thiết bị này và ứng dụng tải lên sau. Nếu tệp trong Drive đã thay đổi sau khi bạn mở, ứng dụng sẽ hỏi trước khi ghi đè.',
  driveHelp4:
    'Tệp Google Tài liệu, Trang tính và Trang trình bày mở dưới dạng tệp Office. Khi lưu, bản gốc giữ nguyên và một tệp Office mới được tạo trong Drive.',
} satisfies Record<keyof typeof zh, string>
