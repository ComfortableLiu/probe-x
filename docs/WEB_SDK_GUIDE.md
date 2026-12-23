# Probe-X Web SDK 使用指南

> **优先推荐查阅应用内最新版说明**：启动前端后打开「系统说明 → SDK 接入与埋点 → Web SDK 埋点指南」（路由 `/guide/sdk/web`，源码 `apps/frontend/src/pages/guide/pages/sdk/web/index.tsx`）。内置说明已按当前 SDK 源码、接收端、初次/最终清洗链路与 ClickHouse 实测口径逐条校准。
>
> 接入前务必先知道三条硬性规则（与当前代码强绑定）：
> 1. **`user_id` 必须用规范正整数（推荐纯数字字符串如 `'10001'`），并在实例构造参数 `userProperties` 或任何 `track` 之前设好**：未设置、`''`、`0` 会被 SDK 填成 `uid = -1`，而 ClickHouse `$uid` 列是 `UInt64`，写 `-1` 或非数字字符串会导致**整批 `event_log` INSERT 失败**（画像还额外排除 `0` 与 UInt64 最大值）。
> 2. **自定义事件属性必须先建列**：通过 `POST /api/property/create`（需 `property:create` 权限）同时给 `event_log`、`final_event_log` 加列并写 `meta_property`；未建列的 `properties` 键在 `JSONEachRow` 落库时会被忽略。`number`（`Int64`）列传小数会报错导致整批失败，小数请用 `float`；`date` 类型当前后端映射有误（写成了 ClickHouse 不存在的 `Date64(3)`）暂不可用。
> 3. **默认敏感词脱敏会误伤部分普通命名**：`maskSensitiveData` 默认 `true`，当次 `track` 的属性键名只要包含 `password`/`pwd`/`token`/`secret`/`key`/`auth`/`credit`/`card`/`ssn`/`phone`/`email` 且值为字符串就会被替换成 `"***"`（例如 `keyword` 含 `key`）。另外 `options.immediate` 当前发送器未读取，要立即触发发送请用 `options: { priority: 'high' }`。

## 📖 概述

Probe-X Web SDK 是一个轻量级的埋点数据收集SDK，专为Web应用设计。它提供了自动埋点、手动埋点、数据发送等功能，帮助开发者轻松收集用户行为数据。

## 🚀 快速开始

### 安装

#### 方式一：CDN引入
需先将 `@probe-x/web-sdk` 发布到可访问的 npm registry，或换成你们自托管静态资源的 URL：
```html
<script src="https://cdn.jsdelivr.net/npm/@probe-x/web-sdk@0.1.0/dist/probe-x-sdk.umd.min.js"></script>
```
压缩 UMD 产物名是 `probe-x-sdk.umd.min.js`（不是旧文档写的 `probe-x-sdk.min.js`），未压缩版是 `probe-x-sdk.umd.js`（调试时可看到 SDK 内部 console 日志；压缩版 terser 配置了 `drop_console: true`）。UMD 内联了 `uuid`。

#### 方式二：NPM安装
```bash
npm install @probe-x/web-sdk
```

```javascript
import ProbeX from '@probe-x/web-sdk'; // 也支持 import { ProbeX } from '@probe-x/web-sdk'
```

#### 方式三：本地文件
从 `apps/web-sdk` 构建产物中取 `dist/probe-x-sdk.umd.min.js` 放到本地，然后引入：
```html
<script src="./probe-x-sdk.umd.min.js"></script>
```

> `<script>` 方式引入后，`window.ProbeX` 就是 `ProbeX` 类构造函数本身（已按当前源码的 Rollup UMD 配置实测），直接写 `const probeX = new window.ProbeX({ ... })`（类内部也会执行 `window.ProbeX = ProbeX`）。

### 基础使用

> `apiUrl` 必须指向 `receiving-point-service` 的上报接口 `<接收服务地址>/point/report`（接收服务默认端口为 `8104`，例如本地默认 `http://localhost:8104/point/report`；SDK 内部默认值 `http://localhost:3000/point/report` 往往不是部署端口，务必显式配置）。接收服务已开启 `origin: true, credentials: true` 的 CORS，上报接口本身免登录 token。
>
> 建议把初始 `user_id` 直接放在构造参数 `userProperties` 里：默认 `autoTrackPageView: true` 时构造函数内会立即发首屏 `page_view`，事后再 `setUser` 就来不及让首屏事件带上合法 `uid` 了。

