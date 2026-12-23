import React from "react"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

const cellStyle: React.CSSProperties = {
  border: "1px solid var(--px-color-border-secondary)",
  padding: "8px 12px",
  textAlign: "left",
  verticalAlign: "top",
}

function PortraitGuide() {
  return (
    <Card>
      <GuideHeader title="用户群画像分析说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>用户群画像分析围绕一个目标人群与最多 5 个对比人群，从用户属性分布、属性交叉分布、用户行为分布三个维度刻画人群特征，并支持与基准人群对比的 TGI 指数，帮助回答“这群人是谁、和大盘或其他人群有什么不同、哪些特征最显著”的问题。分析出的显著特征或表格分组还可一键加入特征组合，继续组合圈选、查看组合人数、分析组合人群画像或保存为分群。</p>

        <h3>使用前准备与数据口径</h3>
        <ul>
          <li><strong>权限要求</strong>：页面查询需要权限点 <code>data:analysis:view</code>；下载 Excel 需要权限点 <code>data:analysis:export</code>（无导出权限时不显示“下载”入口）。</li>
          <li><strong>业务用户主体</strong>：画像主体为上报过用户属性的业务用户（<code>users</code> 属性快照），与事件分析中“触发过某事件的用户”口径不同。</li>
          <li><strong>属性与标签来源</strong>：用户属性画像与画像标签当前均使用用户属性承载；可在「更多配置」中选择属性快照日期（标签/分群时间），默认取最新属性快照。</li>
          <li><strong>行为数据来源与时效</strong>：行为圈选与行为分布来自最终清洗表 <code>final_event_log</code>，按服务端时间 <code>$service_time</code>（东八区日期）过滤，离线 T+1 更新，数据截至昨日；因此当天的行为数据无法查询，行为时间结束日期最晚为昨天。</li>
          <li><strong>用户标识关联</strong>：SDK 调用 <code>setUser({ "{ user_id }" })</code> 上报后，<code>user_id</code> 为与 <code>toString($uid)</code> 相同的规范十进制非负整数字符串（如 <code>&quot;12345&quot;</code>，且对应 <code>$uid</code> 不是被排除的匿名值 <code>0</code> 或 <code>18446744073709551615</code>）时，可与行为表记录精确匹配（还需用户站点 <code>web_site</code> 与事件 <code>$web_site</code> 一致）；<code>&quot;00123&quot;</code>（有前导零）或非数值字符串无法精确匹配行为记录，仅参与属性条件与属性/交叉画像，在行为条件下表现为「未触发」。属性与交叉画像不统计 <code>user_id</code> 作为分组维度。</li>
          <li><strong>查询与物化超时</strong>：服务端 ClickHouse 执行时长上限 <code>max_execution_time</code> 对画像查询为 60 秒，对分群物化 <code>INSERT</code> 与导出 Worker 现算查询为 180 秒；客户端连接级 socket 空闲超时由后端环境变量 <code>CLICKHOUSE_REQUEST_TIMEOUT</code>（默认 <code>30000</code> ms）控制，大分群/慢查询部署建议调至 <code>&gt;= 200000</code>（ms）以免 30 秒无响应字节时连接先断开。</li>
        </ul>

        <h3>完整操作步骤</h3>
        <ol>
          <li><strong>配置目标与对比人群</strong>：默认有一个目标人群，可添加最多 5 个对比人群。每个人群支持「规则筛选」（条件组内且/或、条件组之间为且；属性条件与行为条件可混用，行为条件支持触发过 DID、未触发 DID_NOT、触发次数 COUNT、累计值 SUM）或「已有分群」（列出可见分群，无可用成员快照的分群「选用」按钮禁用；若草稿设置了全局 <code>appId</code>，选择弹窗只列出 <code>app_id</code> 等于该值的分群）。改规则、抽样比例、快照日期或应用后自动防抖预估人数（800ms），也可点「计算人数」手动预估；只改人群名称不触发重估；规则未填写完整/未就绪或预估失败时人数显示「-」不显示旧人数，过期响应不覆盖最新人数。点击预估出的人数链接或「保存为分群」按钮可将当前规则物化保存为分群，点「查看用户列表」可查看抽样用户明细。顶部「分群管理」支持改名称/描述/可见范围（「编辑」）、手动「重新计算」、查看「详情」与「删除」，分群搜索框占位「搜索名称」（只按名称模糊匹配），<code>segment/list</code> 接口传 <code>appId</code> 时按 <code>app_id</code> 精确过滤（不在弹窗内直接改圈选规则；需改规则可在人群区改后「保存为分群」另存或调 <code>segment/update</code> 传 <code>rule</code>）。</li>
          <li><strong>更多配置</strong>：设置应用 <code>appId</code>（默认全部应用）、抽样比例（预设或自定义百分比）、属性快照日期，以及 TGI 开关与基准人群（全部用户、指定已有分群；报告/模版带入的自定义规则基准也可直接使用）。</li>
          <li><strong>添加画像信息</strong>：支持三类画像，上限分别为用户属性 12 个、交叉分析 1 个、行为画像 6 个。
            <ul>
              <li>用户属性：数值型支持默认/离散/自定义区间（最多 20 个区间），日期型支持不粒度化或按日/周/月/年粒度。</li>
              <li>交叉分析：选择行属性与列属性组成二维矩阵，可设置交叉轴 TopN。</li>
              <li>行为画像：行为指标模式按 COUNT（触发次数）或 SUM（累计值）数值区间分组；事件属性模式按 FIRST（首次）、LAST（末次）、REACH（触达）统计事件属性值分布，并配置行为时间范围（截至昨日）。</li>
            </ul>
          </li>
          <li><strong>查询与卡片操作</strong>：人群与画像信息调整属于草稿，点击人群配置底部的「查询」后更新下方结果；画像顺序与移除在「画像信息」草稿 chip 区通过「上移」「下移」「×」操作，同样在下次「查询」后生效（结果卡片内不提供内联改名或直接删除卡片按钮）。每张结果卡片支持柱状图、条形图、表格、热力图、环形图、饼图 6 种图型，以及独立展示（每个人群一张子图）与合并视图（多人群同一坐标刻度对比）。在合并视图下选择热力图、饼图或环形图会自动回退为柱状图对比。还可调整排序规则、展示分组数 TopN（未进入 TopN 的非触达分组自动折叠为「其余分组」残差行并单独计算其占比与 TGI），或在「画像信息」头部批量切换全部卡片独立/合并视图。FIRST/LAST 维度卡片子图副标题显示真实分母「触发人数 X」（悬停显示抽样后总人数），其它维度显示「人数 X」；表格「占比」单元格悬停显示占分母比例与（FIRST/LAST 等场景）占人群总人数比例。</li>
          <li><strong>TGI、显著特征与特征组合</strong>：开启 TGI 并查询后，卡片可切换「占比 / TGI」指标：柱状/条形图画 TGI 柱/条并带 100 基准线；热力图用 TGI 色阶（以 100 为中心）；饼图/环形图扇形面积始终按占比绘制（切到 TGI 也一样），Tooltip 同时展示占比百分比与 TGI 数值。点击「显著特征分析」查看显著特征 Top 10 表格与「用户占比 × TGI」四象限散点图（可设最低目标占比与最低人数过滤），点击表格按钮或散点即可把特征加入特征组合。画像表格每行也有「+ 特征」入口（交叉行按行列分组精确匹配）。「特征组合」抽屉将所选特征按「且（AND）」合并规则并去重，自动防抖预估组合人数；若所选特征的快照日期 <code>profileAsOf</code> 不一致，抽屉上方会提示组合圈选与人数预估统一按当前全局属性快照日期计算（而非各特征各自日期）。抽屉支持查看用户列表、保存为分群，或一键「分析当下特征规则的人群画像」把组合人群设为新目标人群并立即查询。</li>
          <li><strong>画像模版与报告</strong>：
            <ul>
              <li>画像模版：只保存画像信息条件组（维度配置）、TGI 开关与基准、抽样比例、快照日期等配置，<strong>不绑定人群包</strong>。支持「使用模版添加」（追加到当前草稿维度）、「切换模版」（替换草稿画像配置，需重新查询生效）、「预览配置」（使用与管理 Tab 均可查看模版维度与配置摘要）、「另存为新模版」，以及管理页的「编辑信息」「复制」「删除」（列表搜索框占位「搜索名称」，只搜名称）。模版管理不直接编辑内嵌维度 <code>config</code> 条件；如需修改模版内条件配置，走「切换模版 → 调整草稿 → 另存为新模版」路径。</li>
              <li>报告：把当前已查询的查询参数、最新卡片显示配置与结果快照一起保存。报告列表行内按钮为「查看」「重新计算并更新」「复制链接」「重命名/编辑」「删除」，顶部快照条提供「复制报告链接」「退出报告快照」。点「查看」用 <code>replace</code> 导航把 <code>reportId</code> 写入 URL（保留其它参数），打开链接也会自动载入该报告快照（需有查看权限）。非创建者且非管理员时「重新计算并更新」按钮禁用（悬停提示仅创建者或管理员可操作；直接调接口无权限返回 <code>code: -100</code>、<code>message</code> 为「无权限修改该报告」，快照不变）。「退出报告快照」、删除当前打开的报告、「重置」人群配置都会清除报告标记与已展示的结果快照（保留当前草稿，回到草稿 + 空态引导，不自动重查），并用 <code>replace</code> 导航从 URL 移除 <code>reportId</code>（保留其它 query 参数）。浏览器前进/后退按钮不会自动重放加载历史报告快照。接口报错提示以后端返回的 <code>message</code> 为准，一次失败只弹一条提示。也可以通过 URL 参数 <code>?templateId=...</code> 直接加载指定画像模版（<code>?appId=...</code> 自动 trim，空白不生效）。</li>
            </ul>
          </li>
          <li><strong>下载 Excel 与导出图片</strong>：正在查看报告快照时点「下载」提交 <code>{"{ reportId }"}</code>，后端直接导出报告保存的结果快照（不重查 ClickHouse）；普通分析结果点「下载」提交 <code>{"{ request }"}</code>（已查询参数 + 最新卡片显示配置），由导出 Worker 现算后生成多 Sheet Excel，弹窗展示进度并在完成后提供下载链接（需手动点击下载）。Excel「用户行为分布」Sheet 末尾附各人群「触发人数」列（FIRST/LAST 有值，其它行为模式为空）。「导出图片」把当前结果卡片离屏渲染后合成为白底 PNG 下载，表格视图会兜底导出柱状图，图表较多时每 10 张一批分多个 PNG 文件下载（批次间隔 400ms，若浏览器拦截多文件下载请允许本站多文件下载）；每张结果卡片头部的「下载图片」按钮可单独导出本卡 PNG（含表格态兜底柱状与多人群拼合图）。</li>
        </ol>

        <h3>指标与分母口径表</h3>
        <div role="region" aria-label="指标与分母口径表" tabIndex={0} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 16, fontSize: 14 }}>
            <thead>
              <tr>
                <th style={cellStyle}>口径项</th>
                <th style={cellStyle}>计算规则与说明</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={cellStyle}>属性分布分母</td>
                <td style={cellStyle}>抽样后该人群总人数（含「未知」桶，「未知」计入分母与分组）。</td>
              </tr>
              <tr>
                <td style={cellStyle}>交叉分布分母</td>
                <td style={cellStyle}>抽样后该人群总人数，单元格占比为「同时满足行列分组的抽样用户数 ÷ 人群总人数」。</td>
              </tr>
              <tr>
                <td style={cellStyle}>行为 COUNT / SUM 指标分布</td>
                <td style={cellStyle}>分母为人群总人数；时间范围内未触发事件的用户按 0 值（0 次或累计值 0）归入对应桶参与分布。</td>
              </tr>
              <tr>
                <td style={cellStyle}>FIRST / LAST 事件属性分布</td>
                <td style={cellStyle}>主占比分母为「触发过该事件的用户数」（首个/末个事件取属性值）；卡片副标题显示「触发人数 X」（悬停显示抽样后总人数），返回 <code>crowdRatio</code> 字段且表格占比单元格悬停可查看占人群总人数比例。</td>
              </tr>
              <tr>
                <td style={cellStyle}>REACH（触达）事件属性分布</td>
                <td style={cellStyle}>分母为人群总人数；同一用户在该属性上触发过多个值时各桶分别去重计数，因此各桶占比之和可能超过 100%（不生成 TopN 残差行，卡片上方有提示）。</td>
              </tr>
              <tr>
                <td style={cellStyle}>自定义数值区间</td>
                <td style={cellStyle}>区间按 <code>[min, max)</code> 左闭右开匹配（开区间端点不限制）；超出所有自定义区间但非空（非 NULL）的值归入「其他」桶；属性值为 NULL 或未上报归入「未知」桶。</td>
              </tr>
              <tr>
                <td style={cellStyle}>TGI 公式与异常值</td>
                <td style={cellStyle}>TGI =（目标人群该组占比 ÷ 基准人群该组占比）× 100。TGI = 100 表示与基准一致，&gt; 100 表示相对基准更显著；基准占比为 0 或无效时 TGI 显示为「-」（null），排序时 TGI 为空的桶恒排最后。</td>
              </tr>
              <tr>
                <td style={cellStyle}>低样本提示</td>
                <td style={cellStyle}>有效分母 <code>denominator</code>（FIRST/LAST 为触发人数，其它维度为抽样后人数）低于阈值 <code>PORTRAIT_LOW_SAMPLE_THRESHOLD = 30</code> 时，后端在 <code>series[i].lowSample</code> / <code>baselineSummary.lowSample</code> 返回 <code>true</code>；前端在卡片头部与表格分母提示区显示橙色「人群低样本」/「基准低样本」Tag 并附悬停说明。小样本 TGI 波动较大，解读需谨慎。</td>
              </tr>
              <tr>
                <td style={cellStyle}>确定性哈希抽样</td>
                <td style={cellStyle}>按用户标识做确定性哈希抽样，同一抽样比例下目标、对比人群与 TGI 基准使用同一用户子集口径，占比与 TGI 计算自洽。</td>
              </tr>
              <tr>
                <td style={cellStyle}>分群快照与重算</td>
                <td style={cellStyle}>保存分群时先校验并抢锁，全量物化新成员后一次 MySQL 更新原子切换 <code>snapshotId</code>、人数与 <code>status: &quot;READY&quot;</code>，画像引用分群时读取该快照成员。物化失败统一写 <code>status: &quot;FAILED&quot;</code> 与 <code>lastError</code>，保留旧 <code>snapshotId</code> 与旧成员快照；引用 <code>status !== &quot;READY&quot;</code> 但仍有 <code>snapshotId</code> 的分群时继续使用旧快照并在人群摘要「注意」（<code>warning</code>）与面板「最近计算失败」标签中提醒。分群「重新计算」（<code>refresh</code>）沿用规则原 <code>rule.profileAsOf</code>（API 显式传 <code>profileAsOf</code> 会覆盖并写回规则）；报告「重新计算并更新」同理为手动触发全量重算，不会后台自动刷新。</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3>常见问题</h3>
        <ul>
          <li><strong>为什么查不到今天的行为数据？</strong>行为画像与行为圈选读取离线清洗表 <code>final_event_log</code>，按东八区服务端时间 <code>$service_time</code> 统计且 T+1 产出，数据截至昨日，因此当天数据需次日清洗完成后才可见。属性画像读取 <code>users</code> 属性快照，不受行为 T+1 限制。</li>
          <li><strong>为什么点击添加特征按钮是灰的？</strong>为保证一键圈选条件与原分组严格等价，「未知」「其他」「其余分组（TopN 残差）」、全量无边界区间、<code>user_id</code>、FIRST/LAST 事件属性分布，以及 SUM 非正数桶、无有效 TGI 的分组不支持一键添加；按钮悬停会显示具体原因。交叉组合若含「未知/其他」行列分组同样不可添加。</li>
          <li><strong>为什么合并视图下饼图、环形图或热力图变成了柱状图？</strong>饼图/环形图只能表达单一系列构成，多人群交叉热力矩阵也难以在同一张图内按人群并排对比，合并视图需要统一坐标轴横向比较多个人群，因此这三类图型在合并视图下会自动回退为分组柱状图并在卡片上方给出提示；切回独立视图即可恢复所选图型。</li>
          <li><strong>修改了草稿人群或画像顺序，为什么下方结果没变？</strong>画像草稿与已展示结果解耦：只有点击「查询」（或特征组合抽屉中「分析当下特征规则的人群画像」）才会请求后端并更新结果与人群摘要；卡片上的图型、排序、TopN、独立/合并切换属于本地展示调整，立即生效且不重新请求后端。</li>
        </ul>

        <div className={styles.scenarioBox}>
          <h4>典型场景：找到高价值付费用户的显著特征并二次圈选</h4>
          <p>将目标人群设为「近 30 天有充值行为（SUM 金额 &gt; 0）的用户」，添加 1 个对比人群「全部活跃用户」，在「更多配置」中开启 TGI（基准选全部用户）并添加城市、会员等级、年龄段等行为/属性画像后点击查询。打开「显著特征分析」查看高占比高 TGI 的右上象限特征，点击添加 2~3 个特征到特征组合，在特征组合抽屉中预估组合人数并点击「分析当下特征规则的人群画像」，即可把组合规则作为新目标人群继续深入画像或保存为分群。</p>
        </div>
      </div>
    </Card>
  )
}

export default PortraitGuide
