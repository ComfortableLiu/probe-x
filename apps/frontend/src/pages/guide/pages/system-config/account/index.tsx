import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function AccountCenterGuide() {
  return (
    <Card>
      <GuideHeader title="个人中心说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「个人中心」（路由 <code>/account</code>，支持 <code>.html</code> 别名）是给<strong>当前登录用户本人</strong>自助管理账号信息的页面：修改自己的邮箱和昵称、查看/修改自己的登录密码，以及查看自己当前生效的角色与权限列表。</p>
        <p>入口位置：在页面<strong>左下角的用户名菜单</strong>（显示当前昵称或用户名的菜单按钮）点开，第一项就是「个人中心」（同菜单里还有「系统说明」和「退出登录」）。它在路由配置里设为隐藏（<code>isHidden: true</code>），所以不会出现在左侧主功能菜单列表里。</p>
        <p>和「系统设置 → 用户管理」的区别：「用户管理」是管理员管理全公司所有账号的页面（后端要求全局 <code>admin</code>/<code>super_admin</code>），而「个人中心」任何登录用户都能访问，<strong>只能操作自己的账号信息</strong>，不需要管理员权限。</p>

        <h3>访问与接口权限</h3>
        <ul>
          <li>页面只要求已登录（前端路由守卫检查本地存有登录 token；未登录访问会跳到登录页并带 <code>redirectUri</code> 回跳参数）。它不以 <code>/system-config/</code> 开头，也不在页面权限点拦截表内，普通用户可直接打开。</li>
          <li>调用的 3 个接口都在用户控制器（<code>/api/user</code>）下，各自挂了 <code>JwtAuthGuard</code>（校验 JWT 并取当前 token 对应的 <code>userId</code> 作为操作目标，<strong>后端只按 token 里的 userId 改本人数据，前端无法通过传别人 userId 改别人资料</strong>）：
            <ul>
              <li><code>GET /api/user/profile</code>：读取本人用户信息和 <code>hasPassword</code> 标记。</li>
              <li><code>POST /api/user/profile/update</code>：更新本人邮箱、昵称。</li>
              <li><code>POST /api/user/changePassword</code>：修改本人密码。</li>
            </ul>
          </li>
        </ul>

        <h3>页面布局与功能说明</h3>
        <p>页面顶部大标题「个人中心」，正文采用左右响应式分栏（宽屏下左侧占 16/24，右侧占 8/24；窄屏自动上下堆叠）。</p>

        <h4>左侧 1：基本信息卡片</h4>
        <ul>
          <li><strong>查看态</strong>展示 6 个字段：用户名（不可修改）、邮箱（无值显示 <code>-</code>）、昵称（无值显示 <code>-</code>）、状态（启用绿 Tag / 禁用红 Tag）、最后登录（格式 <code>YYYY-MM-DD HH:mm:ss</code>）、创建时间。右上角蓝色「编辑」按钮进入编辑态。</li>
          <li><strong>编辑态</strong>只开放两个输入框（两列并排）：
            <ul>
              <li>「邮箱」：前端只校验邮箱格式（提示「请输入有效的邮箱地址」），可填可不填的输入框外观，但<strong>后端规则不允许清空或全空</strong>（见下方）。</li>
              <li>「昵称」：最大长度 <strong>50</strong> 字符（超限提示「昵称长度不能超过50个字符」）。</li>
            </ul>
          </li>
          <li>按钮变为「取消」和「保存」：
            <ul>
              <li>「取消」：不发送请求，把表单恢复为当前 <code>userInfo</code> 中的邮箱和昵称，退回查看态。</li>
              <li>「保存」：调用 <code>POST /user/profile/update</code> 提交 <code>{ "{ email, nickname }" }</code>。成功后用返回值更新本地存储的用户信息和 Redux 状态（左下角菜单显示的昵称也会跟着更新），弹出「<strong>个人信息更新成功</strong>」，自动退出编辑态回到查看态。</li>
            </ul>
          </li>
          <li><strong>后端更新资料的两条特殊规则（保存失败提示原因）</strong>：
            <ul>
              <li><strong>两个字段不能都为空</strong>：后端先判断 <code>if (!data.email &amp;&amp; !data.nickname)</code> 返回「<strong>至少需要更新一个字段</strong>」。所以如果你把邮箱和昵称都清空（或本来两者都为空直接点保存），会报这个错。</li>
              <li><strong>邮箱一旦传值就必须符合邮箱正则、不能是空串</strong>：只要请求里带了 <code>email</code> 字段（前端总是带上输入框值，清空了就是空字符串 <code>&apos;&apos;</code>），后端就用正则 <code>/^[^\s@]+@[^\s@]+\.[^\s@]+$/</code> 校验格式——<strong>空字符串通不过，会报「邮箱格式不正确」</strong>！所以已有邮箱在界面上<strong>不能被清空保存</strong>（想清空做不到；想换邮箱直接填新合法邮箱）。若新邮箱已被别的账号使用，报「<strong>邮箱已被其他用户使用</strong>」。昵称长度超 50 报「昵称长度不能超过50个字符」。</li>
              <li>昵称传空字符串但邮箱合法非空时可以通过第一关与正则（昵称允许改成空字符串）。</li>
              <li>保存失败时前端 <code>handleSave</code> 的 catch 只打印 console 错误，页面上的错误提示由统一请求层弹出后端返回的 message（弹一次错误提示，页面仍停留在编辑态）。</li>
            </ul>
          </li>
        </ul>

        <h4>左侧 2：安全设置（修改密码折叠面板）</h4>
        <ul>
          <li>「安全设置」卡片内是一个默认收起的折叠面板，标题为「修改密码」（右侧带锁图标）。点击展开表单。</li>
          <li><strong>「旧密码」框是否必填</strong>：进入页面时会调 <code>GET /user/profile</code> 获取 <code>hasPassword</code>（后端根据数据库里 <code>password_hash</code> 是否非空计算得出，接口返回的用户信息里 <code>passwordHash</code> 字段已替换为掩码 <code>&apos;*******&apos;</code>，不会暴露真实哈希）：
            <ul>
              <li>若 <code>hasPassword = true</code>（已经设过密码，绝大多数账号都是这种）：显示普通「旧密码」输入框，<strong>必填</strong>（提示「请输入旧密码」）。</li>
              <li>若 <code>hasPassword = false</code>（数据库原本无密码哈希）：显示 label「旧密码（首次设置密码可不填）」的非必填输入框（带问号提示）。但如果获取用户信息接口请求失败，前端兜底把 <code>hasPassword</code> 当作 <code>true</code> 处理（仍要求填旧密码）。</li>
            </ul>
          </li>
          <li><strong>「新密码」</strong>：必填，前端要求至少 <strong>6</strong> 个字符（提示「密码长度至少6个字符」）。「确认新密码」：必填，两次不一致提示「两次输入的密码不一致」。</li>
          <li><strong>底部「保存」「取消」按钮</strong>：「取消」清空密码表单并把折叠面板收起；「保存」校验通过后调 <code>POST /user/changePassword</code>（传 <code>{ "{ oldPassword, newPassword }" }</code>，旧密码空串会被后端处理为 null）。</li>
          <li><strong>后端改密码的完整校验规则</strong>：
            <ul>
              <li>新密码不能为空、长度必须在 <strong>6～200</strong> 个字符之间（超长报「新密码长度不能超过200个字符」）。</li>
              <li><strong>传了旧密码时</strong>：新密码与旧密码相同报「<strong>新密码不能与旧密码相同</strong>」；旧密码不正确报「<strong>旧密码错误</strong>」（密码比对使用 HMAC-SHA512 与恒时比较 <code>timingSafeEqual</code>）。</li>
              <li><strong>没传旧密码（留空）时——限制非常严格</strong>：后端只放行「<strong>用户名恰好为 <code>admin</code></strong>」这一内置账号，且还要求它数据库里的 <code>passwordHash</code> 原本就是空的（首次初始化场景）：
                <ul>
                  <li>用户名不是 <code>admin</code>：直接报「<strong>非admin账号必须提供旧密码</strong>」。所以普通账号即使前端因为 <code>hasPassword=false</code> 显示了「可不填」提示，留空提交也会被后端拒绝——没有旧密码的非 admin 用户请改用 <Link to="/guide/system-config/user">用户管理</Link> 由管理员「重置密码」（不需要旧密码）。</li>
                  <li>用户名是 <code>admin</code> 但数据库里已经有密码了：报「<strong>请提供旧密码</strong>」。</li>
                </ul>
              </li>
              <li><strong>并发改密冲突保护</strong>：更新 SQL 带上当前 <code>tokenVersion</code> 作为条件（乐观锁），如果同时有两个改密请求（或期间被重置过密码导致版本号变了），只有一个能更新成功，另一个返回「<strong>会话已变更，请重新登录后重试</strong>」。</li>
            </ul>
          </li>
          <li><strong>修改成功后的连锁反应</strong>：
            <ul>
              <li>后端将新密码做双层 HMAC-SHA512 哈希存库，并把 <code>token_version + 1</code>——<strong>你当前以及其它设备上所有已签发的登录 token（含 refresh token）全部立即失效</strong>。后端登录守卫检测到凭证版本变化后，旧会话请求一律拒绝。</li>
              <li>前端弹出「<strong>密码修改成功，请重新登录</strong>」，清空密码表单并收起折叠面板，<strong>延迟 1.5 秒后执行 <code>window.location.href = &apos;/login&apos;</code> 跳转到登录页</strong>（是整页刷新跳转，不是单页路由 push）。请在这 1.5 秒内看完提示，跳转后用新密码登录。</li>
            </ul>
          </li>
          <li><strong>修改失败时可能看到两条相同的错误提示</strong>：业务错误（如「旧密码错误」）在统一请求层已经弹过一次 <code>message.error</code>，而个人中心页面的 <code>catch</code> 里又写了一次 <code>message.error(error?.msg || &apos;密码修改失败&apos;)</code>，导致两条内容一样的红提示叠在一起。这只是前端重复提示的小问题，<strong>密码只会尝试修改一次且失败后不会被改动</strong>。</li>
        </ul>

        <h4>右侧栏：角色与权限展示（只读）</h4>
        <ul>
          <li><strong>数据来源</strong>：右侧两块读取的是 Redux 中 <code>userModel.permissionInfo</code>（来自接口 <code>GET /api/user/rolePermissionList</code>），<strong>个人中心组件本身进入时只重新请求了 <code>GET /user/profile</code>，没有主动重新拉取 <code>rolePermissionList</code></strong>。所以展示的是页面加载/上次拉权限时缓存下来的角色和权限。如果管理员刚给你调了角色，请<strong>刷新浏览器页面（或重新登录）</strong>后再进个人中心查看最新结果。</li>
          <li><strong>「角色」区块</strong>：列出角色蓝色名称 Tag 和旁边的灰色 <code>roleKey</code>；为空时显示「暂无角色」。
            <ul>
              <li>普通用户看到的是自己名下<strong>启用的全局角色</strong>（<code>role.system_id IS NULL</code> 且分配 <code>system_id IS NULL</code> 且角色启用）——绑定业务系统的「系统级角色」不会出现在这里。</li>
              <li><strong>如果你拥有 <code>admin</code> 或 <code>super_admin</code> 角色</strong>：后端 <code>/rolePermissionList</code> 对管理员走了特殊分支直接返回「数据库全部角色 + 全部权限」，所以管理员在右侧「角色」列表里看到的可能是<strong>系统里所有角色的清单</strong>（包括自己并没有挂的其它角色），这是接口复用返回值导致的展示现象，并不代表这些角色都单独分配给了你。</li>
            </ul>
          </li>
          <li><strong>「权限」区块</strong>：标题右侧显示「共 X 项」，逐条列出权限名称（加粗）和权限标识 <code>permissionKey</code>（灰色小字）；为空显示「暂无权限」。普通用户为启用的全局权限去重结果；管理员为系统全部权限列表。这里的权限数量和列表与用户管理「角色」Tag 的简单罗列不同，反映的是权限点汇总。</li>
        </ul>

        <h3>常见问题</h3>
        <ul>
          <li><strong>为什么我想把个人中心里的邮箱清空保存，提示「邮箱格式不正确」或「至少需要更新一个字段」？</strong>后端对传入的 <code>email</code> 字段强制执行非空邮箱正则，且要求邮箱与昵称至少一个非空（见上文规则）。个人中心不支持清空已有邮箱，只能换填新的合法邮箱。</li>
          <li><strong>忘记旧密码，在个人中心留空旧密码想直接设新密码，为什么报「非admin账号必须提供旧密码」？</strong>后端只允许用户名为 <code>admin</code> 且库里密码哈希原本为空的账号在首次设置时免填旧密码，普通用户必须提供正确旧密码。忘记旧密码时请找管理员在「用户管理 → 重置密码」直接重置（管理员重置不需要你的旧密码，重置后旧 token 失效需重新登录）。</li>
          <li><strong>改完密码后为什么 1.5 秒就跳到登录页，之前的页面还能用吗？</strong>改密成功会让 <code>tokenVersion + 1</code>，旧 token 在后端立即作废；跳转登录页是正常安全流程，请用新密码重新登录。若跳转后仍看到页面，刷新一下或手动访问业务地址也会因鉴权失败回到登录流程。</li>
          <li><strong>管理员刚给我加了角色，个人中心右侧怎么还没变？</strong>个人中心只重新拉取了 <code>profile</code> 没重拉 <code>rolePermissionList</code>，右侧用的是内存里的旧权限数据，刷新一下浏览器即可更新。</li>
        </ul>
      </div>
    </Card>
  )
}

export default AccountCenterGuide
