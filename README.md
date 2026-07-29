# Life

一个无需构建步骤的绿色系个人工作台，首页集中展示今日进度、每日一句和常用入口，并包含每日计划、每日打卡、工作复盘、生活复盘、备忘录和佳句摘录。每日打卡首次进入会加载 16 条固定清单，可按日期永久回溯；通过「编辑清单」可增删或改名。它是一个纯静态 PWA：可直接部署到 GitHub Pages，在断网时仍能打开已访问过的应用并继续记录。

## 本地预览

可以直接双击 `index.html` 使用本地记录功能；核心功能不依赖构建工具或 ES Module，因此不会触发本地模块沙箱导致空白。若需要测试 PWA 离线缓存和 iOS 主屏幕体验，请用任一静态服务器或已部署的 HTTPS 地址打开（这是 Service Worker 的浏览器安全要求），例如已安装 Node.js 时：

```powershell
npx serve .
```

然后访问命令行显示的本机地址。首次访问后刷新一次，离线缓存便会生效。

## GitHub Pages 部署

1. 在 GitHub 新建一个仓库，例如 `life-dashboard`；不要选择自动生成 README。
2. 将本项目目录内部的所有文件上传到仓库根目录（确保 `index.html` 与 `.github` 同级），并提交到 `main` 分支。
3. 在仓库中打开 **Settings → Pages**，将 Source 选择为 **GitHub Actions**。仓库已附带 `.github/workflows/deploy-pages.yml`，随后每次推送 `main` 都会自动发布。
4. 在 **Actions** 页等待 `Deploy Life to GitHub Pages` 变成绿色成功状态。预览地址通常为：

   ```text
   https://<你的 GitHub 用户名>.github.io/<仓库名>/
   ```

5. 首次发布后用该 HTTPS 地址访问一次，再刷新一次，确保 PWA 离线缓存完成。

> 本仓库不需要 Node、构建命令或服务器。页面使用相对路径，因此也支持项目页地址（带仓库名的路径）。

## Supabase 多设备同步

未设置 Supabase 时，所有输入会即时保存在当前浏览器的 Local Storage；关闭或刷新页面不会丢失。设置后，同一邮箱登录的设备会自动同步。