```javascript
// 初始化SDK（构造函数会自动执行 init()，无需再次手动 init）
const probeX = new ProbeX({
  apiUrl: 'http://localhost:8104/point/report',
  appId: 'your-app-id', // 自定义固定业务应用标识字符串（非空），不是 SPM A 编码
  debug: true,
  userProperties: { user_id: '12345' }, // 正整数规范字符串
});

// 手动埋点（button_name 等自定义属性需先通过 /api/property/create 建列才会落表）
probeX.track('button_click', {
  button_name: '登录按钮',
});

// 设置用户属性（本地浅合并后发送 $user_profile_set；该事件只更新属性快照，不会写入事件表）
probeX.setUser({
  user_id: '12345',
  user_name: '张三'
});
```

## ⚙️ 配置选项

### 基础配置
```javascript
const probeX = new ProbeX({
  // 必需配置
  apiUrl: 'http://localhost:3004/point/report',  // API地址
  appId: 'your-app-id',                         // 应用ID
  
  // 可选配置
  debug: false,                                 // 调试模式
});
```

### 自动埋点配置
```javascript
const probeX = new ProbeX({
  // 自动埋点开关
  autoTrack: true,                              // 启用自动埋点
  autoTrackPageView: true,                      // 自动页面访问埋点
  autoTrackClick: true,                         // 自动点击埋点
  autoTrackScroll: true,                        // 自动滚动埋点
  autoTrackForm: true,                          // 自动表单埋点
});
```

### 发送配置
```javascript
const probeX = new ProbeX({
  // 批量发送配置
  batchSize: 10,                                // 批量发送大小
  flushInterval: 5000,                          // 发送间隔(毫秒)
  maxRetries: 3,                                // 最大重试次数
  retryDelay: 1000,                             // 重试延迟(毫秒)
  transport: 'beacon',                          // 上报方式：beacon(默认)/fetch/gif
});
```

三种上报方式的差异：

- **beacon（默认）**：常规批量发送优先使用 `navigator.sendBeacon`（Blob，Content-Type 为 application/json）。它是 fire-and-forget 模式——浏览器保证发出但无法读取响应，因此失败重试逻辑不适用（sendBeacon 返回 true 即视为成功）。当 sendBeacon 不可用、返回 false 或抛异常时，自动降级到 fetch→XHR→gif 降级链。
- **fetch**：使用现有的 fetch→XHR→gif 降级链，可读取响应并支持失败重试。
- **gif**：直接使用 gif 图片请求上报，兼容性最好，但数据拼接在 URL 上，受 URL 长度限制（不适合大批量数据）。

注意：页面卸载（pagehide）时统一走同步 flush 通道，优先使用信标（transport 为 gif 时直接使用 gif），因为卸载场景下 fetch 异步请求不可靠——即使配置了 fetch，卸载时仍会使用信标。

### 存储配置
```javascript
const probeX = new ProbeX({
  // 存储配置
  storageType: 'localStorage',                  // 存储类型: localStorage, sessionStorage, memory
  maxStorageSize: 1000,                         // 最大存储数量
});
```

### 过滤配置
```javascript
const probeX = new ProbeX({
  // URL过滤
  blacklistUrls: ['/admin', '/test'],           // 黑名单URL
  whitelistUrls: [],                            // 白名单URL
  
  // 事件过滤
  blacklistEvents: ['heartbeat'],               // 黑名单事件
  whitelistEvents: [],                          // 白名单事件
});
```

### 采样配置
```javascript
const probeX = new ProbeX({
  // 采样配置
  sampling: 1.0,                                // 采样率(0-1)
});
```

### 用户和全局属性
```javascript
const probeX = new ProbeX({
  // 用户属性
  userProperties: {
    user_id: '12345',
    user_type: 'premium'
  },
  
  // 全局属性
  globalProperties: {
    app_version: '1.0.0',
    environment: 'production'
  },
});
```

### 其他配置
```javascript
const probeX = new ProbeX({
  // 功能开关
  enableHeartbeat: true,                        // 启用心跳
  heartbeatInterval: 30000,                     // 心跳间隔(毫秒)
  enableErrorTracking: true,                    // 启用错误跟踪
  enablePerformanceTracking: true,              // 启用性能跟踪
});
```

## 📊 自动埋点事件

