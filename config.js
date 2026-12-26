/**
 * MedTrack — Cấu hình kết nối Supabase Cloud (dùng chung cho mọi thiết bị khi up lên GitHub Pages)
 *
 * HƯỚNG DẪN:
 * 1. Tạo dự án miễn phí tại https://supabase.com
 * 2. Chạy file supabase-schema.sql trong SQL Editor của Supabase
 * 3. Vào Project Settings -> API, copy "Project URL" và "anon public" key dán vào 2 dòng bên dưới
 * 4. Tải toàn bộ thư mục dự án lên GitHub và bật GitHub Pages (xem chi tiết trong HUONG_DAN_DEPLOY.md)
 *
 * Lưu ý: Khi 2 dòng dưới để trống (""), công cụ chạy ở chế độ cục bộ (offline) không yêu cầu đăng nhập.
 * Khi đã điền đầy đủ URL & Key, công cụ tự động bật màn hình Đăng nhập bảo mật và đồng bộ Cloud.
 */
window.MEDTRACK_CONFIG = {
  SUPABASE_URL: "https://uigadxhlgjzvcjwsfdjr.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_lDuLXZOO97aJKuI2QDX3Jw_zYNCjzRD",
  REQUIRE_LOGIN: true,
};
