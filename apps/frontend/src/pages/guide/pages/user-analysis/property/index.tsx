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

function PropertyGuide() {
  return (
    <Card>
      <GuideHeader title="属性分析说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>属性分析围绕<strong>业务用户的最新用户属性快照</strong>做统计，回答“满足某些属性条件的用户有多少”“某个数值属性的总和、均值、最大值、最小值或某属性的去重值个数是多少”“按 1～5 个属性交叉分组后，各组的指标数值是多少”。例如按城市/会员等级看用户规模分布、按自定义年龄段看人群分层、看付费金额属性的整体均值与分组均值、按注册日期属性看按日/月汇总的变化趋势等。</p>
        <p>它只看用户属性快照，不做行为事件条件圈选、多人群对比或 TGI；如果需要“近 N 天做过某行为的用户”按画像维度拆分或对比基准人群，请使用 <Link to="/guide/user-analysis/portrait">用户群画像分析</Link>。需要按事件触发次数/人数做分析请使用 <Link to="/guide/data-analysis/event">事件分析</Link>。</p>

        <h3>使用前准备与数据口径</h3>
        <ul>
          <li><strong>入口与权限</strong>：左侧菜单「用户分析 → 属性分析」（路由 <code>/user-analysis/property</code>，支持 <code>.html</code> 别名）。页面右上角「说明」按钮打开本页，说明首页「用户分析」分组下也有入口。属性列表接口 <code>GET /api/user-analysis/property/list/simple</code> 与查询接口 <code>POST /api/user-analysis/property/query</code> 均要求权限点 <code>data:analysis:view</code>（<code>admin</code> / <code>super_admin</code> 全局角色自动具备），无权限时接口返回 HTTP 403「无操作权限」。</li>
          <li><strong>数据从哪里来</strong>：数据来自 Web SDK 的 <code>setUser(...)</code>。SDK 会把本次属性合并进本地缓存的 <code>userProperties</code> 后发送高优先级事件 <code>$user_profile_set</code>（必须带有非空字符串或有限数字的 <code>user_id</code> 才会发送）；接收服务把用户属性负载写入 Kafka，初次数据处理服务消费后<strong>直接写入 ClickHouse 的 <code>users</code>（属性快照历史）和 <code>user_property_meta</code>（属性类型元数据）两张表</strong>。完整代码接入示例与 <code>user_id</code> 取值约束见 <Link to="/guide/sdk/web">Web SDK 埋点指南</Link>。</li>
          <li><strong>时效与事件清洗无关</strong>：属性数据链路只经过「接收 → Kafka → 初次处理写库」，<strong>不依赖最终事件清洗，也没有 T+1 延迟</strong>，上报入库后即可查询；<code>users</code> 表未设置 TTL，不会因存放时间久而自动过期删除。普通埋点事件不会自动产生用户属性快照，所以只触发过事件、从未调用 <code>setUser</code> 成功上报属性的用户不在本页统计范围内（页面顶部也有同样提示）。</li>
          <li><strong>快照选取与合并规则</strong>：查询先按 <code>(app_id, user_id)</code> 分组，取 <code>(updated_at, event_id)</code> 最大的一条完整 <code>profile_json</code> 作为该用户最新快照（<code>updated_at</code> 为客户端上报时间 <code>logTime</code>，未传时取服务端接收时间；时间相同再按 <code>event_id</code> 比大小）。<strong>服务端不会把不同次上报的 JSON 按键做增量合并</strong>：新快照里没带的键就是缺失。Web SDK 因本地缓存合并通常会自动带上本次会话已设过的属性，但更换设备/浏览器、清理本地缓存或直接只传部分键时，旧键可能从新快照中消失。同一用户也没有默认的“接入时间/首次上报时间”过滤条件，需要按时间圈人时请上报日期型属性（如 <code>registered_at</code>）。</li>
          <li><strong>用户标识与跨应用口径</strong>：唯一计数主体是 <code>(app_id, user_id)</code>（<code>user_id</code> 统一转为去掉首尾空白的字符串）。默认不指定应用时统计全部应用，<strong>同一个 <code>user_id</code> 在两个不同 <code>app_id</code> 下会被算作两个用户</strong>，各自取各自应用下的最新快照。页面没有应用切换下拉框，属性列表始终按全部应用加载（类型冲突也按全部应用元数据判定）；若在地址栏手动加 <code>?appId=应用ID</code>，查询时后端会按该 <code>app_id</code> 过滤快照并用该应用范围内的元数据解析属性（<code>appId</code> 必须是非空字符串）。</li>
          <li><strong>查询与接口约定</strong>：接口请求路径前缀为 <code>/api</code>。除属性列表为 GET 外，查询为 POST，请求体为 <code>{ "{ metric, filters, dimensions, appId? }" }</code>；返回 <code>{ "{ rows, summary, truncated }" }</code>，其中 64 位整数/浮点指标值以字符串形式输出以保证精度。</li>
        </ul>

        <h4>属性类型推断与落库规则</h4>
        <div role="region" aria-label="属性类型推断表" tabIndex={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 16, fontSize: 14 }}>
            <thead>
              <tr>
                <th style={cellStyle}>上报的 JS 值</th>
                <th style={cellStyle}>元数据类型</th>
                <th style={cellStyle}>处理说明</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={cellStyle}>布尔 <code>true</code> / <code>false</code></td>
                <td style={cellStyle}><code>boolean</code></td>
                <td style={cellStyle}>记为布尔类型；快照中存 JSON 布尔值。</td>
              </tr>
              <tr>
                <td style={cellStyle}>整数（如 <code>18</code>）</td>
                <td style={cellStyle}><code>number</code></td>
                <td style={cellStyle}>按 <code>Int64</code> 解析；与 <code>float</code> 同属数值族。</td>
              </tr>
              <tr>
                <td style={cellStyle}>小数（如 <code>19.5</code>）</td>
                <td style={cellStyle}><code>float</code></td>
                <td style={cellStyle}>按 <code>Float64</code> 解析；若同一属性同时出现过整数和小数，元数据类型优先取 <code>float</code>，不算类型冲突。</td>
              </tr>
              <tr>
                <td style={cellStyle}>ISO 日期/日期时间字符串</td>
                <td style={cellStyle}><code>date</code></td>
                <td style={cellStyle}>符合 <code>YYYY-MM-DD</code> 或 <code>YYYY-MM-DD[T ]HH:mm:ss</code>（可带毫秒与 <code>Z</code>/<code>±hh:mm</code> 时区）且日期时间合法；解析时区为 <code>Asia/Shanghai</code>（显式时区偏移按偏移换算）。</td>
              </tr>
              <tr>
                <td style={cellStyle}>其它字符串</td>
                <td style={cellStyle}><code>string</code></td>
                <td style={cellStyle}>普通文本，包括空字符串 <code>&quot;&quot;</code>（空字符串是有效字符串值，不是 NULL）。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>null</code></td>
                <td style={cellStyle}>不新增元数据</td>
                <td style={cellStyle}>在快照 <code>profile_json</code> 中保留为 <code>null</code>，但不写 <code>user_property_meta</code>、不触发类型冲突。若某属性从来只上报过 <code>null</code>，它不会出现在属性下拉列表中。</td>
              </tr>
              <tr>
                <td style={cellStyle}>对象、数组、<code>NaN</code>/<code>Infinity</code>、空白属性名</td>
                <td style={cellStyle}>丢弃</td>
                <td style={cellStyle}>初次处理规范化时直接忽略，既不写入快照也不写入元数据。</td>
              </tr>
              <tr>
                <td style={cellStyle}><code>user_id</code></td>
                <td style={cellStyle}>内置 <code>string</code></td>
                <td style={cellStyle}>后端在属性列表首位固定返回内置属性 <code>user_id</code>（<code>isBuiltin: true</code>，无类型冲突），可用于筛选、分组维度和去重数等指标。</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p><strong>类型冲突（typeConflict）</strong>：元数据表按属性名汇总历史上出现过的所有类型，把 <code>number</code>/<code>float</code> 归为 <code>numeric</code> 一族，其余各自一族；只要出现超过一个族（例如既上报过数字又上报过字符串、或字符串与布尔混报），该属性就标记 <code>typeConflict = true</code>，在下拉选项中追加「（类型冲突）」并禁用，后端也会拒绝并提示「用户属性 X 存在类型冲突，暂不能分析」。</p>

        <h3>完整操作步骤</h3>
        <ol>
          <li><strong>进入页面与加载行为</strong>：进入页面会异步加载用户属性列表。如果当前 URL 查询参数里没有 <code>metric</code>，页面会把默认草稿合并写进 URL（指标「用户数」、空筛选、空维度，保留 <code>appId</code> 等已有参数），<strong>不会自动发起查询</strong>，结果区显示空态「配置分析条件后，点击查询查看结果」。若 URL 已带 <code>metric</code>（例如别人分享的链接或刷新页面），则直接按 URL 中的草稿回显表单。</li>
          <li><strong>配置分析指标</strong>：左侧下拉选择指标类型，非「用户数」时右侧出现可搜索的「指标属性」下拉（类型冲突项禁用）。
            <ul>
              <li><strong>用户数</strong>（<code>USER_COUNT</code>）：精确统计满足筛选条件的 <code>(app_id, user_id)</code> 去重个数（<code>uniqExact</code>），无需选择属性，默认指标。</li>
              <li><strong>去重数</strong>（<code>DISTINCT_COUNT</code>）：对所选属性「非 NULL 且解析成功」的值做精确去重（<code>uniqExactIf</code>）；未上报、<code>null</code>、类型不符解析失败的值不计入。字符串的空串 <code>&quot;&quot;</code> 属于有效值会参与去重；支持字符串、数值、布尔、日期等所有无冲突类型。</li>
              <li><strong>总和 / 均值 / 最大值 / 最小值</strong>（<code>SUM</code> / <code>AVG</code> / <code>MAX</code> / <code>MIN</code>）：只支持 <code>number</code> / <code>float</code> 数值属性，只作用于非空有效值。其中<strong>均值的分母是该属性有效非空值的个数，不是总人数</strong>。若筛选后（或某分组内）没有任何有效值，这四类指标返回 <code>NULL</code>，页面显示 <code>-</code>（不是 0）。</li>
            </ul>
          </li>
          <li><strong>配置用户筛选</strong>：点击「添加筛选条件」追加一行（默认选属性列表中第一个无冲突属性、关系符「等于」）；有多行时左侧显示「且」，<strong>所有筛选条件之间固定为且（AND）关系</strong>，不支持「或（OR）」或条件组嵌套。每行可点「复制」「移除」，属性名支持搜索，切换属性会把关系符重置为「等于」并填入该类型的默认值。
            <ul>
              <li><strong>各类型可选关系符</strong>：
                字符串：等于、不等于、包含、不包含、匹配正则；
                整数/浮点：等于、不等于、大于、大于等于、小于、小于等于、区间、包含、不包含（整数属性的筛选值必须是整数）；
                布尔：等于（下拉选「真」或「假」）；
                日期：等于、区间。
              </li>
              <li><strong>负向条件也排除空值</strong>：每条筛选在 SQL 中都包了一层「该属性解析值 <code>IS NOT NULL</code>」。因此<strong>「不等于」「不包含」同样不会命中该属性为 NULL、未上报或解析失败的用户</strong>，只会筛出“有有效值且不满足该值”的用户。</li>
              <li><strong>包含 / 不包含多值逻辑</strong>：界面上这两项用多值标签输入框。填多个值时，「包含」表示命中任意一个子串（<code>OR</code>），「不包含」表示所有子串都不包含（<code>NOT A AND NOT B</code>）。数值属性的包含/不包含会先把数值转成字符串再做子串匹配。</li>
              <li><strong>正则与等于</strong>：「匹配正则」仅限字符串属性，表达式长度不能超过 200 个字符且语法必须合法（后端用 ClickHouse <code>match</code> 执行匹配）。界面的「等于 / 不等于」是单值输入；直接调 API 时 <code>EQUAL</code>/<code>NOT_EQUAL</code> 支持传数组，对应 <code>IN</code> / <code>NOT IN</code>。</li>
              <li><strong>区间边界</strong>：数值「区间」是<strong>双闭区间</strong> <code>start ≤ x ≤ end</code>（SQL <code>BETWEEN</code>），上下界都必须填有效数字，不能留空（注意与分组自定义区间的左闭右开、可单边留空不同）。日期「区间」界面用日期范围选择器传 <code>YYYY-MM-DD</code>，按东八区判断 <code>&gt;= 开始日 00:00:00 且 &lt; 结束日次日 00:00:00</code>，<strong>开始日和结束日当天全天都包含</strong>。日期「等于」界面按自然日比较（当天任意时刻都命中）；API 若传带时间的完整字符串则按精确时间戳比较。</li>
              <li><strong>数量与校验</strong>：后端限制筛选条件最多 <strong>20 条</strong>（超出报「最多支持 20 个筛选条件」，前端「添加筛选条件」按钮本身不拦 20 条上限）。点「查询」前前端会校验每条筛选的属性已上报且无冲突、关系符已选、筛选值非空（数组不能为空或含空项，数字 <code>0</code> 和布尔 <code>false</code> 算已填写），不满足时弹「请完善用户筛选条件」等提示。</li>
            </ul>
          </li>
          <li><strong>配置分组维度</strong>：可添加 <strong>0～5 个</strong>分组维度（<code>MAX_USER_PROPERTY_DIMENSIONS = 5</code>），满 5 个后「添加分组维度」按钮禁用；同一属性不能重复作为维度（提交提示「分组维度不能重复」）。注意「添加分组维度」默认带出的属性是 <code>user_id</code>，连续添加多个维度时请先改选不同属性。每个维度行右侧可点「删除维度」。
            <ul>
              <li><strong>数值属性分组</strong>：可选「原始值」（按数值本身分组）或「自定义区间」。自定义区间数量 <strong>1～20 个</strong>（只剩 1 个时「删除区间」禁用，满 20 个时「添加区间」禁用）；区间语义为<strong>左闭右开 <code>[min, max)</code></strong>，下限或上限可留空表示无界，但每个区间至少要填一端、两端都填时上端必须大于下端、任意两个区间不能重叠（允许前一个上端等于后一个下端，如 <code>[0,100)</code> 与 <code>[100,200)</code>）。「区间名称（可选）」填了非空名称则显示该名称，否则自动显示 <code>[min, max)</code>（无界端显示 <code>-∞</code> / <code>+∞</code>）。不落入任何区间但值非空的用户归入「<strong>其他</strong>」组；NULL/未上报/解析失败归入空值组（显示「空值」）。</li>
              <li><strong>日期属性分组</strong>：可选「不汇总」「按日」「按周」「按月」「按年」，全部按 <code>Asia/Shanghai</code> 时区处理。「不汇总」直接按上报的原始字符串分组（例如 <code>2026-01-01</code> 与 <code>2026-01-01 10:00:00</code> 是两个不同的组）；「按日」格式 <code>YYYY-MM-DD</code>；「按周」以<strong>周一</strong>为一周起点，显示该周周一日期 <code>YYYY-MM-DD</code>；「按月」格式 <code>YYYY-MM</code>；「按年」格式 <code>YYYY</code>。解析失败的日期值归入空值组。</li>
              <li><strong>字符串与布尔分组</strong>：字符串按原值分组，空串 <code>&quot;&quot;</code> 在结果中显示「空字符串」，与未上报/NULL 的「空值」区分开。布尔属性在 SQL 中映射为 <code>1</code>（真）/ <code>0</code>（假），因此表格与图表横轴显示 <code>1</code>、<code>0</code>（不是「真/假」文字），空值组仍显示「空值」。</li>
            </ul>
          </li>
          <li><strong>查询、重置与 URL 同步</strong>：
            <ul>
              <li>修改指标、筛选或维度只调用路由刷新把草稿写入 URL（对象/数组 JSON 序列化后放在 query 参数 <code>metric</code>、<code>filters</code>、<code>dimensions</code> 中，保留其它 URL 参数），<strong>不会自动请求后端</strong>。复制当前带参 URL 给别人，对方打开可还原相同的查询草稿，但仍需点「查询」出数。浏览器前进/后退会改变 URL 草稿和表单回显，同样不会自动重放历史查询结果。</li>
              <li>点击「查询」（或在筛选表单内回车提交）后先做前端校验，通过后并行请求分组结果与整体汇总（0 个维度时只请求整体汇总），成功后更新下方结果、头部「更新时间」并把表格页码重置回第 1 页。校验或接口报错时弹出错误信息（一次失败一条提示），保留上一次成功的结果。</li>
              <li>结果区域始终按<strong>最近一次查询成功时的参数快照</strong>渲染列、图表与指标标题，因此查完后再改维度下拉框但未点「查询」，下方表格列不会跟着变。</li>
              <li>点击「重置」会把整个 URL query 替换为 <code>{ "{ metric: { type: 'USER_COUNT' }, filters: [], dimensions: [] }" }</code>（注意会连同 URL 上的 <code>appId</code> 等额外参数一起清掉），<strong>不会清空已展示的结果，也不会自动重新查询</strong>；重置后需再点「查询」。</li>
            </ul>
          </li>
          <li><strong>查看结果（三种形态）</strong>：
            <ul>
              <li><strong>0 个分组维度</strong>：只展示一张指标卡，标题为指标名（如「用户数」「age 均值」），数值为整体指标（无有效值时为 <code>-</code>），不显示图表和表格。</li>
              <li><strong>1 个分组维度</strong>：依次展示上方图表、「明细数据」表格（维度列 + 指标列）和底部整体指标行（格式为「整体 + 指标名 + 数值」，如「整体age 均值：12.5」）。若维度是日期属性，画折线图，标题「变化趋势」，横轴按维度值字符串升序排列、空值组排最后；非日期维度画柱状图，标题「分布情况」，横轴顺序与后端返回顺序一致（按指标值降序、NULL 排最后，指标值相同的名次顺序不固定）。</li>
              <li><strong>2～5 个分组维度</strong>：不展示图表，只展示「明细数据」多列交叉分组表格（每个维度一列 + 最后一列指标）和底部整体指标行。表头维度列名直接显示属性名（<code>propertyName</code>）。</li>
              <li><strong>表格格式与分页</strong>：维度值为 <code>null</code> 显示「空值」、<code>&quot;&quot;</code> 显示「空字符串」、布尔原始值 <code>true/false</code> 显示「真/假」，其余转字符串；指标值为 <code>null</code> 显示 <code>-</code>，其余直接显示后端返回的原始字符串（大整数不丢精度）。表格在前端分页（默认每页 20 条，支持改每页条数和快速跳页），列头不提供点击排序。</li>
              <li><strong>精度保护与空图表</strong>：图表会把指标字符串转成 JS 数字，若出现非有限数值或超出 JS 安全整数范围（<code>Number.MAX_SAFE_INTEGER</code>）的整数，页面不绘制图形，显示黄色警告「部分指标超出安全图表精度，请查看下方表格的原始值。」，表格里仍是精确原始值。查询结果 0 行时图表区显示「暂无可绘制的数据」。</li>
              <li><strong>1000 行截断</strong>：分组 SQL 固定按指标值降序（NULL 最后）执行 <code>LIMIT 1001</code>，后端最多返回前 <strong>1000</strong> 行分组数据并置 <code>truncated</code>。发生截断时页面显示警告「分组结果超过 1000 行，仅展示前 1000 行；请增加筛选条件缩小范围。」单维度图表同样只用这最多 1000 行绘制。底部「整体指标」由另一条不带 <code>GROUP BY</code> 的汇总 SQL 对全部满足筛选的快照直接计算，<strong>不受 1000 行截断影响</strong>。</li>
            </ul>
          </li>
        </ol>

        <h3>指标与统计口径速查表</h3>
        <div role="region" aria-label="属性分析指标口径表" tabIndex={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 16, fontSize: 14 }}>
            <thead>
              <tr>
                <th style={cellStyle}>口径项</th>
                <th style={cellStyle}>计算规则与说明</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={cellStyle}>统计主体</td>
                <td style={cellStyle}>满足全部筛选条件的最新用户属性快照行，一行对应一个 <code>(app_id, user_id)</code>。每个用户只属于一个维度组合分组（空值也单独成组），因此各分组的「用户数」之和等于整体「用户数」。</td>
              </tr>
              <tr>
                <td style={cellStyle}>去重数与整体值的关系</td>
                <td style={cellStyle}>「去重数」整体值是对全部满足筛选用户属性值的全局精确去重，<strong>一般不等于各组去重数相加</strong>（同一个属性值可能出现在多个维度分组中）。无有效值时分组去重数返回 <code>0</code>。</td>
              </tr>
              <tr>
                <td style={cellStyle}>均值分母</td>
                <td style={cellStyle}>该范围内该属性「非 NULL 且解析为有效数值」的记录数，未上报/空值用户不进入分子也不进入分母；整体均值是对全部有效值直接求均值，不是各组均值的简单算术平均。</td>
              </tr>
              <tr>
                <td style={cellStyle}>自定义数值区间</td>
                <td style={cellStyle}>左闭右开 <code>[min, max)</code>，按配置顺序首个命中的区间生效（配置校验已保证互不重叠）；非 NULL 但未命中任何区间归「其他」；NULL/解析失败归「空值」。</td>
              </tr>
              <tr>
                <td style={cellStyle}>筛选区间边界</td>
                <td style={cellStyle}>数值区间筛选为双闭区间 <code>BETWEEN start AND end</code>；日期区间筛选传 <code>YYYY-MM-DD</code> 时右端扩展 1 天按半开区间比较，包含首尾两整天。区间筛选需保证起始不晚于结束，否则结果为空。</td>
              </tr>
              <tr>
                <td style={cellStyle}>时间与分组排序</td>
                <td style={cellStyle}>日期解析、按日/周/月/年格式化及日期比较时区均为东八区 <code>Asia/Shanghai</code>。分组结果默认按指标值降序、NULL 最后；日期单维度折线图横轴在前端改按日期字符串升序、空值最后。</td>
              </tr>
              <tr>
                <td style={cellStyle}>页面不直接展示的项</td>
                <td style={cellStyle}>结果表只返回各维度列和指标原始值，<strong>不直接返回占比百分比列</strong>，也不支持页面内下载 Excel 或保存为看板；如需人群占比结构对比与导出，可用 <Link to="/guide/user-analysis/portrait">用户群画像分析</Link>。</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3>常见问题</h3>
        <ul>
          <li><strong>为什么属性分析的用户数和事件分析对不上？</strong>属性分析只统计成功通过 <code>setUser</code> 上报过用户属性并写入 <code>users</code> 表的业务用户（按最新快照过滤），而事件分析统计触发过指定事件的用户，两者用户池不同。请先确认业务端已调用 <code>setUser</code> 且带有有效 <code>user_id</code>；属性数据入库不依赖 T+1 最终清洗，但注意取的是最新一次完整快照而非历史累计出现过的属性值。</li>
          <li><strong>为什么某个属性显示「（类型冲突）」无法选择，改了上报类型后还在？</strong>类型冲突按 <code>user_property_meta</code> 中该属性历史出现过的全部类型集合判定，而这张表是追加写入的 MergeTree 表。一旦历史上同时出现过两个类型族（如字符串和数字），后续即使只发数字，旧的类型记录仍在，冲突标记不会自动消失。处理方法：在元数据中清理该属性的错误类型记录（或在只上报了单一类型的特定 <code>appId</code> 下查询），并保证后续上报类型一致；整数与小数互转不会产生冲突。</li>
          <li><strong>为什么筛选「不等于 X」后，属性为空的用户也不见了？</strong>所有筛选条件（包括「不等于」「不包含」）都带有「属性值非 NULL 且可解析」的前提，专门排除未上报/空值用户。当前界面没有「为空 / 不为空」独立关系符，若要分析空值人群的规模，可在不加该属性筛选的情况下按该属性分组，查看表格中「空值」行的用户数。</li>
          <li><strong>为什么有些分组的均值/总和显示「-」，而去重数显示 0？</strong>总和、均值、最大值、最小值在组内没有任何有效数值时返回 <code>NULL</code>，前端格式化为 <code>-</code>；去重数对空集返回 <code>0</code>。两者都代表该组没有可用的非空属性值参与计算。</li>
          <li><strong>为什么改了条件或点了「重置」，下面结果没变？</strong>筛选区是草稿，结果区只在「查询」成功后更新。「重置」也只把 URL 草稿恢复默认（并清掉 URL 上其它参数），不清空旧结果、不自动重查；改完条件或重置后请点击「查询」。</li>
          <li><strong>为什么提示「分组维度不能重复」？</strong>「添加分组维度」每次默认填入 <code>user_id</code>，连续点两次新增而不修改属性名就会得到两行 <code>user_id</code>。把其中一行改成其它属性即可。</li>
          <li><strong>为什么出现「超过 1000 行」提示，表格各组之和与整体值对不上？</strong>分组结果按指标降序只保留了前 1000 组，未进入前 1000 的分组没有展示在表格和图表里，但底部整体指标仍是全量计算的真实值。另外若指标是「去重数」，即使没截断，整体去重数也不等于各组去重数之和。建议增加用户筛选条件或改用更粗的日期汇总粒度减少分组数。</li>
        </ul>

        <div className={styles.scenarioBox}>
          <h4>典型场景：分析付费用户的付费水平与城市分布</h4>
          <p>业务端在用户登录或付费后调用 <code>{'setUser({ user_id: "10001", city: "上海", member_level: "黄金", pay_amount: 199.5, registered_at: "2026-12-01" })'}</code>（其中 <code>pay_amount</code> 为小数，类型为 <code>float</code>；<code>registered_at</code> 被识别为 <code>date</code>）。进入「用户分析 → 属性分析」：</p>
          <ol>
            <li>分析指标选「均值」，指标属性选 <code>pay_amount</code>；用户筛选添加一行 <code>pay_amount</code>「大于」<code>0</code>（排除无付费或 0 值用户）。</li>
            <li>添加分组维度，默认带出的 <code>user_id</code> 改选为 <code>city</code>，点击「查询」。上方出现各城市付费均值的「分布情况」柱状图，下方表格列出各城市均值，底部「整体pay_amount 均值」是全部满足筛选用户的整体人均值（分母为 <code>pay_amount</code> 非空人数）。</li>
            <li>如需进一步看会员等级交叉结构，再「添加分组维度」改选 <code>member_level</code>（或给数值维度配自定义年龄段区间），重新点击「查询」，查看二维明细表；若分组数超过 1000 触发截断提示，再加上 <code>registered_at</code> 区间筛选或改用「按周/按月」汇总收敛分组。</li>
          </ol>
        </div>
      </div>
    </Card>
  )
}

export default PropertyGuide
