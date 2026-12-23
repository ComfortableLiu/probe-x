import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

const cellStyle: React.CSSProperties = {
  border: "1px solid var(--px-color-border-secondary)",
  padding: "8px 12px",
  textAlign: "left",
  verticalAlign: "top",
}

function WebSdkGuide() {
  return (
    <Card>
      <GuideHeader title="Web SDK 埋点指南" />
      <div className={styles.guideContent}>
        <h3>适用对象与整体链路</h3>
        <p>本指南对应仓库内的 Web 端 SDK 包 <code>@probe-x/web-sdk</code>（源码 <code>apps/web-sdk</code>，TypeScript 编写，浏览器运行，包版本当前 <code>0.1.0</code>）。仓库内目前只提供这一个官方埋点 SDK；如果你接入的是其它自研客户端（小程序/App/服务端），也可以直接按本文最后的「上报协议与字段映射」向接收端发送兼容 JSON，但要注意字段类型约束完全一致。</p>
        <p>完整数据链路如下（理解这条链能解释 90% 的「埋点去哪儿了」问题）：</p>
        <div className={styles.pipeline} aria-label="埋点数据链路">
          <span>SDK 采集（track / setUser / 自动埋点）</span>
          <span>内存队列批量发送</span>
          <span>receiving-point-service（/point/report）</span>
          <span>Kafka</span>
          <span>初次清洗（拆会话、补 SPM/SCM/UTM、写 event_log）</span>
          <span>最终清洗调度（按会话切割清洗，写 final_event_log）</span>
          <span>事件/漏斗/留存/画像等分析</span>
        </div>
        <ul>
          <li><strong>普通行为事件</strong>：先写初步事件表 <code>event_log</code>，再经最终清洗写入 <code>final_event_log</code>。「事件分析」等页面查的是 <code>final_event_log</code>（T+1，只洗昨天及以前），刚上报的数据不能立刻在「事件分析」看到。</li>
          <li><strong>刚上报的事件去哪看最快</strong>：「埋点管理 → 事件管理」的「上报发现」查的是 <code>event_log</code> 近 7 天 distinct 事件名（初次清洗内存缓冲满 500 条或满 <strong>5 秒</strong>落库一次），通常十几秒到几十秒就能在「事件管理」看到新事件名。</li>
          <li><strong>用户属性（<code>setUser</code>）</strong>：走独立的 Kafka topic 写入 ClickHouse <code>users</code> 与 <code>user_property_meta</code>，<strong>直接入属性快照，不经过最终清洗，也没有 T+1 延迟</strong>，供「属性分析」和「用户群画像」使用。</li>
        </ul>

        <h3>三条必须遵守的硬性规则（不看极易丢数据）</h3>
        <div className={styles.scenarioBox}>
          <h4>规则 1：user_id 用正整数（推荐纯数字字符串），并在实例创建时或任何 track 之前设好</h4>
          <p>SDK 发送每条事件时把 <code>userProperties.user_id</code> 填进上报字段 <code>uid</code>（源码为 <code>event.user.user_id || -1</code>）：<strong>没设置 <code>user_id</code>、空字符串、或者传了数字 <code>0</code>，<code>uid</code> 都会变成 <code>-1</code></strong>。接收端把它写入 ClickHouse 的 <code>$uid</code> 列，而 <code>event_log</code> 和 <code>final_event_log</code> 的 <code>$uid</code> 列类型是 <strong><code>UInt64</code>（无符号整数）</strong>。</p>
          <p>已在 ClickHouse 实测验证：<code>JSONEachRow</code> 格式往 <code>UInt64</code> 列写入 <code>-1</code>（报 <code>Unsigned type must not contain &apos;-&apos;</code>）或非数字字符串（如 UUID、字母 ID）都会<strong>直接报错</strong>；写入纯数字字符串如 <code>&quot;123&quot;</code> 则正常转成整数存储。而且初次清洗是<strong>一批（最多 500 条）一起 INSERT</strong>，一条事件的 <code>$uid</code> 非法会导致<strong>整批事件插入失败并反复重试</strong>，连累同批其他正常事件进不了库（当前开发库 <code>event_log</code> 与 <code>final_event_log</code> 中 <code>$uid = 0</code> 的记录数实测均为 <code>0</code>）。</p>
          <ul>
            <li><strong>正确做法</strong>：<code>user_id</code> 一律使用规范正整数（推荐无空格、无前导零的十进制字符串如 <code>&quot;10001&quot;</code>），不要用 UUID、手机号字母混合串、邮箱或 <code>&quot;0&quot;</code>/<code>0</code> 作为 <code>user_id</code>。最好直接在 <code>{'new ProbeX({ userProperties: { user_id: "10001" } })'}</code> 的初始化配置里就传入。</li>
            <li><strong>为什么强调放在构造参数里</strong>：SDK 默认 <code>autoTrackPageView: true</code>，<code>new ProbeX()</code> 构造函数内部<strong>立即</strong>发一条首屏 <code>page_view</code>。如果你先 <code>new ProbeX(config)</code> 再下一行 <code>setUser({ "{ user_id }" })</code>，那首屏 <code>page_view</code> 以及构造函数里同步触发的早期事件已经在 <code>setUser</code> 之前发出去了，<code>uid</code> 是 <code>-1</code>。把 <code>user_id</code> 放进构造参数（或先 <code>autoTrack: false, autoTrackPageView: false</code> 关掉自动事件，设好 <code>user_id</code> 后手动补发页面浏览）可保证首批事件也带合法 <code>uid</code>。</li>
            <li><strong>画像关联</strong>：用户群画像按 <code>web_site + &apos;|&apos; + user_id</code> 匹配行为事件的 <code>$web_site + &apos;|&apos; + toString($uid)</code>，且排除 <code>0</code> 和 <code>18446744073709551615</code>。使用规范正整数字符串作为 <code>user_id</code> 才能同时满足行为落库（UInt64）与画像精确关联。</li>
          </ul>
        </div>

        <div className={styles.scenarioBox}>
          <h4>规则 2：自定义事件属性想被保存和分析，必须先建列（注册属性）</h4>
          <p>SDK 的 <code>track(eventName, properties)</code> 把 <code>properties</code> 放到上报包的 <code>data</code> 字段中，接收端再把 <code>data</code> 的键值<strong>平铺展开</strong>到事件对象顶层写入 Kafka，初次清洗最终用 ClickHouse <code>JSONEachRow</code> 格式 <code>INSERT INTO event_log</code>。<strong><code>JSONEachRow</code> 对表结构里不存在的列名会直接忽略</strong>。</p>
          <p>所以，如果你直接上报 <code>probeX.track(&apos;product_click&apos;, &#123; sku_code: &apos;A100&apos; &#125;)</code>，但 ClickHouse 两张表里没有 <code>sku_code</code> 这一列：事件本身（<code>$event_name = &apos;product_click&apos;</code>）能落库，「事件管理」里也能发现这个事件名，<strong>但 <code>sku_code</code> 字段会被静默丢掉</strong>，事件分析的维度/筛选里也选不到它。</p>
          <p><strong>正确姿势</strong>：调用后端接口 <code>POST /api/property/create</code>（需权限点 <code>property:create</code>，请求头带登录 token），传：</p>
          <pre><code>{`{
  "propertyName": "sku_code",
  "propertyType": "string",
  "type": 2,
  "comment": "商品SKU编码"
}`}</code></pre>
          <ul>
            <li>参数说明：<code>propertyName</code> 必须匹配 <code>/^[a-zA-Z_][a-zA-Z0-9_]*$/</code>（字母或下划线开头，只含字母、数字、下划线）；<code>propertyType</code> 可选 <code>string</code> / <code>number</code> / <code>float</code> / <code>boolean</code> / <code>date</code>（<code>date</code> 有下述已知问题，暂不要用）；<code>type</code> 传 <code>2</code> 表示业务属性（<code>BUSINESS</code>）或 <code>1</code> 表示公共属性（<code>COMMON</code>）；<code>comment</code> 选填，作为 ClickHouse 列注释（后端会转义单引号）。</li>
            <li>后端一次性完成三件事：给 ClickHouse <code>event_log</code> 执行 <code>ADD COLUMN IF NOT EXISTS</code>、给 <code>final_event_log</code> 也执行同样的加列（两张表列保持一致，否则最终清洗写入会报未知列）、在 MySQL <code>meta_property</code> 写入状态为启用的元数据。建好后到「埋点管理 → 属性管理」能看到该属性，分析页属性下拉也能搜到它（分析页属性列表读取 <code>/property/list/simple</code>）。</li>
            <li><strong>为什么不用「属性管理」页面的「新增属性」按钮</strong>：该页面按钮目前是未接逻辑的前端空函数占位（点击无反应）。后端接口本身是可用的（也可参考仓库迁移 SQL 或运维脚本直接加列+写元数据）。</li>
            <li><strong>已知类型缺陷：<code>propertyType: &apos;date&apos;</code> 暂不可用</strong>：后端 <code>MetaPropertyTypeMap</code> 把 <code>date</code> 映射成了 <code>Date64(3)</code>，而 ClickHouse 的日期时间类型名是 <code>DateTime64(3)</code>（不存在 <code>Date64</code>）。实测该类型执行加列会报 <code>Unknown data type family: Date64</code> 并失败（两张表列和元数据都不会写入）。在修复映射前，日期类自定义业务属性请先用 <code>string</code> 存 ISO 字符串；按时间筛选事件优先使用内置 <code>$service_time</code>。</li>
            <li>事件详情/属性详情里的「绑定事件 / 业务参数」列表查的是 MySQL 元数据关联表（<code>eventPropertyRelations</code>），不是实时扫描事件数据，所以未建立关联记录时详情里可能不显示已上报字段——这不代表列里没数据，以实际查询分析结果或 <code>event_log</code> 列数据为准。</li>
          </ul>
        </div>

        <div className={styles.scenarioBox}>
          <h4>规则 3：值类型必须匹配列类型，且避开敏感词键名和内置 $ 字段</h4>
          <ul>
            <li><strong><code>number</code> 列对应 <code>Int64</code>，绝不能传小数</strong>：ClickHouse 实测向 <code>Int64</code> 列写 <code>12.5</code> 会报错（<code>Cannot parse input</code>），导致整批插入失败！凡是可能出现小数的值（金额、比率、经纬度等），要么建列为 <code>float</code>（<code>Float64</code>，整数小数都兼容），要么在埋点前转成整数（如金额乘 100 以「分」为单位存 <code>Int64</code>）。<code>Int64</code> 列传纯数字字符串（如 <code>&quot;12&quot;</code>）可以解析，但建议统一传 number。</li>
            <li><strong>布尔列传 <code>true/false</code> 或 <code>0/1</code></strong>：<code>boolean</code> 映射为 <code>UInt8</code>，实测 JSON 布尔 <code>true</code>、字符串 <code>&quot;true&quot;</code> 均可解析存储（分别存 1/0）。</li>
            <li><strong>不要传 null 来代表「空」</strong>：<code>createProperty</code> 建出的列都是<strong>非 Nullable</strong> 类型（未指定 <code>Nullable</code>）。实测非 Nullable 列收到 <code>null</code> 或缺失该键时会落<strong>类型默认值</strong>（<code>Int64/Float64/UInt8</code> 落 <code>0</code>，<code>String</code> 落空字符串 <code>&apos;&apos;</code>），而不是 <code>NULL</code>。因此一旦建了某列，未上报该属性的历史/后续事件在该列上也会是 <code>0</code> 或 <code>&apos;&apos;</code>。如果业务上「0 / 空串」和「未填」含义不同，请用明确哨兵值或分开属性名表达，并在分析时知晓这一口径。<code>undefined</code> 属性值会在 <code>JSON.stringify</code> 时被自动省略（等同于没传）。</li>
            <li><strong>字符串键名避开脱敏敏感词</strong>：默认开启 <code>maskSensitiveData: true</code>，当次 <code>track</code> 传入的属性里，只要键名（转小写后）包含 <code>password</code>、<code>pwd</code>、<code>token</code>、<code>secret</code>、<strong><code>key</code></strong>、<code>auth</code>、<code>credit</code>、<code>card</code>、<code>ssn</code>、<code>phone</code>、<code>email</code> 任意一个子串，且值是字符串，就会被替换成 <code>&quot;***&quot;</code> 再发送！例如 <code>keyword</code>（包含 <code>key</code>）、<code>keyword_id</code>、<code>monkey</code>、<code>phone_model</code>、<code>auth_type</code> 都会中招——比如上报搜索词 <code>{ "{ keyword: '连衣裙' }" }</code> 发出去的值其实是 <code>&quot;***&quot;</code>。建议搜索词改用 <code>search_word</code> 等名字；若确需使用这些键名且不涉敏感信息，可在初始化设 <code>maskSensitiveData: false</code>（注意该开关<strong>只影响当次 track 的 properties，不影响 globalProperties</strong>，关闭后请自行确保不传真实密码/密钥/卡号等敏感数据）。</li>
            <li><strong>不要自定义 <code>$</code> 开头的业务字段</strong>：接收端是先写好 <code>$event_name</code>、<code>$uid</code>、<code>$service_time</code> 等内置字段，<strong>最后</strong>再展开 <code>{'...(data.data || {})'}</code>。如果业务 <code>properties</code> 里传了同名 <code>$</code> 键，会覆盖系统已填好的内置字段导致解析或入库异常。只有本文明确列出的 <code>$spm</code>、<code>$scm</code>、<code>$ex_attribution_params</code>（以及特殊需要手动控制的 <code>$page_id</code>、<code>$source_page_id</code>）允许业务传。</li>
          </ul>
        </div>

        <h3>安装与引入</h3>
        <h4>方式一：NPM 包管理器（推荐业务工程使用）</h4>
        <pre><code>{`npm install @probe-x/web-sdk
# 或在仓库内使用 yarn workspace 依赖

// ESM 工程（TypeScript 有完整类型声明 dist/probe-x-sdk.d.ts）
import ProbeX from '@probe-x/web-sdk'
// 也可以写成命名导入，二者指向同一个类：
// import { ProbeX } from '@probe-x/web-sdk'

const probeX = new ProbeX({ ... })`}</code></pre>
        <p>CommonJS 工程使用 <code>const ProbeX = require(&apos;@probe-x/web-sdk&apos;).default</code>（包 <code>exports</code> 中 <code>require</code> 指向 <code>dist/probe-x-sdk.cjs.js</code>，同时导出了 <code>default</code> 和命名 <code>ProbeX</code>）。<code>uuid</code> 在 ESM/CJS 构建中作为外部依赖（包 <code>dependencies</code> 已声明 <code>uuid@^9.0.1</code>），通过 npm/yarn 安装会自动装上。</p>

        <h4>方式二：&lt;script&gt; 标签 / 自托管静态文件 / CDN</h4>
        <p>以 <code>apps/web-sdk/rollup.config.js</code> 的真实产物名为准：</p>
        <ul>
          <li>压缩 UMD：<code>dist/probe-x-sdk.umd.min.js</code>（约 63 KB 未 gzip 体积量级，内联了 <code>uuid</code>，压缩时 terser 配置了 <code>drop_console: true</code>，不会打印 SDK 内部 console 日志）。<strong>注意：旧文档写的 <code>probe-x-sdk.min.js</code> 并不是构建产物名</strong>，别照抄旧文件名导致 404。</li>
          <li>未压缩 UMD：<code>dist/probe-x-sdk.umd.js</code>（排查 SDK 内部日志时临时用这个版本可以看到完整 <code>console.log</code>）。</li>
          <li>package.json 的 <code>unpkg</code> 与 <code>jsdelivr</code> 字段都指向 <code>dist/probe-x-sdk.umd.min.js</code>。如果包已发布到你可访问的 npm registry，CDN 链接形如 <code>https://cdn.jsdelivr.net/npm/@probe-x/web-sdk@0.1.0/dist/probe-x-sdk.umd.min.js</code>；未公开发布时，把该文件放到业务自己的静态资源服务器或内部 CDN 引用即可。</li>
        </ul>
        <pre><code>{`<script src="https://你的静态资源域名/probe-x-sdk.umd.min.js"></script>
<script>
  // 已实测当前源码的 UMD 产物：window.ProbeX 就是类构造函数本身（不是默认实例）
  var probeX = new window.ProbeX({
    apiUrl: 'http://localhost:8104/point/report',
    appId: 'my-web-app',
    userProperties: { user_id: '10001' }
  })
  probeX.track('button_click', { button_name: 'submit' })
</script>`}</code></pre>

        <h4>构建与本地源码联调</h4>
        <p>SDK 包脚本：<code>build</code>（<code>rollup -c</code>）、<code>dev</code> / <code>build:watch</code>（监听构建）、<code>test</code>（Jest）、<code>type-check</code>。在 monorepo 根目录可执行 <code>yarn workspace @probe-x/web-sdk build</code>。注意 rollup 的 TypeScript 插件开启了 <code>incremental</code> 并使用 <code>dist/.tsbuildinfo</code>：如果改过源码后出现奇怪增量缓存导致构建报 TS 语法未解析，可清理 <code>apps/web-sdk/dist</code> 下旧的 <code>.tsbuildinfo</code> 后重试。</p>
        <p>在本 monorepo 内联调源码，可参考示例电商站点 <code>apps/ecommerce-demo/rspack.config.ts</code>：它把 <code>@probe-x/web-sdk</code> alias 指向 <code>../web-sdk/src/index.ts</code>（或已构建的 dist），无需先打包 SDK 即可直接联调最新源码。</p>
        <p>浏览器要求：package.json <code>browserslist</code> 为 <code>&gt; 1%, last 2 versions, not dead, not ie 11</code>（明确不含 IE 11）。SDK 使用了 <code>Promise</code>、<code>URLSearchParams</code>、<code>localStorage</code>（不可用时降级内存）等现代 API，对 <code>MutationObserver</code>、<code>IntersectionObserver</code>、<code>sendBeacon</code> 有能力检测或降级，推荐 Chrome / Edge / Safari / Firefox 现代版本。</p>

        <h3>初始化与 SPA 单页应用接入</h3>
        <p><code>new ProbeX(options)</code> 在构造函数里就会<strong>自动执行 <code>init()</code></strong>，不需要再手动调 <code>init()</code>（重复调用只会打印警告）。同一个应用请只维护<strong>一个全局实例</strong>，多 new 几次会重复挂载全局事件监听器，导致每次点击/卸载发多条事件。</p>
        <p>一个推荐的生产级单例封装（可直接照抄改造）：</p>
        <pre><code>{`import ProbeX from '@probe-x/web-sdk'

let instance = null

export function getProbeX() {
  if (!instance) {
    instance = new ProbeX({
      // 接收服务（receiving-point-service）的完整上报地址，默认端口 8104，必须显式配置
      apiUrl: process.env.PROBE_X_API_URL || 'http://localhost:8104/point/report',
      // 业务应用标识，写入事件 app_id；自定义固定字符串，全端统一，不要和 SPM A 编码混淆
      appId: 'ecommerce-web',
      debug: process.env.NODE_ENV !== 'production',

      // 建议在登录后构造实例时就把数字 user_id 放进来，保证首屏事件 uid 合法
      // 若此时还没拿到 user_id，见下方「未登录先访问」处理建议
      userProperties: { user_id: window.__INITIAL_USER_ID__ || undefined },

      // SPA 建议关闭自动首屏 page_view，由路由钩子统一手动上报（避免首屏重复与路由不触发问题）
      autoTrack: true,
      autoTrackPageView: false,
      autoTrackClick: false, // 如果不想要全站通用 click 事件，关掉可减少噪音和落库量
      autoTrackScroll: false,

      // 默认 true 会把键名含 key 的属性（如 keyword）值脱敏成 ***；确认业务字段无敏感信息时可按需调整
      maskSensitiveData: true,
      // 内网测试机若浏览器开了 Do Not Track，默认 respectDNT:true 会静默丢弃所有事件
      respectDNT: false,
    })
  }
  return instance
}

// 登录成功或拿到登录态后尽早调用（仅本地合并且发一条 $user_profile_set，优先级 high 立即触发发送）
export function setCurrentUser(numericUserId, extraProps) {
  getProbeX().setUser({ user_id: String(numericUserId), ...extraProps })
}`}</code></pre>

        <h4>未登录访客（还没有数字 user_id）怎么处理</h4>
        <p>前面规则 1 说过：没设 <code>user_id</code> 时 SDK 给 <code>uid</code> 填 <code>-1</code>，会被 ClickHouse <code>UInt64</code> 拒绝并拖累整批落库。因此当前版本下<strong>不建议在完全无数字 user_id 的状态下直接放开自动埋点</strong>。可行做法：</p>
        <ol>
          <li>业务侧为访客分配持久化的<strong>纯数字访客标识</strong>（例如正整数访客 ID，存到业务自己的 cookie/localStorage），初始化时放进 <code>userProperties.user_id</code>；用户登录后再调 <code>setUser({ "{ user_id: '正式数字用户ID' }" })</code> 切换（切换后新老事件的 <code>$device_id</code> 不变，<code>$uid</code> 变为正式用户 ID）。</li>
          <li>如果业务确实无法提供纯数字访客 ID，在拿到数字 ID 前把 <code>autoTrack</code> 与 <code>autoTrackPageView</code> 都设为 <code>false</code> 并暂缓手动 <code>track</code>（或先设 <code>blacklistEvents</code> 拦截业务事件），等登录设置 <code>user_id</code> 后再开启采集，避免产生无法落库的 <code>uid=-1</code> 事件堵塞批次。</li>
        </ol>

        <h4>SPA 页面浏览（page_view）为什么要手动接</h4>
        <ul>
          <li>SDK 初始化时的自动 <code>page_view</code> 只在构造时发一次（且只看 <code>autoTrackPageView</code>，即使 <code>autoTrack: false</code> 只要 <code>autoTrackPageView</code> 为 true 也会发首屏这条）。</li>
          <li><code>AutoTracker</code> <strong>没有监听 <code>history.pushState</code> / <code>popstate</code></strong>，React Router / Vue Router 切换 path 不会自动触发 <code>page_view</code>；自动事件里跟 URL 变化有关的只有监听 <code>hashchange</code> 发出的 <code>hash_change</code>（开关 <code>autoTrackHashChange</code>）。</li>
          <li><strong>SDK 实例上没有 <code>trackPageView()</code> 方法</strong>（源码注释里提到的 <code>trackPageView</code> 指的是业务侧封装函数，不是实例方法）。手动上报直接调 <code>probeX.track(&apos;page_view&apos;, ...)</code>。</li>
        </ul>
        <p>参考仓库电商 demo 的做法（<code>apps/ecommerce-demo/src/utils/probeX.ts</code> + 各页面组件）：设 <code>autoTrackPageView: false</code>，在页面挂载或路由变化 effect 里调用业务自己封装的 <code>trackPageView</code>（内部就是调 <code>probeX.track(&apos;page_view&apos;, ...)</code> 并附带 <code>$spm</code>/<code>$scm</code>）：</p>
        <pre><code>{`// 业务侧自己封装的页面浏览函数（非 SDK 实例方法）
function reportPageView(pageName, spm, scm, extra) {
  getProbeX().track('page_view', {
    page_title: document.title,
    page_url: window.location.href,
    page_path: window.location.pathname,
    referrer: document.referrer,
    page_name: pageName,
    ...(spm ? { $spm: spm } : {}),
    ...(scm ? { $scm: scm } : {}),
    ...extra,
  })
}`}</code></pre>
        <p>每次发送 <code>page_view</code>，SDK 内部 <code>PageTracker</code> 会自动生成一个新的 <code>$page_id</code>（uuid）并把上一次的 <code>$page_id</code> 写到 <code>$source_page_id</code>（首次为空字符串），其他非 <code>page_view</code> 事件也会自动带上当前的 <code>$page_id</code> 和 <code>$source_page_id</code>。业务一般无需手动传这两个字段（若显式传了同名键则以业务值为准）。</p>

        <h4>实例公开方法一览</h4>
        <div role="region" aria-label="SDK实例方法表" tabIndex={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 16, fontSize: 14 }}>
            <thead>
              <tr>
                <th style={cellStyle}>方法</th>
                <th style={cellStyle}>说明与注意事项</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={cellStyle}><code>track(eventName, properties?, options?)</code></td>
                <td style={cellStyle}>手动埋点。经过 DNT、采样、事件黑白名单、URL 黑白名单过滤后组装事件入内存发送队列并写入本地历史缓存。实例已 <code>destroy()</code> 时打印警告并忽略。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>setUser(userProperties)</code></td>
                <td style={cellStyle}>把新属性<strong>浅合并</strong>到本地 <code>userProperties</code> 配置（同名键覆盖旧值）；仅当本次入参非空且合并后 <code>user_id</code> 是非空字符串或有限数字时，发送 <code>$user_profile_set</code> 事件（<code>priority: &apos;high&apos;</code> 立即触发批量发送）。详见「用户属性埋点」节。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>setGlobalProperties(globalProperties)</code></td>
                <td style={cellStyle}>把键值<strong>浅合并</strong>到 <code>globalProperties</code>，后续每个事件的 <code>properties</code> 都会先带上它们（当次 <code>track</code> 同名键覆盖全局值）。建议只放字符串/数字/布尔标量（如 <code>app_version</code>、<code>environment</code>、<code>channel</code>），不要放嵌套对象。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>setConfig(key, value)</code> / <code>getConfig(key, default?)</code></td>
                <td style={cellStyle}><code>key</code> 支持点路径嵌套读写（如 <code>&apos;globalProperties.channel&apos;</code>），屏蔽 <code>__proto__</code>/<code>constructor</code>/<code>prototype</code> 防污染。运行时修改<strong>即时生效</strong>的项包括：<code>debug</code>、<code>sampling</code>、<code>maskSensitiveData</code>、<code>respectDNT</code>、黑白名单、<code>transport</code>、<code>allowFallback</code>、<code>userProperties</code>、<code>globalProperties</code>（这些都是每次发送/采集时现读 config）。<strong>不生效</strong>的项：<code>batchSize</code>、<code>flushInterval</code>、<code>maxRetries</code>、<code>retryDelay</code>、<code>sendTimeout</code>——它们在 <code>DataSender</code> 构造时已拷贝成内部字段，只能在初始化参数里传。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>flush()</code></td>
                <td style={cellStyle}>手动触发一次异步发送，返回 Promise。<strong>每次只取队列前 <code>batchSize</code> 条发送一批</strong>，不会循环排空整个队列；队列积压时剩余部分等下一次定时器或再次调用。卸载时用的内部 <code>flushSync()</code> 才会循环全部排空。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>use(plugin, options?)</code></td>
                <td style={cellStyle}>注册插件到插件管理器（也可在初始化 <code>plugins</code> 数组配置）。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>getSession()</code> / <code>getPerformanceData()</code></td>
                <td style={cellStyle}>读取 SDK 内存中的会话信息对象 / 性能指标数据对象（注意落库的 <code>$session_id</code> 由服务端初次清洗生成，和这个前端 <code>session.id</code> 不是同一个值）。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>destroy()</code></td>
                <td style={cellStyle}>销毁实例：移除 window/document 事件监听、停止自动埋点并还原被 patch 的 <code>fetch</code> 与 <code>XMLHttpRequest</code>、清理定时器、销毁插件，置未初始化状态（调用后 <code>track</code> 不再生效，需重新 new）。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>getUserAgent()</code> / <code>getPageInfo()</code> 等</td>
                <td style={cellStyle}>便捷读取 UA、当前页面信息（title/url/path/search/hash/referrer）、屏幕尺寸、浏览器信息。</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3>自定义事件埋点（track）详细规范</h3>
        <pre><code>{`// 普通业务事件：默认入队，攒够 batchSize（默认 10）或到 flushInterval（默认 5s）发送
probeX.track('add_to_cart', {
  product_id: 'SKU-1001',
  quantity: 2,           // 若 quantity 列为 Int64 则传整数
  total_value: 398,      // 若可能有小数请确保建列为 float(Float64)
  $spm: 'SZZsKOvk.cr7Hcdf3.Y51M7lsf.ZI8C3p7r',
})

// 需要立即触发发送的关键事件：传 options.priority = 'high'
// 注意：options.immediate = true 在当前发送器代码里没有被读取，不会立即发送！
probeX.track('order_submit', {
  order_id: '202612230001',
  payment_method: 'alipay',
  total_amount: 39900,   // 以「分」为单位的整数，对应 Int64 列
}, { priority: 'high' })`}</code></pre>
        <ul>
          <li><strong>事件名</strong>：非空字符串，建议小写英文+下划线（如 <code>order_submit</code>、<code>product_view</code>）。不要用 <code>$</code> 前缀自定义事件名（<code>$</code> 前缀预留给系统事件，如用户属性专用事件 <code>$user_profile_set</code>；自动埋点本身用的事件名都是不带 <code>$</code> 的普通名称如 <code>page_view</code>、<code>click</code>）。事件名区分大小写。</li>
          <li><strong>事件重名与合并</strong>：SDK 不按事件名合并属性，每次 <code>track</code> 生成一条独立事件（独立 <code>$event_id</code> uuid、独立时间戳）。</li>
          <li><strong><code>globalProperties</code> 与 <code>track</code> 属性合并</strong>：<code>properties = { "{ ...globalProperties, ...脱敏后的当次properties }" }</code>，同名时<strong>当次 <code>track</code> 传的值覆盖全局值</strong>；然后 SDK 再补 <code>$page_id</code>/<code>$source_page_id</code>。注意 <code>maskSensitiveData</code> 只作用于当次传的 <code>properties</code>，<strong>放在 <code>globalProperties</code> 里的敏感键不会被这层脱敏</strong>。</li>
          <li><strong>已存在的公共参数不要塞进业务 properties</strong>：SDK 已经自动采集了 URL query 到 <code>webParams</code>（落库列 <code>$web_params</code>）、页面路径（<code>$web_pathname</code>）、站点域名（<code>$web_site</code>）、UTM 五个参数（<code>$utm_source</code> 等）、屏幕宽高、视口宽高、设备类型、语言、referrer、User-Agent、IP 等。业务指标和维度一律走 <code>track</code> 第二个参数 <code>properties</code>（源码注释明确要求业务指标走 <code>data</code>，不要占用公共参数上报）。</li>
        </ul>

        <h3>用户属性埋点（setUser）与「为什么事件分析搜不到 $user_profile_set」</h3>
        <pre><code>{`// 首次设置（必须带有效 user_id，否则不会触发上报）
probeX.setUser({
  user_id: '10001',
  nickname: '张三',               // 普通字符串 -> string 属性
  city: '上海',                   // -> string
  age: 28,                        // 整数 -> number 属性
  balance: 128.5,                 // 小数 -> float 属性
  is_vip: true,                   // -> boolean 属性
  registered_at: '2026-12-01',    // 符合 ISO 日期格式 -> date 属性（不要也传普通文本给同名属性）
})

// 后续更新：SDK 本地浅合并旧 userProperties 后整体打包上报
probeX.setUser({ city: '杭州' })`}</code></pre>
        <ul>
          <li><strong>发送机制</strong>：<code>setUser</code> 把属性合并到本地 <code>config.userProperties</code>（后续所有普通事件的 <code>rawData.user</code> 也会带上这些属性，但普通事件展开入库的是 <code>properties</code> 而非 <code>user</code>），仅当合并后存在有效 <code>user_id</code>（非空白字符串或有限数字）且本次入参非空时，发送事件名固定为 <code>$user_profile_set</code>、<code>priority: &apos;high&apos;</code> 的上报。</li>
          <li><strong><code>$user_profile_set</code> 不会进事件表</strong>：接收端识别到 <code>eventName === &apos;$user_profile_set&apos;</code> 后直接分流到用户属性处理分支（<code>saveUserProfile</code>），把 <code>rawData.user</code> 规范化写入 <code>users</code>（快照历史）和 <code>user_property_meta</code>（属性元数据）并返回，<strong>不会写入 <code>event_log</code> 或 <code>final_event_log</code></strong>。所以「事件管理」的「上报发现」里看不到它、「事件分析」里也搜不到 <code>$user_profile_set</code> 事件——这是正常设计，验证用户属性请去 <Link to="/guide/user-analysis/property">属性分析</Link> 或 <Link to="/guide/user-analysis/portrait">用户群画像分析</Link>（属性数据写库即生效，不等 T+1）。</li>
          <li><strong>哪些用户属性能存下来</strong>：初次清洗对 <code>rawData.user</code> 逐键处理：<code>boolean</code> → <code>boolean</code>；整数 number → <code>number</code>，非整数 number → <code>float</code>；符合 ISO 日期格式字符串（如 <code>YYYY-MM-DD</code> 或带时间的 ISO 格式）→ <code>date</code>，其它字符串 → <code>string</code>；<code>null</code> 原样存进快照但不写属性类型元数据；<strong>对象、数组、NaN/Infinity、空属性名会被直接丢弃</strong>。<code>user_id</code> 单独规范为去空格字符串写入 <code>profile_json.user_id</code>。详情口径见 <Link to="/guide/user-analysis/property">属性分析说明</Link>。</li>
          <li><strong>类型冲突与增量错觉</strong>：同一属性名不要今天传数字明天传字符串（会进不同属性类型族导致「类型冲突」而不可分析，整数与小数互传属同一数值族不冲突）。服务端每次存的是<strong>当次完整 profile 快照</strong>不跨次合并键；Web SDK 因本地缓存合并会带上本实例之前 set 过的键，但换浏览器/清缓存后没重新 set 的旧键在新快照里会缺失。</li>
          <li><strong>setUser 也会被过滤条件拦截</strong>：<code>setUser</code> 内部调的是同一个 <code>track(&apos;$user_profile_set&apos;, ...)</code>，同样受 <code>respectDNT</code>（默认 true 且浏览器开 DNT 时不发）、<code>sampling</code> 采样、<code>blacklistEvents</code>/<code>whitelistEvents</code> 黑白名单、URL 过滤影响。例如配置了非空 <code>whitelistEvents</code> 忘了把 <code>&apos;$user_profile_set&apos;</code> 加进去，用户属性会一条都发不出去！</li>
        </ul>

        <h3>SPM / SCM 点位编码与归因参数埋点</h3>
        <p>点位字典在「埋点管理」维护（<Link to="/guide/point-manage/basic-coding">基础编码管理</Link> 维护 SPM A 段业务线/站点，<Link to="/guide/point-manage/spm">SPM 管理</Link> 维护 B/C/D，<Link to="/guide/point-manage/scm">SCM 管理</Link> 维护 SCM A~D）。编码由后端生成，每段是一个 <strong>8 位随机大小写字母+数字串</strong>（如 <code>SZZsKOvk</code>）。</p>
        <ul>
          <li><strong>怎么传给 SDK</strong>：SDK <strong>不会自动从 DOM 属性（如 <code>data-spm</code>）或 URL 里提取 SPM/SCM</strong>。必须在调用 <code>track</code> 时通过 <code>properties</code> 显式传 <code>$spm</code> 和 <code>$scm</code>（也可以在固定页面上下文中放进 <code>globalProperties</code>，切换页面时更新，但要小心跨页残留）。</li>
          <li><strong>格式与空段占位</strong>：字符串用英文句点 <code>.</code> 分隔，最多 4 段，「位置即层级」：第 1 段对应层级 1（A），第 2 段对应 B，第 3 段对应 C，第 4 段对应 D。<strong>中间某段为空时句点不能省</strong>（如 <code>A..C.</code>、<code>A...D</code>），初次清洗用 <code>split(&apos;.&apos;)</code> 按下标取段，空段跳过查库。树上只有部分层级编码时，给到已定义的最深祖先即可（例如只到 C：<code>A.B.C</code>）。</li>
          <li><strong>服务端自动补全名称</strong>：初次清洗拿各段 <code>code</code> 和上一级 <code>parentCode</code>（第 2 段及以上校验父级编码匹配）去 MySQL <code>tracking_node</code> 查名称和描述，填入 <code>$spm_a</code>、<code>$spm_a_description</code>、<code>$spm_b</code>…<code>$spm_d</code> 以及对应的 <code>$scm_*</code> 列；查不到或编码不存在时这些名称列为空字符串 <code>&apos;&apos;</code>，但完整编码仍保留在 <code>$spm</code>/<code>$scm</code> 列中。所以「管理页建了节点」和「数据里出现名称」之间必须靠上报时传对编码串打通。</li>
          <li><strong>与归因分析联动</strong>：<code>page_view</code> 事件只要携带非空 <code>$spm</code> 或 <code>$scm</code>（非空白字符串），SDK 会自动补上 <code>$is_attribution_event = true</code> 和 <code>$target_page_id = 当前 $page_id</code>（业务已显式传值则不覆盖）。最终清洗会把这些归因事件及扩展参数处理进归因数据，供「归因分析」使用。非 <code>page_view</code> 事件 SDK 不主动加 <code>$is_attribution_event</code>（列默认 false）。</li>
          <li><strong>扩展归因参数 <code>$ex_attribution_params</code></strong>：业务可以传<strong>非空普通对象</strong>（如 <code>{ "{ campaign_id: 'C1' }" }</code>），SDK 发送前自动 <code>JSON.stringify</code> 成字符串写入同名列（ClickHouse 列类型为 <code>String</code>，存 JSON 文本）。传字符串则原样透传；传空串、<code>null</code>、空对象 <code>{ "{}" }</code>、空数组 <code>[]</code>、数字/布尔或循环引用对象时 SDK 会删除该字段不上报。</li>
        </ul>
        <pre><code>{`// 点位编码示例（演示格式；真实编码请在 SPM/SCM 管理页复制或用常量集中管理）
const spm = ['SZZsKOvk', 'cr7Hcdf3', 'Y51M7lsf', 'ZI8C3p7r'].join('.')
const scm = ['abc12345', 'def67890', 'ghi13579', 'jkl24680'].join('.')
probeX.track('product_click', {
  product_id: 'SKU-1001',
  $spm: spm,
  $scm: scm,
  $ex_attribution_params: { channel_plan: 'spring_sale' },
})`}</code></pre>
        <p style={{ fontSize: 13 }}>（提示：上面代码仅为演示拼接方式；实际项目强烈建议像 <code>apps/ecommerce-demo/src/utils/trackingPoints.ts</code> 那样<strong>把点位 code 集中定义成常量树</strong>，业务代码引用常量而禁止写散落的裸字符串。仓库内完整参考：<code>trackingPoints.ts</code>、<code>probeX.ts</code>、<code>ProductListPage.tsx</code> 等。）</p>

        <h3>UTM 渠道参数埋点</h3>
        <ul>
          <li>SDK 发送每条事件时自动从<strong>当前页面 URL 的 <code>location.search</code></strong> 用 <code>URLSearchParams</code> 读取 <code>utm_source</code>、<code>utm_medium</code>、<code>utm_campaign</code>、<code>utm_term</code>、<code>utm_content</code> 五个 query 参数，分别映射到 <code>$utm_source</code>～<code>$utm_content</code> 列（取不到则为空字符串 <code>&apos;&apos;</code>）。无需手动传 UTM，也不建议把 UTM 放到自定义 <code>properties</code> 里。</li>
          <li><strong>SPM 路由 / hash 路由注意</strong>：读取的是 <code>window.location.search</code>。如果站点把 query 放在 <code>#</code> 后面（hash 路由 <code>#/page?utm_source=xx</code>），<code>location.search</code> 为空，SDK 就读不到 UTM！请确保投放落地链接把 <code>utm_*</code> 放在 <code>#</code> 之前的标准 query 位置。</li>
          <li><strong>服务端会话级 UTM 回填与切 session</strong>：初次清洗按 <code>$device_id</code> 在 Redis 缓存 UTM 信息（TTL 40 分钟）。规则：无缓存（新设备）开新 session；距上次事件超过 <strong>30 分钟</strong>开新 session；本次携带了非空 UTM 且与上次缓存的 UTM 有差异时也开新 session（避免把两次不同投放合并到一个会话）；未带新 UTM 的普通事件会沿用缓存中的 UTM 值回填（不会因为只有落地页带 UTM 就丢掉后续页事件的渠道归属）。服务端缓存 TTL 到期（40 分钟无事件）会按新会话重新以当次 UTM（可能为空）初始化。</li>
          <li>上报后 UTM 取值会先进入 <code>event_log</code>，再在每天凌晨定时任务或「UTM 管理」手动「同步统计」后出现在「UTM 管理」列表里，供「UTM 分析」筛选。详见 <Link to="/guide/point-manage/utm">UTM 管理说明</Link> 与 <Link to="/guide/data-analysis/utm">UTM 分析说明</Link>。</li>
        </ul>

        <h3>自动埋点事件清单与开关</h3>
        <p><code>autoTrack</code>（默认 <code>true</code>）控制是否启动 <code>AutoTracker</code>（上面那组 click/scroll/form/heartbeat/error 等监听器）。但注意：<strong>首屏 <code>page_view</code>、<code>page_stay</code>、<code>page_hide</code>、<code>page_show</code> 这四件事在 <code>ProbeX</code> 类自身的 <code>init()</code> 和全局监听里，不完全受 <code>autoTrack</code> 关闭影响</strong>：</p>
        <ul>
          <li><code>page_view</code>：由 <code>autoTrackPageView</code>（默认 true）单独控制，不受 <code>autoTrack</code> 影响；切换路径不会自动重发。</li>
          <li><code>page_stay</code>：只要调用了 <code>setupBeforeUnload</code>（在 <code>init()</code> 里<strong>无条件注册</strong> <code>pagehide</code> 监听），页面隐藏卸载（<code>pagehide</code>）时就会发一条 <code>page_stay</code>（属性 <code>stay_time</code>：从实例创建起算的毫秒数、<code>page_url</code>、<code>page_path</code>）并执行同步发送——即使 <code>autoTrack: false</code> 也会发！</li>
          <li><code>page_hide</code> / <code>page_show</code>：同样在 <code>init()</code> 里<strong>无条件注册</strong> <code>visibilitychange</code> 监听。切到后台隐藏时发 <code>page_hide</code>（<code>page_url</code>、<code>page_path</code>）；再切回可见且之前记录过隐藏时间时发 <code>page_show</code>（<code>hidden_duration</code> 隐藏时长毫秒、<code>page_url</code>），<strong>不受任何开关控制</strong>（但仍受采样/黑白名单/DNT/URL 过滤影响）。</li>
        </ul>
        <p><code>AutoTracker</code> 启动后产生的事件如下（它们都通过 <code>collector.collectEvent</code> → 发出 <code>window</code> 自定义事件 <code>probe-x-event</code> → 由 <code>ProbeX</code> 监听转发给 <code>DataSender</code>，所以同样受采样/黑白名单/DNT 约束）：</p>
        <div role="region" aria-label="自动埋点事件表" tabIndex={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 16, fontSize: 14 }}>
            <thead>
              <tr>
                <th style={cellStyle}>事件名</th>
                <th style={cellStyle}>开关与默认值</th>
                <th style={cellStyle}>触发时机与主要属性</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={cellStyle}><code>click</code></td>
                <td style={cellStyle}><code>autoTrack</code> + <code>autoTrackClick</code>（均默认 true）</td>
                <td style={cellStyle}>document 捕获阶段监听所有点击（包括点页面空白处）。属性含 <code>element_type</code>、<code>element_id</code>、<code>element_class</code>、<code>element_text</code>、<code>element_href</code>、<code>element_src</code>、<code>element_tag</code>、<code>element_xpath</code>、<code>element_selector</code> 等 DOM 描述及坐标与修饰键。<strong>注意</strong>：上报时 <code>element_id</code> 还会被提取到内置字段（最终写 <code>$element_id</code> 列）。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>scroll</code></td>
                <td style={cellStyle}><code>autoTrack</code> + <code>autoTrackScroll</code>（默认 true）</td>
                <td style={cellStyle}>窗口滚动，<strong>100ms 节流</strong>（距上次触发不足 100ms 忽略）。含 <code>scroll_x</code>、<code>scroll_y</code>、<code>scroll_percentage</code>、视口/文档宽高、<code>scroll_direction</code>、<code>scroll_speed</code>。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>form_submit</code> / <code>form_field_change</code> / <code>form_field_focus</code></td>
                <td style={cellStyle}><code>autoTrack</code> + <code>autoTrackForm</code>（默认 true）</td>
                <td style={cellStyle}>表单提交、字段值变化、字段获得焦点。含表单/字段的 id、name、class、type、placeholder 等；<code>field_value</code> 经内部密码类字段遮蔽处理。<code>form_submit</code> 里的 <code>form_fields</code> 是数组对象结构——未建对应类型列时不会落成业务标量列，且提交密码框脱敏规则另见代码。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>hash_change</code></td>
                <td style={cellStyle}><code>autoTrack</code> + <code>autoTrackHashChange</code>（默认 true）</td>
                <td style={cellStyle}>浏览器 <code>hashchange</code> 事件（不含 history.pushState 改 path）。含 <code>old_hash</code>、<code>new_hash</code>、<code>page_url</code>、<code>page_path</code>。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>page_unload</code></td>
                <td style={cellStyle}><code>autoTrack</code> + <code>autoTrackUnload</code>（默认 true）</td>
                <td style={cellStyle}>同样监听 <code>pagehide</code>，含 <code>session_duration</code>、<code>page_stay_time</code> 等。<strong>默认配置下离开页面时会同时产生 <code>page_unload</code>（AutoTracker）和 <code>page_stay</code>（ProbeX 类自身）两条事件</strong>，不是重复 bug，可按需关掉一个。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>javascript_error</code> / <code>unhandled_promise_rejection</code> / <code>resource_error</code></td>
                <td style={cellStyle}><code>autoTrack</code> + <code>enableErrorTracking</code>（默认 true）</td>
                <td style={cellStyle}>分别监听 window <code>error</code>、<code>unhandledrejection</code>、捕获阶段的资源加载失败事件。上报 <code>error_message</code>、<code>error_stack</code>、<code>resource_src</code> 等。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>page_performance</code> / <code>lcp_measurement</code></td>
                <td style={cellStyle}><code>autoTrack</code> + <code>enablePerformanceTracking</code>（默认 true）</td>
                <td style={cellStyle}>页面 <code>load</code> 后发一次 <code>page_performance</code>；支持 PerformanceObserver 的浏览器在 LCP 指标回调时发 <code>lcp_measurement</code>。此外开启性能开关时每个事件对象内部还附带 <code>performance</code> 字段（在 <code>rawData.performance</code>，不在业务 <code>data</code> 列里）。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>heartbeat</code></td>
                <td style={cellStyle}><code>autoTrack</code> + <code>enableHeartbeat</code>（默认 true，<code>heartbeatInterval</code> 默认 <code>30000</code> ms）</td>
                <td style={cellStyle}>每 30 秒发一次（只在定时器触发时产生，页面隐藏时浏览器节流会影响实际间隔）。含 <code>page_visibility</code>、<code>online_status</code>、时区等。<strong>心跳事件量很大</strong>（每小时每在线页约 120 条），不需要做在线心跳统计的业务建议显式 <code>enableHeartbeat: false</code>。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>dom_change</code></td>
                <td style={cellStyle}>只要 <code>autoTrack: true</code> 就启动（无独立关闭开关）</td>
                <td style={cellStyle}><code>MutationObserver</code> 监听 <code>document.body</code> 子树节点增删（<code>childList</code>），<strong>没有节流</strong>：每次回调有增删节点就发一条 <code>dom_change</code>（含变更次数、增删节点数）。频繁局部渲染的 SPA 页面可能产生大量该事件。不需要时在初始化关闭 <code>autoTrack</code>（改用纯手动埋点）或利用 <code>blacklistEvents: [&apos;dom_change&apos;]</code> 屏蔽（推荐，黑名单在采集入口直接拦截，最干净）。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>viewport_change</code></td>
                <td style={cellStyle}>只要 <code>autoTrack: true</code> 就启动</td>
                <td style={cellStyle}>窗口 <code>resize</code>，300ms 防抖后发送窗口/屏幕宽高与像素比。同样可用 <code>blacklistEvents</code> 屏蔽。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>element_visibility</code></td>
                <td style={cellStyle}>只要 <code>autoTrack: true</code> 就启动</td>
                <td style={cellStyle}>仅对带有 <strong><code>data-track-visibility</code></strong> 属性的 DOM 元素挂 <code>IntersectionObserver</code>（阈值 0 / 0.25 / 0.5 / 0.75 / 1）。普通元素不会触发；可以给需要监测曝光的元素加上 <code>data-track-visibility</code> 属性自动曝光（也可选择手动埋点自己控制去重）。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>network_request</code> / <code>network_error</code></td>
                <td style={cellStyle}><code>enableNetworkTracking</code>（<strong>默认 false</strong>）</td>
                <td style={cellStyle}>开启后会 patch 全局 <code>fetch</code> 和 <code>XMLHttpRequest</code> 拦截业务请求监控，可能影响宿主请求栈或与前端自身监控冲突，非必要保持关闭（<code>destroy()</code> 时会还原 patch）。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>resource_load</code></td>
                <td style={cellStyle}><code>enableResourceTracking</code>（<strong>默认 false</strong>）</td>
                <td style={cellStyle}>PerformanceObserver 资源加载监控，默认关闭。</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p><strong>推荐最小化自动埋点配置</strong>：为了控制数据量和成本，业务做精细化手动埋点 + SPM/SCM 归因时，建议初始化显式传：<code>autoTrack: false, autoTrackPageView: false</code>（彻底关掉 AutoTracker 整组监听器，只保留手动 <code>track</code>；注意 <code>page_stay</code>/<code>page_hide</code>/<code>page_show</code> 仍在类自身监听里，不需要它们可用 <code>blacklistEvents: [&apos;page_stay&apos;, &apos;page_hide&apos;, &apos;page_show&apos;]</code> 精准屏蔽，同时黑名单里无需拦截 <code>page_view</code> 和 <code>$user_profile_set</code>）。</p>

        <h3>配置项速查表（默认值均来自源码 ConfigManager）</h3>
        <div role="region" aria-label="SDK配置默认值表" tabIndex={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 16, fontSize: 14 }}>
            <thead>
              <tr>
                <th style={cellStyle}>分组</th>
                <th style={cellStyle}>配置项与默认值</th>
                <th style={cellStyle}>校验与行为说明</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={cellStyle}>基础</td>
                <td style={cellStyle}><code>apiUrl: &apos;http://localhost:3000/point/report&apos;</code>（默认端口 3000 不是当前接收服务默认端口 8104，必须改）<br /><code>appId: &apos;&apos;</code>（必须显式填非空字符串）<br /><code>debug: false</code></td>
                <td style={cellStyle}>构造时 <code>validate()</code> 校验不通过只 <code>console.warn</code> 不阻断实例创建；但若 <code>apiUrl</code> 或 <code>appId</code> 为空，<code>sendBatchSync</code> 等发送函数直接静默 return 不发数据。<code>apiUrl</code> 要求能被 <code>new URL()</code> 解析（建议写完整 <code>http://</code> / <code>https://</code> 绝对地址）。<code>debug</code> 开启后打印发送成功等日志（压缩版 UMD 因 <code>drop_console</code> 不会输出）。</td>
              </tr>
              <tr>
                <td style={cellStyle}>批量与重试</td>
                <td style={cellStyle}><code>batchSize: 10</code>、<code>flushInterval: 5000</code>、<code>maxRetries: 3</code>、<code>retryDelay: 1000</code>、<code>sendTimeout: 10000</code>、<code>transport: &apos;beacon&apos;</code>、<code>allowFallback: true</code></td>
                <td style={cellStyle}>队列长度 ≥ <code>batchSize</code> 或事件 <code>priority === &apos;high&apos;</code> 立即触发 <code>flush()</code>；定时器按 <code>flushInterval</code> 触发。校验范围：<code>batchSize ≥ 1</code>、<code>flushInterval ≥ 1000</code>、<code>sendTimeout ≥ 1000</code>、<code>maxRetries ≥ 0</code>、<code>retryDelay ≥ 0</code>。重试等待时间为 <code>retryDelay × 当前第几次重试</code>（如 1s、2s、3s），超限后放弃该批并打印错误。以上发送参数只在构造时读取一次。</td>
              </tr>
              <tr>
                <td style={cellStyle}>过滤与采样</td>
                <td style={cellStyle}><code>sampling: 1.0</code>、<code>blacklistEvents: []</code>、<code>whitelistEvents: []</code>、<code>blacklistUrls: []</code>、<code>whitelistUrls: []</code></td>
                <td style={cellStyle}><code>sampling</code> 范围 <code>0～1</code>，是<strong>每条事件独立 <code>Math.random() &lt; sampling</code> 随机抽样</strong>（非按用户固定抽样！会影响漏斗/留存路径连续性，慎用于转化分析）。黑名单优先于白名单；白名单非空时必须命中才放行。URL 过滤针对 <code>window.location.href</code>：字符串用 <code>includes</code> 子串匹配，正则用 <code>test</code>。全部在 <code>collectEvent</code> 内对所有事件（含 <code>setUser</code> 和 <code>page_view</code>）生效。</td>
              </tr>
              <tr>
                <td style={cellStyle}>隐私</td>
                <td style={cellStyle}><code>respectDNT: true</code>、<code>maskSensitiveData: true</code>、<code>anonymizeIP: false</code></td>
                <td style={cellStyle}>浏览器开启 Do Not Track（<code>navigator.doNotTrack</code> 等为 <code>&apos;1&apos;</code> 或 <code>&apos;yes&apos;</code>）且 <code>respectDNT: true</code> 时，<strong>所有事件在采集入口直接丢弃（返回 null），不发任何网络请求</strong>，也不报错。前端 <code>getClientIP()</code> 固定返回空串，客户端 IP 由接收端从请求头 <code>x-forwarded-for</code>/<code>x-real-ip</code>/socket 解析。</td>
              </tr>
              <tr>
                <td style={cellStyle}>本地存储</td>
                <td style={cellStyle}><code>storageType: &apos;localStorage&apos;</code>、<code>maxStorageSize: 1000</code>、<code>storagePrefix: &apos;probe_x_&apos;</code></td>
                <td style={cellStyle}><code>storageType</code> 可选 <code>localStorage</code> / <code>sessionStorage</code> / <code>memory</code>。<strong>发送队列本身在内存数组里</strong>，刷新页面后未发出的队列依赖 <code>pagehide</code> 时 <code>flushSync</code> 抢救；这里的 storage 是 collector 额外保存的历史事件记录（供 <code>getAllEvents()</code> 调试读取）和 <code>device_id</code> 存储。设备 ID 存于 localStorage 键 <code>&lt;storagePrefix&gt;device_id</code>（默认 <code>probe_x_device_id</code>，UUIDv4）；若 localStorage 被禁用抛异常，每次获取 <code>deviceId</code> 都会现场生成新 UUID（同一页面不同事件 deviceId 会变化！）。</td>
              </tr>
              <tr>
                <td style={cellStyle}>预留/部分实现项</td>
                <td style={cellStyle}><code>enableCompression</code>、<code>compressionType</code>、<code>enableHeatmap</code>、<code>enableSessionReplay</code>、<code>anonymizeIP</code></td>
                <td style={cellStyle}>类型或默认配置中声明了键，但在当前发送器主流程里并未实现对应压缩、加密或上报逻辑（TrackOptions 里的 <code>compress</code>、<code>encrypt</code>、<code>immediate</code> 同理未接入发送器判断）。接入时不要把数据完整性寄托在这些开关上。</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3>发送方式、降级链与断网重试细节</h3>
        <ul>
          <li><strong>默认 <code>transport: &apos;beacon&apos;</code></strong>：常规批量发送用 <code>navigator.sendBeacon(apiUrl, new Blob([JSON.stringify(payload)], { "{ type: 'application/json' }" }))</code>。它是 <code>fire-and-forget</code> 模式——浏览器只要返回 <code>true</code>（已接收交给浏览器后台发送）SDK 就认为成功并从队列移除，<strong>读不到 HTTP 状态码与响应体，也不会因服务端 500 或业务失败而重试</strong>。当 <code>sendBeacon</code> 不存在、抛异常或返回 <code>false</code> 且 <code>allowFallback: true</code> 时，按 <code>gif（URL 不超限时）→ fetch → XHR → gif</code> 链降级。</li>
          <li><strong><code>transport: &apos;fetch&apos;</code></strong>：走 <code>fetch → XMLHttpRequest → gif</code> 链（fetch 带 <code>AbortController</code> 超时 <code>sendTimeout</code>）。能感知 HTTP 非 2xx 或网络失败并进入 <code>maxRetries</code> 重试（重试时同一批事件的 <code>$event_id</code> 不变，服务端初次清洗 Redis <code>SET NX</code> 24 小时幂等键保证重复投递不会重复入库）。</li>
          <li><strong>联调排障时强烈建议临时设 <code>transport: &apos;fetch&apos;</code></strong>：这样在浏览器 DevTools Network 面板里能直接看到每次 POST 的状态码和响应 JSON（beacon 模式下浏览器常只显示一条 <code>ping</code>/<code>beacon</code> 请求且看不到响应体）。</li>
          <li><strong>接收端部分失败响应</strong>：接收服务 <code>POST /point/report</code> 对批量 <code>events</code> 用 <code>Promise.allSettled</code> 逐条隔离处理；只要有任何一条校验或投递失败（例如缺 <code>eventName</code>、或 <code>user_id</code> 非数字导致后续环节异常），会抛出汇总错误（<code>部分事件上报失败 (x/y)...</code>）返回非成功响应。用 fetch 模式开发时能立刻看到这个报错。</li>
          <li><strong>gif 模式</strong>：把数据编码拼到 URL query <code>data</code> 参数请求 <code>/track.gif</code>，服务端总是返回 1×1 透明像素 GIF（即使解析失败也不给前端报错）。URL 有长度上限，且超长或失败时若 <code>allowFallback: false</code> 只发一条不含业务事件的最小信息摘要（等于业务数据丢失）。仅作为兼容性兜底，不建议主动选用。</li>
          <li><strong>接收端幂等与去重</strong>：每条事件带唯一 <code>$event_id</code>（uuid）。初次清洗写入 <code>event_log</code> 前用 Redis <code>SET NX EX 86400</code> 去重（键 <code>dedup:event:&lt;$event_id&gt;</code>，24 小时），重复事件直接丢弃并视为该 offset 已处理；最终清洗写 <code>final_event_log</code> 前还会查该会话已落库的 <code>$event_id</code> 集合过滤。所以网络重试、刷新重发同一事件是安全的，不会重复计数。</li>
          <li><strong>接收端校验字段</strong>：接收服务单条事件校验 <code>eventName</code>（非空字符串）、<code>webSite</code>（非空字符串）、<code>deviceId</code>（非空字符串）必填。SDK 自动填 <code>webSite = window.location.hostname</code>（非空域名正常，极端无 hostname 环境会失败）、<code>deviceId = getDeviceId()</code>。跨域方面接收服务已配置 <code>origin: true, credentials: true</code> 反射来源并允许凭据（兼容 sendBeacon 的 include 凭据模式），且上报接口免登录 token（不要依赖 Cookie 做上报身份认证）。</li>
        </ul>

        <h3>上报协议与字段映射（自研其它端 SDK 时对照）</h3>
        <p>向接收服务 <code>POST &lt;apiUrl&gt;</code>（如 <code>http://host:8104/point/report</code>，<code>Content-Type: application/json</code>）发送批量结构：</p>
        <pre><code>{`{
  "appId": "my-app",
  "timestamp": 1766450000000,
  "batchId": "batch-uuid",
  "sdk": { "name": "probe-x-web-sdk", "version": "2.0.0" },
  "events": [
    {
      "$event_id": "uuid-每条唯一-重试保持不变",
      "eventName": "product_click",
      "logTime": "2026-12-23T10:00:00.000Z",
      "webSite": "shop.example.com",
      "webPathname": "/product/1001",
      "webParams": "utm_source=wechat",
      "deviceId": "设备UUID-必须非空字符串",
      "uid": 10001,
      "referrer": "",
      "utmSource": "wechat",
      "utmMedium": "social",
      "utmCampaign": "spring",
      "screenWidth": 1920,
      "screenHeight": 1080,
      "pixelRatio": 2,
      "device": "desktop",
      "language": "zh-CN",
      "data": {
        "product_id": "SKU-1001",
        "quantity": 2,
        "$spm": "SZZsKOvk.cr7Hcdf3.Y51M7lsf.ZI8C3p7r"
      },
      "rawData": { "user": { "user_id": "10001" } },
      "source": "web-sdk"
    }
  ]
}`}</code></pre>
        <ul>
          <li><code>appId</code> 在批量顶层给出（单条 <code>event.appId</code> 缺省时用顶层 <code>appId</code>）。接收端转成事件记录的 <code>app_id</code>。</li>
          <li>业务属性放在 <code>data</code>（对象）里，接收端会把 <code>data</code> 平铺展开到事件顶层（位于内置 <code>$*</code> 字段之后，所以 <code>data</code> 里的键别撞内置名）。</li>
          <li><code>uid</code> 必须是<strong>非负整数或可解析为非负整数的字符串</strong>（UInt64 约束），不要传 <code>-1</code>、<code>null</code> 或非数字；不传 <code>uid</code> 字段时接收端 <code>data.uid || -1</code> 也会补成 <code>-1</code>——所以服务端直发协议同样必须给合法数字 <code>uid</code>。</li>
          <li>落库的 <code>$service_time</code> 由接收服务写为<strong>服务端当前接收时间</strong>（不是客户端传的 <code>serviceTime</code>），<code>$log_time</code> 取客户端 <code>logTime</code>。设备端时钟不准不影响分析日期归属（按服务端时间），但会影响 <code>$log_time</code> 字段。</li>
          <li><code>setUser</code> 专用事件（<code>eventName: &apos;$user_profile_set&apos;</code>）走同一上报地址，用户属性对象放在该条 <code>rawData.user</code> 中（<code>rawData.user.user_id</code> 必填，非空字符串或有限数字），业务 <code>data</code> 可传空对象。</li>
        </ul>

        <h3>埋点上线前后自测清单（推荐按顺序做）</h3>
        <ol>
          <li><strong>准备环境与权限</strong>：确认接收服务 <code>receiving-point-service</code> 地址可达、<code>appId</code> 已定；账号具备 <code>property:create</code>（建事件属性列）、<code>event:create</code>（注册发现的事件）、<code>spm:create</code>/<code>spm:update</code>（建点位字典）或全局管理员权限。</li>
          <li><strong>先建自定义属性列</strong>：在浏览器外（如 Apifox/Postman/curl 带 token）或管理端调 <code>POST /api/property/create</code> 把你计划埋的所有自定义业务属性建好（核对 <code>propertyType</code>，<code>number</code> 只放整数，小数用 <code>float</code>，暂别用 <code>date</code>）。在「埋点管理 → 属性管理」确认能看到（默认列表只显示业务属性，勾上「展示公参」可看公共属性）。</li>
          <li><strong>配好 SDK 并打开调试</strong>：开发环境设 <code>debug: true</code>、<code>transport: &apos;fetch&apos;</code>（方便看响应体）、<code>respectDNT: false</code>（避免本机浏览器 DNT 拦截）；若用自动埋点注意把 <code>dom_change</code>/<code>heartbeat</code> 等不需要的事件加进 <code>blacklistEvents</code> 降噪。</li>
          <li><strong>检查 Device/Network</strong>：触发事件后看发往 <code>/point/report</code> 的 POST 请求：确认返回 HTTP 200 且业务 <code>code: 200</code>（响应体无「部分事件上报失败」）；在请求 payload 的 <code>events[i]</code> 里确认 <code>uid</code> 是正整数、<code>appId</code> 正确、<code>data</code> 里的自定义字段<strong>没有被替换成 <code>&quot;***&quot;</code></strong>（若变成 <code>***</code> 就是踩了敏感词脱敏）、<code>$spm</code> 段位正确。</li>
          <li><strong>验证初步清洗入库（约 10～30 秒）</strong>：打开 <Link to="/guide/point-manage/event">埋点管理 → 事件管理</Link>（或刷新列表）看「上报发现」里是否出现你的新事件名（查 <code>event_log</code> 近 7 天数据，不依赖最终清洗）。对「上报发现」事件可点「补充信息」填别名与描述注册为「已配置」（需 <code>event:create</code> 权限）。</li>
          <li><strong>验证用户属性入库</strong>：调用 <code>setUser</code> 后立刻去 <Link to="/guide/user-analysis/property">属性分析</Link>，选「去重数」或按属性分组查你的属性（或直接查 <code>user_id</code> 维度筛选你的测试用户），确认属性快照已更新且无类型冲突（属性表写入无 T+1）。</li>
          <li><strong>验证最终清洗与分析</strong>：今天产生的数据需等到明天最终清洗（或次日在「通用设置」手动对昨天日期「立即清洗」）进入 <code>final_event_log</code> 后，才能在「事件分析」按自定义属性维度/筛选查询到。当天就想验证分析 SQL 效果，只能挑库中已有历史日期的事件验证配置，或确认环境有清洗今天的非标准任务（注意系统设计上不允许清洗今天切片，见 <Link to="/guide/system-config/general">通用设置说明</Link>）。</li>
          <li><strong>上线前恢复生产参数</strong>：关闭 <code>debug</code>，按需改回 <code>transport: &apos;beacon&apos;</code>，复核 <code>autoTrack</code> 范围、采样率（转化类建议保持 <code>1.0</code> 全量）、DNT 策略和隐私合规要求。</li>
        </ol>

        <h3>常见问题（FAQ）</h3>
        <ul>
          <li><strong>控制台看到「发送成功」或 Network 有请求，为什么分析里一条数据都没有？</strong>按四层漏斗排查：① 请求本身是否返回业务成功（默认 beacon 模式看不到失败响应，先用 <code>transport: &apos;fetch&apos;</code> 复测）；② 是否设了纯数字正整数 <code>user_id</code>（<code>uid=-1</code> 会导致 ClickHouse 整批插入失败，连累整批丢弃重试）；③ 自定义属性是否没建列（事件在但属性空）或被脱敏成 <code>***</code>；④ 你查的是「事件分析」（查 <code>final_event_log</code>，T+1 只洗昨天以前）而数据才刚发——先去「事件管理」看 <code>event_log</code> 是否已收到。</li>
          <li><strong>为什么某条用户属性设置后没生效？</strong><code>setUser</code> 合并后的 <code>user_id</code> 无效时不会发 <code>$user_profile_set</code>（只存在本地内存）；检查是否配置了 <code>whitelistEvents</code> 没包含 <code>&apos;$user_profile_set&apos;</code>、是否设了 <code>sampling &lt; 1</code> 被随机抽掉、浏览器是否开了 DNT（默认 <code>respectDNT: true</code>）、是否传了数组/嵌套对象（初次清洗直接丢弃非四种标量类型）。</li>
          <li><strong>为什么同一个用户每次事件的 <code>device_id</code> 都不一样？</strong>通常是浏览器隐私模式/禁用第三方或站点存储导致 <code>localStorage</code> 读写抛异常：SDK 的 <code>getDeviceId()</code> 在 catch 分支每次都会新生成一个 UUID（不做内存缓存）。隐私存储受限环境下 <code>device_id</code> 不稳定，连带服务端按 <code>device_id</code> 计算的会话切割和「设备活跃用户」口径都会失真。</li>
          <li><strong>为什么页面路由切换了，只有首屏一条 <code>page_view</code>？</strong>SPA 的 <code>pushState</code> 切换不在 SDK 自动 <code>page_view</code> 范围内，请设 <code>autoTrackPageView: false</code> 后在路由钩子手动 <code>track(&apos;page_view&apos;, ...)</code>。</li>
          <li><strong>为什么 DOM 里改了结构就多了一大堆 <code>dom_change</code> 事件？</strong><code>autoTrack: true</code> 时 SDK 无条件启动了 <code>MutationObserver</code> 子树监听且无节流，也没有单独开关。可用 <code>blacklistEvents: [&apos;dom_change&apos;, &apos;viewport_change&apos;]</code> 在采集入口屏蔽（黑名单对自动和手动同名事件同样生效）。</li>
          <li><strong><code>track</code> 传 <code>immediate: true</code> 为什么不立即发？</strong>发送器只检查 <code>priority === &apos;high&apos;</code> 和队列长度是否达到 <code>batchSize</code>，未读取 <code>immediate</code>。请改用 <code>track(name, props, { "{ priority: 'high' }" })</code>。</li>
          <li><strong>埋点属性里存了 JSON 字符串后，在事件分析里怎么筛选？</strong>建议业务侧直接拆成扁平的标量属性列（如 <code>pay_type</code>、<code>order_status</code>）上报并分别 <code>property/create</code> 建列，这样事件分析的等于/包含/正则/维度分组都能直接用。整段 JSON 字符串列也可以用「匹配正则」或「包含」筛选，但不适合作为精确分组维度。</li>
        </ul>

        <div className={styles.scenarioBox}>
          <h4>仓库内完整参考示例（电商 demo）</h4>
          <p>想直接跑起来看真实上报效果，可参考仓库自带电商演示站 <code>apps/ecommerce-demo</code>：</p>
          <ul>
            <li><code>apps/ecommerce-demo/src/utils/probeX.ts</code>：单例初始化（demo 默认 <code>apiUrl</code> 为 <code>http://localhost:8104/point/report</code>、<code>appId</code> 为 <code>&apos;ecommerce-demo&apos;</code>、<code>autoTrackPageView: false</code>），以及手动封装的 <code>trackPageView</code>、<code>trackProductClick</code>、<code>trackPurchase</code> 等业务函数。</li>
            <li><code>apps/ecommerce-demo/src/utils/trackingPoints.ts</code>：SPM/SCM 各层 <code>code</code> 常量树与点分拼接规范（含空段保留句点占位 <code>A..C.</code> 的约定），业务引用常量而不写裸编码。</li>
            <li>各业务页面（如 <code>ProductListPage.tsx</code>、<code>CheckoutPage.tsx</code>、<code>OrderDetailPage.tsx</code>）演示了页面挂载时调用 <code>trackPageView</code> 传 SPM/SCM 的完整做法。把 demo 跑起来后，就能在「事件管理 → 上报发现」看到 <code>product_click</code>、<code>add_to_cart</code>、<code>purchase</code> 等真实事件进入 <code>event_log</code>。</li>
          </ul>
        </div>
      </div>
    </Card>
  )
}

export default WebSdkGuide
