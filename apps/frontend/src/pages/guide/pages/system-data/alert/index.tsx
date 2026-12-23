import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function AlertGuide() {
  return (
    <Card>
      <GuideHeader title="告警管理说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「告警管理」（路由 <code>/system-data/alert</code>，左侧菜单「系统数据 → 告警管理」）用来配置<strong>事件次数阈值告警</strong>：当指定事件在设定时间窗口内的发生次数满足比较条件（如大于某阈值）时，系统自动向你配置的 Webhook 地址 POST 一条告警通知，并把每次触发写入「告警历史」，同时记录 Webhook 投递成功或失败的结果。</p>

        <h3>权限要求（重要：仅全局管理员可用）</h3>
        <ul>
          <li><strong>后端接口统一挂 <code>AdminGuard</code></strong>：<code>/api/alert</code> 下的全部接口（包括查询规则列表 <code>GET /api/alert/rules</code> 和查询历史 <code>GET /api/alert/history</code>）在类级别使用了 <code>@UseGuards(AdminGuard)</code>。</li>
          <li><code>AdminGuard</code> 只看用户是否拥有<strong>全局启用状态</strong>的 <code>admin</code> 或 <code>super_admin</code> 角色（角色 <code>systemId</code> 与分配关系 <code>systemId</code> 均为 null，且角色 <code>isEnable=1</code>），<strong>不检查任何细粒度权限点</strong>（如 <code>data:analysis:view</code> 或 <code>system:data:*</code>）。</li>
          <li><strong>菜单对所有登录用户可见，但普通用户用不了</strong>：路由配置里「告警管理」菜单未隐藏，前端 <code>RouteGuard</code> 也不拦截 <code>/system-data/alert</code>，所以非管理员在左侧菜单也能看到并点进来。但进来后所有接口都会返回 <strong>HTTP 403「无管理员权限」</strong>，页面弹出请求错误提示（带 Copy 按钮的长错误提示），表格为空。如果需要普通角色管理告警，需要调整后端守卫设计；当前请用管理员账号操作。</li>
        </ul>

        <h3>数据口径与巡检机制（配置前必读）</h3>
        <div className={styles.scenarioBox}>
          <h4>为什么阈值告警可能对「今天的实时波动」误报或漏报</h4>
          <p>每条规则检查时执行的 ClickHouse SQL 是：</p>
          <pre><code>{`SELECT count(*) FROM final_event_log
WHERE \`$event_name\` = 事件名
  AND \`$service_time\` >= now() - INTERVAL 窗口分钟数 MINUTE`}</code></pre>
          <p>它查的是<strong>最终清洗表 <code>final_event_log</code></strong>（不是初步事件表 <code>event_log</code>），按 <code>$service_time</code>（服务端接收时间）落在「当前时间往前推 <code>windowMinutes</code> 分钟」的滚动窗口内统计事件行数。<code>final_event_log</code> 正常由最终清洗 T+1 产出且只处理昨天及更早的日期（见 <Link to="/guide/system-config/general">通用设置说明</Link>）。这意味着：</p>
          <ul>
            <li><strong>当天最近 N 分钟的窗口内往往还没有已清洗数据</strong>，查出的次数可能长期为 <code>0</code> 或远低于真实发生量。</li>
            <li>配「小于 / 小于等于」（<code>&lt;</code>、<code>&lt;=</code>）的低阈值或 0 阈值告警时，容易因为「数据还没清洗进来」而<strong>持续误报</strong>；配「大于」高阈值告警时则可能因数据未到齐而漏报。</li>
            <li>请把它理解为<strong>对已清洗入库数据的次数阈值巡检</strong>；配置前先到 <Link to="/guide/system-data/meta">元数据</Link> 确认 <code>final_event_log</code> 的最新清洗覆盖日期。</li>
          </ul>
        </div>
        <ul>
          <li><strong>扫描节奏</strong>：后端使用 BullMQ 单例定时任务（队列 <code>alert-queue</code>，调度器 ID <code>alert-scan-all-rules</code>），每 <strong>60 秒</strong>扫描一次数据库里所有<strong>启用（<code>enabled = 1</code>）且已到期</strong>的规则。「到期」判定为：<code>lastCheckedAt</code>（上次检查时间）为空，或 <code>lastCheckedAt + checkIntervalMinutes 分钟 ≤ 当前时间</code>。因此：
            <ul>
              <li>新建且启用的规则因为 <code>lastCheckedAt</code> 为空，会在<strong>下一轮（1 分钟内）立即被检查</strong>，不用等满一个巡检间隔。</li>
              <li>多条到期规则在同一轮里<strong>串行逐条</strong>检查；某条规则 Webhook 超时重试（最坏约 10 秒）会顺延后面规则的检查时间，所以实际检查间隔是「<code>checkIntervalMinutes</code> 分钟 + 本轮执行耗时」左右。</li>
            </ul>
          </li>
          <li><strong>没有冷却 / 静默期（不会抑制重复告警）</strong>：只要到了巡检时间且比较条件成立，就<strong>每次都触发</strong>一次 Webhook 并写一条历史，更新 <code>lastCheckedAt</code> 和 <code>lastTriggeredAt</code>。如果统计时间窗是 60 分钟、巡检间隔设成 1 分钟且条件一直满足，系统会<strong>每分钟连续给你发一条告警</strong>。请根据可接受的重复频率设置巡检间隔。</li>
          <li><strong>比较与匹配规则</strong>：<code>eventName</code> 与事件的 <code>$event_name</code> 做<strong>精确等值匹配</strong>（区分大小写，不支持模糊/正则/一次配多个事件）；窗口分钟数按整数计算（下限 1 分钟）；阈值按数值比较，支持小数阈值。可选 5 种比较符：<code>&gt;</code>、<code>&lt;</code>、<code>&gt;=</code>、<code>&lt;=</code>、<code>==</code>（数值严格相等）。条件不满足时只更新 <code>lastCheckedAt</code>，不写历史。</li>
          <li><strong>启停与修改对检查时间的影响</strong>：禁用（<code>enabled=0</code>）后下一轮扫描直接跳过该规则；重新启用时按它原来的 <code>lastCheckedAt + 当前 checkIntervalMinutes</code> 判断是否已到期（若已过期，下一轮 1 分钟内就会查）。修改规则间隔等字段时不会重置 <code>lastCheckedAt</code>。</li>
          <li><strong>Webhook 发送细节</strong>：后端用 axios 向你填的 <code>webhookUrl</code> 发送 HTTP <code>POST</code>（JSON body，Content-Type 默认 <code>application/json</code>），<strong>超时 5 秒</strong>；第一次失败后<strong>立即重试 1 次</strong>（最多共请求 2 次，中间无退避等待）。HTTP 2xx 视为成功（axios 默认），非 2xx 或超时/连接失败算失败。payload 字段如下：</li>
        </ul>
        <pre><code>{`{
  "ruleId": 12,
  "ruleName": "下单量异常告警",
  "eventName": "purchase",
  "windowMinutes": 60,
  "operator": ">",
  "threshold": 100,
  "metricValue": 138,
  "level": "warning",
  "triggeredAt": "2026-12-23T02:05:00.000Z"
}`}</code></pre>
        <ul>
          <li><strong>投递失败也记历史、也更新最后触发时间</strong>：两次请求都失败（或第一次就失败但重试后仍失败）时，返回结果 <code>status = &apos;failed&apos;</code> 并带 <code>error</code> 错误描述；历史表照常插入一条记录（<code>webhookStatus</code> 记为 <code>failed</code>、错误写入 <code>error</code> 列），规则的「最后触发时间」也会更新。不会因为有 <code>failed</code> 历史而额外再自动补发历史重投——只能在历史里看到失败记录。</li>
          <li><strong>查询数据库出错时不记历史也不更新时间</strong>：如果 ClickHouse 查询本身异常或检查中途抛错，后端只打印服务端错误日志，不更新 <code>lastCheckedAt</code>、不发 Webhook、不写历史，下一轮 60 秒扫描会再次尝试。</li>
        </ul>

        <h3>页面操作：告警规则 Tab</h3>
        <ol>
          <li><strong>筛选与刷新</strong>：「告警规则」页签顶部有三个筛选项：规则名称（文本框，输入后需点「<strong>提交</strong>」按钮生效，后端 <code>LIKE %名称%</code> 模糊匹配）、告警级别（下拉：全部 / 提示 <code>info</code> / 警告 <code>warning</code> / 严重 <code>critical</code>，选中即自动提交）、状态（下拉：全部 / 启用 / 禁用，选中即自动提交）。下方「重置」清空表单条件重新查询（保留 URL 非表单参数如页码）。列表按创建时间<strong>倒序</strong>排列，默认每页 <strong>20</strong> 条（后端上限 100），翻页改 URL 自动查询。</li>
          <li><strong>表格列含义</strong>：规则名称、监控事件（<code>$event_name</code> 精确名）、触发条件（自动拼成「<code>窗口分钟数</code>分钟内次数 <code>运算符</code> <code>阈值</code>」，如 <code>60分钟内次数 &gt; 100</code>）、巡检频率（<code>X 分钟</code>）、告警级别（蓝「提示」/ 黄「警告」/ 红「严重」Tag）、启用（行内 <code>Switch</code> 开关，拨动立即调 <code>POST /api/alert/rules/toggle</code> 并提示「已启用」/「已禁用」，开关本身带 loading）、最后触发时间（未触发过显示 <code>-</code>；接口还返回 <code>lastCheckedAt</code> 上次检查时间但表格未展示）、操作（编辑、删除）。</li>
          <li><strong>新增 / 编辑规则弹窗</strong>（宽 700px，标题「新增告警规则」或「编辑告警规则」）字段及默认值：
            <ul>
              <li>「规则名称」：必填文本。</li>
              <li>「监控事件」：必填文本，对应事件 <code>$event_name</code>。占位示例写的是「<code>$pageview</code>」，这只是输入框提示文字，请填你们业务<strong>真实上报的事件名</strong>（如 <code>purchase</code> 或 <code>order_submit</code>），严格区分大小写。</li>
              <li>「统计时间窗（分钟）」：必填，整数输入框（<code>precision=0</code>），最小 1，新增默认 <strong>60</strong>。</li>
              <li>「巡检间隔（分钟）」：必填，整数，最小 1，新增默认 <strong>5</strong>（注意：实际全局扫描周期是 60 秒，若填 1 就是大约每分钟检查一次）。</li>
              <li>「比较条件」：下拉 5 种运算符，新增默认 <code>&gt;</code>（大于）。</li>
              <li>「阈值」：必填数字，最小 <code>0</code>（允许小数），需先填值。</li>
              <li>「告警级别」：提示 <code>info</code> / 警告 <code>warning</code>（新增默认）/ 严重 <code>critical</code>。</li>
              <li>「Webhook 地址」：必填，且前端校验必须是合法的 URL（<code>type: &apos;url&apos;</code> 规则），例如飞书/企业微信自定义机器人的接收地址需要自行包一层转发服务来解析 Probe-X 的字段格式（Probe-X 发的是上文固定的 JSON 结构，<strong>不是飞书/钉钉原生消息体格式</strong>，直接把原始告警 JSON POST 给飞书机器人，机器人会因缺少 <code>msg_type</code> 字段拒绝或无法渲染）——这点非常重要，跨平台机器人对接需一个适配转发端点。</li>
              <li>「启用状态」开关：新增默认开启（<code>true</code>）。</li>
            </ul>
            保存成功分别提示「创建告警规则成功」或「更新告警规则成功」，自动刷新列表并关闭弹窗。校验或接口失败弹出错误提示，弹窗保持打开。
          </li>
          <li><strong>删除规则</strong>：点击行内红色「删除」，在确认气泡「确定要删除该告警规则吗？」（「确定 / 取消」）中点「确定」，调 <code>POST /api/alert/rules/delete</code> 物理删除规则。成功提示「删除告警规则成功」。<strong>删除规则不会删除已产生的告警历史记录</strong>（见下方历史说明）。</li>
        </ol>

        <h3>页面操作：告警历史 Tab</h3>
        <ul>
          <li><strong>切换与刷新</strong>：点击「告警历史」页签调 <code>GET /api/alert/history</code> 加载记录；Tab 状态只保存在前端内存（不写 URL），刷新浏览器页面会回到默认的「告警规则」页签。右上角刷新图标按当前所在 Tab 重新拉取对应列表。注意两个页签的筛选表单都有 <code>level</code> 字段并共用 URL query：在规则页选了某级别再切到历史页，URL 上的 <code>level</code> 会一并作用于历史筛选。</li>
          <li><strong>筛选条件</strong>：界面上只提供「告警级别」下拉（全部 / 提示 / 警告 / 严重，选中即提交）。前端 model 和后端接口其实还支持 URL query 参数 <code>ruleId</code>（数字规则 ID）、<code>startTime</code>、<code>endTime</code>（后端按 <code>created_at &gt;= startTime</code> 且 <code>&lt;= endTime</code> 过滤），需要按规则或时间查时可在浏览器地址栏手动加上参数访问，例如 <code>/system-data/alert?ruleId=12&amp;startTime=2026-12-20%2000:00:00</code>。</li>
          <li><strong>列表列</strong>：按触发时间倒序，默认每页 20 条（上限 100）。列包括：触发时间（转为浏览器本地时区 <code>YYYY-MM-DD HH:mm:ss</code>）、规则名称、指标值（本次窗口实际算出的次数 <code>metricValue</code>）、阈值（规则配置的阈值 <code>threshold</code>）、告警级别 Tag、Webhook 结果（<code>success</code> 显示绿 Tag「发送成功」，<code>failed</code> 显示红 Tag「发送失败」，其它原始值默认色 Tag）、错误信息（失败原因，超长省略，无错误显示 <code>-</code>）。</li>
          <li><strong>规则删除后的历史显示</strong>：历史列表的规则名称是后端根据历史里存的 <code>ruleId</code> 去<strong>当前还存在的规则表</strong>里批量查名称拼出来的。原规则被删除后查不到名字，历史行的「规则名称」列会显示为 <code>-</code>（历史记录本身仍然保留在表里，接口返回里仍有 <code>ruleId</code>，可以用上面的 URL <code>ruleId</code> 参数过滤查看）。</li>
          <li><strong>历史清理</strong>：代码中未设置针对 MySQL 告警历史表的自动过期清理任务，长期使用记录会持续累积。</li>
        </ul>

        <h3>常见问题</h3>
        <ul>
          <li><strong>我能看到菜单里的「告警管理」，为什么点进去一直报「无管理员权限」（403）？</strong>因为后端整个告警控制器要求全局 <code>admin</code> 或 <code>super_admin</code> 角色（<code>AdminGuard</code>），普通角色即使有其它系统数据查看权限也会被拒。请切换管理员账号使用。</li>
          <li><strong>规则触发条件是「小于 5 次」，为什么半夜数据还没清洗时一直报警？</strong>因为窗口查的是最终清洗表 <code>final_event_log</code> 最近 N 分钟，今天的数据还没清洗进来时次数为 0，满足 <code>&lt; 5</code>。避免把低阈值告警直接用于未清洗时段，或确认清洗链路时效后再设计阈值。</li>
          <li><strong>为什么告警一分钟给我发一次，停不下来？</strong>规则本身没有告警冷却/收敛逻辑，只要到了巡检间隔且窗口内次数满足比较条件就会发一次。调大「巡检间隔」、放宽阈值，或临时关闭行内「启用」开关即可停止。关闭开关后已经在队列中即将到期的检查不会并发发出（单轮串行检查）。</li>
          <li><strong>填了飞书群机器人地址，为什么显示「发送成功」群里却没消息，或显示「发送失败」？</strong>分两种情况：① 「Webhook 结果」是绿「发送成功」但群里没消息——飞书/企微自定义机器人在报文格式不对（如缺少 <code>msg_type</code>）时通常仍返回 HTTP 200，只在响应 body 里给业务错误码，而 Probe-X 用 axios 只看 HTTP 2xx 就记为 <code>success</code>，不解析机器人的业务 code。请用一个中转服务接收 Probe-X 固定 JSON，再组装成平台要求的 <code>msg_type: &apos;text&apos;</code> 等格式发给机器人。② 显示红「发送失败」——看「错误信息」列的超时、连接拒绝或 HTTP 非 2xx 状态码，排查后端容器到 Webhook 地址的网络连通性或对方服务状态。</li>
        </ul>
      </div>
    </Card>
  )
}

export default AlertGuide
