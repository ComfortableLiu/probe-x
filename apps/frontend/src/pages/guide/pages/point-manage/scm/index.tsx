import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function ScmGuide() {
  return (
    <Card>
      <GuideHeader title="SCM 管理说明" />
      <div className={styles.guideContent}>
        <h3>SCM 表示什么</h3>
        <p>SCM 用于标识内容来源、配置方式和具体内容，完整结构为 <code>A.B.C.D</code>（<code>tracking_node</code> 表中 type 为 <code>scm</code>、层级 1～4 的节点），与描述「页面位置」的 <Link to="/guide/point-manage/spm">SPM</Link> 配合使用：</p>
        <ul>
          <li><strong>A · 内容来源（第 1 层，LEVEL1）</strong>：内容从哪里来，例如运营后台、CMS、算法推荐池。注意 SCM 的 A 直接在<strong>本页第 1 列</strong>「新增A」维护，不在「基础编码管理」里（基础编码只管 SPM 的 A）。</li>
          <li><strong>B · 配置方式（第 2 层，LEVEL2）</strong>：内容如何配置/生成，例如人工配置或系统生成。</li>
          <li><strong>C · 内容类型（第 3 层，LEVEL3）</strong>：内容属于什么类型，例如跳转列表的图片、跳转活动的超链接。</li>
          <li><strong>D · 内容 ID（第 4 层，LEVEL4）</strong>：唯一标识具体内容项，例如具体某篇素材或活动 ID。</li>
        </ul>
        <p>各节点在列表中显示为「名称（code）」。每段 <code>code</code> 由后端生成 <strong>8 位随机字母数字码</strong>，展示名称供人阅读，拼接编码时必须使用真实 code。</p>

        <h3>权限要求</h3>
        <ul>
          <li><strong>查询</strong>：<code>GET /api/tracking/scm/list</code> 等查询接口只要求登录，无权限点限制。</li>
          <li><strong>新增</strong>：SCM A 层调 <code>POST /api/tracking/scm/business/create</code>，B/C/D 节点调 <code>POST /api/tracking/scm/node/create</code>，均需权限点 <code>scm:create</code>。</li>
          <li><strong>修改</strong>：SCM A 层调 <code>POST /api/tracking/scm/business/update</code>，B/C/D 节点调 <code>POST /api/tracking/scm/node/update</code>，均需权限点 <code>scm:update</code>。</li>
          <li>全局 <code>admin</code> / <code>super_admin</code> 自动具备权限；普通角色无权限点时按钮仍可点，但后端返回 HTTP 403「无操作权限」并在页面弹错误提示。</li>
        </ul>

        <h3>四列面板与操作步骤</h3>
        <ol>
          <li><strong>四列分栏结构</strong>：页面主体是一个可拖动分隔条调宽的 <code>Splitter</code>，从左到右依次是 A（内容来源）、B（配置方式）、C（内容类型）、D（内容ID）四列。上方有一个可折叠的「SCM说明」面板（展示 A~D 的含义），展开/收起说明或拖动分隔线时列表视口会自动重新计算高度（内部使用 <code>ResizeObserver</code> 和行高 47px 的虚拟列表）。</li>
          <li><strong>新增流程</strong>：
            <ol>
              <li>在第 1 列点击「新增A」，填写名称（必填）和描述（选填）保存，生成 A 节点（<code>level=1</code>，无父级编码）。</li>
              <li>在第 1 列<strong>左键单击选中某个 A</strong>，第 2 列顶部会出现 A 的信息卡（Code、描述及「编辑A」按钮），点第 2 列上方「新增B」在选中 A 下新增 B（<code>level=2</code>，父级编码为选中 A 的 code）。</li>
              <li>依次左键选中 B，在第 3 列点「新增C」（弹窗「所属节点」展示选中的 B 的名称与编码，新节点层级为 3）；选中 C 后在第 4 列点「新增D」（「所属节点」为选中的 C，新节点层级为 4）。</li>
            </ol>
            <strong>每次新增务必先看弹窗顶部「所属节点」</strong>：B/C/D 的新增按钮在未选中父级时同样没有被禁用，未选父级直接点新增会缺少正确的 <code>parentCode</code> 或算出错误的层级，产生挂不上树的孤立节点。
          </li>
          <li><strong>列表加载与联动规则</strong>：
            <ul>
              <li>首次进入（或路由切回 <code>/point-manage/scm</code>）调 <code>init()</code> 加载根列表（第 1 列 A 列表，请求 <code>parentCode</code> 为空的节点）。</li>
              <li>左键单击某列的节点链接：选中它（高亮），清空后面所有列已选中的下级节点，并根据选中父级拉取/展示下一列的子节点列表（已加载的下级保存在父节点的子列表数据里，滚动到底加载更多页时向后追加，不重复已加载页）。</li>
              <li>空态提示：未选父级时下一列显示「请先选择一个A / 请先选择一个B / 请先选择一个C」；已选父级但下面无节点时显示「暂无B / 暂无C / 暂无D」。</li>
              <li>列表虚拟滚动，每列单独滚动；滚到距底 16px 以内且 <code>page * pageSize &lt; total</code> 时自动请求下一页（默认每页 20 条）。</li>
            </ul>
          </li>
          <li><strong>修改节点</strong>：两种方式——① <strong>右键</strong>点击节点文字（触发 <code>contextMenu</code> Popover）选择菜单里的「<strong>修改</strong>」；② 选中某节点后，在<strong>下一列顶部</strong>的父级信息卡右上角点编辑按钮（B 列顶部「编辑A」、C 列顶部「编辑B」、D 列顶部「编辑C」——注意这些按钮编辑的是<strong>父级</strong>，要改 D 本身请右键 D 选「修改」）。</li>
          <li><strong>编辑弹窗字段</strong>：弹窗标题「新增」或「编辑」（Modal 默认宽度）。字段：所属节点（有父级时只读展示父级名称与编码）、编码（编辑时只读展示当前 code）、节点名称（label 带层级说明如「B（配置方式）名称」，必填）、节点描述（选填，5 行 TextArea）。保存成功后关闭弹窗并按父级刷新对应子列表（无额外成功 toast）。</li>
          <li><strong>不支持删除和停用</strong>：右键菜单里的「删除」在代码中被注释，后端控制器也没有删除路由；更新接口只改名称和描述，不改状态字段。误建的节点目前无法在本页删除，只能修改名称/描述备注，或找研发处理数据库。</li>
        </ol>

        <h3>编码如何用于采集和分析</h3>
        <ul>
          <li>在本页维护 SCM 只是建立「编码 → 名称/描述」字典，<strong>保存 SCM 不会自动产生曝光或点击数据</strong>。业务系统发埋点时需在 <code>track</code> 的 <code>properties</code> 里传 <code>$scm</code>（例如与 <code>$spm</code> 一起传）：
            <ul>
              <li>格式为各层 <code>code</code> 用英文点 <code>.</code> 连接：<code>A.B.C.D</code>；某层为空保留点占位（如 <code>A..C.D</code>），只到某层则可传前 N 段。</li>
              <li>初次清洗把 <code>$scm</code> 各段按层级去 <code>tracking_node</code> 查名称与描述（第 2 段起同时匹配上级 <code>parentCode</code>），写入事件的 <code>$scm_a</code>、<code>$scm_a_description</code>…<code>$scm_d</code> 列（查不到填空字符串 <code>&apos;&apos;</code>）。</li>
              <li>如果是 <code>page_view</code> 且带非空 <code>$scm</code> 或 <code>$spm</code>，Web SDK 会自动给事件打上 <code>$is_attribution_event = true</code>，供归因链路使用。完整传参代码与归因扩展参数说明见 <Link to="/guide/sdk/web">Web SDK 埋点指南</Link>。</li>
            </ul>
          </li>
          <li>历史事件里的 <code>$scm_*</code> 名称列记录的是清洗当时查到的字典名称；之后在本页「修改」名称不会重刷已落库的历史事件文本。</li>
        </ul>

        <div className={styles.scenarioBox}>
          <h4>配置示例：同一推荐位区分不同投放内容</h4>
          <p>首页推荐区第 3 个卡片的 <code>$spm</code> 保持不变（标识位置固定），运营今天挂活动 A 素材、明天挂商品 B 素材时，让每次点击/曝光的 <code>$scm</code> 带上不同的 D 段内容 code（及对应来源 A、配置方式 B、类型 C）。分析时结合 SPM 看「位置整体表现」，结合 SCM 看「具体哪份内容转化好」。</p>
        </div>

        <h3>常见问题</h3>
        <ul>
          <li><strong>左键点节点为什么没弹出修改窗口？</strong>左键是选中联动下一列；修改请<strong>右键</strong>节点选「修改」，或点下一列顶部的「编辑A / 编辑B / 编辑C」（注意那是编辑上一级节点）。</li>
          <li><strong>下一列没有节点或提示「请先选择」</strong>：先左键选中父级；若已选中父级仍为空，点该列上方「新增B / 新增C / 新增D」并核对弹窗所属节点。</li>
          <li><strong>同名节点是不是同一份内容？</strong>不是。名称只用于展示说明，是否同一节点要以所属父级下的编码 <code>code</code> 为准；上报时也只认编码，认不到名称一致。</li>
          <li><strong>保存了 SCM 节点，为什么分析页没有数据？</strong>检查业务端实际上报时是否带了正确的 <code>$scm</code> 字符串（可从「事件管理」或 SQL 查 <code>event_log</code> 的 <code>$scm</code>、<code>$scm_a</code> 验证是否补全出名称），以及对应日期是否已最终清洗进 <code>final_event_log</code>。</li>
          <li><strong>误建了一个节点怎么删？</strong>页面和后端均未开放删除/停用入口，目前只能通过「修改」改名备注，或联系研发在 <code>tracking_node</code> 表处理。</li>
        </ul>
      </div>
    </Card>
  )
}

export default ScmGuide