### 页面访问事件 (page_view)
SDK 初始化时若 `autoTrackPageView` 为 true（默认 true，即使 `autoTrack: false` 也会发首屏这条）自动发送一次，属性为：
```javascript
{
  eventName: 'page_view',
  properties: {
    page_title: '页面标题',
    page_url: 'https://example.com/page',
    page_path: '/page',
    referrer: 'https://google.com',
    session_start: true
  }
}
```
**SPA 路由切换（pushState）不会自动触发 `page_view`**，且 SDK 实例**没有** `trackPageView()` 方法（demo 里的 `trackPageView` 是业务自己封装的函数）。SPA 建议设 `autoTrackPageView: false`，在路由钩子手动 `probeX.track('page_view', { page_title, page_url, page_path, referrer, page_name, $spm, $scm })`。每次 `page_view` 会自动轮换 `$page_id` 并记录上一次的 `$source_page_id`。

### 实例自身监听的自动事件（不受 `autoTrack` 关闭影响）
`ProbeX` 类在 `init()` 中无条件注册了 `pagehide` 与 `visibilitychange` 监听：
- `page_stay`：`pagehide` 时发送（`stay_time` 毫秒、`page_url`、`page_path`），随后同步排空队列；若同时开了 `autoTrackUnload`，`pagehide` 还会产生一条 AutoTracker 的 `page_unload`，两者会同时出现。
- `page_hide` / `page_show`：切后台隐藏发 `page_hide`；切回可见发 `page_show`（含 `hidden_duration` 毫秒）。
不需要它们可用 `blacklistEvents: ['page_stay', 'page_hide', 'page_show']` 拦截。

### 点击事件 (click)
```javascript
{
  eventName: 'click',
  properties: {
    element_type: 'button',
    element_id: 'login-btn',
    element_class: 'btn btn-primary',
    element_text: '登录',
    element_href: null,
    click_x: 100,
    click_y: 200,
    page_x: 100,
    page_y: 200,
    button: 0,
    ctrl_key: false,
    shift_key: false,
    alt_key: false,
    meta_key: false
  }
}
```

### 滚动事件 (scroll)
```javascript
{
  eventName: 'scroll',
  properties: {
    scroll_x: 0,
    scroll_y: 100,
    scroll_percentage: 25,
    viewport_width: 1920,
    viewport_height: 1080,
    document_width: 1920,
    document_height: 4000
  }
}
```

### 表单事件 (form_submit, form_field_change)
```javascript
// 表单提交
{
  eventName: 'form_submit',
  properties: {
    form_id: 'login-form',
    form_class: 'form',
    form_action: '/login',
    form_method: 'POST',
    form_fields: [
      { name: 'username', value: 'user123' },
      { name: 'password', value: '***' }
    ]
  }
}

// 表单字段变化
{
  eventName: 'form_field_change',
  properties: {
    field_type: 'text',
    field_name: 'username',
    field_id: 'username-input',
    field_class: 'form-control',
    field_value: 'user123',
    field_placeholder: '请输入用户名',
    form_id: 'login-form'
  }
}
```

### 错误事件 (javascript_error)
```javascript
{
  eventName: 'javascript_error',
  properties: {
    error_message: 'Cannot read property of undefined',
    error_filename: 'https://example.com/app.js',
    error_lineno: 123,
    error_colno: 45,
    error_stack: 'Error: Cannot read property...'
  }
}
```

### 性能事件 (page_performance)
```javascript
{
  eventName: 'page_performance',
  properties: {
    navigation_start: 1234567890,
    dom_content_loaded: 1234.56,
    load_complete: 2345.67,
    first_paint: 567.89,
    first_contentful_paint: 890.12,
    connection_type: '4g',
    connection_downlink: 10.5,
    connection_rtt: 50
  }
}
```

### 心跳事件 (heartbeat)
```javascript
{
  eventName: 'heartbeat',
  properties: {
    timestamp: 1234567890,
    page_visibility: 'visible',
    user_agent: 'Mozilla/5.0...',
    language: 'zh-CN',
    timezone: 'Asia/Shanghai',
    online_status: true,
    battery_level: 80,
    memory_usage: 0.5
  }
}
```

