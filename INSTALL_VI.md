# Hướng dẫn cài đặt HODOI Dictation (bản đơn giản)

Hướng dẫn này dành cho mọi người, không cần biết kỹ thuật.

## 1. Tải ứng dụng

1. Mở trang GitHub của dự án và chọn mục **Releases** (Bản phát hành).
2. Tìm bản mới nhất (ví dụ `HODOI Dictation v0.1.0`).
3. Tải tệp cài đặt phù hợp với máy của bạn:
   - **Windows**: tệp có đuôi `.msi` hoặc `.exe` (thường có chữ `x64` cho máy phổ thông).
   - **macOS**: tệp có đuôi `.dmg` (bản `universal` dùng được cho cả chip Intel và Apple Silicon).
   - **Linux**: tệp `.AppImage`, `.deb` hoặc `.rpm`.

## 2. Cài đặt trên Windows

1. Nháy đúp vào tệp `.msi` hoặc `.exe` vừa tải.
2. Nếu Windows hiện cửa sổ xanh **"Windows protected your PC"** (SmartScreen):
   - Đây là cảnh báo thường gặp vì ứng dụng mới chưa có nhiều lượt tải.
   - Bấm **More info** (Thông tin thêm), kiểm tra tên ứng dụng là **HODOI Dictation**, rồi bấm
     **Run anyway** (Vẫn chạy) chỉ khi bạn tải tệp từ trang GitHub Releases chính thức của dự án.
   - Không bấm "Run anyway" nếu tệp được gửi từ nguồn lạ hoặc tên ứng dụng khác.
3. Làm theo các bước cài đặt cho đến khi hoàn tất, sau đó mở **HODOI Dictation** từ menu Start.

## 3. Cài đặt trên macOS

1. Mở tệp `.dmg`, kéo **HODOI Dictation** vào thư mục **Applications**.
2. Lần đầu mở ứng dụng, nếu macOS báo không thể xác minh nhà phát triển:
   - Mở **System Settings → Privacy & Security**.
   - Tìm thông báo về HODOI Dictation và bấm **Open Anyway**.
   - Chỉ làm việc này khi bạn tải ứng dụng từ GitHub Releases chính thức.

## 4. Cài đặt trên Linux

- **AppImage**: cấp quyền chạy rồi nháy đúp:
  ```bash
  chmod +x HODOI_Dictation_*.AppImage
  ./HODOI_Dictation_*.AppImage
  ```
- **.deb** (Ubuntu/Debian): mở bằng ứng dụng Software Install hoặc chạy
  `sudo apt install ./HODOI_Dictation_*.deb`.
- **.rpm** (Fedora): chạy `sudo dnf install ./HODOI_Dictation_*.rpm`.

## 5. Lần đầu sử dụng

1. Đọc kỹ thông báo dữ liệu trong ứng dụng.
2. Đăng nhập bằng tài khoản HODOI, hoặc dùng chế độ luyện tập không đồng bộ nếu bản phát hành
   có hỗ trợ.
3. Chọn **File Upload Mode** để luyện từng tệp, hoặc **Vault Mode** để chọn thư mục chứa tệp
   âm thanh và phụ đề `.srt` trùng tên nhau.

## 6. An toàn dữ liệu

- Tệp âm thanh/video, phụ đề `.srt`, đường dẫn thư mục và nội dung bạn gõ chỉ nằm trên máy của bạn.
- Xem thêm `PRIVACY.md` trong kho mã nguồn để biết chính xác dữ liệu nào được gửi khi bạn đồng ý
  đồng bộ.
