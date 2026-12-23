import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function SystemManageGuide() {
  return (
    <Card>
      <GuideHeader title="系统管理说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「系统管理」（路由 <code>/system-config/system</code>，左侧菜单「系统设置 → 系统管理」）展示和维护后台的<strong>业务系统（System）记录</strong>。这里的「系统」特指后台权限与业务归属维度上的系统对象，它<strong>与 SPM 第一层节点（业务线 / 站点）强绑定</strong>，用于角色管理中「所属系统」维度的组织（区分全局角色与系统级角色）。</p>
        <p>本页只支持两件事：<strong>查看</strong>系统列表与 <strong>修改系统的启用/禁用状态</strong>（<code>isEnable</code>）。页面的系统标识、名称、描述、关联 SPM 节点全部不能在这里修改。</p>

        <h3>系统记录从哪来（强绑定关系）</h3>
        <ul>
          <li><strong>自动创建</strong>：在 <Link to="/guide/point-manage/basic-coding">基础编码管理</Link> 添加一条「业务线/站点」（即 SPM A 层节点）时，后端除了写入 <code>tracking_node</code>，还会自动同步在 <code>system</code> 表创建一条系统记录：
            <ul>
              <li><code>systemKey</code>（系统标识）= 业务线的 <code>code</code>（8 位随机编码）；</li>
              <li><code>systemName</code>（系统名称）= 业务线名称；</li>
              <li><code>description</code>（描述）= 业务线描述；</li>
              <li><code>trackingNodeCode</code>（关联 SPM 节点编码）= 业务线的 <code>code</code>；</li>
              <li><code>isEnable</code>（启用状态）初始为启用（<code>1</code>）。</li>
            </ul>
          </li>
          <li><strong>同步改名</strong>：在基础编码管理里「编辑」业务线的名称或描述，会同步更新对应 <code>System</code> 的 <code>systemName</code> 和 <code>description</code>。本页编辑弹窗里这几项全部禁用（提示「由SPM业务线维护」）。</li>
          <li><strong>不能在本页手工新增或删除</strong>：页面没有「新增系统」或「删除系统」按钮（表格上方 <code>exButtons</code> 明确设为 <code>null</code>）。后端接口同样做了拦截：<code>POST /api/system-config/system/create</code> 直接返回业务错误「系统由SPM业务线/站点自动创建，请在SPM管理中新增业务线」；<code>POST /system/delete</code> 返回「系统删除由SPM业务线删除时自动处理，请在SPM管理中删除业务线」。注意页面提示文案里写「请前往SPM管理页面新增业务线」，实际新增 SPM A 层（业务线/站点）的入口在<strong>基础编码管理</strong>页（SPM 管理页只选已有业务并建 B/C/D）。</li>
        </ul>

        <h3>权限要求</h3>
        <ul>
          <li><strong>后端接口</strong>：所有接口都在 <code>/api/system-config/system/*</code> 下，属于挂了 <code>AdminGuard</code> 的 <code>SystemConfigController</code>，<strong>只有全局 <code>admin</code> 或 <code>super_admin</code> 角色可正常调用</strong>（不看细粒度权限点），其它角色调用会返回 HTTP 403「无管理员权限」。</li>
          <li><strong>前端路由</strong>：菜单「系统设置 → 系统管理」对登录用户可见。前端 <code>RouteGuard</code> 对所有 <code>/system-config/*</code> 路径生效：本路径不在 <code>ROUTE_PATH_PERMISSION</code> 明确映射表中，因此走「任一系统配置页面权限即可」的兜底检查（要求 <code>permissionInfo</code> 已加载且拥有 <code>system:config:user</code>、<code>system:config:role</code>、<code>system:config:permission</code> 中的至少一个），未通过跳回首页；即便通过前端守卫，非全局管理员仍会被后端 <code>AdminGuard</code> 拦截。</li>
        </ul>

        <h3>列表、筛选与分页显示限制</h3>
        <ul>
          <li><strong>筛选表单</strong>：「系统标识」（文本，<code>systemKey LIKE %x%</code>）、「系统名称」（文本，<code>systemName LIKE %x%</code>）、「状态」（下拉：全部 / 启用 / 禁用）。文本输入后点「<strong>提交</strong>」按钮生效；下拉选中即自动提交。「重置」清空表单条件重新查询（URL 中非表单参数如 <code>page</code> 保留）。</li>
          <li><strong>分页器的已知显示缺陷（重要）</strong>：后端 <code>GET /system/list</code> 确实做了数据库分页（默认第 1 页、每页 <code>20</code> 条，按创建时间 <code>createdAt</code> 倒序，返回 <code>{ "{ data, total, page, pageSize }" }</code>），前端 model 也正确保存了当前页数组和分页信息。<strong>但页面组件给表格组件传错了 prop 名</strong>：传的是 <code>pagination=&#123;pagination&#125;</code>，而共享组件 <code>TableComponent</code> 识别的是 <code>paginationData</code>。结果组件收到 <code>paginationData = undefined</code> 后把表格分页器关掉了（<code>pagination: false</code>）。</li>
          <li><strong>这带来的实际现象</strong>：当系统记录<strong>超过 20 条</strong>时，页面永远只展示第 1 页的最多 20 条，<strong>底部不会出现翻页器</strong>（切页参数不在 URL 里时也无法点页码）。应对办法：使用上方「系统标识」「系统名称」或「状态」筛选条件来缩小范围定位目标（筛选条件写入 URL 并触发重新请求，只要 URL 上没有残留的 <code>page</code> 参数就会从第 1 页查起）。</li>
          <li><strong>表格列</strong>：系统标识（<code>systemKey</code>）、系统名称（<code>systemName</code>）、系统描述（空显示 <code>-</code>）、关联SPM节点（有 <code>trackingNodeCode</code> 时显示节点名称（无名称则回退显示编码）加蓝色编码 Tag，否则 <code>-</code>）、状态（绿「启用」/ 红「禁用」）、创建时间、更新时间、操作列（「修改状态」按钮）。</li>
        </ul>

        <h3>修改系统启用状态</h3>
        <ol>
          <li>点击目标行操作列的「<strong>修改状态</strong>」按钮，打开弹窗（标题「编辑系统」，宽 600px）：</li>
          <li>弹窗上半部分的「系统标识」「系统名称」「系统描述」「关联SPM节点（业务线/站点）」都是<strong>灰色禁用态</strong>仅供查看（关联节点下拉显示「业务名称 (编码)」）。</li>
          <li>唯一可修改的表单项是底部的「<strong>是否启用</strong>」下拉框：选「启用」（<code>true</code>）或「禁用」（<code>false</code>），保留当前值作为初始选项。</li>
          <li>点「确定」后只提交 <code>{ "{ id: 系统ID, isEnable: 是否启用 }" }</code> 到 <code>POST /api/system-config/system/update</code>。后端强绑定保护：即使你在请求体里多传了 <code>systemName</code>、<code>description</code>、<code>trackingNodeCode</code>，后端也会忽略，<strong>只更新 <code>isEnable</code> 字段</strong>。</li>
          <li>成功后弹「更新系统成功」提示并刷新列表（前端代码里 model 更新成功会刷一次列表、外层回调又 await 刷一次列表，所以保存后列表请求会连续触发两次，不影响最终显示结果，多耗一次轻量查询）。若更新接口报错，由请求层弹出后端返回的错误信息（model 外层 catch 只打 console.error 不再重复弹窗），弹窗保持打开。</li>
        </ol>

        <h3>系统「启用 / 禁用」到底影响什么</h3>
        <p>这是最容易被误解的地方，以代码实际逻辑为准：</p>
        <ul>
          <li><strong>直接影响：系统选项下拉过滤</strong>。后端提供系统选项的接口 <code>GET /api/system-config/system/options</code>（<code>getSystemOptions</code>）只查询 <code>isEnable = 1</code> 的系统。这个接口被 <Link to="/guide/system-config/role">角色管理</Link> 页和角色「编辑」弹窗用来渲染「<strong>所属系统</strong>」下拉选项。因此<strong>把某个系统禁用后，新建角色或编辑自定义角色时，「所属系统」下拉里就不再出现这个系统</strong>（不能再把新角色归属到它下面）。</li>
          <li><strong>不影响：存量角色与已有权限的即时吊销</strong>。后端计算用户权限（<code>getUserRoleAndPermission</code>、<code>AuthorizationService.getGlobalRoles</code>）和校验管理员身份（<code>isAdmin</code>）时，检查的是<strong>角色自己的 <code>isEnable</code></strong>、权限的 <code>isEnable</code> 以及角色的 <code>system_id IS NULL</code>，<strong>没有任何一处检查 <code>system.is_enable</code></strong>。所以禁用系统不会让挂在该系统上的角色自动失效（不过本来系统级角色在当前全局权限链路里也不生效，见角色管理说明），也不会删除 <code>system</code> 行。已绑定该系统的旧角色编辑弹窗回显 <code>systemId</code> 时，由于下拉选项里已无此项，可能只显示原始 id 数值，改选其它项保存即变更。</li>
          <li><strong>与埋点上报的 <code>app_id</code> 无关</strong>：SDK 上报的 <code>appId</code> 是自由配置的应用标识字符串（写入事件 <code>app_id</code> 列），不是这里的 <code>systemKey</code>，也不在本表校验。禁用这里的系统记录不会拦截埋点上报或事件查询。</li>
        </ul>

        <h3>常见问题</h3>
        <ul>
          <li><strong>我想新增一个「系统」，为什么页面没有新增按钮、调接口还报错？</strong>系统与 SPM 第一层节点强绑定，设计上从 <Link to="/guide/point-manage/basic-coding">基础编码管理</Link> 新增「业务线/站点」自动生成对应系统记录，不允许独立手工创建。</li>
          <li><strong>系统有好几十条，为什么只显示 20 条且底部没有翻页按钮？</strong>前端给表格传分页参数时把 <code>paginationData</code> 误写成了 <code>pagination</code>，导致分页器被关闭而后端仍按每页 20 条分页（见上文）。请用筛选框按名称/标识搜索定位；若 URL 有 <code>page=2</code> 等残留参数，先手动去掉再查。</li>
          <li><strong>在「系统管理」改系统名称为何保存后没变？</strong>本页本来就不允许改名称，编辑弹窗里名称输入框是禁用的，保存也只提交 <code>isEnable</code>。要改名称请到 <Link to="/guide/point-manage/basic-coding">基础编码管理</Link> 编辑对应业务线/站点的名称（会自动同步过来）。</li>
          <li><strong>禁用了一个系统，它的用户权限怎么还在？</strong>禁用系统只影响「所属系统」下拉选项候选（见上文「启用 / 禁用影响什么」），不会吊销角色或用户权限。要停用某个自定义角色的权限，请用角色状态字段（API <code>role/toggleStatus</code>）或从用户身上移除角色。</li>
        </ul>
      </div>
    </Card>
  )
}

export default SystemManageGuide
