# RailPilot 部署与安装

## 开发和预览

使用 Node.js 24 和 pnpm 11.25.0。在项目目录中运行 `pnpm install --frozen-lockfile`、`pnpm test`、`pnpm build` 和 `pnpm preview`。桌面浏览器可使用终端提示的 localhost 预览地址测试 Service Worker。手机安装使用正式 HTTPS 地址。

## 首次部署

1. 在个人 GitHub 账号下建立代码仓库。公开前检查待提交文件，完成许可证确认，并为 GeoNames 派生索引保留独立的数据归属。发布后启用 Issues 作为公开联系渠道。
2. 在 Vercel 登录同一个 GitHub 账号，选 Hobby，在 **Add New → Project** 中导入仓库。使用仓库自带的 `vercel.json` 和默认项目根目录。无需铁路 API 密钥或后端。
3. 添加环境变量 `VITE_RAILPILOT_CONTACT_URL`，值填公开仓库的 Issues 页面 HTTPS 地址，至少应用到 Production。这个地址会显示在「设置 → 关于应用」中。保留 Vercel 的自动暴露系统环境变量选项，生产构建会检查是否配置了 HTTPS 联系渠道。
4. 部署 `main`，从 **Domains** 复制分配给该项目的固定 `.vercel.app` HTTPS 地址。日常分享和安装都使用这个地址。部署后从未登录 Vercel 的浏览器查找一个真实的德国月票铁路行程，并验证站点联网时的实时刷新和断网时的收藏访问。用 iPhone 和 Android 真机各安装一次。

Hobby 用于个人非商业项目。Transitous 允许轻量、非商业、开源使用，须标注数据来源并提供联系渠道。浏览器按源发送 Referer。应用合并同一请求，短期复用查询结果，按间隔启动请求，并在收到 HTTP 429 后遵循 Retry-After 退避。前台才自动刷新。Transitous 指出，在预计每日超过 720 次规划类请求、用户较多或自动化调用时需先与维护者协调，这不是应用可依赖的配额。 [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Transitous API 使用政策](https://transitous.org/api/)

## 手机安装

- **iPhone** 用 Safari 打开正式 HTTPS 地址，点「分享」→「添加到主屏幕」。若有「以网页 App 打开」，保持开启，再点「添加」。从桌面 RailPilot 图标打开。 [Apple 安装步骤](https://support.apple.com/en-lamr/guide/iphone/iphea86e5236/ios)
- **Android** 用 Chrome 打开同一网址，点右上角「⋮」→「安装应用」。如出现「安装并创建快捷方式」子菜单，进去选择「安装」。从桌面图标打开。 [Chrome 安装步骤](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid)

首次在线打开后，Service Worker 缓存应用本身。断网可访问设备上的收藏和计划时刻，铁路请求不会被 Service Worker 缓存。实时监控在应用前台进行，后台和锁屏时由系统决定何时挂起；回到前台会重新检查。

## 从局域网版本迁移

1. 在原来保存过行程的浏览器中打开**完全相同的旧地址**，包括协议、主机名和端口。用 1.4 版本在「设置 → 本地数据」点「导出收藏和设置」，把 JSON 存到设备上。
2. 打开正式地址。若打算主要用主屏幕图标，先安装，再在独立窗口中打开「设置 → 本地数据 → 导入备份」，选择刚才的文件并确认。
3. 在「我的行程」检查收藏，在「设置」确认语言和出行偏好。导入会合并并去重收藏，同时应用备份里的设置。搜索历史与实时乘车进度仍留在各自原有的地址。

## 更新和回滚

1. 在开发分支修改并运行测试、构建。推送到 GitHub 后查看 CI 和 Vercel 的预览部署。用预览地址检查改动。合并到 `main` 会发布到生产地址。需要时给已验证版本打 Git 标签。 [Vercel GitHub 部署](https://vercel.com/docs/git/vercel-for-github)
2. 新版本安装完整后，已打开的应用会出现「更新并重新打开」提示。接受后重新打开当前页面，已有的收藏、设置和实时进度继续使用原有存储键。所有旧窗口关闭后，等待中的版本也可自动接管。保持同一正式域名便于继续访问这些本地数据。
3. 出现回归时，在 Vercel **Deployments** 选择上一个生产版本执行 **Instant Rollback**。Hobby 支持回滚到紧邻的上一版。随后在 Git 中用 `git revert` 撤销问题提交，或提交修复并重新部署，保持代码和生产版本一致。通过正式域名复测，并检查 PWA 更新提示。 [Vercel 回滚说明](https://vercel.com/docs/instant-rollback)

## 数据和图标归属

德国城市索引由 GeoNames 的城市和替代名称数据筛选、合并生成，派生索引继续按 CC BY 4.0 使用。根目录的应用代码许可证不覆盖铁路数据或 GeoNames 数据。桌面图标使用原有的 Lucide TrainFront 图形和 RailPilot 配色。 [GeoNames 导出](https://www.geonames.org/export/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Transitous 数据来源](https://transitous.org/sources/) · [Lucide 许可证](https://lucide.dev/license)