1. 在 [Supabase](https://supabase.com/) 创建项目，保存好数据库密码并等待项目变为可用状态。
2. 打开 **SQL Editor → New query**，复制并运行 [supabase-setup.sql](./supabase-setup.sql) 的全部内容。这会创建 `workbuddy_items` 表、开启 Row Level Security，并保证登录用户只能访问自己的记录。
3. 到 **Authentication → Sign In / Providers → Email**，确认 Email 登录已启用。本应用使用邮箱 Magic Link，不需要你在前端保存密码。
4. 到 **Authentication → URL Configuration**：
   - **Site URL** 填 GitHub Pages 完整首页地址，例如 `https://octocat.github.io/life-dashboard/`
   - **Redirect URLs** 再加入同一个完整地址；末尾的 `/` 不要遗漏
   - 也可额外加入 `https://octocat.github.io/life-dashboard/**`，兼容以后增加的页面路径
   - 如需本地测试，可额外加入 `http://127.0.0.1:4173/**`
5. 如果 **Authentication → Email Templates → Magic Link** 无法编辑，可以直接跳过。这通常是因为 2026 年 6 月 3 日之后创建的免费项目正在使用 Supabase 默认邮件服务；默认模板仍可正常发送登录链接。
6. 如果你使用 Pro 套餐或已经配置自定义 SMTP，可以选择把模板改成验证码模式：

   ```html
   <h2>登录 Life</h2>
   <p>你的 6 位验证码是：<strong>{{ .Token }}</strong></p>
   <p>请回到 Life，在云端同步设置中输入此验证码。</p>
   ```

7. 打开项目顶部的 **Connect**，或进入 **Project Settings → API Keys**，复制：
   - Project URL，例如 `https://abcdefgh.supabase.co`
   - Publishable key，格式通常为 `sb_publishable_...`
8. 编辑 [config.js](./config.js)：

   ```js
   window.LIFE_CONFIG = {
     SUPABASE_URL: "https://你的项目标识.supabase.co",
     SUPABASE_PUBLISHABLE_KEY: "你的 sb_publishable_... 密钥",
     SUPABASE_TABLE: "workbuddy_items"
   };
   ```

9. 将修改后的 `config.js` 推送 GitHub，等待 Pages 再次发布。打开 Life，点击左下角「离线本地」，输入邮箱并发送登录邮件。
10. 使用 Supabase 默认模板时，长按邮件里的登录按钮，选择“复制链接”；不要直接打开链接。回到同一个 Life 页面，把链接粘贴到“粘贴邮件登录链接”，点击“使用此链接登录”。
11. 如果邮件中有验证码，也可直接填写验证码。左下角显示「云端已连接」即配置成功。iPhone、电脑和平板都使用同一邮箱分别登录一次即可同步。

> Safari 与“添加到主屏幕”的 Life 可能使用不同的登录存储空间。请在实际需要使用的那个页面或主屏幕 App 内粘贴登录链接或输入验证码。

Publishable key 可以放在公开的静态网页中；真正的数据隔离来自 SQL 中的 Row Level Security。**绝不要**把 Secret key、`service_role` key、数据库密码放进 `config.js` 或 GitHub 仓库。

### 同步与冲突策略

- 每项计划、打卡、复盘和备忘录都是独立记录；任意输入都会先保存到本机，并进入待同步队列。
- 重新联网、登录成功或再次编辑时，应用先下载云端记录再上传本机较新的内容，避免过期离线内容直接覆盖云端新数据。
- 普通记录以最后修改时间为准；同一打卡项目的不同日期会取并集，因此两台设备离线打不同日期不会互相丢失。
- 删除会同步为删除标记，避免已删除内容被另一台旧设备重新带回。

### 本地数据导出与导入

1. 点击侧边栏底部的同步状态区域，找到「本地数据备份」。
2. 点击「导出本地备份」，浏览器会下载一个以 `life-backup-日期-时间.json` 命名的文件。文件包含全部模块内容和删除标记，不包含 Supabase 密钥或登录令牌。
3. 在另一台设备点击「导入备份」并选择该 JSON 文件。
4. Life 会先显示记录数量，再由你确认是否导入。导入采用安全合并：不同记录全部保留，同一 ID 的记录保留更新时间较新的版本，打卡日期继续取并集。
5. 已登录 Supabase 时，确认导入后的本地数据会继续按正常规则同步到云端。

## iPhone Safari 添加到主屏幕

1. 必须用 **Safari** 打开已部署的 HTTPS GitHub Pages 地址，不能从微信或其他 App 的内置浏览器直接添加。
2. 点击 Safari 底部工具栏的 **分享** 按钮（方框向上箭头）。
3. 向下滑动，点击 **添加到主屏幕**。
4. 名称保持 `Life`，点击右上角 **添加**。
5. 从主屏幕图标启动。页面会以独立窗口运行，Safari 地址栏与底部导航不会显示，体验接近原生 App。

若刚发布的新版本未显示，可从主屏幕关闭应用后重新打开；如果仍未更新，清理该站点 Safari 数据后再访问一次即可重新缓存。

## 文件说明

| 文件 | 用途 |
| --- | --- |
| `index.html` | 静态页面外壳、PWA iOS 元信息、同步设置对话框 |
| `styles.css` | 固定视觉规范与 PC / iPhone / 平板响应式布局 |
| `app.js` | 六个工作模块、本地保存、拖动排序、离线队列与 Supabase 同步 |
| `config.js` | 只需由使用者填写的 Supabase 公共配置 |
| `service-worker.js` | 应用壳离线缓存 |
| `supabase-setup.sql` | 建表与账户隔离安全策略 |