补充默认开启、容易让人意外的自动事件：
- `dom_change`：只要 `autoTrack: true` 就启动 `MutationObserver` 监听 body 子树节点增删，**没有节流也没有独立关闭开关**，频繁渲染的 SPA 事件量可能很大。可用 `blacklistEvents: ['dom_change', 'viewport_change']` 拦截（`viewport_change` 也是 `autoTrack: true` 默认启动、300ms 防抖）。
- `element_visibility`：仅对带 `data-track-visibility` 属性的元素通过 `IntersectionObserver` 自动上报，同样随 `autoTrack` 启动。
- `javascript_error` / `unhandled_promise_rejection` / `resource_error` 受 `enableErrorTracking`（默认 true）控制；`network_request` / `network_error` 受 `enableNetworkTracking`（默认 false）控制；`resource_load` 受 `enableResourceTracking`（默认 false）控制。
- 浏览器开启 Do Not Track 且 `respectDNT` 为默认 `true` 时，`collectEvent` 会静默丢弃**所有**事件（含 `setUser` 用户属性）；配置了非空 `whitelistEvents` 白名单时也会拦截 `$user_profile_set` 用户属性上报。

## 🎯 手动埋点

### 基础埋点
```javascript
// 简单事件
probeX.track('button_click');

// 带属性的事件
probeX.track('button_click', {
  button_name: '登录按钮',
  page: 'login',
  user_type: 'premium'
});

// 带选项的事件
probeX.track('button_click', {
  button_name: '登录按钮'
}, {
  priority: 'high'  // 高优先级：立即触发一次异步批量发送（每批最多发 batchSize 条）
  // 注意：options.immediate 当前在 DataSender 中未被读取，传 immediate: true 不会立即发送
});
```

### 业务事件示例
```javascript
// 用户注册
probeX.track('user_register', {
  user_id: '12345',
  register_method: 'email',
  source: 'landing_page'
});

// 商品购买
probeX.track('purchase', {
  product_id: 'prod_123',
  product_name: '商品名称',
  price: 99.99,
  currency: 'CNY',
  quantity: 1,
  order_id: 'order_12345'
});

// 页面停留
probeX.track('page_stay', {
  page: 'product_detail',
  stay_time: 30000,  // 30秒
  scroll_depth: 80   // 80%滚动深度
});
```

## 👤 用户管理

### 设置用户属性
```javascript
// 设置用户属性
probeX.setUser({
  user_id: '12345',
  user_name: '张三',
  user_type: 'premium',
  registration_date: '2024-01-01',
  last_login: '2024-01-15'
});

// 更新用户属性（本地与之前 userProperties 浅合并后整体作为新快照上报；服务端不跨次合并历史键）
probeX.setUser({
  last_login: '2024-01-16',
  login_count: 10
});
```

说明：
- `setUser` 只有在本地合并后存在非空字符串或有限数字 `user_id` 且本次入参非空时才会发送；发送的高优先级事件名固定为 `$user_profile_set`。
- `$user_profile_set` 在接收端走用户属性分支，直接写 ClickHouse `users` 与 `user_property_meta`，**不会写入 `event_log` 或 `final_event_log`**，所以在事件管理和事件分析里查不到这个事件名是正常的。用户属性写库即生效，不依赖 T+1 最终清洗，可在「用户分析 → 属性分析」立即验证。
- 属性类型推断：`boolean` → `boolean`；整数 → `number`；小数 → `float`；ISO 日期字符串 → `date`；其它字符串 → `string`；`null` 存快照但不写类型元数据；**对象、数组、NaN/Infinity、空白属性名会被丢弃**。同一属性避免跨类型族混报（会产生 `typeConflict` 导致属性分析和画像不可分析）。

### 设置全局属性
```javascript
// 设置全局属性（建议只传字符串/数字/布尔标量；同名时 track 当次传入属性优先）
probeX.setGlobalProperties({
  app_version: '1.0.0',
  environment: 'production',
  release_channel: 'stable'
});
```

## 🔧 配置管理

### 动态配置
```javascript
// 设置配置
probeX.setConfig('debug', true);
probeX.setConfig('sampling', 0.5);

// 获取配置
const debug = probeX.getConfig('debug', false);
const sampling = probeX.getConfig('sampling', 1.0);
```

## 📱 浏览器兼容性

package.json 中 `browserslist` 配置为 `> 1%, last 2 versions, not dead, not ie 11`（**明确不支持 IE 11**），推荐现代 Chrome / Edge / Safari / Firefox。SDK 对 `sendBeacon` 失败有 fetch → XHR → gif 降级链，对 `MutationObserver` / `IntersectionObserver` 等观察器做了能力检测；`device_id` 在 `localStorage` 不可用时会退化为每次生成新 UUID（隐私模式下设备标识不稳定）。

## 🛠️ 开发调试

