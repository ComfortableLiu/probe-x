import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function BasicCodingGuide() {
  return (
    <Card>
      <GuideHeader title="基础编码管理说明" />
      <div className={styles.guideContent}>
        <h3>用来解决什么问题</h3>
        <p>「基础编码管理」（路由 <code>/point-manage/basic-coding</code>，左侧菜单「埋点管理 → 基础编码管理」）当前只包含一个业务模块：<strong>业务线 / 站点</strong>。它维护的是 SPM 四位编码 <code>A.B.C.D</code> 中的第一段 <strong>A（业务线/站点）</strong>对应的字典节点，是多业务线、多站点运营时使用 SPM 的起点。</p>
        <ul>
          <li>在这里创建一条业务线/站点，会生成一个全局唯一的 <code>code</code>（A 段编码），并自动在「系统管理」同步创建一条强绑定的系统记录。</li>
          <li>「SPM 管理」页顶部的「业务」选择器列出的就是这里的 SPM A 层节点；选好业务后才能继续维护 B 页面、C 模块、D 点位。</li>
          <li>与「SCM 管理」里的 A 区分：SPM 的 A（站点/业务）在<strong>本页</strong>维护；SCM 的 A（内容来源）在「SCM 管理」页面自己的 A 列里「新增A」维护，两者互不相干。</li>
        </ul>

        <h3>数据存储与编码规则</h3>
        <ul>
          <li><strong>存储位置</strong>：业务线/站点存放在 MySQL 表 <code>tracking_node</code> 中，固定字段特征为 <code>type = &apos;spm&apos;</code>、<code>level = 1</code>（<code>TrackingNodeLevel.LEVEL1</code>）。列表接口 <code>GET /api/tracking/spm/business/list</code> 查询所有 SPM 一级节点（不按状态过滤），按 <code>updateTime</code> 倒序排列，不分页一次全部返回。</li>
          <li><strong>编码 <code>code</code> 的生成方式</strong>：由后端随机生成（<code>generateUniqueCode</code>），格式是 <strong>8 位随机字符</strong>，字符集为大小写英文字母加数字（<code>A-Za-z0-9</code>），例如 <code>SZZsKOvk</code>。后端生成后会查库去重，最多尝试 5 次碰撞重试，都撞上才报「生成节点编码失败，请重试」。因此编码是<strong>无业务含义的随机短码</strong>，业务含义看「名称」和「描述」。</li>
          <li><strong>编码不可手填也不可改</strong>：新增弹窗里没有编码输入框（只有名称和描述），编辑弹窗里编码只读展示。新建后不要指望修改编码——业务含义变了请改名称/描述，或在确有必要时新建一条并迁移点位（当前 UI 不支持迁移下级编码）。</li>
          <li><strong>初始状态固定为启用</strong>：新建时后端写死 <code>status = TrackingNodeStatus.VALID(1)</code>。表格「状态」列只有判断 <code>status === 1</code> 显示绿色「启用」，其余值一律显示红色「禁用」文案。</li>
          <li><strong>与「系统管理」的强绑定同步</strong>：
            <ul>
              <li>新建业务线时，后端除了写 <code>tracking_node</code>，还会尝试同步在系统表（<code>system</code>）插入一条记录：<code>systemKey = code</code>（系统标识等于 A 编码）、<code>systemName = name</code>、<code>description = 描述</code>、<code>trackingNodeCode = code</code>、<code>isEnable = 1</code>。同步 System 失败会被 <code>try/catch</code> 捕获只打印后端错误日志，不影响 <code>tracking_node</code> 节点本身保存成功。</li>
              <li>编辑业务线名称/描述时，后端同步更新 <code>tracking_node</code> 并更新关联 <code>System</code> 的 <code>systemName</code> 和 <code>description</code>（前提是 <code>updateTime</code> 和字段正常写入）。</li>
            </ul>
          </li>
          <li><strong>初始加载与刷新</strong>：进入路由 <code>/point-manage/basic-coding</code> 时通过路由监听触发 <code>init()</code> 拉取列表（首次挂载 effect 即执行）。右上角页头只有标题和我们要加的「说明」入口，<strong>没有单独刷新按钮</strong>（<code>PageHeader</code> 未传 <code>onRefresh</code>）；新增/编辑保存成功后 model 会自动重新调用 <code>getBusinessLines</code> 刷新表格。</li>
        </ul>

        <h3>权限要求</h3>
        <ul>
          <li><strong>查看列表</strong>：<code>GET /api/tracking/spm/business/list</code> 只要求登录，无权限点限制。</li>
          <li><strong>新增（添加）</strong>：调 <code>POST /api/tracking/spm/business/create</code>，要求权限点 <strong><code>spm:create</code></strong>（注意用的是 SPM 的权限点，不是独立的 <code>basic-coding:create</code>）。</li>
          <li><strong>编辑</strong>：调 <code>POST /api/tracking/spm/business/update</code>，要求权限点 <strong><code>spm:update</code></strong>。</li>
          <li>全局 <code>admin</code> / <code>super_admin</code> 自动具备全部权限；自定义角色若未被分配 <code>spm:create</code> / <code>spm:update</code>，页面上按钮依然可点，但提交时后端返回 HTTP 403「无操作权限」，前端弹出错误提示。</li>
        </ul>

        <h3>完整操作步骤</h3>
        <ol>
          <li><strong>添加业务线/站点</strong>：点击「业务线/站点」标题上方的「添加」主色按钮，打开弹窗（标题为「新增」）：
            <ul>
              <li>「业务线/站点名称」：必填，不填点确定时表单提示「请输入业务线/站点名称」。输入框没有前端 maxlength 限制，但建议简短可读（如「国内电商主站」）。</li>
              <li>「业务线/站点描述」：选填，5 行自适应文本域（<code>TextArea</code>），用于说明该站点/业务线适用范围。</li>
              <li>弹窗里还有隐藏字段 <code>level</code>（默认为 1）和隐藏的 <code>parentCode</code>（无父级时为空），用户无需关心。</li>
            </ul>
            点「确定」（okText 默认「确定」）后前端调用新增接口并关闭弹窗、刷新列表。成功后列表出现一行：状态绿「启用」、状态码由后端随机分配。
          </li>
          <li><strong>复制编码</strong>：表格第一列「编码」支持一键复制（鼠标悬停/点击文本旁的复制图标，基于 Ant Design <code>Typography.Paragraph copyable</code>），复制出来的字符串就是 SPM 的 A 段编码，可用于拼接点位编码。</li>
          <li><strong>编辑业务线/站点</strong>：点击该行操作列「编辑」打开弹窗（标题「编辑」）：上方只读展示「业务线/站点编码」，下面可改「名称」（必填）和「描述」。保存后列表立即刷新，并且若同步正常，「系统管理」里对应系统的名称和描述也会同步更新。
            <ul>
              <li>编辑弹窗里<strong>没有</strong>状态开关字段，后端 <code>updateBusiness</code> 也只更新 <code>name</code>、<code>description</code>、更新人和更新时间，<strong>不更新状态字段</strong>。因此页面无法把业务线/站点设为禁用或恢复启用（虽然 API 类型定义里有状态枚举，当前实现固定忽略）。</li>
              <li>当前页面和 <code>TrackingNodeController</code> 都<strong>没有删除功能</strong>：没有「删除」按钮，也没有删除接口路由。</li>
            </ul>
          </li>
          <li><strong>查看表格信息</strong>：表格不分页（一次展示全部业务），列包括：
            <ul>
              <li>「编码」：等宽段落加复制按钮。</li>
              <li>「名称」：业务显示名。</li>
              <li>「描述」：默认最多显示 3 行，超长自动省略并显示「展开」链接，可点击展开全文再「收起」（空白保留换行样式 <code>white-space: break-spaces</code>）。</li>
              <li>「状态」：绿「启用」或红「禁用」Tag。</li>
              <li>「操作」：「编辑」（代码里写的是 <code>&lt;a href=&quot;#&quot;&gt;</code>，点击会同时把地址栏 hash 变成 <code>#</code>，不影响编辑弹窗打开和保存）。</li>
            </ul>
          </li>
          <li><strong>到 SPM 管理页使用</strong>：前往 <Link to="/guide/point-manage/spm">SPM 管理</Link>，在顶部「业务」下拉选择刚创建的业务（下拉 label 显示业务名称、value 用编码），页面会自动在 URL 带上 <code>?businessCode=编码</code> 并列出该业务下的页面节点。</li>
        </ol>

        <h3>与 SPM 完整编码及埋点的关系</h3>
        <ul>
          <li>完整 SPM 编码为 <code>A.B.C.D</code>，本页维护的 <code>code</code> 只是第一段 A；B/C/D 在 <Link to="/guide/point-manage/spm">SPM 管理</Link> 对应业务下创建。各段 code 都是随机字符串，不能直接拿名称或中文拼音拼，埋点时必须用真实 <code>code</code> 值用英文句点连接。</li>
          <li>初次清洗时会把事件上的 <code>$spm</code> 字符串按 <code>.</code> 拆段，逐段按层级和编码去 <code>tracking_node</code> 查名称写入 <code>$spm_a</code> 等列——本页的名称/描述就是那时被写入事件宽表的名称来源。如果先埋点后改名称，<strong>已经清洗落库的历史事件里的 <code>$spm_a</code> 名称不会跟着回溯改写</strong>（事件表里存的是清洗当时查到的名称文本）。</li>
          <li>页面维护好字典后，业务前端仍需在 SDK 埋点里实际传 <code>$spm</code> 参数才会产生数据，字典本身不会生成事件。接入写法见 <Link to="/guide/sdk/web">Web SDK 埋点指南</Link> 的 SPM/SCM 章节。</li>
        </ul>

        <h3>常见问题</h3>
        <ul>
          <li><strong>刚在基础编码里加了新业务，切到「SPM 管理」下拉里却没有？</strong>SPM 页的 model 对业务列表有前端缓存（<code>if (businessList?.length) return</code>）：一旦本次会话已经拉取过业务列表，切回 SPM 页不会重新请求业务下拉。<strong>刷新一下浏览器页面</strong>（F5）让前端状态重置后即可看到新业务。</li>
          <li><strong>为什么点「添加」提示 403 无权限？</strong>新增要求 <code>spm:create</code>、编辑要求 <code>spm:update</code> 权限点。请联系管理员在 <Link to="/guide/system-config/role">角色管理</Link> 给相应角色授权。</li>
          <li><strong>误建了一条业务线，怎么删掉或停用？</strong>当前页面没有删除或停用入口（后端也没有删除路由，更新接口不改状态）。可在「名称/描述」上标注「已废弃请勿使用」避免他人误选，或联系研发直接在数据库处理（注意强绑定的 <code>system</code> 表记录也需一并处理）。</li>
          <li><strong>编码可以和业务含义一样吗（比如用 <code>us</code> 当美国站 A 编码）？</strong>页面不支持自定义编码，统一由系统生成 8 位随机码。如果想用自定义字符串编码，只能由研发直接写库维护（不建议绕过页面接口，以免 <code>tracking_node</code> 与 <code>system</code> 强绑定记录不一致）。</li>
        </ul>
      </div>
    </Card>
  )
}

export default BasicCodingGuide
