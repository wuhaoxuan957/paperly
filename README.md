# 纸间 · Paperly

> 把文字，写成你的样子。

纸间是一个开源的在线手写稿生成器：把电子文字变成有纸张质感、自然笔迹、公式与图形的手写稿，支持导出 PDF、PNG、JPG 和轻量 ZIP。项目一开始是为了让手写作业、摘抄和信笺少花一点时间，把时间留给更有意义的事。

当前线上版本：<https://zhijiannb.cn>

> 线上站已经取消全部充值、套餐、余额、订单和自动收款功能，编辑、排版、导出对所有人免费且不限次数。主仓库只保留代码与通用资源，不含原作者的收款二维码和支持弹窗。

## 功能

- **手写排版**：内置多款手写风格字体，支持导入自定义字体、从手写照片提取个人字迹、自然抖动、笔误模拟、局部改字与点击纸面直接补字
- **纸张与场景**：横线纸、方格纸、空白纸、信笺纸；上传自己的纸张照片、擦除原有字迹、自动拉直对齐、书桌/电脑桌/学习桌场景与拍摄光影
- **内容导入**：粘贴文字、Markdown、LaTeX；导入 TXT、MD、DOCX、PDF、JPG、PNG、WebP；长截图/图片支持本机 OCR 与 DeepSeek 多模态“智能切刀”分片识别
- **手写公式与图形**：公式转换排版、电路图/物理示意图识别、上传图片抠成手写墨迹
- **导出**：150 / 300 / 600 DPI 的 PDF、PNG、JPG、轻量 ZIP，网页内预览后保存；同一份内容多页/重复导出不受次数限制
- **账号与建议箱**：账号用于登录、AI 识别和建议记录；建议箱支持匿名提交；管理员可在 `/admin` 查看用户和建议

## 技术栈

- 前端：原生 ES Modules + Canvas，无构建步骤，静态文件直接运行
- 服务端：Node.js 独立服务，内置 `node:sqlite`，没有第三方运行时依赖
- 识别：本机 OCR / 公式模型（WASM / ONNX Runtime Web）；可选的 DeepSeek 多模态 API 由服务端代理，密钥不会进入浏览器
- 部署：Node 服务监听 `127.0.0.1:3000`，由 Caddy / Nginx 提供 HTTPS

## 目录

```text
client/                 前端页面、样式、字库、模型与静态资源
server/                 Node 服务、账号/建议/旧计费兼容层、AI 代理
drizzle/                SQLite 建表与迁移 SQL
tests/                  服务端回归测试（Node 内置测试运行器）
scripts/                辅助脚本（例如下载大体积公式模型）
```

## 快速开始

### 1. 准备环境

- Node.js **24+**（使用内置 `node:sqlite`，内置 npm）
- 现代浏览器

### 2. 获取代码

```bash
git clone https://github.com/wuhaoxuan957/paperly.git
cd paperly
```

### 3. 配置环境变量

```bash
# Windows PowerShell
Copy-Item .env.example .env
# macOS / Linux
cp .env.example .env
```

至少确认：

```dotenv
PAPERLY_PUBLIC_ORIGIN=http://127.0.0.1:3000
PAPERLY_HOST=127.0.0.1
PAPERLY_PORT=3000
PAPERLY_DATABASE=./data/paperly.sqlite
PAPERLY_READ_ONLY=false
PAPERLY_BILLING_ENABLED=false
PAPERLY_USER_ADMIN_USERNAME=paperly_admin
```

启动：

```bash
npm start
```

打开 `http://127.0.0.1:3000`。

> 不要提交 `.env`。`PAPERLY_AI_API_KEY` 只在服务端环境变量中配置，不能写到前端。

### 4. 管理后台（可选）

1. 在 `.env` 设置 `PAPERLY_USER_ADMIN_USERNAME=your_admin_name`
2. 启动后在站点注册一个同名账号
3. 访问 `http://127.0.0.1:3000/admin` 登录

