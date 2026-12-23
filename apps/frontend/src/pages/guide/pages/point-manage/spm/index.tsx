import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function SpmGuide() {
  return (
    <Card>
      <GuideHeader title="SPM 管理说明" />
      <div className={styles.guideContent}>
        <h3>SPM 表示什么</h3>
        <p>SPM 用于标识一次行为发生时的页面位置，完整结构为 <code>A.B.C.D</code>，从业务到具体点位逐级定位（对应 <code>tracking_node</code> 表中 type 为 <code>spm</code>、层级 1～4 的节点）：</p>
        <ul>
          <li><strong>A · 站点 / 业务（第 1 层，LEVEL1）</strong>：所属站点或业务线，不在本页维护，请在 <Link to="/guide/point-manage/basic-coding">基础编码管理</Link> 中维护。本页顶部的「业务」下拉即读取该层节点。</li>
          <li><strong>B · 页面（第 2 层，LEVEL2）</strong>：该业务下的页面（第 1 列列表），例如首页或商品详情页。</li>
          <li><strong>C · 模块（第 3 层，LEVEL3）</strong>：该页面下的区域（第 2 列列表），例如推荐区或轮播区。</li>
          <li><strong>D · 点位（第 4 层，LEVEL4）</strong>：该模块中的具体交互位置（第 3 列列表），例如一个按钮或卡片位置。</li>
        </ul>
        <p>列表中每项显示为「名称（编码）」。各节点的编码（code）由后端随机生成 <strong>8 位字母数字串</strong>（不是手填的 01、02 序号），所以拼接完整编码时要复制真实 code。</p>

        <h3>权限要求</h3>
        <ul>
          <li><strong>查询</strong>：列表接口（<code>/api/tracking/spm/list</code>、<code>/api/tracking/spm/business/list</code>）只要求登录，无权限点限制。</li>
          <li><strong>新增</strong>：调 <code>POST /api/tracking/spm/node/create</code>，需要权限点 <code>spm:create</code>。</li>
          <li><strong>修改</strong>：调 <code>POST /api/tracking/spm/node/update</code>，需要权限点 <code>spm:update</code>。</li>
          <li>全局 <code>admin</code> / <code>super_admin</code> 自动具备权限；普通角色没有权限点时页面按钮照样可点，但提交会被后端以 HTTP 403「无操作权限」拒绝并弹出错误提示。</li>
        </ul>

        <h3>页面布局与新增、修改操作</h3>
        <ol>
          <li><strong>选择业务</strong>：顶部表单「业务」下拉（单层级联选择器组件，列出基础编码里的全部业务名称）切换即自动提交，把 <code>?businessCode=业务code</code> 写入 URL。首次进入未带 <code>businessCode</code> 时自动选中业务列表第一项（后端按更新时间倒序返回，通常是最近更新过的业务）。切换业务会同时清空当前选中的页面、模块和点位。</li>
          <li><strong>三列分栏（Splitter，可拖动分隔线调宽，展开上方说明折叠面板也会自动调整列表高度）</strong>：每列内部使用虚拟列表（行高 47px）只让列表区滚动；列表滚到距底部 16px 以内且还有下一页时自动加载下一页（每页 20 条，带防重复加载锁）。</li>
          <li><strong>新增节点</strong>：
            <ul>
              <li>第 1 列点「新增页面」：在选中业务下建页面（所属节点显示「业务线：名称（编码）」，提交时 <code>parentCode</code> 传业务 code、层级为 2）。</li>
              <li><strong>先在第 1 列单击选中某个页面</strong>，再在第 2 列点「新增模块」（在第 2 列顶部会出现选中页面的信息卡，展示 Code、描述和「编辑页面」按钮）。</li>
              <li><strong>先在第 2 列单击选中某个模块</strong>，再在第 3 列点「新增点位」（第 3 列顶部展示选中模块的信息卡及「编辑模块」按钮）。</li>
            </ul>
          </li>
          <li><strong>为什么要先选中父级（重要）</strong>：「新增模块」「新增点位」按钮本身<strong>没有</strong>在未选父级时禁用。如果没选页面就点「新增模块」、没选模块就点「新增点位」，弹窗不会显示父级节点，提交后层级字段可能按无父级算出 1，导致建出归属不正确的孤立节点。新增前务必核对弹窗里显示的「所属节点」名称和编码。</li>
          <li><strong>编辑弹窗与修改入口</strong>：
            <ul>
              <li>节点显示为 <code>&lt;a&gt;</code> 链接，<strong>左键单击</strong>是选中该节点（联动加载/展示下一列子节点），<strong>鼠标右键</strong>点击节点文字会弹出上下文菜单（Ant Design <code>Popover trigger=&quot;contextMenu&quot;</code>），里面有「<strong>修改</strong>」选项。另外选中父级后，下一列顶部的详情信息卡右侧也有编辑父级的按钮（如「编辑页面」「编辑模块」）。</li>
              <li>弹窗标题为「新增」或「编辑」。字段有：所属节点（新增下级时只读文本展示父级名称和编码）、编码（仅编辑时显示，只读不可改）、名称（必填，未填提示「请输入XX名称」）、描述（选填，5 行文本域）。</li>
              <li>保存成功后弹窗关闭，并刷新当前父级下的子列表（新增页面刷新第 1 列，新增模块刷新对应页面的子节点缓存，修改同理）。弹窗本身不会弹额外的「成功」toast，以列表更新和弹窗关闭为准。</li>
            </ul>
          </li>
          <li><strong>不支持删除与停用</strong>：节点菜单里的「删除」链接在代码中被注释掉了，后端控制器也没有删除路由；编辑弹窗和更新接口只改名称和描述、不改状态。因此当前页面只能新增和修改名称/描述，<strong>无法删除或停用节点</strong>，维护时请谨慎选择父级、避免误建。</li>
        </ol>

        <h3>与埋点采集的配合</h3>
        <p>在管理页保存节点只维护编码字典和中文说明，<strong>不会自动给业务页面注入采集代码，也不会产生事件数据</strong>。要让分析里出现点位数据，必须由前端在埋点上报时显式传 <code>$spm</code>：</p>
        <ul>
          <li>把各层真实 <code>code</code> 用英文句点拼接为 <code>A.B.C.D</code>（如 <code>SZZsKOvk.cr7Hcdf3.Y51M7lsf.ZI8C3p7r</code>）；空段要保留句点占位（如 <code>A..C.</code>），只到上级时可给到对应段数。</li>
          <li>初次清洗时按「位置即层级」解析 <code>$spm</code> 各段，用 <code>code</code> + 上级 <code>parentCode</code> 查 <code>tracking_node</code> 把当时节点的名称和描述填入事件的 <code>$spm_a</code>、<code>$spm_a_description</code>…<code>$spm_d</code> 等列（查不到填 <code>&apos;&apos;</code>）。因此名称改了之后，历史已清洗数据里的名称列不会回溯刷新。</li>
          <li>完整的代码传参示例、空段规则、与 <code>$scm</code> 配合的归因标记逻辑见 <Link to="/guide/sdk/web">Web SDK 埋点指南</Link> 的「SPM / SCM 点位编码与归因参数埋点」章节；也可直接参考仓库 <code>apps/ecommerce-demo/src/utils/trackingPoints.ts</code> 常量树的写法。</li>
        </ul>

        <div className={styles.scenarioBox}>
          <h4>如何区分 SPM 与 SCM</h4>
          <p>同一个推荐位展示不同内容时，SPM 说明“点击发生在哪个位置”（A 站点 → B 页面 → C 模块 → D 点位），<Link to="/guide/point-manage/scm">SCM</Link> 说明“点击的是哪个来源、哪种配置方式下的哪份内容”（A 内容来源 → B 配置方式 → C 内容类型 → D 内容ID）。两者可以同时放在一次事件的 <code>properties</code>（<code>$spm</code>、<code>$scm</code>）里上报。</p>
        </div>

        <h3>常见问题</h3>
        <ul>
          <li><strong>「业务」下拉是空的</strong>：先去 <Link to="/guide/point-manage/basic-coding">基础编码管理</Link> 创建业务线/站点。若刚在基础编码新增完切回来还看不到，刷新浏览器页面（本页业务列表在 model 里只拉一次缓存）。</li>
          <li><strong>第 2 / 3 列显示「请先选择一个页面 / 模块」或「暂无模块 / 点位」</strong>：先左键单击选中上一级节点；若已选中仍为空，说明该父级下还没建下级，点当前列上方「新增模块 / 新增点位」创建。</li>
          <li><strong>为什么我左键点节点没弹出修改框？</strong>左键单击是「选中并联动下一列」；修改要点<strong>右键</strong>后在弹出菜单选「修改」，或选中父级后点下一列顶部信息卡上的「编辑页面 / 编辑模块」按钮。</li>
          <li><strong>维护编码后分析页还是查不到数据</strong>：编码字典与实际事件是两类数据。确认业务端 <code>track</code> 里传了正确的 <code>$spm</code>、事件已成功进入初步表 <code>event_log</code>，且对应历史日期已完成最终清洗进入 <code>final_event_log</code>（见 <Link to="/guide/system-data/meta">元数据说明</Link>）。</li>
        </ul>
      </div>
    </Card>
  )
}

export default SpmGuide
