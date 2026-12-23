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

function HomepageGuide() {
  return (
    <Card>
      <GuideHeader title="首页说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>左侧菜单「首页」（路由 <code>/</code>，别名 <code>/home</code>、<code>/homepage</code>、<code>/index</code>）进入的是平台预置的<strong>全局运行概览页</strong>，页面内大标题固定显示为「数据看板」。它固定展示 8 张统计卡片、近 7 天事件量与活跃设备趋势折线图、以及最新事件流表格，用来快速扫一眼最终清洗数据里的事件量、活跃设备与累计规模。</p>
        <p>注意区分两个容易混淆的入口：</p>
        <ul>
          <li><strong>菜单「首页」（<code>/</code>，页内标题「数据看板」）</strong>：就是本页，统计卡片和趋势都是后端固定口径，<strong>不能自定义卡片、不能换指标、不能调日期范围</strong>。</li>
          <li><strong>菜单「看板」（<code>/dashboard</code>，页内标题「看板」）</strong>：展示你在事件、漏斗、留存等分析页点击「保存为看板」保存的卡片集合，支持全局/单卡日期切换、图表表格切换与拖拽排序，详见 <Link to="/guide/overview/dashboard">看板说明</Link>。</li>
        </ul>

        <h3>使用前准备与数据口径</h3>
        <ul>
          <li><strong>权限要求</strong>：页面要求登录（受全局 JWT 登录守卫保护，令牌过期会自动尝试刷新或跳转登录）。后端 <code>GET /api/homepage/overview</code>、<code>GET /api/homepage/trend</code>、<code>GET /api/homepage/realtime-events</code> 三个接口均<strong>没有额外权限点注解</strong>，登录即可访问。</li>
          <li><strong>数据源是最终清洗表</strong>：三个接口查询的都是 ClickHouse 的 <code>final_event_log</code> 表，<strong>不是</strong>初步事件表 <code>event_log</code>，也不是 Kafka 实时流。最终清洗默认只处理「今天以前」的日期（见 <Link to="/guide/system-config/general">通用设置说明</Link> 与 <Link to="/guide/system-data/computing-node">计算节点说明</Link>），因此：</li>
          <li>正常调度下，「今日事件总数」「今日活跃用户」「今日新增用户」以及「今日共 N 条事件」统计的<strong>今天</strong>在 <code>final_event_log</code> 里通常还没有数据，数值经常显示为 <code>0</code>，这不代表今天业务没有埋点上报。</li>
          <li>活跃用户与新增用户均按 <code>$device_id</code>（设备 ID）计算，<strong>不是按业务用户 <code>user_id</code> 去重</strong>；同一个设备换了账号登录仍算 1 个活跃设备。</li>
          <li>所有日期「今天 / 昨天」由 <strong>ClickHouse 服务端时区的 <code>today()</code> / <code>yesterday()</code></strong> 决定，按 <code>$service_time</code>（服务端接收时间）过滤。</li>
          <li><strong>Redis 缓存 TTL</strong>：总览统计缓存 <code>60 秒</code>（key <code>homepage:overview</code>）、趋势缓存 <code>120 秒</code>（key <code>homepage:trend:7</code>）、事件流缓存 <code>10 秒</code>（key <code>homepage:realtime:20</code>）。在缓存有效期内点页面刷新按钮，后端直接返回缓存结果，不会重查 ClickHouse。</li>
          <li><strong>异常兜底</strong>：后端对 overview、trend 的各个子查询和整体查询都做了 <code>try/catch</code>，ClickHouse 报错时静默返回 <code>0</code> 或空数组，不在页面上弹错误提示。因此看到全 0 或趋势为空时，应结合 <Link to="/guide/system-data/meta">元数据说明</Link> 检查最终清洗是否完成。</li>
        </ul>

        <h3>页面各模块说明</h3>
        <h4>1. 八张统计卡片</h4>
        <div role="region" aria-label="首页统计卡片口径表" tabIndex={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 16, fontSize: 14 }}>
            <thead>
              <tr>
                <th style={cellStyle}>卡片标题</th>
                <th style={cellStyle}>主数值口径</th>
                <th style={cellStyle}>卡片下方副文案</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={cellStyle}>今日事件总数</td>
                <td style={cellStyle}><code>final_event_log</code> 中 <code>toDate($service_time) = today()</code> 的事件行数 <code>count(*)</code>。</td>
                <td style={cellStyle}><code>eventTrendChange</code> = 今日事件数相对昨日事件数的环比百分比（<code>(今日 - 昨日) ÷ 昨日 × 100</code>，四舍五入保留 2 位小数；昨日为 0 时给 <code>0</code>）。正数显示「+x%」，负数显示「-x%」，0 显示「持平」。</td>
              </tr>
              <tr>
                <td style={cellStyle}>今日活跃用户</td>
                <td style={cellStyle}>今日 <code>uniq($device_id)</code>（今日有事件的设备去重数）。</td>
                <td style={cellStyle}>前端计算的今日活跃设备相对昨日活跃设备的变化百分比（公式同上，昨日为 0 时显示「持平」）。</td>
              </tr>
              <tr>
                <td style={cellStyle}>今日新增用户</td>
                <td style={cellStyle}>按 <code>$device_id</code> 分组取 <code>min(toDate($service_time))</code>（该设备在 <code>final_event_log</code> 中的最早事件日期）等于今天的设备个数，即「今日首次出现设备数」。</td>
                <td style={cellStyle}>固定文案「首次访问」。注意是设备首次出现，不是账号注册人数。</td>
              </tr>
              <tr>
                <td style={cellStyle}>漏斗转化率</td>
                <td style={cellStyle}><strong>后端固定返回 <code>0</code></strong>（代码注释标明「需要漏斗配置，暂返回0」），显示 <code>0.00%</code>。</td>
                <td style={cellStyle}>固定文案「近7日均值」，当前只是静态占位文案，不代表真实 7 日均值。真实转化请去 <Link to="/guide/data-analysis/funnel">漏斗分析</Link>。</td>
              </tr>
              <tr>
                <td style={cellStyle}>7日事件趋势</td>
                <td style={cellStyle}>SQL 条件为 <code>toDate($service_time) &gt;= today() - 7</code> 的事件总数 <code>weekEventCount</code>（起始含 7 天前当天，名义窗口覆盖到今天共 8 个自然日；受最终清洗只到昨天影响，实际通常累计 <code>today()-7</code> 至昨天）。</td>
                <td style={cellStyle}>涨跌角标同样复用 <code>eventTrendChange</code>（今日较昨日的变化率），<strong>不是 7 日环比</strong>。</td>
              </tr>
              <tr>
                <td style={cellStyle}>用户留存率</td>
                <td style={cellStyle}>后端 SQL 计算 <code>uniqIf($device_id, 今天) × 100 ÷ nullIf(uniqIf($device_id, 7天前), 0)</code>，保留 2 位小数，显示为百分比（如 <code>12.34%</code>）。</td>
                <td style={cellStyle}>固定文案「7日留存」。<strong>注意公式实际是「今日活跃设备数 ÷ 7 天前活跃设备数 × 100%」</strong>，分子并不是「7 天前活跃且今天也活跃」的交集设备数；7 天前活跃为 0 时返回 <code>0</code>。它与 <Link to="/guide/data-analysis/retention">留存分析</Link> 的队列留存口径不同，解读时请勿当作标准留存率。</td>
              </tr>
              <tr>
                <td style={cellStyle}>昨日事件对比</td>
                <td style={cellStyle}>昨日事件总数（<code>toDate($service_time) = yesterday()</code> 的 <code>count(*)</code>）。</td>
                <td style={cellStyle}>同样复用 <code>eventTrendChange</code>（今日较昨日变化率），不是昨日相对前日的涨跌。</td>
              </tr>
              <tr>
                <td style={cellStyle}>总事件数</td>
                <td style={cellStyle}><code>final_event_log</code> 全表 <code>count(*)</code>（不加日期条件）。</td>
                <td style={cellStyle}>固定文案「历史累计」。范围是已进入最终清洗表的全部事件，不含未清洗进该表的数据。</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h4>2. 「事件趋势 &amp; 用户活跃趋势」折线图</h4>
        <ul>
          <li>前端固定请求 <code>GET /api/homepage/trend</code> 参数 <code>days = 7</code>（接口本身允许 <code>1～365</code> 天，页面没有切换天数的控件）。SQL 过滤 <code>toDate($service_time) &gt;= today() - 7</code> 并按日期升序分组。</li>
          <li>双折线平滑曲线带渐变面积：左侧 Y 轴「事件量」（<code>count(*)</code>），右侧 Y 轴「活跃用户」（<code>uniq($device_id)</code>），两条线各用各的纵轴刻度。Y 轴刻度数字 <code>≥ 10000</code> 显示为「x.x万」，<code>≥ 1000</code> 显示为「x.xK」。</li>
          <li>X 轴标签只显示 <code>MM-DD</code>（去掉年份），悬停 Tooltip 按 <code>axis</code> 触发，十字准星同时展示两条线的数值。</li>
          <li><strong>只画有数据的日期</strong>：后端直接返回 GROUP BY 查出的行，没有数据的日期不会补 <code>0</code> 占位。如果所选 7 天窗口内 <code>final_event_log</code> 没有数据，图表显示空态。</li>
        </ul>

        <h4>3. 「实时事件流」卡片</h4>
        <ul>
          <li>标题栏右侧显示「今日共 X 条事件」（<code>total</code> 千分位格式化，口径为 <code>final_event_log</code> 今日事件总数）；表格设计为展示按 <code>$service_time</code> 倒序的前 20 条记录（列：事件名称、设备ID、页面路径、IP地址、事件时间），不分页，表体最大高度 400px 滚动。</li>
          <li>页面没有单独的「事件流刷新」按钮（组件虽然接收了刷新回调参数但未渲染对应按钮）；刷新请点击页面右上角标题旁的刷新图标。</li>
          <li><strong>当前版本的已知缺陷（重要）</strong>：后端实时事件流 SQL 查询的列名写的是 <code>`$path`</code>，而 <code>final_event_log</code> 表中实际的页面路径列是 <code>`$web_pathname`</code>（没有 <code>`$path`</code> 列）。ClickHouse 执行报「Unknown expression ... <code>$path</code>」后被后端 <code>catch</code> 兜底，直接返回 <code>{ "{ list: [], total: 0 }" }</code>。<strong>因此在当前代码下，「实时事件流」卡片会一直显示空表和「今日共 0 条事件」，即使表里确实有今天的事件也一样</strong>。请不要据此判断埋点没有上报；验证埋点入库请使用 <Link to="/guide/point-manage/event">事件管理</Link>（近 7 天「上报发现」来自初步事件表 <code>event_log</code>）、<Link to="/guide/system-data/meta">元数据</Link> 或完成最终清洗后的 <Link to="/guide/data-analysis/event">事件分析</Link>。</li>
        </ul>

        <h3>刷新与加载时机</h3>
        <ol>
          <li>进入页面时会并行请求 overview、trend、realtime 三个接口，整体包在一个 <code>Spin</code> 加载态中，顶部标题旁的刷新按钮同步显示 loading。全部结束后统一更新三块区域。</li>
          <li>使用浏览器路由切换回 <code>/</code>、<code>/home</code>、<code>/homepage</code>、<code>/index</code> 时也会重新拉取这三份数据（页面不会自动定时轮询）。</li>
          <li>若某个接口网络请求失败，前端只在控制台打印错误并保留上一次状态数据；若后端内部 SQL 报错，后端直接返回 0/空对象，页面表现为数值为 0 或趋势为空。</li>
        </ol>

        <h3>常见问题</h3>
        <ul>
          <li><strong>为什么「今日事件总数」和「今日活跃用户」一直是 0？</strong>它们查的是最终清洗表 <code>final_event_log</code>，而最终清洗正常只洗「今天以前」的数据。今天上报的事件要先经过初步清洗进 <code>event_log</code>，再等到最终清洗调度（默认只处理昨天及以前）执行后才会进入统计。看今天的实时上报情况请到 <Link to="/guide/point-manage/event">事件管理</Link> 看「上报发现」或用 <Link to="/guide/data-analysis/sql">SQL 查询</Link> 查 <code>event_log</code>（注意只读查询规范）。</li>
          <li><strong>为什么「实时事件流」明明显示 0，其它地方却有数据？</strong>除了它同样查 <code>final_event_log</code> 外，当前版本后端该查询引用了不存在的 <code>`$path`</code> 列导致必然走空兜底（见上文说明）。</li>
          <li><strong>为什么漏斗转化率总是 0.00%，「用户留存率」和留存分析页对不上？</strong>漏斗转化率是尚未接入漏斗配置的占位 0 值；首页用户留存率当前 SQL 实际算的是「今日活跃设备数 ÷ 7 天前活跃设备数」，与留存分析页的队列留存定义不同。正式汇报请使用 <Link to="/guide/data-analysis/funnel">漏斗分析</Link> 与 <Link to="/guide/data-analysis/retention">留存分析</Link> 的结果。</li>
          <li><strong>为什么手动点了刷新，数字还是刚才那个？</strong>总览有 60 秒 Redis 缓存、趋势有 120 秒缓存；此外底层数据本身取决于 <code>final_event_log</code> 里已有数据，刷新按钮不会触发清洗任务。若想让历史欠账尽快洗完，可由全局管理员前往 <Link to="/guide/system-config/general">通用设置</Link> 触发「立即清洗」。</li>
          <li><strong>为什么左下角标题叫「数据看板」，和菜单名「首页」不一样？</strong>代码里首页组件的 <code>PageHeader</code> 标题写死为「数据看板」，而菜单路由名是「首页」。它跟菜单「看板」（<code>/dashboard</code>，展示保存的分析卡片）是两个不同页面。</li>
        </ul>

        <div className={styles.scenarioBox}>
          <h4>典型使用方式：上班后快速巡检数据链路</h4>
          <p>早上先看「昨日事件对比」（昨日在 <code>final_event_log</code> 里通常已完成清洗）与「总事件数」是否有预期增长，再看「事件趋势 &amp; 用户活跃趋势」近几天曲线是否连续；若昨日数据异常偏低或为 0，去 <Link to="/guide/system-data/meta">系统数据 → 元数据</Link> 查看最终清洗执行结果，到 <Link to="/guide/system-data/computing-node">计算节点</Link> 查看任务进度，或在 <Link to="/guide/system-config/general">通用设置</Link> 手动补洗昨天日期。自定义业务指标的日报则去「看板」（<code>/dashboard</code>）查看保存的分析卡片。</p>
        </div>
      </div>
    </Card>
  )
}

export default HomepageGuide
