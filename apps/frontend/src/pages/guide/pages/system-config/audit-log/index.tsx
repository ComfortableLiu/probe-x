import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function AuditLogGuide() {
  return (
    <Card>
      <GuideHeader title="审计日志说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「审计日志」（路由 <code>/system-config/audit-log</code>，左侧菜单「系统设置 → 审计日志」）用来查询<strong>管理后台 API 的写操作请求记录</strong>：是谁在什么时间、从哪个 IP、用什么 HTTP 方法请求了哪个接口路径，以及结果状态如何。它由后端全局拦截器自动写入 MySQL 审计表，不需要业务代码手工埋点。</p>

        <h3>权限要求</h3>
        <ul>
          <li><strong>后端接口仅全局管理员可用</strong>：<code>GET /api/audit-log/list</code> 所在控制器类级使用了 <code>@UseGuards(AdminGuard)</code>，只放行拥有全局启用 <code>admin</code> 或 <code>super_admin</code> 角色的用户；其他角色查询返回 HTTP 403「无管理员权限」。</li>
          <li><strong>前端路由</strong>：菜单项对登录用户可见；前端 <code>RouteGuard</code> 对 <code>/system-config/*</code> 路径要求具备任一系统配置页面权限（user / role / permission 三选一）且 <code>permissionInfo</code> 已加载，未通过跳回首页。实际完整可用仍需全局管理员身份。</li>
        </ul>

        <h3>哪些请求会被记录（边界比页面文案更细）</h3>
        <ul>
          <li><strong>只记写方法</strong>：全局拦截器 <code>AuditLogInterceptor</code> 只拦截 <code>POST</code>、<code>PUT</code>、<code>DELETE</code>、<code>PATCH</code> 四种 HTTP 方法的请求。<strong>GET 等只读查询不记录</strong>。</li>
          <li><strong>明确跳过的路径</strong>：请求路径里包含以下任意子串的直接放行不记录：
            <ul>
              <li><code>/audit-log</code>：审计日志自身的查询/管理接口；</li>
              <li><code>/api/user/login</code>：本系统的账号密码登录接口<strong>被显式排除了</strong>！所以正常用户登录后台通常<strong>不会</strong>在这里产生一条「登录」审计记录（虽然表格和筛选里有「登录」选项，它只会匹配其它未被排除且路径含 <code>/login</code> 的请求）。</li>
              <li><code>/auth/register</code>：注册路径。</li>
            </ul>
          </li>
          <li><strong>Guard 拦截的请求不记录</strong>：NestJS 的执行顺序是「守卫（Guard） → 拦截器（Interceptor） → 控制器方法（Handler）」。未登录（401）、令牌过期、无管理员权限（403）等被 <code>DashboardAuthGuard</code> 或 <code>AdminGuard</code> 在 Guard 阶段拒绝的请求，<strong>根本不会进入审计拦截器</strong>，因此「谁试图越权操作但被拦住了」这类失败不会出现在审计列表里。只有通过了守卫进入业务处理流程的写请求才会被记录。</li>
          <li><strong>覆盖范围是「数据看板 API 服务」这一个后端进程</strong>：埋点接收服务（<code>receiving-point-service</code>，处理 SDK <code>/point/report</code> 海量事件上报）是<strong>另一个独立服务</strong>，不走这里的 <code>AuditLogInterceptor</code>，所以业务埋点事件上报不会被写进审计日志（也不会把审计表刷爆）。本服务记录的是看板查询保存、分析导出、元数据管理、角色用户管理、画像分群/模版/报告写操作等后台接口请求。</li>
          <li><strong>写日志失败不影响业务</strong>：拦截器在请求成功或抛错的回调里异步调用 <code>createLog(...)</code> 并 <code>.catch(() =&gt; &#123;&#125;)</code> 静默吞掉写入错误，不重试也不阻塞业务响应。极少数数据库抖动瞬间可能漏记单条日志。</li>
        </ul>

        <h3>响应状态码（responseStatus）是怎么算出来的</h3>
        <ul>
          <li><strong>正常完成回调</strong>：取 <code>response?.code || 200</code>。也就是说：普通返回对象经全局包装后 <code>code</code> 为 <code>200</code>，记 <code>200</code>；如果控制器主动返回了错误结果对象（如 <code>ResponseData.error(&apos;...&apos;)</code>，HTTP 状态是 200 但 <code>code = -1</code>），这里记下的是它的业务 <code>code</code>（如 <code>-1</code>）。</li>
          <li><strong>抛异常回调（容易误读）</strong>：只要控制器/下游处理过程直接抛出了异常（包括 <code>BusinessException</code> 业务校验异常、未知运行异常等），拦截器的 <code>error</code> 分支把响应状态<strong>统一写死记为 <code>500</code></strong>——即使业务上其实是「参数错误 / 数据已存在」这类用户输入问题，在审计表里也会显示红色的 <code>500</code>。</li>
          <li><strong>列表里「响应状态」列的颜色规则</strong>：值为空/<code>0</code> 显示 <code>-</code>；<code>200～299</code> 显示绿色 Tag；<code>&gt;= 400</code> 显示红色 Tag；其余数值（比如业务错误码 <code>-1</code>）显示<strong>黄色/橙色（warning）Tag 并保留原始数字</strong>。因此看到红色 500 不一定代表服务器崩了，也可能是某业务操作主动抛了异常，需结合路径与业务现象判断。</li>
        </ul>

        <h3>「操作类型」（action）的推断规则与误读风险</h3>
        <p>审计的「操作类型」不是业务端显式声明的动作名，而是拦截器按<strong>请求 URL 路径里是否包含关键词</strong>硬匹配出来的（按下面顺序依次 <code>includes</code> 判断）：</p>
        <ul>
          <li>含 <code>/create</code> → <code>create</code>（页面显示「创建」）</li>
          <li>含 <code>/update</code> → <code>update</code>（「更新」）</li>
          <li>含 <code>/delete</code> → <code>delete</code>（「删除」）</li>
          <li>含 <code>/login</code> → <code>login</code>（「登录」，受上面排除规则约束）</li>
          <li>含 <code>/logout</code> → <code>logout</code>（前端映射表显示「登出」）</li>
          <li>含 <code>/test-send</code> → <code>test_send</code>（「测试发送」）</li>
          <li>含 <code>/test-connection</code> → <code>test_connection</code>（「测试连接」）</li>
          <li>含 <code>/members/add</code> → <code>add_member</code>（「添加成员」）</li>
          <li>含 <code>/members/remove</code> → <code>remove_member</code>（「移除成员」）</li>
          <li>以上都不包含时按 HTTP 方法兜底：<code>POST</code> → <code>create</code>（「创建」）、<code>PUT</code> / <code>PATCH</code> → <code>update</code>（「更新」）、<code>DELETE</code> → <code>delete</code>（「删除」）。</li>
        </ul>
        <div className={styles.scenarioBox}>
          <h4>为什么「查询」「启停」「重置密码」会显示成「创建」</h4>
          <p>因为大量业务接口虽然语义不是创建，但用的是 <code>POST</code> 且路径里不含 <code>/create</code>、<code>/update</code>、<code>/delete</code> 这些关键词，结果被兜底归类成了「创建」！例如：</p>
          <ul>
            <li><code>POST /system-config/user/resetPassword</code>（重置密码）→ 兜底 <code>POST</code> → 显示「创建」</li>
            <li><code>POST /system-config/user/assignRoles</code>（分配角色）→ 显示「创建」</li>
            <li><code>POST /alert/rules/toggle</code>（启停告警规则）→ 显示「创建」</li>
            <li><code>POST /user-analysis/portrait/query</code> 或 SQL 查询类 <code>POST</code>（路径不含上述关键词的 POST）→ 也会显示「创建」</li>
          </ul>
          <p><strong>看审计时一定要同时看「操作类型」和「请求路径」两列</strong>，以「请求路径」判断真正执行了什么动作；「操作类型」列只适合做粗略筛选辅助。同理用下拉「创建」筛选会把这些兜底 <code>action=create</code> 的非创建接口一起筛出来。</p>
        </div>

        <h3>页面筛选、URL 高级参数与表格列</h3>
        <ul>
          <li><strong>界面筛选表单（只有 3 项）</strong>：
            <ul>
              <li>「操作用户」：文本框，后端按 <code>username LIKE %输入值%</code> 模糊匹配用户名。输入后需点「<strong>提交</strong>」按钮才触发查询（输入过程不自动搜）。</li>
              <li>「操作类型」下拉：全部 / 创建（<code>create</code>）/ 更新（<code>update</code>）/ 删除（<code>delete</code>）/ 登录（<code>login</code>）/ 测试发送（<code>test_send</code>）/ 测试连接（<code>test_connection</code>）。选中即自动提交。注意下拉里<strong>没有</strong>「登出」「添加成员」「移除成员」选项。</li>
              <li>「请求方法」下拉：全部 / <code>POST</code> / <code>PUT</code> / <code>DELETE</code>。选中即自动提交。下拉里<strong>没有 <code>PATCH</code></strong> 选项（后端其实会记录 PATCH 请求，方法列也有 <code>PATCH</code> 紫色 Tag 样式）。</li>
            </ul>
          </li>
          <li><strong>界面没有时间筛选控件</strong>（虽然页面介绍文字写了「支持按时间…筛选」）。但前端 model 和后端接口都支持通过 URL query 传以下额外参数：
            <ul>
              <li><code>startTime</code>、<code>endTime</code>：后端过滤 <code>created_at &gt;= startTime</code> 且 <code>&lt;= endTime</code>（字符串原样传给 MySQL 比较）。</li>
              <li>下拉之外的 <code>action</code> 值（如 <code>action=logout</code>、<code>action=add_member</code>）和 <code>method=PATCH</code>：在地址栏直接改 URL 参数即可生效（后端对 <code>action</code>、<code>method</code> 做等值匹配）。</li>
            </ul>
            示例地址：<code>/system-config/audit-log?startTime=2026-12-23%2000:00:00&amp;endTime=2026-12-23%2023:59:59</code>（URL 中的 <code>%20</code> 是空格编码）。改完地址栏回车会重新加载页面并自动带上这些参数请求。「重置」按钮清掉表单三项对应的 URL 参数重新查询（<code>startTime</code> 等 URL 上原有的额外参数会保留，不需要时请手动从地址栏删掉）。
          </li>
          <li><strong>排序与分页</strong>：按记录创建时间 <code>created_at</code> 倒序（最新在最前），默认每页 <strong>20</strong> 条（后端上限 100），翻页写 URL 自动查询。页面右上角刷新图标重新拉取当前筛选条件的列表；每次 URL 在 <code>/system-config/audit-log</code> 下变化也会自动拉列表。</li>
          <li><strong>表格七列</strong>：
            <ul>
              <li>操作用户：请求用户 <code>username</code>（系统内部无用户上下文时记为 <code>&apos;unknown&apos;</code>）。</li>
              <li>操作类型：按上面的映射表转中文，未在映射表里的值原样显示英文（如 <code>logout</code>）。</li>
              <li>请求方法：彩色 Tag。</li>
              <li>请求路径：后端存的 <code>request.url</code>，<strong>包含 URL query 字符串</strong>（如 <code>/api/user-analysis/...?...</code>），列宽 300px 超长省略显示。</li>
              <li>响应状态：按前述颜色规则显示的 Tag。</li>
              <li>IP地址：记录的请求来源 IP（空显示 <code>-</code>）。</li>
              <li>操作时间：<code>YYYY-MM-DD HH:mm:ss</code>（后端返回 ISO 时间，前端按浏览器本地时区格式化）。</li>
            </ul>
          </li>
          <li><strong>页面不展示请求体，但接口返回里有</strong>：后端在拦截时保存了请求体字符串（<code>requestBody</code>）和 User-Agent（<code>userAgent</code>），<code>/api/audit-log/list</code> 的接口返回 JSON 里也包含这两个字段，<strong>只是当前页面的表格列和 UI 没有把它们渲染出来，也没有详情抽屉</strong>。需要核对某次操作具体提交了哪些参数时，可以用管理员 token 直接调 <code>GET /api/audit-log/list</code>（浏览器开发者工具里看该列表接口的 Response）查看对应记录的 <code>requestBody</code>。</li>
          <li><strong>请求体脱敏与截断规则</strong>：写入前会把请求体转成 JSON 字符串，对键名中包含（不区分大小写）<code>password</code>、<code>secret</code>、<code>token</code>、<code>config</code>、<code>smtp</code>、<code>authorization</code> 的<strong>字符串类型值</strong>用正则替换为 <code>&quot;***&quot;</code>（因此像 <code>webhookConfig</code> 这类含 <code>config</code> 的字符串值也会一起被脱敏成 <code>***</code>，非字符串结构不受这条正则影响），然后<strong>截断为最多前 2000 个字符</strong>存储（超长 JSON 末尾可能被切断）。注意 <code>request.url</code>（路径和 URL query）<strong>不做脱敏</strong>，所以敏感信息不要放在 URL query 参数里传递。</li>
        </ul>

        <h3>常见问题</h3>
        <ul>
          <li><strong>为什么用户登录后台在审计里看不到「登录」记录？</strong>因为拦截器显式跳过了路径包含 <code>/api/user/login</code> 的请求。这是当前代码的刻意排除行为，不是漏记 bug。</li>
          <li><strong>为什么我筛选「创建」出来一堆查询、分配角色、开关切换的记录？</strong>它们的 <code>action</code> 是后端按「未命中路径关键词就用 POST → create 兜底」推断出来的，请看「请求路径」列确认真实动作。</li>
          <li><strong>为什么有人操作失败了但审计里一条记录都没有？</strong>如果失败发生在登录守卫（401 未登录/过期）或管理员守卫（403 无权限）阶段，请求在进入审计拦截器之前就被拒了，不会记录。只有进入业务处理逻辑后的写请求才会被记录（且业务抛异常时状态通常记为 500）。</li>
          <li><strong>为什么审计里看不到业务用户点击按钮、购买下单的记录？</strong>审计日志只针对本管理后台 API 服务的管理接口写请求（且主要是给研发/管理员查后台操作留痕），不是业务埋点行为日志。业务用户行为请去 <Link to="/guide/data-analysis/event">事件分析</Link> 查询。</li>
          <li><strong>「重置」之后列表还是按某个时间段过滤，怎么清掉？</strong>如果你之前在地址栏手动加了 <code>startTime</code>/<code>endTime</code>，「重置」不会删掉这两个非表单字段（表单里也没有对应控件），直接在地址栏删掉它们再回车即可。</li>
        </ul>
      </div>
    </Card>
  )
}

export default AuditLogGuide
