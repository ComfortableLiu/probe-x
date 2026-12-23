import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function DashboardGuide() {
  return (
    <Card>
      <GuideHeader title="看板说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「看板」页（路由 <code>/dashboard</code>，支持 <code>.html</code> 别名，左侧菜单「看板」，页内标题「看板」）把你在各个分析页面保存下来的分析卡片集中放在一起展示。你可以统一调整全局日期范围、给单张卡片单独设日期、在图表和表格之间切换、跳转回分析页继续调整配置，并通过拖拽把手自定义卡片顺序。页面每 <strong>60 秒</strong>自动轮询一次卡片数据。</p>
        <p>再次提醒它和两个相近页面的区别：</p>
        <ul>
          <li>菜单「首页」（<code>/</code>，页内大标题「数据看板」）是固定的 8 张系统统计卡 + 趋势 + 事件流，见 <Link to="/guide/overview/home">首页说明</Link>，<strong>不会</strong>因为你「保存为看板」而多出卡片。</li>
          <li>菜单「数据分析 → 看板设置」（<code>/data-analysis/dashboardConfig</code>）是看板配置的列表管理页（筛选、编辑个人看板、转为公共看板、删除），见 <Link to="/guide/data-analysis/dashboard-config">看板设置说明</Link>。</li>
        </ul>

        <h3>权限与看板可见范围</h3>
        <ul>
          <li><strong>访问权限</strong>：本页列表接口 <code>GET /api/dashboard/list</code>（页面固定传 <code>page=1, pageSize=100</code>）与数据接口 <code>POST /api/dashboard/data</code> 只要求<strong>登录</strong>，没有挂 <code>@RequirePermissions</code> 权限点装饰器，前端路由也不在页面权限拦截表内。但后端在列表和数据查询里都会按下面的可见范围做过滤/校验。</li>
          <li><strong>个人看板（personal）</strong>：只有创建者本人能在列表里看到并查询数据（<code>creatorId</code> 必须等于当前用户 <code>userId</code>）。即使你是 <code>admin</code> 全局管理员，也<strong>不能在列表或数据接口里查看别人创建的个人看板</strong>。</li>
          <li><strong>公共看板（public）</strong>：全局管理员（<code>admin</code> / <code>super_admin</code>）可以看到全部公共看板；普通用户满足以下任一条件即可见：
            <ul>
              <li>看板的查看权限配置 <code>permissions</code> 为 <code>NULL</code> 或空数组（未限制角色 = 所有人可见）；</li>
              <li><code>permissions</code> 数组中包含当前用户的<strong>首个全局角色</strong> <code>roleKey</code>。</li>
            </ul>
          </li>
          <li><strong>多角色注意</strong>：后端 <code>getUserRoleInfo</code> 取的是全局启用角色列表中的<strong>第一个 <code>roleKey</code></strong>（<code>roleKeys[0]</code>，无角色时兜底字符串 <code>&quot;user&quot;</code>）来匹配 <code>permissions</code>。因此拥有多个角色的用户，如果公共看板只授权了他第二个角色，可能匹配不到而看不到该公共看板。</li>
          <li><strong>数量与排序上限</strong>：页面只拉取第 1 页共 <strong>100</strong> 条可见看板（按创建时间倒序取出后再按本地排序重排）。如果可见看板超过 100 个，排在第 100 个之后的看板不会出现在页面上。</li>
          <li><strong>看板管理权限</strong>（在本页「查看详情」后保存更新，或在「看板设置」页操作时会用到）：
            <ul>
              <li>创建看板、个人转公共：<code>dashboard:config:create</code>；更新看板：<code>dashboard:config:update</code>；删除看板：<code>dashboard:config:delete</code>。</li>
              <li>业务层校验：新建看板固定为个人看板；个人看板的修改/删除要求当前用户为创建者本人（后端更新接口强制 <code>creatorId === user.userId</code>，删除同理）；公共看板修改/删除要求全局管理员。「转为公共看板」后端只认<strong>创建者本人</strong>（连管理员若不是创建者也会被拒绝）。</li>
              <li>分析页里的「保存为看板」入口和各分析接口本身还需要相应权限（例如 <code>data:analysis:view</code>）。</li>
            </ul>
          </li>
        </ul>

        <h3>支持的分析类型与取数口径</h3>
        <ul>
          <li>支持 7 种看板类型（卡片标题旁蓝色/默认 Tag 显示）：<strong>事件分析、漏斗分析、用户路径分析、归因分析、UTM 分析、留存分析、LTV 分析</strong>。</li>
          <li>后端 <code>queryDashboardData</code> 按看板 <code>analysisType</code> 调用对应的分析 Service（事件调 <code>queryEvent</code>、留存调 <code>queryRetention</code>、LTV 调 <code>queryLtv</code> 等），把<strong>卡片当前生效的日期范围覆盖保存配置中的 <code>timeRange</code></strong>，其它事件、指标、筛选、分组参数沿用保存时的配置。若保存配置缺失对应类型的子对象，接口报错「看板配置错误：...缺少对应的配置信息」，该卡片显示「数据加载失败」。</li>
          <li><strong>两层刷新节奏（重要）</strong>：前端每 <strong>60 秒</strong>定时触发一次全部卡片的重查请求，但后端对卡片结果按 <code>(dashboardId, timeRange)</code> 做了 <strong>300 秒（5 分钟）的 Redis 缓存</strong>（看板列表缓存同样 300 秒）。因此在缓存 TTL 内，60 秒轮询拿到的是同一份缓存结果；通常最长约 5 分钟才会真正重新计算一次。新建、更新、删除或转公共看板时会清除相关缓存。轮询只是重算分析查询，<strong>不会触发数据清洗</strong>，底层数据新鲜度仍受 <code>final_event_log</code> 最终清洗进度（T+1）影响。</li>
          <li>单卡失败互不影响：某一张卡片查询失败只在该卡片内部显示黄色警告框「数据加载失败」及原因；其它卡片正常显示。卡片已有数据时轮询不闪加载动画（只有首次无数据时显示 <code>Spin</code>）。</li>
        </ul>

        <h3>完整操作步骤</h3>
        <ol>
          <li><strong>添加看板卡片</strong>：本页不提供直接新建按钮。进入「数据分析」下的任一分析页（如 <Link to="/guide/data-analysis/event">事件分析</Link>），配置并「查询」确认结果后，点顶部「保存为看板」，在弹窗「保存为看板 - xx分析」中填写「看板名称」（必填）、开关「展示图表」与「展示表格」（默认都开启），确认保存。保存后固定创建为<strong>个人看板</strong>。回到「看板」页点右上角刷新（或等下次进入）即可看到。保存弹窗提示文案里写的「可在首页统一查看」指的是本看板页（<code>/dashboard</code>），不是菜单「首页」（<code>/</code>）。</li>
          <li><strong>设置全局时间</strong>：页面右上角时间范围选择器（<code>RangePicker</code>，不可清空 <code>allowClear=false</code>）带快捷预设「今天」「昨天」「近 7 天」「近 14 天」「近 30 天」。默认全局时间是<strong>「近 7 天」</strong>（<code>today - 6</code> 至 <code>today</code>，<strong>包含今天</strong>）。
            <ul>
              <li>如果你手动选择的起止日期恰好等于当前某个预设的日期范围（例如手动选了「昨天到今天前一天加昨天」等于「近 7 天」），前端会把它识别为<strong>相对预设</strong>保存，之后跨天轮询会自动滚动日期窗口；否则保存为<strong>绝对日期区间</strong>，固定不变。</li>
              <li>修改全局时间后，立即重新查询所有「跟随全局」的卡片；设置为「单独设置」的卡片保持自己的日期不变。</li>
            </ul>
          </li>
          <li><strong>给单张卡片单独设置时间</strong>：点击卡片右上角日历图标（悬停提示「时间设置（当前：起 ~ 止）」）打开浮层：
            <ul>
              <li>选「跟随全局（xxx）」：该卡片恢复使用全局时间，并立即按全局时间重查。</li>
              <li>选「单独设置」：以当前生效的时间为初值展开自己的时间选择器，调整时间后只重查这一张卡片；切回「跟随全局」时该卡片记录会被清除。单独设置时间的卡片在页面上日历图标会高亮提示。</li>
            </ul>
          </li>
          <li><strong>URL 与浏览器记忆</strong>：当前时间状态以 URL query 参数为准（<code>gt</code> 为全局时间 JSON，<code>ct</code> 为单独设置卡片的 <code>{ "{ [看板id]: 设置 }" }</code> JSON）。优先级为 <strong>URL 参数 &gt; 浏览器 localStorage &gt; 默认近 7 天</strong>：
            <ul>
              <li>首次进入若 URL 上没有有效 <code>gt</code>，会尝试从本浏览器 localStorage（<code>PROBE-X-dashboard-time</code>）恢复上次保存的时间并写回 URL。</li>
              <li>URL 上有有效 <code>gt</code> 时会镜像写入 localStorage，下次无参数进来时恢复。</li>
              <li>复制当前带 <code>gt</code>/<code>ct</code> 的链接发给别人，对方打开能还原同样的时间设置（前提是他对里面的看板有查看权限）。</li>
            </ul>
          </li>
          <li><strong>图表 / 表格切换</strong>：卡片右上角分段按钮（<code>Segmented</code>）提供「图表」「表格」选项，可选项由保存时的「展示图表 / 展示表格」开关决定：两个都开时默认显示图表且可切换；只开了表格则默认只显示表格（若两个都关，前端兜底给出两个选项并默认图表）。图表高度 300px，表格不分页、纵向最大高度 250px，无数据时显示「暂无数据」。</li>
          <li><strong>拖拽排序</strong>：按住卡片右上角的拖拽手柄图标（悬停「拖拽排序」）移动超过 4px 后开始拖拽换位（只在手柄绑定拖拽，点图表或表格不会误拖）。松手后顺序保存在<strong>当前浏览器 localStorage</strong>（<code>PROBE-X-dashboard-order</code>，存看板 id 数组）：换浏览器/换电脑/清浏览器数据后失效，不跨设备同步；后续新出现的看板自动排在已排顺序之后；已删除或无权限的 id 自动忽略。排序本身不改数据库里的看板顺序。</li>
          <li><strong>查看详情与修改看板</strong>：点击卡片标题右侧的跳转箭头图标（悬停「查看详情」），会跳到对应的分析页面（事件 <code>/data-analysis/event</code>、漏斗 <code>/data-analysis/funnel</code>、用户路径 <code>/data-analysis/userPath</code>、归因 <code>/data-analysis/attribution</code>、UTM <code>/data-analysis/utm</code>、留存 <code>/data-analysis/retention</code>、LTV <code>/data-analysis/ltv</code>）。跳转 URL 携带保存的分析配置参数（对象参数 JSON 序列化）和 <code>dashboardId</code>，并用<strong>卡片当前生效的日期范围</strong>覆盖保存的日期参数。
            <ul>
              <li>URL 带有 <code>dashboardId</code> 时，顶部不再显示「保存为看板」按钮，7 个分析页底部筛选操作区会显示「<strong>保存模板</strong>」按钮：调整好条件校验通过后点击它，会打开「更新看板 - xx」弹窗（可改看板名称、展示图表/表格开关），确认后调用 <code>POST /api/dashboard/update</code> 覆盖原看板配置并清除缓存（需要 <code>dashboard:config:update</code> 权限，且个人看板须为本人创建、公共看板须为管理员）。</li>
              <li>若卡片保存的配置为空，点「查看详情」会提示「看板配置为空，无法跳转」，不会跳转。</li>
            </ul>
          </li>
          <li><strong>手动刷新与自动轮询</strong>：右上角标题旁的刷新图标会重新拉取看板列表（重排后更新列表状态）并查询所有卡片数据（同样受后端 5 分钟 Redis 缓存约束）。离开页面后 60 秒定时器自动清理。</li>
          <li><strong>空态</strong>：当前没有任何可见看板且列表不在加载中时，页面显示空态「暂无看板，可前往数据分析页查询后『保存为看板』」。</li>
        </ol>

        <h3>常见问题</h3>
        <ul>
          <li><strong>刚在分析页保存了看板，在「首页」里找不到？</strong>保存的分析卡片展示在菜单「看板」（<code>/dashboard</code>）里，不在菜单「首页」（<code>/</code>，页内叫「数据看板」的固定概览页）里。请进入「看板」页查看。</li>
          <li><strong>为什么卡片数字过了 1 分钟轮询还没变？</strong>前端虽然每 60 秒请求一次，但后端卡片数据缓存了 5 分钟（300 秒），缓存期内不会重查 ClickHouse；即使缓存过期重查，底层 <code>final_event_log</code> 数据也要等最终清洗完成后才会更新。</li>
          <li><strong>为什么选了「今天」，卡片里还是没数据或比昨天少很多？</strong>「今天 / 近 7 天」等预设的结束日期包含<strong>今天</strong>，而多数分析查询依赖最终清洗表 <code>final_event_log</code>（T+1 只产出到昨天），今天部分自然为 0 或未产出。对比整日数据时建议选「昨天」或明确截止到昨天的区间。</li>
          <li><strong>我是管理员，为什么看不到同事的个人看板？</strong>个人看板的列表过滤和数据查询都强制 <code>creatorId = 当前用户</code>，管理员同样只能看自己的个人看板。需要共享时应让同事在「看板设置」页把个人看板「转为公共看板」。</li>
          <li><strong>为什么全局时间改了，某张卡片没变？</strong>该卡片设置了「单独设置」时间（日历图标高亮）。点卡片日历图标切回「跟随全局」即可恢复联动。</li>
          <li><strong>为什么「看板」页卡片顺序和同事看到的不一样，刷新后新看板排在最后？</strong>卡片顺序保存在各自浏览器的 localStorage 中，互不影响；本地已存顺序之外的新看板会追加到末尾（若从未拖过排序，则先按后端返回的创建时间倒序排列）。</li>
        </ul>

        <div className={styles.scenarioBox}>
          <h4>典型场景：搭建部门公共转化监控看板</h4>
          <p>数据分析师先在「漏斗分析」配好核心注册转化漏斗并查询，点「保存为看板」创建个人看板；再到「事件分析」配置关键行为次数卡片保存。进入「看板设置」，对自己的个人看板点「转为公共看板」，在弹窗中设置可见角色（角色留空表示所有人可见）。同事进入菜单「看板」（<code>/dashboard</code>），在右上角选全局「昨天」，个别需要看本月累计的卡片用日历图标「单独设置」绝对日期区间；需要微调口径时点卡片「查看详情」，在分析页改好后点底部「保存模板」更新（公共看板更新需全局管理员权限）。</p>
        </div>
      </div>
    </Card>
  )
}

export default DashboardGuide
