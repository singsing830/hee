/**
 * 复制 Supabase 项目设置中的 Project URL 与 anon public key 到这里。
 * 两项均为空时，应用完全使用本地存储，适合先离线体验。
 * 不要把 service_role 密钥放入前端或 GitHub 仓库。
 */
window.WORKBUDDY_CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  SUPABASE_TABLE: "workbuddy_items"
};
