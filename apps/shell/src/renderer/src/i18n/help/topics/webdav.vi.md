# NAS và máy chủ WebDAV

Kết nối NAS hoặc máy chủ hỗ trợ WebDAV, như Nextcloud, để mở tài liệu trên đó trong GenOffice. Khi bạn lưu, tài liệu được gửi trở lại máy chủ.

## Kết nối

1. Bật WebDAV trên máy chủ và tìm địa chỉ của nó.
   - Nextcloud: `https://cloud.example.com/remote.php/dav/files/me`
   - Synology: cài gói **WebDAV Server** trên NAS, rồi dùng `https://nas.example.com:5006/documents`
2. Mở **Cài đặt ▸ Tích hợp** và nhấn **Thêm máy chủ** trong mục WebDAV.
3. Nhập địa chỉ, tên người dùng và mật khẩu, rồi nhấn **Kết nối**.

Nếu tài khoản dùng xác minh hai bước, hãy tạo mật khẩu ứng dụng trên máy chủ và nhập mật khẩu đó.

## Khi chứng chỉ không được tin cậy

Nhiều NAS tự ký chứng chỉ. Khi đó GenOffice dừng lại trước khi gửi mật khẩu và hiển thị dấu vân tay của chứng chỉ. Hãy so sánh với dấu vân tay trên màn hình NAS và chỉ nhấn **Tin cậy chứng chỉ này và kết nối** khi chúng giống nhau. Từ đó chỉ chứng chỉ ấy được tin cậy, và chỉ cho máy chủ đó. Nếu sau này nó thay đổi, GenOffice sẽ dừng và hỏi lại.

## Mở và lưu

- Nhấn **WebDAV** ở thanh bên của màn hình chính, vào thư mục và chọn tệp.
- Lưu như bình thường. Lát sau tệp được tải lên máy chủ.
- Nếu ai đó đã thay đổi tệp trên máy chủ sau khi bạn mở, bạn được hỏi có ghi đè, lưu một bản sao bên cạnh hay chỉ giữ thay đổi trên PC này.
- Nếu tải lên thất bại, thay đổi vẫn ở trên PC này và GenOffice thử lại, kể cả lần mở ứng dụng tiếp theo.

## Điều cần biết

- Địa chỉ `http://` gửi mật khẩu và tệp ở dạng đọc được. Chỉ dùng trên mạng mà bạn tin cậy.
- AI không thể duyệt máy chủ. AI chỉ thấy tài liệu bạn mở hoặc đính kèm.
- Không thể nhập địa chỉ FTP và SMB. Thư mục được kết nối làm ổ mạng trong hệ thống mở như mọi thư mục khác.
- Ứng dụng di động chưa có tính năng này.

Để ngắt kết nối, nhấn **Xóa máy chủ** trong **Cài đặt ▸ Tích hợp**. Các tệp trên máy chủ không bị xóa.
