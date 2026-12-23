import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function EventManageGuide() {
  return (
    <Card>
      <GuideHeader title="事件管理说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「事件管理」（路由 <code>/point-manage/event</code>，左侧菜单「埋点管理 → 事件管理」）用来查看系统里有哪些事件、哪些已经在元数据表 <code>meta_event</code> 中正式登记，哪些是业务端实际上报了但还没登记的。你可以在这里：</p>
        <ul>
          <li>按事件名/别名搜索、按「来源」筛选已配置或上报发现的事件，查看事件别名、描述、创建/更新人与时间。</li>
          <li>把「上报发现」的事件<strong>补充信息并注册</strong>成正式事件（写入别名、描述，标记为有效状态）。</li>
          <li>点开「已配置」事件的详情抽屉，查看它的元数据关联业务参数和公共参数。</li>
        </ul>
        <p>注意：这里管的是<strong>事件元数据字典</strong>，不是事件数据查询页。要看事件发生的次数、人数和趋势请去 <Link to="/guide/data-analysis/event">事件分析</Link>；接入上报代码请看 <Link to="/guide/sdk/web">Web SDK 埋点指南</Link>。</p>

        <h3>数据来源与「已配置 / 上报发现」口径</h3>
        <ul>
          <li><strong>列表接口</strong>：<code>GET /api/event/list</code>（登录即可访问，没有 <code>@RequirePermissions</code> 权限点限制；未登录会被全局 JWT 守卫拦截）。后端每页大小限制 <code>1～100</code>，页面默认请求每页 <strong>20</strong> 条（URL 无 <code>pageSize</code> 时传 20）。</li>
          <li><strong>已配置（绿 Tag，source = configured）</strong>：来自 MySQL 元数据事件表 <code>meta_event</code> 的全部记录（不带状态筛选时包含各种状态值，不只状态 1）。创建人/更新人昵称、创建/更新时间来自关联用户表和事件时间字段。</li>
          <li><strong>上报发现（橙 Tag，source = reported）</strong>：后端查询 ClickHouse <strong>初步事件表 <code>event_log</code></strong> 中 <code>$service_time &gt;= now() - INTERVAL 7 DAY</code>（服务端当前时间往前推 <strong>7×24 小时</strong>滚动窗口）的所有 <code>DISTINCT $event_name</code>，再剔除已存在于 <code>meta_event</code> 表中的事件名得到。
            <ul>
              <li>因为它查的是 <code>event_log</code>，所以<strong>不需要等 T+1 最终清洗</strong>，初次清洗入库（缓冲满 500 条或 5 秒 flush 一次）后就能被发现。</li>
              <li>反过来，如果某个事件只在 7 天以前上报过、近 7 天没再上报，且还没在 <code>meta_event</code> 注册，它不会出现在「上报发现」里。</li>
              <li>上报发现行的别名、描述、创建人、更新时间为空，创建/更新时间显示 <code>-</code>。</li>
            </ul>
          </li>
          <li><strong>合并与分页顺序</strong>：当不带 <code>status</code> 和 <code>propertyName</code> 参数时，后端把「已配置列表」拼在「上报发现列表」前面合成一个数组（返回的 <code>total</code> 也是两者合计条数），再做内存切片分页。因此列表排在前面的通常是已配置事件，上报发现排在后面，跨页翻页时可能翻到后面页才看到上报发现。</li>
          <li><strong>事件名搜索的后端规则</strong>：已配置事件按 <code>eventName LIKE %关键词%</code> <strong>或</strong> <code>eventAliases LIKE %关键词%</code> 模糊匹配（能搜别名）；未注册的上报事件只按 JS <code>name.includes(eventName)</code> 对<strong>事件名</strong>做子串匹配（大小写敏感）。</li>
        </ul>

        <h3>筛选表单的真实触发方式（重要）</h3>
        <p>页面顶部筛选表单有三项：「事件名」（文本输入框）、「事件状态」（禁用的文本框，仅作展示占位）、「来源」（下拉：全部 / 已配置 / 上报发现），下方有「提交」「重置」按钮：</p>
        <ul>
          <li><strong>文本框「事件名」</strong>：打字时只更新表单值，<strong>不会边输边查</strong>。输入完成后点击「<strong>提交</strong>」按钮才会把条件写入 URL query 并重新请求列表。分页翻页通过 URL 的 <code>page</code>、<code>pageSize</code> 参数驱动重新请求。</li>
          <li><strong>「来源」下拉</strong>：选中即触发提交并写入 URL 参数 <code>source</code>（<code>configured</code> / <code>reported</code>）。但注意：<strong>前端没有把 <code>source</code> 传给后端接口</strong>，后端依然返回未按来源过滤的那一页数据；前端再用 <code>item.source === query.source</code> 对<strong>当前页已拿到的这 20 行</strong>做过滤显示。</li>
          <li>因此选「上报发现」时可能出现「当前页全是已配置事件 → 表格空白，但底部分页总数 total 仍是合并后的总数」的现象。<strong>这不是系统里没有上报发现的事件</strong>，只是它们不在当前页；建议改用事件名关键词搜索，或直接翻到后面的页码查看。</li>
          <li>「重置」按钮会重置表单控件并提交，清掉表单对应的 URL 参数并重新查询；URL 上的 <code>page</code> 等非表单字段会保留（若重置后停在后面页码看到空列表，点回第 1 页即可）。</li>
        </ul>

        <h3>表格列与操作</h3>
        <ul>
          <li><strong>列</strong>：事件名（左侧固定）、来源（绿「已配置」/ 橙「上报发现」）、事件别名、事件描述、创建人（昵称）、创建时间（<code>YYYY-MM-DD HH:mm:ss</code>）、更新人、更新时间、操作（右侧固定）。表格横向超出可滚动。</li>
          <li><strong>已配置事件的「详情」</strong>：点击蓝色「事件名」链接或右侧「详情」都会打开宽 600px 的详情抽屉（标题为事件名）：
            <ul>
              <li><strong>基本信息</strong>：显示事件别名、描述与状态原始值（代码里直接并排拼接三个字段，无标签分隔）。</li>
              <li><strong>业务参数</strong>：打开抽屉时若尚未加载过属性，请求 <code>GET /api/property/list?eventName=...</code>。表格列为属性名、属性类型、业务类型、属性说明（<code>eventPropertyRemark</code>）、创建人、创建时间、更新人、更新时间（无分页，一次展示全部返回行）。只显示已在元数据关联表（<code>eventPropertyRelations</code>）中绑定到该事件的属性，<strong>不是扫描事件日志得出实际上报字段列表</strong>。该列的「业务类型」前端渲染把数值 <code>1</code> 显示为「业务属性」、<code>2</code> 显示为「系统属性」，与枚举里 <code>COMMON=1</code>、<code>BUSINESS=2</code> 的中文含义存在历史错位——判断一个属性是不是公参请以 <Link to="/guide/point-manage/property">属性管理</Link> 列表的「是否公参」列为准。</li>
              <li><strong>公共参数</strong>：默认收起的折叠面板，展开「查看」后展示公共参数表（列：属性名、属性类型，数据来自公共属性列表 <code>/property/commonList</code>）。</li>
              <li>抽屉只读，不提供修改别名/描述的输入框。修改已注册事件信息目前页面没有编辑入口（后端 <code>updateEventByName</code> 方法存在但未在控制器暴露 PUT/POST 更新路由），如需改描述可在库表维护或调后端后续开放的接口。</li>
            </ul>
          </li>
          <li><strong>上报发现事件的「补充信息」与注册</strong>：只有 <code>source === &apos;reported&apos;</code> 的行右侧显示「补充信息」。点击打开「注册事件」弹窗：
            <ol>
              <li>「事件名」输入框禁用不可改（固定为当前上报的事件名）。</li>
              <li>填写「事件别名」（选填文本）和「事件描述」（选填文本），点「注册」（或「取消」关闭）。</li>
              <li>前端调用 <code>POST /api/event/register</code>，<strong>该接口要求权限点 <code>event:create</code></strong>（全局 <code>admin</code> / <code>super_admin</code> 自动具备；普通角色没有该权限时后端返回 403，前端弹出错误提示，弹窗保持打开）。</li>
              <li>后端检查 <code>meta_event</code> 中该 <code>eventName</code> 是否已存在：已存在返回业务错误「事件已存在」（页面弹后端 message）；不存在则插入 <code>eventName</code>、<code>eventAliases</code>（空则 <code>&apos;&apos;</code>）、<code>eventRemark</code>（空则 <code>&apos;&apos;</code>）、<code>status = VALID(1)</code> 及当前操作人 ID。</li>
              <li>成功后提示「注册成功」，关闭弹窗并重新拉取列表。此后该事件进入「已配置」来源，不再出现在近 7 天「上报发现」里（因为查上报发现时已排除所有 <code>meta_event</code> 中的事件名，不受状态影响）。</li>
            </ol>
          </li>
        </ul>

        <h3>与事件分析页面的关系</h3>
        <ul>
          <li>事件分析等分析页选择事件的简化下拉数据来自 <code>GET /api/event/list/simple</code>：只返回 <code>meta_event</code> 中 <code>status = VALID(1)</code> 的已注册事件（含 <code>eventName</code>、<code>eventAliases</code>、<code>eventRemark</code>）。因此「上报发现」的未注册事件可能<strong>不会出现在分析页的事件下拉候选里</strong>（或需直接输入/确认，以各分析页选择器为准），正式使用前建议先在事件管理里「补充信息」注册。</li>
          <li>注册了事件元数据<strong>不会自动给 ClickHouse 加业务属性列</strong>。事件的自定义业务字段能不能落库和分析，取决于 <code>event_log</code>/<code>final_event_log</code> 是否有对应列（通过 <code>POST /api/property/create</code> 建列并写入 <code>meta_property</code>）。详见 <Link to="/guide/point-manage/property">属性管理说明</Link> 与 <Link to="/guide/sdk/web">Web SDK 埋点指南</Link>。</li>
          <li>事件列表有模型层缓存状态：每次进入 <code>/point-manage/event</code>（含首次挂载与 URL query 变化）都会重新调 <code>getEventList</code>；点击详情后属性列表缓存在当前行的内存对象上，同一次页面会话内重复打开同一行不会重复请求属性接口（刷新页面或点顶部刷新重拉列表后可重新拉取）。</li>
        </ul>

        <h3>常见问题</h3>
        <ul>
          <li><strong>明明刚上报了自定义事件，为什么在列表里搜不到？</strong>先确认已点「提交」按钮（文本框不点提交不发请求）；再确认该事件是否已成功写入初步事件表 <code>event_log</code>（去「系统数据 → 元数据」看初次清洗成功率/数据量，或在「事件管理」清掉搜索词翻到最后几页找橙色「上报发现」）。另外近 7 天窗口按 <code>$service_time</code> 滚动计算，超时窗口未注册的不再显示。</li>
          <li><strong>为什么选了「来源 = 上报发现」后表格是空的，但底下显示总数有几百条？</strong>来源筛选只过滤当前页数据，后端总数未按来源过滤（见上文筛选说明）。请配合事件名关键词搜索或切换页码。</li>
          <li><strong>为什么点「注册」提示 403 无权限？</strong>注册接口要求 <code>event:create</code> 权限点。请联系管理员给你的全局角色分配该权限（在 <Link to="/guide/system-config/role">角色管理</Link> 分配权限），或由管理员代为注册。</li>
          <li><strong>注册了事件，为什么事件管理详情里「业务参数」是空的？</strong>该表只查元数据关联关系 <code>eventPropertyRelations</code> 中已登记的事件-属性绑定，而 <code>property/create</code> 建属性时只建 CH 列和写 <code>meta_property</code>，并不会自动往事件-属性关联表插关系记录，所以常常为空。这不代表事件数据里的属性列没有写入。</li>
        </ul>
      </div>
    </Card>
  )
}

export default EventManageGuide