### 5. 开启 AI 识别（可选）

本机 OCR 与公式识别不需要联网；DeepSeek 多模态“智能切刀”需要服务端 Key：

```dotenv
PAPERLY_AI_API_KEY=你的密钥
PAPERLY_AI_ORIGIN=https://api.deepseek.com
PAPERLY_AI_MODEL=deepseek-flash
```

AI 识别需要免费登录账号；`PAPERLY_AI_ACCOUNT_DAILY`（默认 60）和 `PAPERLY_AI_SITE_DAILY`（默认 500）用于限制每日调用量、保护 API 费用，可按需调整。

## Release 附件（未放入主仓库）

以下两个大文件/个人资源单独放在 Release 附件中，主仓库不包含它们：

- **公式模型**（PP-FormulaNet_plus-M，约 591 MB）：[formula-ocr-m-model.onnx](https://github.com/wuhaoxuan957/paperly/releases/download/v1.0.0/formula-ocr-m-model.onnx)
- **原站支持二维码**：[support-qr.png](https://github.com/wuhaoxuan957/paperly/releases/download/v1.0.0/support-qr.png)

模型超过 GitHub 单文件 100 MB 限制，因此不放进 Git。获取并校验模型：

```bash
npm run fetch:model
```

脚本会读取 `client/assets/formula-ocr-m/manifest.json` 中的大小与 SHA-256，默认从上面的 Release 附件下载，也可以通过 `PAPERLY_MODEL_URL` 指向自己的镜像。模型来源：<https://huggingface.co/opendatalab/MinerU-4_models_onnx>。使用模型前请遵守其原始许可。

不下载模型时，手写排版、导出、本机 OCR、旧版公式识别等功能仍可使用；增强公式识别需要这个模型。

## 测试

```bash
npm test
```

当前仓库保留了不依赖浏览器的服务端测试：账号认证、账号路由、免费模式以及公共安全/AI 配额。浏览器端的手稿排版和导出依赖大量 Canvas、字体和第三方库，测试没有放进这个仓库的精简版本。

## 部署提示

- `PAPERLY_PUBLIC_ORIGIN` 必须与实际对外访问的 HTTPS 源一致（例如 `https://your-domain.example`）
- 反向代理终止 HTTPS 后转发到 `127.0.0.1:3000`；如果需要信任代理传来的客户端 IP，设置 `PAPERLY_TRUST_PROXY=true`
- Cookie 使用 `__Host-` 前缀和 `Secure`，正式域名请使用 HTTPS
- 线上已不再使用支付/充值/订单/收款助手；历史代码和表结构只为兼容旧数据和旧缓存页面保留，相关接口已经停用。部署自己的副本时，可以按自身需要继续清理
- 开源主仓库不包含原站支持弹窗和个人收款二维码；原站二维码单独在 Release 附件中，部署自己的实例时请使用自己的支持方式或关闭支持入口

## 第三方资源与许可

- 项目原创代码与文档使用 [MIT License](./LICENSE)
- 字体、PDF.js、jsPDF、JSZip、Mammoth、OpenCV.js、Tesseract、ONNX Runtime、OCR/公式模型等第三方资源保留各自版权与许可；请查看 `client/assets/` 下的 `*LICENSE*`、`*OFL*` 文件及上游项目页面
- 主仓库不包含上述 591 MB 的 PP-FormulaNet_plus-M 模型权重；该模型和原站支持二维码作为独立 Release 附件提供
- 原站支持二维码仅用于自愿支持原作者，不影响本项目任何功能

## 原站支持

纸间由作者一个人维护，线上免费开放。原站的支持二维码单独放在 [Release 附件](https://github.com/wuhaoxuan957/paperly/releases/download/v1.0.0/support-qr.png)，主仓库不包含该二维码与个人支持弹窗。是否支持纯属自愿，不影响任何功能。

---

如果这个项目对你有帮助，欢迎点一个 Star ⭐，也欢迎提 Issue 和 PR。
