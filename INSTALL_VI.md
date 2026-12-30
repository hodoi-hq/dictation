# Hướng dẫn cài đặt HODOI Dictation (bản đơn giản)

Hướng dẫn này dành cho mọi người, không cần biết kỹ thuật.

## 1. Tải ứng dụng

1. Mở trang GitHub của dự án và chọn mục **Releases** (Bản phát hành):
   <https://github.com/hodoi-hq/dictation/releases>
2. Chọn bản phát hành mới nhất (ví dụ `HODOI Dictation v0.1.0`).
3. Tải tệp cài đặt phù hợp với máy tính của bạn:
   - **Windows**: tệp `*-setup.exe` (khuyên dùng) hoặc `*.msi` (`x64`).
   - **macOS**: tệp `*_universal.dmg` (dùng được cho cả máy Apple Silicon M1–M4 và máy Intel).
4. *(Tùy chọn)* Bạn có thể đối chiếu mã kiểm tra trong tệp `SHA256SUMS.txt` đi kèm bản phát hành để chắc chắn tệp tải về còn nguyên vẹn.

## 2. Cài đặt trên Windows

1. Nháy đúp vào tệp `*-setup.exe` (hoặc `*.msi`) vừa tải.
2. Nếu Windows hiện màn hình xanh **"Windows protected your PC"** (SmartScreen):
   - Đây là cảnh báo bình thường với phần mềm mã nguồn mở chưa mua chứng chỉ ký số thương mại.
   - Bấm **More info** (Thông tin thêm), kiểm tra đúng tên ứng dụng **HODOI Dictation**, rồi bấm **Run anyway** (Vẫn chạy) **chỉ khi** bạn tải trực tiếp từ trang GitHub Releases chính thức ở mục 1.
   - Không chạy tệp nếu nhận qua nguồn lạ hoặc tên ứng dụng khác.
3. Làm theo các bước cài đặt rồi mở **HODOI Dictation** từ menu Start.

## 3. Cài đặt trên macOS

1. Mở tệp `.dmg` và kéo biểu tượng **HODOI Dictation** vào thư mục **Applications**.
2. Lần đầu mở ứng dụng, nếu macOS báo không thể xác minh nhà phát triển:
   - Mở **System Settings → Privacy & Security** (Cài đặt hệ thống → Quyền riêng tư & Bảo mật).
   - Kéo xuống thông báo của **HODOI Dictation** và bấm **Open Anyway** (Vẫn mở).
   - Chỉ làm bước này khi bạn tải ứng dụng từ GitHub Releases chính thức ở mục 1.

## 4. Bắt đầu sử dụng

1. Chọn ngôn ngữ giao diện (**Tiếng Việt / English / 中文**) khi mở app lần đầu (có thể đổi bất cứ lúc nào trong **Cài đặt**).
2. **Tạo Vault đầu tiên** hoặc **Nhập Vault `.zip`** chia sẻ từ cộng đồng (không cần tạo tài khoản hay đăng nhập).
3. Thêm bài luyện tập bằng 1 trong 2 cách:
   - **Nhập từ YouTube**: Dán link video YouTube có phụ đề (CC) để tải phụ đề và luyện trực tiếp cùng trình phát YouTube nhúng.
   - **Tệp cục bộ**: Bấm **Mở thư mục** trên Vault rồi copy các cặp tệp âm thanh (`.mp3`, `.m4a`, `.wav`...) và phụ đề `.srt` cùng tên vào, sau đó bấm **Quét lại**.
4. Mở mục **Hướng dẫn** ngay trên thanh bên trái để xem minh họa chi tiết từng bước.

## 5. An toàn & Quyền riêng tư

- Toàn bộ tệp âm thanh, phụ đề `.srt`, tiến trình luyện tập và API key AI (nếu bạn tự cấu hình trong **Cài đặt**) đều chỉ lưu trên máy của bạn và **không bao giờ** bị đưa vào tệp `.zip` khi xuất Vault.
- Xem chi tiết tại [PRIVACY.md](PRIVACY.md).

## 6. Miễn trừ trách nhiệm

- **Chỉ phục vụ mục đích học tập (Education only)**: HODOI Dictation được phát triển chỉ nhằm mục đích tự học ngôn ngữ cá nhân, phi thương mại. Người dùng tự chịu trách nhiệm đối với nội dung tệp cục bộ, liên kết YouTube hoặc khóa API bên thứ ba mà mình sử dụng.
- **Chỉ tải từ nguồn chính thức**: Dự án không chịu trách nhiệm đối với bất kỳ rủi ro, mã độc hoặc sự cố nào phát sinh nếu người dùng tải tệp cài đặt từ bất kỳ trang web, liên kết hoặc nguồn chia sẻ nào khác ngoài trang [GitHub Releases chính thức](https://github.com/hodoi-hq/dictation/releases) của dự án.
