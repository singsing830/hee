# WorkBuddy H

一个无需构建步骤的个人工作台，包含每日计划、每日打卡、工作复盘、生活复盘和备忘录。每日打卡首次进入会加载 16 条固定清单，可按日期永久回溯；通过「编辑清单」可增删或改名。它是一个纯静态 PWA：可直接部署到 GitHub Pages，在断网时仍能打开已访问过的应用并继续记录。

## 本地预览

可以直接双击 `index.html` 使用本地记录功能；核心功能不依赖构建工具或 ES Module，因此不会触发本地模块沙箱导致空白。若需要测试 PWA 离线缓存和 iOS 主屏幕体验，请用任一静态服务器或已部署的 HTTPS 地址打开（这是 Service Worker 的浏览器安全要求），例如已安装 Node.js 时：

```powershell
npx serve .
```

然后访问命令行显示的本机地址。首次访问后刷新一次，离线缓存便会生效。

## GitHub Pages 部署

1. 在 GitHub 新建一个仓库，例如 `workbuddy-h`；不要选择自动生成 README。
2. 将 **WorkBuddy-H 目录内部的所有文件** 上传到仓库根目录（确保 `index.html` 与 `.github` 同级），并提交到 `main` 分支。
3. 在仓库中打开 **Settings → Pages**，将 Source 选择为 **GitHub Actions**。仓库已附带 `.github/workflows/deploy-pages.yml`，随后每次推送 `main` 都会自动发布。
4. 在 **Actions** 页等待 `Deploy WorkBuddy H to GitHub Pages` 变成绿色成功状态。预览地址通常为：

   ```text
   https://<你的 GitHub 用户名>.github.io/<仓库名>/
   ```

5. 首次发布后用该 HTTPS 地址访问一次，再刷新一次，确保 PWA 离线缓存完成。

> 本仓库不需要 Node、构建命令或服务器。页面使用相对路径，因此也支持项目页地址（带仓库名的路径）。

## Supabase 多设备同步

未设置 Supabase 时，所有输入会即时保存在当前浏览器的 Local Storage；关闭或刷新页面不会丢失。设置后，同一邮箱登录的设备会自动同步。

1. 在 [Supabase](https://supabase.com/) 创建项目，等待数据库可用。
2. 打开 **SQL Editor**，复制并运行 [supabase-setup.sql](./supabase-setup.sql) 的全部内容。这会创建 `workbuddy_items` 表和仅允许本人访问的数据权限规则。
3. 到 **Authentication → Providers → Email**，启用 Email provider。若希望不要求邮箱确认，可按自己的安全要求调整 Confirm email；通常建议保持启用。
4. 到 **Authentication → URL Configuration**，把 GitHub Pages 完整地址加入 **Redirect URLs**，例如 `https://octocat.github.io/workbuddy-h/`。本地测试时也可加 `http://localhost:3000/`（按实际端口填写）。
5. 到 **Project Settings → API**，复制 `Project URL` 和 `anon public` key。编辑 [config.js](./config.js)：

   ```js
   window.WORKBUDDY_CONFIG = {
     SUPABASE_URL: "https://你的项目标识.supabase.co",
     SUPABASE_ANON_KEY: "你的 anon public key",
     SUPABASE_TABLE: "workbuddy_items"
   };
   ```

6. 将修改后的 `config.js` 推送 GitHub，等待 Pages 再次发布。打开工作台，点击左下角「离线本地」，输入邮箱并打开收到的登录链接。每一台设备使用同一邮箱即可同步。

`anon public` key 可以放在前端；真正的访问保护来自 SQL 中的 Row Level Security。**绝不要**把 `service_role` key 放进 `config.js` 或任何 GitHub 仓库。

### 同步与冲突策略

- 每项计划、打卡、复盘和备忘录都是独立记录；任意输入都会先保存到本机，并进入待同步队列。
- 重新联网、登录成功或再次编辑时，应用先下载云端记录再上传本机较新的内容，避免过期离线内容直接覆盖云端新数据。
- 普通记录以最后修改时间为准；同一打卡项目的不同日期会取并集，因此两台设备离线打不同日期不会互相丢失。
- 删除会同步为删除标记，避免已删除内容被另一台旧设备重新带回。

## iPhone Safari 添加到主屏幕

1. 必须用 **Safari** 打开已部署的 HTTPS GitHub Pages 地址，不能从微信或其他 App 的内置浏览器直接添加。
2. 点击 Safari 底部工具栏的 **分享** 按钮（方框向上箭头）。
3. 向下滑动，点击 **添加到主屏幕**。
4. 名称保持 `WorkBuddy`，点击右上角 **添加**。
5. 从主屏幕图标启动。页面会以独立窗口运行，Safari 地址栏与底部导航不会显示，体验接近原生 App。

若刚发布的新版本未显示，可从主屏幕关闭应用后重新打开；如果仍未更新，清理该站点 Safari 数据后再访问一次即可重新缓存。

## 文件说明

| 文件 | 用途 |
| --- | --- |
| `index.html` | 静态页面外壳、PWA iOS 元信息、同步设置对话框 |
| `styles.css` | 固定视觉规范与 PC / iPhone / 平板响应式布局 |
| `app.js` | 五个工作模块、本地保存、拖动排序、离线队列与 Supabase 同步 |
| `config.js` | 只需由使用者填写的 Supabase 公共配置 |
| `service-worker.js` | 应用壳离线缓存 |
| `supabase-setup.sql` | 建表与账户隔离安全策略 |
