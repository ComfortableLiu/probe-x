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

function RoleManageGuide() {
  return (
    <Card>
      <GuideHeader title="角色管理说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「角色管理」（路由 <code>/system-config/role</code>，左侧菜单「系统设置 → 角色管理」）用于基于角色的访问控制（RBAC）：查看系统内置角色与自定义角色、创建自定义角色、给自定义角色分配权限点、删除不再使用的自定义角色，并跳转查看全量只读权限树。</p>

        <h3>权限要求</h3>
        <ul>
          <li><strong>后端只认全局管理员</strong>：本页及附属权限列表页调用的所有接口都在 <code>/api/system-config</code> 前缀下，后端控制器类级守卫为 <code>AdminGuard</code>——只放行拥有<strong>全局启用 <code>admin</code> 或 <code>super_admin</code> 角色</strong>的用户（角色和分配的 <code>systemId</code> 均为 null 且角色启用），<strong>不检查 <code>role:view</code>、<code>role:assign-permissions</code> 等权限点</strong>。普通角色调用一律 HTTP 403「无管理员权限」。</li>
          <li><strong>前端路由守卫</strong>：菜单「系统设置 → 角色管理」对登录用户可见。前端 <code>RouteGuard</code> 对 <code>/system-config/role</code> 要求 <code>permissionInfo.allPermissions</code> 含页面权限点 <code>system:config:role</code>（<code>admin</code>/<code>super_admin</code> 角色的权限接口直接返回全部权限点所以必含），无此权限会被前端跳回首页（<code>appModel.validRouter</code> 也会弹「无权限访问」并跳首页）。</li>
          <li>所以无论编辑、分配权限还是查看，都请使用拥有全局 <code>admin</code> 或 <code>super_admin</code> 角色的账号操作。</li>
        </ul>

        <h3>先理解三个核心概念</h3>
        <h4>1. 系统角色 vs 自定义角色（由 <code>roleType</code> 字段区分）</h4>
        <ul>
          <li>数据库用 <code>roleType</code>（<code>system</code> / <code>custom</code>）区分，前端列表显示蓝色 Tag「系统角色」或绿色 Tag「自定义角色」。</li>
          <li>常见内置系统角色（标识 <code>roleKey</code>）：<code>super_admin</code>（超管）、<code>admin</code>（管理员）、<code>developer</code>（研发）、<code>data_analyst</code>（数据分析师）。内置角色由系统初始化创建，权限点分配在数据库/代码层面约定，<strong>后端禁止通过页面接口修改它们的权限关联</strong>。</li>
          <li>你在页面「新增角色」创建的角色一律是<strong>自定义角色</strong>（后端强制 <code>roleType = CUSTOM</code>、默认启用 <code>isEnable = 1</code>），只有自定义角色能在页面上正常改名称、删除、分配权限。</li>
        </ul>

        <h4>2. 全局角色 vs 系统级角色（由 <code>systemId</code> 字段区分）</h4>
        <p>「所属系统」列显示「全局角色」（灰色 Tag，<code>systemId = null</code>）或某个具体业务系统名称（蓝色 Tag，<code>systemId = 系统id</code>）。</p>
        <div className={styles.scenarioBox}>
          <h4>关键事实：当前只有「全局角色」参与权限计算</h4>
          <p>后端计算用户权限的查询（<code>GET /user/rolePermissionList</code> 普通用户分支 <code>getUserRoleAndPermission</code>）明确写了四个过滤条件：<code>role.is_enable = 1</code>、<code>permission.is_enable = 1</code>、<strong><code>role.system_id IS NULL</code> 且 <code>user_role.system_id IS NULL</code></strong>、<code>permission.system_id IS NULL</code>。后端 <code>PermissionGuard.hasPermissions</code> 与 <code>AdminGuard.isAdmin</code> 也走同样的全局角色过滤（<code>systemId == null</code>）。</p>
          <p>因此，如果你在创建角色时给它选了一个具体的「所属系统」（<code>systemId</code> 非空），或者把它改归属到某个系统，<strong>用户被分配这个角色后，权限汇总接口和后端权限守卫都不会把它算进去</strong>。请在给用户授功能权限时一律使用「<strong>全局角色</strong>」（所属系统选「全局角色」或留空）。</p>
        </div>

        <h4>3. 前端「有效权限」与「角色记录」的区别</h4>
        <ul>
          <li>普通用户的 <code>permissionInfo.allPermissions</code>（前端路由守卫判断依据）来自上述 SQL 过滤后的<strong>全局启用角色 + 启用权限关联</strong>去重汇总。</li>
          <li><code>admin</code> / <code>super_admin</code> 用户在调用 <code>/user/rolePermissionList</code> 时有专门特判：直接返回数据库里<strong>全部角色列表 + 全部权限列表</strong>（<code>getAllRoleAndPermission</code>），所以管理员能看到全部菜单对应的权限 key；同时 <code>AdminGuard</code> 对管理员直接放行。</li>
        </ul>

        <h3>列表、筛选与「所属系统」筛选限制</h3>
        <ul>
          <li><strong>筛选表单四项</strong>：角色名称（文本，<code>roleName LIKE %x%</code>）、角色标识（文本，<code>roleKey LIKE %x%</code>）、角色类型（下拉：全部 / 系统角色 / 自定义角色，映射后端按 <code>roleType</code> 过滤）、所属系统（下拉：全部 / 全局角色 / 各业务系统，选项来自 <code>/system/options</code> 即启用状态的系统）。前两个文本框需点「<strong>提交</strong>」按钮查询；下拉选中即自动提交写入 URL。</li>
          <li><strong>「所属系统」下拉筛选当前不生效</strong>：前端 model 虽然把 <code>systemId</code>（全局角色转成 <code>null</code>、具体系统转成数字）放进了请求参数，但后端控制器 <code>getRoleManageList</code> <strong>参数签名里没有接收 <code>systemId</code></strong>，service 查询条件里也没有加 <code>systemId</code> 过滤。所以选择「全局角色」或某个系统后，列表<strong>仍然返回全部角色</strong>（只按名称、标识、角色类型过滤）。请直接看表格的「所属系统」列辨认角色归属。</li>
          <li><strong>列表分页与列</strong>：按创建时间倒序，默认每页 <strong>20</strong> 条（后端上限 100），正常显示分页器（这里传的是正确的 <code>paginationData</code>）。列为：角色名称、角色标识、角色类型、所属系统（<code>systemId</code> 为空显示「全局角色」）、角色描述（超长省略）、权限数量（只统计关联中 <code>permission.isEnable !== 0</code> 的启用权限条数）、用户数量（关联用户数）、状态（角色 <code>isEnable</code> 绿「启用」/ 红「禁用」）、创建时间、更新时间、操作。</li>
          <li><strong>页面按钮</strong>：表格上方两个按钮：「查看权限列表」（跳只读权限树页）和「新增角色」；右上角刷新图标重新拉当前页角色列表，进入页面时同时拉系统下拉选项。</li>
        </ul>

        <h3>各操作的真实行为与限制</h3>
        <ol>
          <li><strong>新增角色</strong>：点「新增角色」打开弹窗（标题「新增角色」，宽 600px）：
            <ul>
              <li>「角色标识」<code>roleKey</code>：必填，<strong>前端正则限制只能含小写字母和下划线</strong>（<code>/^[a-z_]+$/</code>，提示「角色标识只能包含小写字母和下划线」——注意前端比后端严，后端其实允许数字 <code>/^[a-z0-9_]+$/</code>，所以在页面上请只用小写字母和下划线命名，如 <code>content_editor</code>）。角色标识在编辑时禁用不可改。</li>
              <li>「角色名称」<code>roleName</code>：必填。</li>
              <li>「角色描述」<code>description</code>：选填文本域（3～5 行自适应）。</li>
              <li>「所属系统」<code>systemId</code>：下拉（可清除），选项为「全局角色」（值为 null）加全部启用业务系统（显示「系统名 (systemKey)」）。提示语「选择系统后，该角色将成为系统级角色；不选择则为全局角色」。<strong>按当前权限计算逻辑，请选「全局角色」或留空</strong>。</li>
            </ul>
            后端 <code>createRole</code> 校验：标识和名称不能为空；同一系统归属下 <code>roleKey</code> 和 <code>roleName</code> 均不能重复（分别报「该角色标识在同一系统内已存在」「该角色名称在同一系统内已存在」）；<code>roleKey</code> 不能撞任何已有系统角色的标识（报「该角色标识已被系统角色使用，无法创建」）；<code>systemId</code> 若指定必须是存在的系统 ID。新建弹窗没有权限勾选框（创建时不传 <code>permissionIds</code> 或空数组），创建成功后提示「创建角色成功」并刷新列表，然后再点该行的「分配权限」勾权限。
          </li>
          <li><strong>编辑角色（注意系统角色在页面上的已知问题）</strong>：
            <ul>
              <li>前端显示「编辑」链接的条件：<strong>超管 <code>super_admin</code> 不显示</strong>；其它系统角色（如 <code>admin</code>）和自定义角色都显示。</li>
              <li>自定义角色：可改「角色名称」（同归属内查重，重复报「该角色名称在同一系统内已存在」）、「角色描述」、「所属系统」（可切换全局角色或某系统，提交时 <code>null</code> 表示全局）。<strong>弹窗里没有「状态（isEnable）」开关字段</strong>，所以启停角色不能在这里改（后端另有 <code>POST /role/toggleStatus</code> 接口支持启停自定义角色，但当前页面未封装按钮调用它）。</li>
              <li>非超管系统角色（如 <code>admin</code>）的 UI 陷阱：后端规则规定非超管系统角色<strong>只允许更新 <code>description</code></strong>（如果请求里带了非 undefined 的 <code>roleName</code>、<code>systemId</code>、<code>isEnable</code> 或 <code>permissionIds</code> 就返回「系统角色只能更新描述」）。而前端编辑弹窗对这类角色的「角色名称」输入框是可编辑的，保存时又<strong>总是把 <code>roleName</code> 放进请求体</strong>——结果只要你在页面上点「编辑」→「确定」保存系统角色，<strong>都会收到「系统角色只能更新描述」错误提示</strong>（哪怕你没动名称框）。这是前后端判断口径不一致导致的已知现象，<strong>系统角色的信息建议不要通过页面编辑弹窗修改</strong>。</li>
            </ul>
          </li>
          <li><strong>分配权限（重点：只有自定义角色能保存成功）</strong>：
            <ul>
              <li>所有角色行都显示「分配权限」链接，点击打开宽 800px 的「分配权限」弹窗。弹窗加载启用状态权限树（<code>/permission/list</code>，只含 <code>isEnable=1</code> 的权限）和该角色当前已分配的权限 ID 数组（<code>/role/permissionIds</code>）并默认全部展开。</li>
              <li><strong>超管 <code>super_admin</code></strong>：弹窗顶部显示黄色提示「超管角色拥有所有权限，无需分配」，树表单被禁用不可勾选。后端同样拒绝修改（返回「超管角色拥有所有权限，无需分配」）。</li>
              <li><strong>其它系统角色（如 <code>admin</code>、<code>developer</code>）</strong>：弹窗没有禁用表单，你可以勾选，但点确定提交时后端一律返回「<strong>系统角色的权限由系统配置决定，无法手动修改</strong>」（请求层弹出该错误信息，保存失败，弹窗不关）。系统角色权限请通过初始化脚本/数据库维护，不要在页面上给系统角色改权限。</li>
              <li><strong>自定义角色</strong>：勾选后点「确定」调 <code>POST /role/assignPermissions</code>。后端校验权限 ID 都存在且启用（<code>isEnable = 1</code>），然后在事务中<strong>删除该角色全部旧权限关联，插入去重后的新列表</strong>（全量替换语义；提交空数组 = 清空该角色全部权限）。成功提示「分配权限成功」并刷新角色列表的「权限数量」。被修改角色的用户后端接口权限立即更新，用户浏览器前端缓存需刷新页面更新。</li>
            </ul>
          </li>
          <li><strong>权限树的父子联动与「半选父节点不保存」规则（极易踩坑）</strong>：
            <ul>
              <li>权限树按三级组织：<strong>Level 1 页面权限 → Level 2 功能权限 → Level 3 子功能权限</strong>。节点显示「权限名称 (<code>permissionKey</code>)」，一级节点名称加粗。权限字典在 <code>permission</code> 表维护，页面本身不支持新建权限点（见下方「权限列表」页说明）。</li>
              <li>树组件是 Ant Design <code>Tree</code> 默认的<strong>父子联动勾选模式</strong>（不是 <code>checkStrictly</code>），表单字段绑定的是 <code>checkedKeys</code>。<code>onCheck</code> 回调给出的数组<strong>只包含「全选」状态的节点 key，不包含处于「半选」（indeterminate）状态的父节点 key</strong>。</li>
              <li><strong>后果</strong>：如果你只勾了某个父权限下面的两三个子权限（父权限变成半选框），保存时<strong>父权限点的 ID 不会被提交</strong>，角色只得到那几个子权限 key。假如父权限点正好是前端路由守卫要求的页面权限（比如 <code>system:config:user</code>），子权限即使后端某些接口认，用户进页面时也会被前端 <code>RouteGuard</code> 因缺少父权限 <code>system:config:user</code> 而跳回首页。因此如果角色需要某个页面/父级权限点，请<strong>确保父节点复选框本身是打勾全选状态</strong>（最简单的办法是直接勾选父节点把整支勾全，或勾齐其所有子项）。</li>
            </ul>
          </li>
          <li><strong>删除角色</strong>：只有自定义角色行显示红色「删除」（系统角色前端不显示删除链接，后端也会拒绝「系统角色不可删除」）。点「删除」在确认气泡中确认后调 <code>POST /role/delete</code>。后端检查如果该角色<strong>还有用户正在使用</strong>（<code>user_role_relation</code> 关联计数 &gt; 0），返回错误「<strong>该角色已被 N 个用户使用，无法删除</strong>」——必须先到 <Link to="/guide/system-config/user">用户管理</Link> 用「分配角色」把这些用户身上的该角色移除（注意「分配角色」是全量覆盖，别把用户其它角色弄丢了），再回来删除。通过后物理删除角色及其权限关联，提示「删除角色成功」。删除是物理删除，页面无恢复入口（删除前已强制要求该角色下无关联用户）。</li>
          <li><strong>停用自定义角色</strong>：页面表格有「状态」列显示启用/禁用，但页面没有启停按钮或表单字段。需要停用自定义角色时，可由管理员调接口 <code>POST /api/system-config/role/toggleStatus</code> 传 <code>{ "{ roleId, isEnable: false }" }</code>（后端接口存在且允许停用自定义角色、拒绝停用系统角色）。停用后该角色权限立即失效，也不再出现在用户管理「分配角色」的下拉候选里，但已分配记录仍保留（重新启用后恢复）。</li>
        </ol>

        <h3>附属页面：权限列表（只读权限树）</h3>
        <ul>
          <li>点击表格上方「查看权限列表」跳转到 <code>/system-config/permission-list</code>（菜单里隐藏的页面）。顶部有「返回角色管理」链接按钮可返回本页，标题「权限列表」带刷新按钮，下面是按「页面 → 功能 → 子功能」层级组织的只读权限树（默认全部展开、显示连接线、节点名称、<code>(permissionKey)</code> 和权限描述，不可勾选不可点击修改）。</li>
          <li>前端路由权限：该路径在 <code>ROUTE_PATH_PERMISSION</code> 中映射的是 <code>system:config:permission</code>（不是 <code>permission:view</code>）。后端接口 <code>GET /system-config/permission/list</code> 同样走 <code>AdminGuard</code>（仅全局管理员可调）。</li>
          <li>页面上有一段提示文字写「如需修改权限请前往权限管理页面」—— 但路由配置里「权限管理」（<code>/system-config/permission</code>）<strong>已被整段注释掉</strong>，菜单和路由中都没有这个页面，目前前端<strong>没有维护权限字典本身的页面</strong>。新增权限点、修改权限名称或启停权限需要由研发通过数据库迁移/初始化 SQL 直接维护 <code>permission</code> 表。</li>
        </ul>

        <h3>常见问题</h3>
        <ul>
          <li><strong>为什么我新建了一个角色、勾了权限、分配给用户，他还是什么权限都没有？</strong>依次检查四点：① 角色的「所属系统」是不是选了某个具体业务系统（必须选「全局角色」才会参与全局权限计算）；② 权限树里是不是只勾了子节点导致父级页面权限处于半选未提交；③ 角色的 <code>isEnable</code> 是否为启用（停用角色会被权限 SQL 过滤掉）；④ 用户浏览器是否还用的旧 <code>permissionInfo</code> 缓存，让用户<strong>刷新浏览器页面或重新登录</strong>。</li>
          <li><strong>为什么我点系统角色（比如 admin）的「编辑」保存，提示「系统角色只能更新描述」？</strong>前端保存时固定把角色名称一起传给了后端，而后端对非超管系统角色只要看到请求里有名称字段就拒绝。这是已知的页面交互冲突，请勿用编辑弹窗改系统角色。</li>
          <li><strong>为什么「所属系统」下拉选了「全局角色」，列表里还是有其它系统的角色？</strong>该筛选参数后端未接收、未参与 SQL 过滤（见上文），请直接查看表格「所属系统」列。</li>
          <li><strong>为什么系统角色的「分配权限」弹窗里能勾选，保存却报错？</strong>除超管外前端没有禁用系统角色的权限树，但后端严格禁止修改所有系统角色的权限关联。只有自定义角色能在页面上分配权限。</li>
          <li><strong>删除角色时报「该角色已被 N 个用户使用，无法删除」怎么办？</strong>先去用户管理把仍挂着这个角色的 N 个用户的该角色移除（每个用户点「分配角色」，在已有列表里取消勾选这一个角色保存），再回来删除角色。</li>
        </ul>
      </div>
    </Card>
  )
}

export default RoleManageGuide
