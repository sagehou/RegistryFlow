# 项目约定

## 禁止在本地编译和安装依赖（硬性约束，必须严格遵守）

在这个工作区中，除非用户在当前对话中明确授权，否则禁止执行任何本地编译、构建或依赖安装操作。不允许为了跑通验证而临时下载工具链、浏览器、系统库或缓存。

**禁止执行的命令与行为包括但不限于：**
- 包管理器安装或更新：`npm install`、`npm ci`、`npm i`、`pnpm install`、`yarn install`、`bun install`、`go get`、`go mod download`、`pip install`、`apt-get install` 等。
- 本地构建与编译：`npm run build`、`vite build`、`vue-tsc`、`tsc`、`go build`、`go test`、`cargo build`、`make` 等会产生编译产物或触发编译/模块下载的命令。
- 浏览器与测试环境安装：`playwright install`、下载 Chromium/Chrome/Go SDK 等二进制、向 `/tmp` 或全局路径编译临时二进制运行验证。
- 任何形式的 `docker build`、`docker compose build` 或镜像拉取。

**允许的验证方式：**
- 阅读、审查源码，做纯静态代码审查（类型引用、导入、API 契约、样式规则与逻辑一致性检查）。
- 使用现有已存在的运行时对纯脚本逻辑做解释执行（例如直接运行无外部依赖的 `.mjs` 单元测试或文本校验脚本），前提是**不安装任何包、不生成编译产物、不下载二进制**。
- 需要完整编译、`go test`、`npm run build` 或端到端测试时，交由用户在本地或 CI 环境执行，并在交付说明中如实标注哪些验证已运行、哪些未运行。

## 界面与交互约定
- **避免不必要的二级标签和描述，让布局自己说话**（Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining.）。
  - 禁止给卡片、分区或页面普遍加上解释性的副标题/灰色小字描述；不要加 `01 / XXX`、`CONTROL PLANE` 之类的装饰性序号或英文 kicker。
  - 不用文字解释排版本身；层级靠字号、字重、对齐、留白和细分割线表达。
  - 表单约束优先用简洁的 label 或 placeholder 表达，错误在发生时就地提示，不预先铺满帮助文字。
- **优雅实现优先，不为用组件而发明伪流程**：参考组件库只用在真实语义场景（如 `input-otp` 只用于真实的 TOTP 验证码），禁止给普通确认操作套上假验证码或多余步骤。

## 工作区与实现风格
- 保持工作区干净，磁盘空间有限；不要遗留临时二进制、缓存目录、测试配置或编译产物（如 `src/dist/`、`node_modules/`）。
- 优雅实现优先：简单、实用、不过度设计。
- 不要为了凑组件或演示而伪造不存在的功能；涉及登录、鉴权与凭据的能力必须做真实的后端实现。
