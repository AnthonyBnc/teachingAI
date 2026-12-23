# Giọng đọc NghiTTS (chạy trong trình duyệt)

Bộ đọc tiếng Việt lấy từ [NghiTTS](https://github.com/nghimestudio/nghitts) (Apache-2.0), dựa trên Piper TTS.
Chạy hoàn toàn trong trình duyệt bằng ONNX Runtime Web — không cần máy chủ, không cần GPU.

- `lib/` — mã đọc của NghiTTS (chuẩn hoá số, ngày, tiền… sang chữ; chuyển chữ thành âm vị).
- `ort/` — ONNX Runtime Web 1.22.0 (MIT).
- `phonemizer.js` — eSpeak NG có tiếng Việt, bản build của NghiTTS (Apache-2.0), đã lược chỉ còn dữ liệu tiếng Việt và tiếng Anh (17 MB → 1,3 MB).
- `models/` — file giọng: mỗi giọng gồm `<tên>.onnx` + `<tên>.onnx.json`.
- `voices.json` — các giọng app sẽ tìm trong `models/`. Giọng nào thiếu file thì không hiện.

Chỉ dùng hai giọng chung chung `calmwoman3688` (nữ) và `deepman3909` (nam).
Các giọng khác của NghiTTS bắt chước người thật hoặc giọng của dịch vụ khác nên không đưa vào.

## Lấy file giọng

Chạy trong Terminal ở thư mục repo:

```bash
bash scripts/get-piper-voices.sh
```

Hoặc tải tay từ Google Drive trong README của NghiTTS và bỏ vào `public/piper/models/`.
