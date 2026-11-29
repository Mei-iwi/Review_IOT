# Bộ câu hỏi ôn tập IoT - HUIT

Web ôn thi cuối kỳ môn Internet of Things (IT4735) với **580 câu trắc nghiệm**, gồm 5 bộ theo chương, 1 đề tổng hợp và 1 bộ thực hành IoT.

## Các bộ đề

| Bộ đề | Số câu |
| --- | ---: |
| Chương 1. Tổng quan về IoT | 44 |
| Chương 2. Hệ thống IoT và các công nghệ | 52 |
| Chương 3. Lập trình IoT | 69 |
| Chương 4. An toàn và Bảo mật IoT | 36 |
| Chương 5. Xây dựng ứng dụng IoT | 43 |
| Đề tổng hợp 39 trang | 240 |
| [Thực hành IoT](./data/lab.json) | 96 |

Năm bộ theo chương bám sát slide bài giảng và có 20 câu dùng hình trích từ slide. Đề tổng hợp gồm 240 câu từ `Ontap.pdf` và dùng đáp án tham khảo. Các câu được rà soát theo bài giảng và đối chiếu với đặc tả hoặc tài liệu chính thức khi cần. Câu đã hiệu chỉnh vẫn giữ số câu và trang gốc để tra cứu.

Bộ thực hành gồm Lab 1–9 và bài Gateway/Mosquitto trong Lab 5_1. Mỗi câu có đáp án, giải thích và tham chiếu đến bài thực hành hoặc slide. Hai câu đọc hình dùng sơ đồ gốc của Lab 4.

## Cách làm bài

Mở [index.html](./index.html), chọn bộ đề, chế độ và số câu muốn làm.

- **Kiểm tra từng câu** — Chọn phương án rồi bấm **Kiểm tra đáp án** để xem kết quả của câu hiện tại.
- **Xem đáp án sau khi nộp** — Làm bài không giới hạn thời gian và xem đáp án sau khi nộp.
- **Luyện thi** — Có 45 giây mỗi câu. Hết giờ sẽ tự chuyển câu và tự nộp khi hết giờ câu cuối.

Trang kết quả cho biết câu đúng, sai, bỏ qua và hiển thị đáp án đúng của từng câu sai. Trang chủ hiển thị tối đa 6 lượt nộp gần nhất trong 7 ngày. Kết quả lưu trong `localStorage` của trình duyệt.

Ứng dụng dùng HTML, CSS, JavaScript và [danh mục JSON](./data/index.json). Có thể mở trực tiếp hoặc đưa các tệp web cùng thư mục `data/` và `assets/` lên GitHub Pages.

## Nguồn ảnh

- Banner của Andrew Coelho trên Wikimedia Commons, giấy phép CC0. [Milky Way Lake Mountains](https://commons.wikimedia.org/wiki/File:Milky_Way_Lake_Mountains_(Unsplash).jpg)
- Logo và favicon mầm cây thuộc Microsoft Fluent Emoji, giấy phép MIT. [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) · [Giấy phép](./assets/fluent-emoji-LICENSE.txt)
