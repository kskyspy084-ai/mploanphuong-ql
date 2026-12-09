# Thư viện đóng gói sẵn (vendor)

Bản web không còn tải thư viện từ CDN (esm.sh). Nếu esm.sh lỗi hoặc bị chặn, web vẫn chạy bình thường.

| File | Thư viện | Phiên bản |
|---|---|---|
| `preact.js` | preact + preact/hooks | 10.24.3 |
| `htm.js` | htm | 3.1.1 |
| `supabase.js` | @supabase/supabase-js (chỉ `createClient`) | 2.45.4 |
| `jszip.js` | jszip | 3.10.1 |
| `qrcode.js` | qrcode-generator (Kazuhiko Arase, MIT) – vẽ mã QR ở trang khách | 1.4.4 (file gốc thêm `export default`, không đóng gói) |
| `zxing.js` | @zxing/library (Apache-2.0) – đọc mã vạch/QR bằng camera khi trình duyệt không có BarcodeDetector (Safari iPhone); chỉ tải khi cần | 0.21.3 |

Mỗi file là một bản ES module đã thu gọn, đóng gói bằng esbuild (`--bundle --format=esm --minify`).
Giấy phép của từng thư viện nằm ở cuối mỗi file.

## Khi cần nâng phiên bản
Không sửa tay các file này. Đóng gói lại bằng Node.js:

```bash
npm i preact@<ver> htm@<ver> @supabase/supabase-js@<ver> jszip@<ver> esbuild
# preact-entry.js:
#   export * from 'preact'
#   export { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect, useReducer, useContext } from 'preact/hooks'
npx esbuild preact-entry.js --bundle --format=esm --minify --legal-comments=eof --outfile=preact.js
```
(tương tự cho htm, supabase-js, jszip), rồi cập nhật bảng phiên bản ở trên.
