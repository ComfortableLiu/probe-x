import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function UtmManageGuide() {
  return (
    <Card>
      <GuideHeader title="UTM 管理说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「UTM 管理」（路由 <code>/point-manage/utm</code>，左侧菜单「埋点管理 → UTM 管理」，页内标题「UTM 管理」）用来维护埋点上报中出现过的 <strong>UTM 参数取值字典和累计统计</strong>。系统会把事件数据里出现过的 UTM 取值按维度自动汇总成条目，你可以在这里：</p>
        <ul>
          <li>给难认的英文投放标识起中文<strong>别名</strong>、写<strong>描述</strong>，方便业务同学在「UTM 分析」筛选时下拉识别。</li>
          <li>对误报、拼写错误、测试或废弃的 UTM 取值做<strong>软删除</strong>——删除后后续统计不再计入它，「UTM 分析」也会忽略它；需要时可在「已删除 UTM」页签里恢复。</li>
          <li>手动「同步统计」补跑游标后的增量或做首次全量初始化；对单条「重新统计」覆盖重算累计值；查看「统计截止」游标日期。</li>
        </ul>
        <p>它跟「数据分析 → UTM 分析」（<code>/data-analysis/utm</code>）不同：这里是字典与维护页，<Link to="/guide/data-analysis/utm">UTM 分析</Link> 才是看渠道维度报表的地方。</p>

        <h3>统计来源、游标与自动任务口径</h3>
        <ul>
          <li><strong>取值从哪来</strong>：统计 SQL 扫的是 ClickHouse <strong>初步事件表 <code>event_log</code></strong>（不是最终清洗表 <code>final_event_log</code>，也不等 T+1 最终清洗），把 5 个 UTM 列 <code>$utm_source</code>、<code>$utm_medium</code>、<code>$utm_campaign</code>、<code>$utm_term</code>、<code>$utm_content</code> 用 <code>ARRAY JOIN</code> 展开成 <code>(维度, 取值)</code> 组合，过滤<strong>取值非空字符串（<code>!= &apos;&apos;</code>）</strong>，按 <code>count(*)</code> 统计事件条数，取最小/最大的 <code>toDate($service_time)</code> 作为首次/末次出现日期。</li>
          <li><strong>5 个维度枚举</strong>：代码内部维度值（表格「维度」列 Tag 显示的英文）为 <code>source</code>（来源，对应 <code>utm_source</code>）、<code>medium</code>（媒介，<code>utm_medium</code>）、<code>campaign</code>（活动，<code>utm_campaign</code>）、<code>term</code>（关键词，<code>utm_term</code>）、<code>content</code>（内容，<code>utm_content</code>）。悬停维度 Tag 会显示中文名称 Tooltip；筛选下拉里显示「来源（utm_source）」这类带列名的中文标签。落库的唯一键是 <code>(dimension, value)</code>（MySQL 表 <code>utm_item</code>）。</li>
          <li><strong>为什么不能手工「新增 UTM」</strong>：页面没有「新增」按钮。取值本身来自埋点上报数据，不支持手动新增或修改原始取值（编辑弹窗里取值也是禁用的）。想让某个新 UTM 取值出现在列表里，必须先有带这个 UTM 的事件进入 <code>event_log</code>，再执行统计同步。</li>
          <li><strong>统计按完整自然日结算与游标</strong>：右上角的 Tag 显示「统计截止 YYYY-MM-DD」（有游标时绿色）或「未初始化」（无游标时橙色），悬停提示「统计按完整自然日结算，滚动截止到目标日；当天的量会在下一个批次计入」。
            <ul>
              <li>目标截止日默认是 <strong>ClickHouse 的 <code>today() + targetOffset</code></strong>：<code>targetOffset</code> 读取后端配置 <code>utm.stat.targetOffset</code>（对应环境变量 <code>UTM_STAT_TARGET_OFFSET</code>），默认 <strong><code>-1</code>（即昨天）</strong>。这样设计是为了不在一天还没结束时把游标推到今天导致当天后半段的量永久漏算。</li>
              <li>无游标时首次统计的区间是 <code>[event_log 中最早 UTM 事件日期, 目标截止日]</code>（若起点晚于截止日——例如目前只有今天的数据而目标日是昨天——本轮区间为空，不扫描也不推进游标，留给下一批次）。</li>
              <li>有游标时增量区间是 <code>[游标日期 + 1 天, 目标截止日]</code>（闭区间 <code>BETWEEN</code>）。游标<strong>只前进不回退</strong>，即使手动传了更早的截止日也不会把游标往回拨。</li>
            </ul>
          </li>
          <li><strong>自动每日任务</strong>：服务启动时注册 BullMQ 单例定时任务（调度器 ID <code>utm-stat-daily</code>，cron 表达式 <code>30 2 * * *</code>，即<strong>每天凌晨 02:30</strong> 触发，按后端服务进程时区执行），调用 <code>runDaily()</code>：没有游标就自动从最早日期做全量初始化，有游标就接着游标往后增量统计到目标截止日。失败时游标不推进，下一轮自动重跑同一段区间；多实例/并发通过 Redis 锁（key <code>utm:stat:lock</code>，TTL 3600 秒）互斥防重复统计。</li>
          <li><strong>统计不是用户级归因</strong>：这里的「累计事件数」是原始事件行计数（不去重设备或用户），跟 UTM 分析页的具体指标（分析页可查多种口径）含义不同，不要直接拿「累计事件数」当渠道 UV 或转化数。</li>
        </ul>

        <h3>权限要求</h3>
        <ul>
          <li><strong>登录即可的只读接口</strong>：<code>GET /api/utm/list</code>（分页查列表）、<code>GET /api/utm/stat/cursor</code>（查游标），以及供分析下拉用的 <code>/utm/options</code>、<code>/utm/options/resolve</code>，只要求登录（全局 JWT 守卫），没有权限点装饰器。</li>
          <li><strong>所有写操作共用同一个权限点 <code>point:manage:utm</code></strong>（注意不是 <code>utm:update</code> 之类的细分权限点）：编辑保存别名/描述、删除、恢复、重新统计、同步统计（全量/增量）全部要求 <code>@RequirePermissions(&apos;point:manage:utm&apos;)</code>。
            <ul>
              <li>全局 <code>admin</code> / <code>super_admin</code> 角色自动拥有所有权限点；其他角色需在 <Link to="/guide/system-config/role">角色管理</Link> 中给角色分配 <code>point:manage:utm</code> 权限。</li>
              <li>前端按钮<strong>没有按权限点隐藏或置灰</strong>：无权限用户点了写操作按钮后，后端返回 HTTP 403「无操作权限」，页面弹出请求错误提示，数据不变。修改/删除失败后行数据不会被本地假更新（重新拉列表或保持原值）。</li>
            </ul>
          </li>
        </ul>

        <h3>完整操作步骤</h3>
        <ol>
          <li><strong>切换「有效 UTM / 已删除 UTM」页签</strong>：顶部 Tabs 有「有效 UTM」（默认，查 <code>isDeleted = 0</code>）和「已删除 UTM」（查软删除 <code>isDeleted = 1</code>）两个页签。切换页签立即拉对应列表；注意 URL 上的筛选条件（<code>dimension</code>、<code>value</code>、<code>alias</code>）和 <code>page</code> 页码参数会被保留——如果切到「已删除」时 URL 页码较大，可能出现当前页无数据的空表，点回第 1 页即可。</li>
          <li><strong>筛选与分页</strong>：筛选表单三项：
            <ul>
              <li>「维度」下拉：全部 / 5 个维度；选中立即提交（写入 URL <code>dimension</code>）。非法的 URL 维度值前端会忽略按全部处理。</li>
              <li>「取值」文本框（占位「模糊匹配 UTM 原始取值」）：后端按 <code>value LIKE %输入值%</code> 模糊匹配原始上报值。</li>
              <li>「别名」文本框（占位「模糊匹配别名」）：后端按 <code>alias LIKE %输入值%</code> 模糊匹配。</li>
            </ul>
            两个文本框输入后都要点击表单下方「<strong>提交</strong>」按钮才会触发查询（输入过程不自动搜）；「重置」清空表单条件并重新查询（保留非表单 URL 参数）。列表按服务端分页，默认每页 <strong>20</strong> 条（后端上限 100），翻页和改每页条数写入 URL 后自动重新请求。
          </li>
          <li><strong>看列表各列</strong>：维度（英文 Tag，悬停看中文）、取值（原始字符串）、别名（空显示 <code>-</code>）、描述（空显示 <code>-</code>，超长省略）、累计事件数（千分位格式化，空按 0 显示）、首次出现（<code>YYYY-MM-DD</code>）、末次出现、更新人（优先昵称，其次用户名）、更新时间（<code>YYYY-MM-DD HH:mm:ss</code>）、操作列（右侧固定，宽 190）。</li>
          <li><strong>编辑别名与描述</strong>：每行都有「编辑」链接，点击打开「编辑 UTM」弹窗：
            <ul>
              <li>顶部「UTM 取值」输入框禁用，显示「中文维度名 = 原始取值」（如 <code>来源 = wechat</code>），不可修改。</li>
              <li>「别名」输入框：选填，最大长度 <strong>255</strong> 字符，提示「方便识别的可读名称，例如『2026春节微信投放』」。</li>
              <li>「描述」文本域：选填，最大长度 <strong>500</strong> 字符，4 行。</li>
              <li>点「确定」调 <code>POST /api/utm/update</code>（需 <code>point:manage:utm</code>），成功后弹「保存成功」并按当前筛选重新拉取列表、关闭弹窗。</li>
            </ul>
          </li>
          <li><strong>手动「同步统计」按钮（表格上方主色按钮）</strong>：前端会先查一次游标接口再决定调哪个后端接口：
            <ul>
              <li><strong>游标为空（Tag 显示「未初始化」）</strong>：调全量初始化接口 <code>POST /api/utm/stat/sync</code>，从数据最早日期统计到目标截止日。</li>
              <li><strong>已有游标</strong>：调增量接口 <code>POST /api/utm/stat/increment</code>，只统计 <code>(游标日期, 目标截止日]</code> 区间。</li>
              <li>完成后弹出详细结果 Toast，例如「增量同步完成：[起, 止] 扫描 N 条，新增 X，累加 Y，软删跳过 Z；统计截止 YYYY-MM-DD」；若该区间无数据则提示「…无新增数据，统计截止 …」。如果起点已晚于目标截止日，区间为空不推游标。操作期间按钮显示 loading。</li>
            </ul>
          </li>
          <li><strong>删除与恢复（软删除机制）</strong>：
            <ul>
              <li>在「有效 UTM」页签点红色「删除」，弹出确认框（文案说明「删除后后续统计不再计入该取值，UTM 分析也会忽略它，可在『已删除』里恢复」），点「确定」调 <code>POST /api/utm/delete</code>。后端把 <code>isDeleted</code> 置 1、记录 <code>deletedAt</code> 和删除人 ID（不物理删行），提示「已删除，后续统计不再计入该条」并刷新列表。</li>
              <li>删除后的效果：① 后续增量/全量同步统计时遇到该 <code>(dimension, value)</code> 会<strong>跳过</strong>（计入返回结果的「软删跳过」数，已有累计数保持冻结不再涨）；② 「UTM 分析」服务查询时调用 <code>getIgnoredValues()</code> 拿到各维度软删取值拼入 <code>NOT IN</code> 过滤条件，<strong>分析报表里也忽略该取值</strong>；③ UTM 分析取值下拉候选接口 <code>/utm/options</code> 只返回有效条目，所以下拉候选里也不再有它。</li>
              <li>在「已删除 UTM」页签点「恢复」：调 <code>POST /api/utm/restore</code> 把软删除标记清回 0。注意<strong>恢复本身不会自动补回软删期间漏掉的量</strong>——恢复成功提示原文就是「已恢复统计（软删期间被跳过的量可点『重新统计』补回）」。补回方法：点该行的「重新统计」。</li>
            </ul>
          </li>
          <li><strong>单条「重新统计」</strong>：在「有效 UTM」行点「重新统计」（悬停提示「按数据起点重算该条累计（覆盖，不是累加）」）：调 <code>POST /api/utm/recalc</code>，后端从 ClickHouse <code>event_log</code> 中该 UTM 数据的<strong>最早日期</strong>重算到目标截止日，<strong>直接覆盖</strong>更新这一行的 <code>eventCount</code>、<code>firstSeenDate</code>、<code>lastSeenDate</code>（不是往原值上加）。这能把软删期间被跳过的历史区间一次性补齐（前提是这些原始事件仍在 <code>event_log</code> 里）。同样带全局锁防并发冲突。</li>
          <li><strong>别名在「UTM 分析」里的显示</strong>：分析页取值下拉使用 <code>/utm/options</code>（支持关键字 <code>keyword</code> 模糊搜索与分页加载）获取有效条目并带别名；页面上的已选值或结果值通过 <code>/utm/options/resolve</code> 批量解析别名回显。给取值改了别名后，分析页看到的展示名称就是新别名（原始取值仍用于条件匹配）。</li>
        </ol>

        <h3>常见问题</h3>
        <ul>
          <li><strong>刚在链接里加了 <code>utm_source=test_x</code> 并点击，为什么列表里没有？</strong>两个条件缺一不可：① 页面已加载且带有 <code>utm_source=test_x</code> 时触发了埋点事件并成功写入初步事件表 <code>event_log</code>（URL 参数须在 <code>#</code> 之前的标准 query 位置，见 <Link to="/guide/sdk/web">Web SDK 埋点指南</Link>）；② 已经跑过统计同步（每天 02:30 自动增量只统计到昨天，今天的数据默认不在今天的批次里结算；若该取值历史上完全没入库，点一次「同步统计」也会因目标截止日是昨天而暂不统计今天的量）。</li>
          <li><strong>为什么「统计截止」一直停在昨天，点同步统计也不往前走？</strong>这是默认口径设计：默认目标截止日就是「昨天」（<code>UTM_STAT_TARGET_OFFSET = -1</code>），保证按完整自然日结算，防止半天的数据写进去后游标跨过去导致漏算。今天的量会在明天凌晨的批次里计入。只有确定数据源已覆盖当天全部时段时，运维才考虑把 <code>UTM_STAT_TARGET_OFFSET</code> 配置改为 0（改配置需重启后端生效）。</li>
          <li><strong>软删除后点击「恢复」，累计事件数怎么没变化？</strong>恢复只把条目从软删状态改回有效，软删期间被跳过的量不会自动补算。点该行的「重新统计」按最早日期覆盖重算一次即可补回。</li>
          <li><strong>「重新统计」会把数字越加越大吗？</strong>不会。它是全量区间重算后覆盖字段值（<code>eventCount = 查出的count</code>），不是累加。而增量「同步统计」是按游标递增日期累加，同一天不会被重复累加。</li>
          <li><strong>点「删除」「编辑」提示无权限（403）怎么办？</strong>这些操作统一要求权限点 <code>point:manage:utm</code>。页面按钮不按权限隐藏，所以无权限账号能看见按钮但调接口失败，请联系全局管理员授权。</li>
        </ul>
      </div>
    </Card>
  )
}

export default UtmManageGuide
