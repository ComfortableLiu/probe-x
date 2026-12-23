import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function DashboardConfigGuide() {
  return (
    <Card>
      <GuideHeader title="看板设置说明" />
      <div className={styles.guideContent}>
        <h3>这个页面管什么</h3>
        <p>「看板设置」（路由 <code>/data-analysis/dashboardConfig</code>，左侧菜单「数据分析 → 看板设置」）是用来<strong>查找和维护已保存看板配置</strong>的列表页。它和另外两个容易混淆的页面分工如下：</p>
        <ul>
          <li><strong>菜单「首页」（<code>/</code>）</strong>：页内标题虽叫「数据看板」，但它是固定的 8 张概览卡、趋势折线和事件流，<strong>不展示</strong>这里管理的看板，见 <Link to="/guide/overview/home">首页说明</Link>。</li>
          <li><strong>菜单「看板」（<code>/dashboard</code>，页内标题「看板」）</strong>：真正平铺展示看板图表/表格卡片的页面，支持全局/单卡日期、拖拽排序、60 秒轮询，见 <Link to="/guide/overview/dashboard">看板说明</Link>。历史文案（包括「保存为看板」弹窗里的提示）中提到的「在首页查看」实际指的就是 <code>/dashboard</code> 这个看板页。</li>
          <li><strong>菜单「数据分析 → 看板设置」（本页）</strong>：以表格形式管理看板配置本身，提供类型筛选、编辑、转为公共看板、删除，以及「创建看板指引」和「说明」入口。</li>
        </ul>

        <h3>权限规则</h3>
        <ul>
          <li>看板列表接口 <code>GET /api/dashboard/list</code> 要求登录即可，但列表本身按可见范围过滤：<strong>个人看板只返回当前用户本人创建的</strong>；公共看板返回所有未设角色限制的公共看板，以及 <code>permissions</code> 角色限制中包含当前用户首个全局角色 <code>roleKey</code> 的公共看板（全局 <code>admin</code> / <code>super_admin</code> 可见全部公共看板）。软删除（<code>isDeleted</code>）的看板不返回。</li>
          <li>写接口的权限点要求（在分析页保存/更新或调接口时需要）：
            <ul>
              <li>创建看板 <code>POST /api/dashboard/create</code>、个人转公共 <code>POST /api/dashboard/convert-to-public</code>：权限点 <code>dashboard:config:create</code>。</li>
              <li>更新看板 <code>POST /api/dashboard/update</code>：权限点 <code>dashboard:config:update</code>。</li>
              <li>删除看板 <code>DELETE /api/dashboard/delete</code>：权限点 <code>dashboard:config:delete</code>。</li>
            </ul>
          </li>
          <li><strong>列表「操作」列按钮的前端显示条件</strong>（注意前端显示规则与后端业务规则不完全相同，按下表理解）：</li>
        </ul>
        <ul>
          <li><strong>个人看板</strong>：当当前用户是看板创建者<strong>或</strong>拥有 <code>admin</code>/<code>super_admin</code> 角色时，行内显示「编辑」「转为公共看板」「删除」。但由于列表接口只返回本人创建的个人看板，正常列表里个人看板的创建者就是你自己。</li>
          <li><strong>公共看板</strong>：当前前端代码只在 <code>type === PERSONAL</code> 时才渲染「编辑」「转为公共看板」「删除」链接，所以<strong>公共看板这一行右侧「操作」列是空白的</strong>（不显示编辑和删除按钮）。管理员如需更新公共看板内容，可在「看板」（<code>/dashboard</code>）页点该卡片「查看详情」跳到分析页修改后点底部「保存模板」（后端允许管理员更新公共看板）；后端删除接口也允许管理员删除公共看板，但当前列表 UI 未提供入口。</li>
          <li><strong>后端对「转为公共看板」的额外限制</strong>：后端 <code>convertToPublicDashboard</code> 强制要求 <code>creatorId === user.userId</code>（只有创建者本人可转换），如果非创建者的管理员通过接口调用会被拒绝「无权限转换此看板」。转换是单向的（已是公共看板会报「该看板已经是公共看板」），页面没有「转回个人看板」按钮。</li>
        </ul>

        <h3>完整操作步骤</h3>
        <ol>
          <li><strong>新建看板</strong>：点击表格上方「创建看板指引」会弹出指引弹窗（本页不能直接在表格里新建空白看板）。标准路径：进入「数据分析」下任一分析页 → 选好条件点「查询」→ 点顶部「保存为看板」→ 在弹窗里填「看板名称」（必填），选择「展示图表」「展示表格」开关（默认都开）→ 确认。弹窗支持保存 7 类分析配置：事件、漏斗、用户路径、归因、UTM、留存、LTV。新建默认都是<strong>个人看板</strong>。</li>
          <li><strong>筛选与浏览列表</strong>：上方筛选表单包含「看板类型」（全部 / 个人看板 / 公共看板）与「分析类型」（全部 / 事件分析 / 漏斗分析 / 用户路径分析 / 归因分析——<strong>下拉只有这 4 种可选</strong>，虽然列表里可能存在 UTM、留存、LTV 类型看板）。下拉项选中变化即更新对应筛选状态并重新拉取当前页列表（该页筛选读的是组件内 state，而非 URL query）。表格列：看板名称、看板类型（公共看板蓝 Tag / 个人看板绿 Tag）、分析类型、创建者、展示图表（是/否）、展示表格（是/否）、创建时间、更新时间、操作。默认分页每页 <strong>10</strong> 条。页面「说明」按钮跳转本说明页，右上角刷新图标按当前页码重新拉取。</li>
          <li><strong>编辑个人看板</strong>：点行内「编辑」，前端会读取看板保存的 <code>config</code>，<strong>只为事件分析、漏斗分析、用户路径分析、归因分析这 4 种类型</strong>展开拼装 <code>queryParams</code>（含保存时存的 <code>timeRange</code> 等参数）并跳转到对应分析页（URL 附 <code>dashboardId</code>）。
            <ul>
              <li><strong>UTM、留存、LTV 类型的个人看板点「编辑」会提示「看板配置为空，无法编辑」</strong>（因为前端 <code>handleEditDashboard</code> 没有处理这三种类型的 <code>config</code> 分支）。如需修改这三类看板，改走「看板」（<code>/dashboard</code>）页 → 卡片「查看详情」→ 分析页底部「保存模板」（该路径由后端 <code>buildDetailUrl</code> 逻辑支持全部 7 种类型）。</li>
              <li>进入分析页后修改条件，点击底部出现的「<strong>保存模板</strong>」按钮（URL 有 <code>dashboardId</code> 时显示，同时顶部「保存为看板」按钮隐藏），在「更新看板 - xx分析」弹窗确认名称与展示开关后提交，才会调 <code>update</code> 更新原看板；只点「查询」不会修改已保存的看板。</li>
            </ul>
          </li>
          <li><strong>转为公共看板</strong>：对个人看板点「转为公共看板」，在弹窗中确认并选择可见角色（<code>permissions</code> 存的是角色 <code>roleKey</code> 字符串数组）。权限角色留空表示<strong>所有用户可见</strong>；指定角色后，只有拥有该角色（且是用户首个全局角色 key 匹配到）的用户或全局管理员可见。转换后立即清除该看板相关缓存。需要权限点 <code>dashboard:config:create</code> 且为创建者本人。</li>
          <li><strong>删除看板</strong>：点「删除」并在确认气泡（「确定要删除该看板吗？」，「确定 / 取消」）中确认，调用 <code>DELETE /api/dashboard/delete</code>。删除是<strong>软删除</strong>（标记 <code>isDeleted = true</code> 并清缓存），会从「看板」页、列表页和分析下拉中消失，<strong>不会删除 ClickHouse 里的原始事件或最终清洗数据</strong>。删除接口要求 <code>dashboard:config:delete</code> 权限，后端校验个人看板须本人创建、公共看板须管理员。</li>
        </ol>

        <h3>常见问题</h3>
        <ul>
          <li><strong>刚保存的看板为什么在本页或「看板」页没立刻出来？</strong>看板列表接口有 <strong>300 秒（5 分钟）</strong> Redis 缓存（列表 key 含用户、类型筛选、分析类型筛选、页码、页大小）。通过本系统接口创建/更新/删除/转公共时会主动清理相关缓存，所以一般立即生效；若后端缓存清理未完成或外部直接改库写入，手动刷新可能仍读到旧缓存。</li>
          <li><strong>为什么我点公共看板那行没有编辑/删除按钮？</strong>当前前端只在个人看板上渲染这些操作链接（见上文权限规则）。更新公共看板内容请用「看板」（<code>/dashboard</code>）页卡片「查看详情」→ 分析页「保存模板」（需管理员权限）。</li>
          <li><strong>为什么 UTM / 留存 / LTV 看板点「编辑」提示配置为空？</strong>本页前端的编辑参数拼装只覆盖了 4 种分析类型；改用「看板」（<code>/dashboard</code>）页卡片的「查看详情」跳转即可正常带回完整配置。</li>
          <li><strong>在分析页改了条件又点了查询，为什么「看板」页里的图没变？</strong>只有点「保存为看板」（新建）或 URL 带 <code>dashboardId</code> 时的「保存模板」（覆盖原看板）才会写回数据库；单纯「查询」只更新当前页面结果，不会改动看板。</li>
        </ul>
      </div>
    </Card>
  )
}

export default DashboardConfigGuide