### 调试模式
```javascript
const probeX = new ProbeX({
  debug: true,  // 启用调试模式
  // ... 其他配置
});
```

调试模式下，SDK会在控制台输出详细信息：
- 事件收集日志
- 数据发送日志
- 错误信息
- 配置信息

### 事件监听
```javascript
// 监听SDK事件
window.addEventListener('probe-x-event', function(event) {
  console.log('SDK Event:', event.detail);
});
```

### 手动测试
```javascript
// 测试数据发送
probeX.track('test_event', {
  test_property: 'test_value'
});

// 查看队列状态
console.log('Queue length:', probeX.sender.getQueueLength());

// 手动刷新
probeX.sender.flush();
```

## 📦 构建和部署

### 本地构建
本仓库为 Yarn 1 workspaces monorepo，在仓库根目录执行（Node 22）：
```bash
yarn install
yarn workspace @probe-x/web-sdk build

# 监听构建（开发模式）
yarn workspace @probe-x/web-sdk dev

# 运行 SDK 单元测试
yarn workspace @probe-x/web-sdk test
```
若本地存在旧的增量缓存文件 `apps/web-sdk/dist/.tsbuildinfo` 导致 rollup TypeScript 插件跳过编译原始 TS 文件，可先清理 `apps/web-sdk/dist` 再重新构建。

### 构建产物（以 apps/web-sdk/rollup.config.js 为准）
构建完成后，在 `apps/web-sdk/dist` 目录生成：
- `probe-x-sdk.umd.js` / `probe-x-sdk.umd.min.js` - UMD 格式（内联 uuid，用于 `<script>` 标签）
- `probe-x-sdk.esm.js` / `probe-x-sdk.esm.min.js` - ES Module 格式（`uuid` 外部依赖）
- `probe-x-sdk.cjs.js` / `probe-x-sdk.cjs.min.js` - CommonJS 格式（`uuid` 外部依赖）
- `probe-x-sdk.d.ts` - TypeScript 类型定义
（`package.json` 中 `main` 指向 `cjs.js`、`module` 指向 `esm.js`、`types` 指向 `.d.ts`、`unpkg`/`jsdelivr` 指向 `probe-x-sdk.umd.min.js`。）

### 部署到 CDN 或自托管
将 `probe-x-sdk.umd.min.js` 上传到自有静态资源服务器/CDN 后用 `<script>` 引入即可；发布到 npm 或私有 registry 则用 `npm publish`（`prepublishOnly` 会自动执行清理、类型检查与构建）。业务工程中在 `apps/web-sdk` 源码联调也可参考 `apps/ecommerce-demo/rspack.config.ts` 的别名配置。

## 🔍 故障排除

### 常见问题

#### 1. 数据没有发送
- 检查 `apiUrl` 配置是否正确
- 检查 `appId` 是否设置
- 检查网络连接
- 启用调试模式查看错误信息

#### 2. 自动埋点不工作
- 检查 `autoTrack` 配置是否为 `true`
- 检查具体的事件类型是否启用
- 检查URL过滤配置

#### 3. 存储问题
- 检查浏览器是否支持localStorage
- 检查存储空间是否充足
- 尝试切换到memory存储模式

#### 4. 性能问题
- 调整 `batchSize` 和 `flushInterval`
- 降低 `sampling` 采样率
- 禁用不必要的自动埋点

### 调试技巧
```javascript
// 1. 启用调试模式
const probeX = new ProbeX({
  debug: true,
  // ... 其他配置
});

// 2. 监听所有事件
window.addEventListener('probe-x-event', function(event) {
  console.log('Event:', event.detail);
});

// 3. 检查配置
console.log('Config:', probeX.config.getAll());

// 4. 检查队列状态
console.log('Queue:', probeX.sender.getQueueLength());

// 5. 手动发送
probeX.sender.flush();
```

## 📚 更多资源

- 应用内最新内置说明：系统说明 → SDK 接入与埋点 → Web SDK 埋点指南（`/guide/sdk/web`）
- 仓库内完整接入示例：`apps/ecommerce-demo/src/utils/probeX.ts` 与 `apps/ecommerce-demo/src/utils/trackingPoints.ts`
- API 文档：见 `docs/api/` 目录（分析接口说明见 `docs/api/data-analysis-api.md`）
- [GitHub仓库](https://github.com/ComfortableLiu/probe-x)

## 🤝 贡献

欢迎提交Issue和Pull Request！

## 📄 许可证

MIT License
