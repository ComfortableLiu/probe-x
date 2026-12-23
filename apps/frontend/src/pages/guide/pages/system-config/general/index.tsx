import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function GeneralConfigGuide() {
  return (
    <Card>
      <GuideHeader title="通用设置说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「通用设置」（路由 <code>/system-config/general</code>，左侧菜单「系统设置 → 通用设置」）目前提供一组全局运行参数：<strong>最终数据清洗的每日自动调度开关与时间</strong>，以及一个手动「<strong>立即清洗</strong>」入口（可按指定日期或全部欠账立即触发清洗）。</p>
        <p>页面上方说明原文：「全局运行参数。最终数据清洗每天在配置时间自动执行一次，清洗昨天及以前尚未清洗的数据；已清洗过的会话不会重复清洗。也可选择日期后立即手动触发，不选日期则补全部欠账。」</p>

        <h3>权限要求</h3>
        <ul>
          <li><strong>后端接口</strong>：本页三个接口都在 <code>/api/system-config</code> 下的 <code>SystemConfigController</code> 中，类级守卫为 <code>AdminGuard</code>（外加全局 JWT 登录守卫）：
            <ul>
              <li><code>GET /api/system-config/general</code>：读取配置。</li>
              <li><code>PUT /api/system-config/general</code>：保存配置（注意请求方法是 PUT，前端 <code>request</code> 默认给 PUT 传 body，正常提交）。</li>
              <li><code>POST /api/system-config/general/clean-now</code>：立即触发一次最终清洗。</li>
            </ul>
            三个接口都要求<strong>全局 <code>admin</code> 或 <code>super_admin</code> 角色</strong>（<code>isAdmin</code> 检查），无权限返回 HTTP 403「无管理员权限」，页面弹出请求错误提示。
          </li>
          <li><strong>前端菜单与路由</strong>：菜单「系统设置 → 通用设置」对登录用户可见；该路径不在 <code>ROUTE_PATH_PERMISSION</code> 单独映射中，前端 <code>RouteGuard</code> 对 <code>/system-config/*</code> 路径执行「具备任一系统配置页面权限（user / role / permission 三个权限点之一）」的检查，未通过跳回首页。即便过了前端检查，非管理员仍被后端 <code>AdminGuard</code> 拒绝。</li>
        </ul>

        <h3>配置存到哪里、何时生效</h3>
        <ul>
          <li><strong>存储键值</strong>：保存在 MySQL 表 <code>system_config</code> 的两行配置中（不是写环境变量文件）：
            <ul>
              <li>键 <code>final_cleaning.enabled</code>：值为字符串 <code>&apos;true&apos;</code> 时代表开启，其它值（包括未写入）都代表<strong>关闭</strong>——所以系统未初始化该行时「每日定时清洗」默认是<strong>关闭</strong>状态。</li>
              <li>键 <code>final_cleaning.daily_time</code>：格式为 <code>HH:mm</code> 的时间字符串（需匹配 <code>/^\d&#123;2&#125;:\d&#123;2&#125;$/</code>，否则回退默认），未设置时默认 <strong><code>02:00</code></strong>。</li>
            </ul>
          </li>
          <li><strong>表单控件</strong>：「每日定时清洗」是一个开关（开启 / 关闭）；「每日清洗时间」是时间选择器 <code>TimePicker</code>（显示格式 <code>HH:mm</code>，分钟步长 <strong>5 分钟</strong>即只能选 00、05、10…55 分，必填提示「请选择每日清洗时间」）。下面单独一个「保存」按钮提交这两个值。</li>
          <li><strong>生效时机（不用重启后端）</strong>：最终清洗调度器 <code>CleaningSchedulerService</code> 用 Node 进程内的 <code>setInterval</code> 运行，<strong>每 60 秒执行一次检查（tick）</strong>，并且每次 tick 都会<strong>重新从数据库读取这两个配置键</strong>。所以你点「保存」后，最迟下一次分钟级 tick（约 1 分钟内）就会读到新配置，无需重启服务。保存成功后弹出「保存成功」提示，并用后端返回值回填表单。</li>
          <li><strong>触发条件与「补跑」特性（重点理解）</strong>：调度器判断自动触发的条件是——配置开启、<strong>当前时间 <code>HH:mm ≥ 设定的 dailyTime</code></strong>（字符串字典序比较，两位补零格式等价于时间先后），且 Redis 中记录的最近自动运行日期键（<code>clean:scheduler:last_run_date</code>）和进程内记录的今日已运行标记都不是今天。满足条件就触发一轮「补全部欠账到昨天」的自动清洗并记下当天已跑标记。因此：
            <ul>
              <li>它不是「必须恰好在那 1 分钟在线才跑」：如果到了下午你才把开关打开、或把时间从 02:00 改到当前时间之前并保存，<strong>因为今天还没自动跑过且当前时间已经超过了设定时间，1 分钟内就会立即补跑今天这一轮每日清洗</strong>！</li>
              <li>同理，如果后端在设定时间之后才启动或重启（且当天还没跑过自动清洗），启动后约 1 分钟内也会立即补跑一次。</li>
              <li>如果你不希望它立刻补跑（比如白天数据量大不想马上清洗），保存时把时间设到<strong>稍晚一点的未来时刻</strong>，或先保持开关关闭。</li>
            </ul>
          </li>
          <li><strong>时区口径（部署常踩坑）</strong>：调度器里用 <code>dayjs()</code> 取「当前时间」判断 <code>HH:mm</code> 和「昨天」，用的是<strong>后端 Node 进程的本地时区（操作系统 / 容器 <code>TZ</code> 环境变量）</strong>，代码里没有写死 <code>Asia/Shanghai</code>。如果服务器/容器时区是 UTC，你配 <code>02:00</code> 实际会在 UTC 02:00（北京时间上午 10:00）触发。上线前请确认后端容器的时区配置符合预期。</li>
        </ul>

        <h3>清洗的数据范围与防重口径</h3>
        <ul>
          <li><strong>只洗「今天以前」</strong>：自动清洗（不传日期）处理的日期上界是<strong>昨天</strong>（<code>throughDate = 昨天</code>），把昨天及以前尚未清洗的日期-会话（<code>$session_id</code>）切片从初步事件表 <code>event_log</code> 中扫描出来，切成任务下发给计算节点处理，结果写入最终事件表 <code>final_event_log</code>。</li>
          <li><strong>已洗过的切片不会重洗</strong>：调度器在扫描时会跳过已完成的切片，且同一轮扫描内按切片 key 去重队列；最终清洗侧还有切片级与事件 <code>$event_id</code> 级幂等保护，避免重试产生重复数据。因此「补全部欠账」指的是补齐还没洗完的日期，不会把已经洗好的历史日期全部推翻重来一遍。</li>
          <li><strong>为什么不允许洗今天</strong>：后端对手动指定日期做了硬校验——如果日期 <code>&gt;= 今天</code>（按后端本地日期字符串比较）直接抛业务异常「只能清洗今天以前的数据，今天及未来的切片仍在进行中」。源码注释解释了原因：最终表 <code>final_event_log</code> 是 MergeTree（本身不做合并去重），已洗过的切片按设计不能重洗，如果提前洗了「今天」的前半段并标记已洗，<strong>今天后续几个小时才到达的事件就永远不会再被最终清洗进去</strong>，造成当天数据永久丢失后半段。这也是前端日期选择器直接禁用今天及未来日期的原因。</li>
        </ul>

        <h3>手动「立即清洗」操作说明</h3>
        <ol>
          <li><strong>选择日期（可选）</strong>：下方独立的日期选择框（占位文字「选择清洗日期（可选）」，可清空）：
            <ul>
              <li>日期控件禁用<strong>今天及未来</strong>的日期（按浏览器本地日期判断禁用），只能选昨天或更早。</li>
              <li>可以清空回未选状态（值为空）。</li>
            </ul>
          </li>
          <li><strong>点击「立即清洗」按钮</strong>：
            <ul>
              <li><strong>选了日期</strong>：调用 <code>POST /clean-now</code> 传 <code>{ "{ date: 'YYYY-MM-DD' }" }</code>，为该指定日期安排欠账扫描（<code>throughDate</code> 为该日期，<code>targetDate</code> 为该日期）。后端再次校验格式必须是合法的 <code>YYYY-MM-DD</code> 日历日，非法格式报「清洗日期格式非法：…，应为 YYYY-MM-DD」，今天/未来报上述禁止错误。</li>
              <li><strong>没选日期（留空）</strong>：请求体相当于空对象 <code>{ "{}" }</code>，<strong>补洗昨天及以前的全部欠账</strong>（<code>throughDate = 昨天</code>，和一次自动每日清洗的范围相同）。</li>
            </ul>
          </li>
          <li><strong>返回的是「下发快照」，不是清洗完成报告（重要）</strong>：<code>cleanNow</code> 在后端只是把扫描范围登记进调度器并唤醒后台扫描/下发协程，然后<strong>立即返回</strong>当前时刻的统计（源码注释明确说明：不会等全部历史数据枚举完才响应）。返回字段有：<code>dispatched</code>（本次调用前到返回时已下发的任务数）、<code>pending</code>（当前队列中缓冲等待的任务数）、<code>loading</code>（是否仍有范围在后台分片扫描加载中）、<code>waitingForCapacity</code>（是否在扫描中且当前没有空闲计算节点）。</li>
          <li><strong>页面弹出的提示</strong>：成功提示格式为「<strong>已触发清洗：已下发 X 个任务，已缓冲 Y 个</strong>」，如果后台还在加载扫描中，会再追加「<strong>，后台继续分片加载</strong>」（若同时无空闲节点则追加「<strong>，等待节点空闲后继续分片加载</strong>」）。看到这个提示只代表任务已进入队列下发，<strong>不代表数据已经洗完落库</strong>。</li>
          <li><strong>重复点击安全但范围可能合并</strong>：如果该日期或全量欠账扫描已经在进行中，重复点「立即清洗」会<strong>复用现有的扫描范围和游标</strong>（不会把同一批切片再塞一份重复任务），只有跨天或扩大范围等情况才会重置/排入后续扫描轮次。若同时维护的不同扫描范围超过上限（<code>MAX_SCAN_RANGES</code>）会报「清洗日期范围过多，请等待当前扫描完成」。任务按切片的确定性 <code>task_id</code>（当天重发相同）命中幂等键防重。</li>
          <li><strong>「立即清洗」不受「每日定时清洗」开关限制</strong>：就算你关闭了「每日定时清洗」（<code>enabled: false</code>），手动点「立即清洗」依然可以触发清洗——开关 <code>enabled</code> 只控制每日自动到点触发那一段逻辑，<code>cleanNow</code> 接口不检查 <code>enabled</code>。</li>
          <li><strong>去哪儿看洗完没有</strong>：点「通用设置」页右上角的刷新图标只会重新拉配置开关和时间，<strong>看不到清洗进度</strong>。请去以下页面观察实际执行：
            <ul>
              <li><Link to="/guide/system-data/computing-node">系统数据 → 计算节点</Link>：查看节点并发占用、任务下发与执行进度、总速度和节点日志。</li>
              <li><Link to="/guide/system-data/meta">系统数据 → 元数据</Link>：查看最终清洗成功率、最终清洗数据量与存量变化。</li>
            </ul>
          </li>
        </ol>

        <h3>常见问题</h3>
        <ul>
          <li><strong>为什么我把定时时间设在凌晨 02:00，下午一保存它马上就开始洗了？</strong>触发判断是「当前时间 ≥ 设定时间 且 今天还没自动跑过」。下午已经超过 02:00 且今天没跑过，所以保存后下一轮（≤60 秒）就补跑了今天的每日任务。如想避开白天高峰，把时间改为稍后时间。</li>
          <li><strong>为什么配了 02:00，结果早上 10 点才跑（或时间差了 8 小时）？</strong>检查后端运行容器/进程的系统时区（<code>TZ</code>）：调度器按 Node 本地时区的 <code>HH:mm</code> 比较。如果容器默认是 UTC，02:00 对应北京时间 10:00。</li>
          <li><strong>为什么「立即清洗」按钮一直可选、关闭每日定时后点它也能洗？</strong>手动立即清洗独立于每日自动开关，只要传入的日期是昨天或更早且你拥有全局管理员权限就可以触发。</li>
          <li><strong>点完「立即清洗」提示已下发 N 个任务，过几分钟数据还没变？</strong>提示里的下发数只代表下发瞬间的快照：如果计算节点都在忙会显示「等待节点空闲」，任务还要排队；最终清洗本身还要做会话切割、归因、幂等去重后批量写 <code>final_event_log</code>。请去「计算节点」和「元数据」页看真实进度，同时注意前端所有请求默认 10 秒 axios 超时，若网络极慢导致触发请求超时（弹 timeout 错误），任务可能已在后端入队，先去计算节点确认再决定是否重试，不要盲目连续狂点。</li>
        </ul>

        <div className={styles.scenarioBox}>
          <h4>典型场景：昨天清洗失败后补洗某一天</h4>
          <p>早上发现昨天数据在「事件分析」里缺失：先去「元数据」与「计算节点」确认昨天清洗失败原因（如节点掉线或 ClickHouse 临时不可用）并恢复环境；然后全局管理员进入「系统设置 → 通用设置」，在下方日期框选择昨天日期点击「立即清洗」，看到「已触发清洗」提示后切到「计算节点」观察任务被拉取执行、再切回「元数据」确认最终清洗成功率与产出恢复。若不确定还有哪些日期欠账，直接不选日期点「立即清洗」即可一次性补全部欠账到昨天。</p>
        </div>
      </div>
    </Card>
  )
}

export default GeneralConfigGuide
