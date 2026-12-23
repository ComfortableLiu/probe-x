import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function UserManageGuide() {
  return (
    <Card>
      <GuideHeader title="用户管理说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「用户管理」（路由 <code>/system-config/user</code>，左侧菜单「系统设置 → 用户管理」）由管理员维护后台登录账号：创建新用户、修改昵称/邮箱、启用或禁用账号、重置密码、分配角色以及删除用户。所有接口路径前缀均为 <code>/api/system-config/user</code>。</p>

        <h3>权限要求（重要：后端只认全局管理员角色）</h3>
        <ul>
          <li><strong>后端 <code>AdminGuard</code></strong>：整个 <code>SystemConfigController</code>（<code>/api/system-config</code> 下所有用户、角色、权限、系统、通用设置接口）在控制器类上挂了 <code>@UseGuards(AdminGuard)</code>。它<strong>只检查</strong>当前登录用户是否拥有全局启用的 <code>admin</code> 或 <code>super_admin</code> 角色，<strong>不看</strong> <code>user:view</code>、<code>user:create</code> 等细粒度权限点。</li>
          <li><strong>前端菜单与路由守卫</strong>：菜单「系统设置」对登录用户可见；前端 <code>RouteGuard</code> 对 <code>/system-config/user</code> 检查 <code>ROUTE_PATH_PERMISSION</code> 中配置的页面权限 <code>system:config:user</code>（是否在 <code>permissionInfo.allPermissions</code> 中；<code>admin</code>/<code>super_admin</code> 角色在接口里直接返回全量权限所以必含）。无此权限的用户访问该 URL 会被前端静默跳回首页 <code>/</code>（或触发 <code>validRouter</code> 提示「无权限访问」后跳首页）。</li>
          <li><strong>两者叠加的实际结果</strong>：一个普通自定义角色即使被勾选了 <code>system:config:user</code> 和 <code>user:create</code> 权限点，能通过前端路由守卫进入页面，<strong>调用后端任何用户接口依然会被 <code>AdminGuard</code> 以 HTTP 403「无管理员权限」拒绝</strong>，页面弹出请求错误提示、列表为空。因此本页实际只能由拥有<strong>全局 <code>admin</code> 或 <code>super_admin</code> 角色</strong>的账号正常使用。</li>
        </ul>

        <h3>筛选、表格与加载逻辑</h3>
        <ul>
          <li><strong>筛选表单</strong>：「用户名」（文本，后端 <code>username LIKE %x%</code> 模糊匹配）、「邮箱」（文本，<code>email LIKE %x%</code> 模糊匹配）、「状态」（下拉：全部 / 启用 / 禁用）。两个文本框输入后需点表单下方「<strong>提交</strong>」按钮才把条件写进 URL 并查询；「状态」下拉选中即自动提交。「重置」清空表单字段并重新查询（保留 URL 中 <code>page</code> 等非表单参数，如停在后面页码看到空表请翻回第 1 页）。</li>
          <li><strong>分页与排序</strong>：默认每页 <strong>20</strong> 条（后端限制最大 100），按用户创建时间 <code>createdAt</code> 倒序（新建的用户在最前面）。翻页和改每页条数通过 URL query（<code>page</code>、<code>pageSize</code>）自动重新请求列表。</li>
          <li><strong>自动加载</strong>：每次进入或 URL 在 <code>/system-config/user</code> 下变化时，都会同时拉取用户列表（<code>GET /user/list</code>）和角色下拉候选（<code>GET /system-config/role/list</code>）。右上角刷新图标只刷新用户列表。</li>
          <li><strong>表格列</strong>：用户名、昵称、邮箱、角色（显示角色<strong>名称</strong>的 Tag 列表，无角色显示 <code>-</code>；注意这里直接连表查角色，<strong>不过滤角色是否已禁用</strong>，所以被停用角色的名称 Tag 仍会显示，但权限计算时已失效）、状态（<code>isActive</code> 绿「启用」/ 红「禁用」）、最后登录时间、创建时间（空显示 <code>-</code>）、操作列（宽 280 固定右侧：编辑、分配角色、重置密码、删除）。表格本身没有行内启停开关，启用在「编辑」弹窗里改。</li>
        </ul>

        <h3>完整操作步骤与后端规则</h3>
        <ol>
          <li><strong>新增用户</strong>：点表格上方「新增用户」打开弹窗（标题「新增用户」，宽 600px）：
            <ul>
              <li>「用户名」：必填，正则 <code>/^[a-zA-Z0-9_]&#123;3,20&#125;$/</code>（只能含字母、数字、下划线，长度 3～20 位）。</li>
              <li>「密码」：密码输入框，必填，前端要求最少 6 位。</li>
              <li>「邮箱」：选填（只校验格式 <code>type: &apos;email&apos;</code>，不强制填写）。</li>
              <li>「昵称」：选填文本。</li>
              <li>「状态」开关：默认开启（启用）。</li>
              <li><strong>弹窗里没有「角色」选择项</strong>：新建用户提交时不传 <code>roleIds</code>（后端默认空数组），所以新建出来的账号<strong>默认没有任何角色、没有任何接口权限</strong>，必须创建后再点该行的「分配角色」。</li>
            </ul>
            后端校验：用户名已存在返回「用户名已存在」，邮箱非空且已存在返回「邮箱已存在」（HTTP 200 + 业务 <code>code: -1</code>，前端弹后端 message 并中断后续成功提示，弹窗保持打开）。密码经 HMAC-SHA512 加盐/密钥双层哈希后存库，不落明文。成功提示「创建用户成功」，弹窗关闭并刷新列表。创建后请紧接着完成下一步分配角色。
          </li>
          <li><strong>编辑资料与启用/禁用账号</strong>：点行内「编辑」打开「编辑用户」弹窗：用户名不可改（不显示用户名编辑框），可改「邮箱」（邮箱格式校验；注意后端只在 <code>email</code> 非空且与原值不同时才更新查重，<strong>把邮箱清空成空字符串保存不会清空原邮箱</strong>）、「昵称」、「状态」开关。后端会检查新邮箱是否被其他用户占用（返回「邮箱已被其他用户使用」）。
            <ul>
              <li><strong>禁用（关闭状态开关保存）的即时效果</strong>：后端在更新 <code>isActive = false</code> 的同时执行 <code>token_version = token_version + 1</code>，<strong>立即吊销该用户当前所有登录 token</strong>。之后该用户带着旧 token 请求接口会被登录守卫拒绝（提示账号已停用或会话失效并触发重新登录），实现强制下线。重新启用后用户需用密码重新登录。</li>
              <li><strong>没有防自锁保护</strong>：后端没有禁止禁用或删除「当前登录操作者本人」或内置 <code>admin</code> 账号的逻辑。操作前请核对用户名，避免把自己的管理员账号禁用/删掉（若自己被封禁，需换另一个全局管理员账号登录改回启用）。</li>
            </ul>
          </li>
          <li><strong>分配角色</strong>：点行内「分配角色」打开弹窗（宽 500px）：
            <ul>
              <li>下拉框为多选（<code>mode=&quot;multiple&quot;</code>），选项来自「所有启用（<code>isEnable=1</code>）角色」列表（按创建时间升序，含全局角色和绑定系统的角色，显示角色名称），初始勾选该用户当前的 <code>roleIds</code>。</li>
              <li>保存调 <code>POST /system-config/user/assignRoles</code> 传 <code>{ "{ userId, roleIds }" }</code>。后端先校验角色 ID 都存在（不存在报「部分角色不存在」），然后在事务里<strong>先删除该用户全部旧角色关联，再插入本次选中的</strong>（全量覆盖，不是追加）。把选择清空再保存会清除该用户全部角色。</li>
              <li>成功提示「分配角色成功」并刷新用户列表。用户角色变更会影响后端接口鉴权；被改用户的<strong>前端</strong> <code>permissionInfo</code> 缓存和路由缓存要等其重新拉取权限或刷新页面后才会更新（见下方权限生效表）。</li>
            </ul>
          </li>
          <li><strong>关键陷阱：「全局角色」才参与当前权限计算</strong>：本页分配角色写入 <code>user_role_relation</code> 时 <code>system_id</code> 为 NULL（无系统归属），但后端计算用户权限的代码（<code>/user/rolePermissionList</code> 普通用户分支、<code>AuthorizationService.getGlobalRoles</code>）明确要求<strong>角色本身的 <code>role.system_id IS NULL</code></strong>（且角色启用 <code>is_enable=1</code>、权限启用且为全局权限 <code>permission.system_id IS NULL</code>）。
            <ul>
              <li>因此如果你分配的是「所属系统」绑定了某个业务系统的<strong>系统级角色</strong>，用户列表「角色」列虽然显示了这个角色的名字，<strong>但它不会出现在用户的权限接口结果里，也不会赋予后端接口权限或管理员身份</strong>。</li>
              <li>需要让权限真正生效，请在 <Link to="/guide/system-config/role">角色管理</Link> 中创建并使用「<strong>全局角色</strong>」（所属系统留空/选「全局角色」，<code>systemId = null</code>）进行分配。</li>
            </ul>
          </li>
          <li><strong>重置密码</strong>：点行内「重置密码」打开弹窗（宽 500px），填写「新密码」（至少 6 位）和「确认密码」（两次一致，不一致提示「两次输入的密码不一致」），确认后调 <code>POST /system-config/user/resetPassword</code>。后端<strong>不需要旧密码</strong>，管理员可直接重置，同时把 <code>token_version + 1</code>——<strong>该用户所有现有登录 token 立即失效（被强制下线），必须用新密码重新登录</strong>。成功提示「重置密码成功」。重置结果请线下安全告知对应用户。</li>
          <li><strong>删除用户</strong>：点红色「删除」，在确认气泡（「确定要删除该用户吗？」）点「确定」，调 <code>POST /system-config/user/delete</code>（POST 请求）。后端用 <code>repository.remove(user)</code> <strong>物理删除</strong>该用户行（角色关联随实体级联清理），成功后提示「删除用户成功」并刷新当前页列表（若删的是当前页最后一条导致当前页空了，翻回前一页即可）。后端同样未拦截删除自己或 <code>admin</code> 账号，请格外谨慎。用户自己日常改资料/改密码也可以自行去左下角菜单的 <Link to="/guide/system-config/account">个人中心</Link> 操作（个人中心接口只需本人登录，无需管理员角色）。</li>
        </ol>

        <h3>权限生效时机速查</h3>
        <ul>
          <li><strong>后端权限点检查（<code>PermissionGuard.hasPermissions</code> 和 <code>AdminGuard</code>）</strong>：每次请求实时查 MySQL 角色/分配/权限关系，<strong>立即生效</strong>（新分配或移除的角色马上影响接口鉴权；<code>admin</code>/<code>super_admin</code> 角色在 <code>hasPermissions</code> 中直接放行）。</li>
          <li><strong>登录状态检查（<code>DashboardAuthGuard.validateSession</code>）</strong>：校验 token 中的 <code>tokenVersion</code> 与账户启用状态，用户被禁用、被重置密码或被改密后旧 token 立即被拒。</li>
          <li><strong>前端菜单/页面守卫（<code>permissionInfo.allPermissions</code> 与 <code>CachePermission</code>）</strong>：前端 Redux 里的 <code>permissionInfo</code> 是拉取后缓存的，且前端 <code>CachePermission</code> 对已验证通过的权限路径在内存 Set 里做了缓存（登出或切换账号时清空）。所以刚给用户改了角色后，该用户当前已打开的浏览器页面可能不会立刻更新路由权限，<strong>刷新浏览器页面或重新登录</strong>后完全生效。</li>
        </ul>

        <h3>常见问题</h3>
        <ul>
          <li><strong>给某角色勾了用户管理权限，分配给用户后为什么还是进不去或 403？</strong>两个最常见原因：① 角色是绑定了具体业务系统的「系统级角色」而非「全局角色」，后端全局权限计算直接过滤掉了它（见上文）；② 后端 <code>AdminGuard</code> 只认 <code>admin</code>/<code>super_admin</code>，普通角色即使有 <code>user:create</code> 权限点，在用户管理接口上也会被 <code>AdminGuard</code> 拒绝。另外用户需刷新页面刷新前端权限缓存。</li>
          <li><strong>新增的用户登录后为什么什么页面权限都没有？</strong>新增弹窗不带角色字段，新用户默认零角色。请在列表点「分配角色」给他分配一个启用状态的全局角色（或角色里勾好所需权限）。</li>
          <li><strong>为什么给用户重置密码后他自己说被踢下线了？</strong>这是预期行为：重置密码会让 <code>tokenVersion</code> +1，使旧会话全部失效，保障账号安全。请把新密码告知用户重新登录。</li>
          <li><strong>删错用户了能恢复吗？</strong>删除是物理删除，页面没有回收站或恢复功能，只能重新新增用户并重新分配角色。非必要请优先使用「编辑 → 状态 → 禁用」代替删除。</li>
        </ul>
      </div>
    </Card>
  )
}

export default UserManageGuide
