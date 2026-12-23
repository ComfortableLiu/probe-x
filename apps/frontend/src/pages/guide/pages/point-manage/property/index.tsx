import React from "react"
import { Link } from "react-router-dom"
import { Card } from "antd"
import GuideHeader from "../../../components/GuideHeader"
import * as styles from "../../../styles.module.scss"

function PropertyManageGuide() {
  return (
    <Card>
      <GuideHeader title="属性管理说明" />
      <div className={styles.guideContent}>
        <h3>先分清：这里不是「用户属性分析」</h3>
        <p>「埋点管理 → 属性管理」（路由 <code>/point-manage/property</code>）管理的是<strong>事件业务属性 / 公共参数的元数据</strong>（MySQL 表 <code>meta_property</code>，对应事件表 ClickHouse 列），服务于「事件分析」「漏斗分析」等按事件属性筛选/分组的场景。</p>
        <ul>
          <li>它<strong>不是</strong>用户群画像里的用户属性管理，也不是「用户分析 → 属性分析」（后者分析 ClickHouse <code>users</code> 表的用户属性快照，见 <Link to="/guide/user-analysis/property">属性分析说明</Link>）。</li>
          <li>它也不是属性值的统计页：本页只展示属性的名称、类型、归属分类和元数据维护信息，不展示某个属性有多少个取值或事件次数。</li>
        </ul>

        <h3>数据来源与列表口径</h3>
        <ul>
          <li><strong>数据只来自 MySQL <code>meta_property</code></strong>：后端接口 <code>GET /api/property/list</code>（登录即可访问，无权限点限制）通过 TypeORM 查询 <code>meta_property</code>（关联创建人、更新人昵称）。虽然接口函数里写了一段查询 ClickHouse <code>system.columns</code> 的逻辑，但结果变量并未参与后续组装——所以<strong>只在 ClickHouse 手动加了列、但没写进 <code>meta_property</code> 的属性不会显示在本页</strong>；反过来 <code>meta_property</code> 里已登记的行都会列出（未按状态字段过滤）。</li>
          <li><strong>不会自动收录新上报的事件字段</strong>：与「事件管理」有「上报发现」不同，属性管理<strong>没有</strong>自动发现机制。SDK 在 <code>track</code> 里传了一个从未建过的字段，它既不会自动出现在本页，也不会自动出现在 ClickHouse 表里（未建列的 JSON 键在入库时被忽略）。</li>
          <li><strong>默认只查业务属性，勾选「展示公参」后返回全部</strong>：前端请求的 <code>type</code> 参数规则为——
            <ul>
              <li><strong>未勾选</strong>「展示公参」（默认状态）：传 <code>type = BUSINESS(2)</code>，后端过滤 <code>property.type = 2</code>，只显示业务属性。</li>
              <li><strong>勾选</strong>「展示公参」：前端改传 <code>type: undefined</code>（不传 type），后端不加 type 条件，于是返回<strong>业务属性 + 公共属性（type = 1）的全部属性</strong>。它的含义是「把公参也一并展示出来」，而不是「只显示公参」。</li>
            </ul>
            <code>MetaPropertyBusinessType</code> 枚举值：<code>COMMON = 1</code>（公共属性）、<code>BUSINESS = 2</code>（业务属性）。
          </li>
          <li><strong>不分页、一次返回全部匹配行</strong>：前端 model 虽然传了 <code>page</code>、<code>pageSize</code>（默认 1 / 20），但后端 <code>GET /property/list</code> 控制器根本没有接收这两个 query 参数，直接 <code>queryBuilder.getMany()</code> 返回数组（也不是 <code>{ "{ data, total }" }</code> 结构，因此属性管理表格收到的 <code>dataSource</code> 就是数组本身）。表格未传 <code>paginationData</code>，<strong>底部没有分页器</strong>，所有匹配属性一次性全部列出。</li>
          <li><strong>筛选表单触发规则</strong>：
            <ul>
              <li>「属性名」是文本框：输入后需点下方「<strong>提交</strong>」按钮才把条件写入 URL 并重新请求（后端按 <code>propertyName LIKE %输入值%</code> 模糊匹配，大小写敏感性取决于 MySQL collation）。</li>
              <li>「展示公参」是复选框：点击勾选/取消立即触发提交、更新 URL 参数 <code>type</code> 并重新拉取列表。</li>
              <li>「属性状态」文本框为禁用态占位，且前端 model 根本没读取它传给后端，筛选无效。</li>
              <li>进入路由 <code>/point-manage/property</code>（含切换 URL query）会自动重新加载列表；点右上角刷新图标只调列表刷新（不强制改页码）。</li>
            </ul>
          </li>
        </ul>

        <h3>表格与详情抽屉</h3>
        <ul>
          <li><strong>表格列</strong>：属性名（点击可开详情）、类型（直接显示 <code>propertyType</code> 字符串，如 <code>string</code>、<code>number</code>、<code>float</code>、<code>boolean</code>、<code>date</code>）、是否公参（<code>type === COMMON(1)</code> 显示「是」，否则显示「否」）、创建人（昵称）、创建时间、更新人、更新时间（格式 <code>YYYY-MM-DD HH:mm:ss</code>）、操作（「详情」链接）。点「属性名」或「详情」效果相同。</li>
          <li><strong>属性详情抽屉</strong>（宽 600px，标题为属性名）：
            <ul>
              <li>「基本信息」区域只显示该属性的 <code>propertyType</code> 字符串。</li>
              <li>「绑定事件」表格：首次打开时调 <code>GET /api/event/list?propertyName=属性名</code>，后端按事件-属性元数据关联表（<code>eventPropertyRelations</code> → <code>meta_event</code>）筛选事件名等于/匹配该属性名的已配置事件。列为事件名、事件别名、事件描述、事件中含义、创建人、创建时间、更新人、更新时间。</li>
              <li>同样地，「绑定事件」反映的是<strong>元数据关联关系</strong>而非扫描事件日志的实际使用情况；且事件列表接口返回项里没有 <code>eventPropertyRemark</code> 字段，因此「事件中含义」列通常为空。某事件上报时带了这个属性字段但没在关联表里建关系，不会出现在「绑定事件」列表里。</li>
            </ul>
          </li>
        </ul>

        <h3>怎么新增一个可用的事件属性（真实操作路径）</h3>
        <div className={styles.scenarioBox}>
          <h4>注意：页面上的「新增属性」按钮当前是空占位</h4>
          <p>表格左上方虽然有一个蓝色「新增属性」按钮（带加号图标），但它在代码里绑定的 <code>handleAddProperty</code> 只有一个空注释 <code>{'// TODO 增加属性'}</code>，<strong>点击后不会弹出任何窗口、不会发请求</strong>。项目里虽然存在 <code>PropertyEditPopup</code> 弹窗组件文件，但它没有被任何页面引用挂载。</p>
          <p>另外本页也没有「编辑」「删除」「启用/禁用」按钮。当前前端唯一能用的页面操作就是「查看筛选 + 查看详情」。</p>
        </div>
        <p>要真正新增一个能在事件分析里筛选/分组的事件属性，请使用后端接口 <strong><code>POST /api/property/create</code></strong>（需权限点 <code>property:create</code>，请求头携带登录 Bearer token）：</p>
        <pre><code>{`POST http://<数据看板API地址>/api/property/create
Authorization: Bearer <登录token>
Content-Type: application/json

{
  "propertyName": "order_channel",
  "propertyType": "string",
  "type": 2,
  "comment": "下单渠道来源"
}`}</code></pre>
        <ul>
          <li><strong>字段与校验</strong>：
            <ul>
              <li><code>propertyName</code>（必填）：正则 <code>/^[a-zA-Z_][a-zA-Z0-9_]*$/</code>——必须以英文字母或下划线开头，只能包含字母、数字、下划线，否则报错「属性名只能包含字母、数字和下划线，且必须以字母或下划线开头」。也建议避开 ClickHouse 已存在的列名（如 <code>$event_name</code> 等内置列名本身含 <code>$</code> 通不过正则，但普通列名如已有的业务列重复传会走 <code>IF NOT EXISTS</code> 不重复加列，随后 <code>meta_property</code> 是否查重取决于表约束/保存逻辑，<code>propertyRepository.save</code> 按主键保存可能产生重复行——调用前先在本页搜一下确认没建过）。</li>
              <li><code>propertyType</code>（必填）：决定 ClickHouse 列类型：<code>string</code> → <code>String</code>；<code>number</code> → <code>Int64</code>（整数！）；<code>float</code> → <code>Float64</code>（小数/浮点）；<code>boolean</code> → <code>UInt8</code>；<code>date</code> → 代码写的是 <code>Date64(3)</code>。<strong><code>date</code> 类型当前不可用</strong>：ClickHouse 没有 <code>Date64</code> 这个数据类型族（正确名称是 <code>DateTime64(3)</code>），实测建列直接报 <code>Unknown data type family: Date64</code> 失败。</li>
              <li><code>type</code>（必填）：<code>2</code> = 业务属性（默认列表就能看到），<code>1</code> = 公共属性（勾选「展示公参」后能看到）。</li>
              <li><code>comment</code>（选填字符串）：作为 ClickHouse 列的 <code>COMMENT</code>。注意接口<strong>不接收也不保存</strong> <code>eventPropertyRemark</code>（<code>PropertyEditPopup</code> 里的表单字段名是 <code>eventPropertyRemark</code>，但后端读的是 <code>data.comment</code>，且返回的 <code>meta_property</code> 列表项里没有说明字段）。</li>
            </ul>
          </li>
          <li><strong>后端执行动作</strong>：依次执行 <code>ALTER TABLE event_log ADD COLUMN IF NOT EXISTS `属性名` 类型 COMMENT &apos;...&apos;</code>、<code>ALTER TABLE final_event_log ADD COLUMN IF NOT EXISTS ...</code>，然后向 MySQL <code>meta_property</code> 插入记录（<code>status = VALID(1)</code>、创建/更新人取当前登录用户）。先加两张 CH 表列再写 MySQL：如果第一步或第二步 CH 报错，不会写入 <code>meta_property</code>；若两张表加列成功但 MySQL 写入失败，列已存在但元数据缺失（重试同参数接口可补齐，因为列用了 <code>IF NOT EXISTS</code>）。</li>
          <li><strong>权限说明</strong>：无 <code>property:create</code> 权限时后端返回 HTTP 403「无操作权限」。全局 <code>admin</code>/<code>super_admin</code> 自动具备该权限。</li>
          <li><strong>建完之后</strong>：SDK 在 <code>track</code> 的第二个参数里传<strong>同名键</strong>（类型匹配上面映射），新入库的事件就会把值写进这列；「属性管理」刷新后立即可见（读取的是 MySQL 元数据，无需等清洗），分析页下拉读取 <code>/property/list/simple</code>（只返回 <code>status = VALID(1)</code>）也可用。历史已入库的事件该行该列是 ClickHouse 新列的类型默认值（<code>0</code> 或 <code>&apos;&apos;</code>），不会回填历史值。</li>
        </ul>

        <h3>属性类型与 SDK 上报值匹配建议</h3>
        <ul>
          <li>金额、比率、单价等可能有分/小数位的字段，优先用 <code>float</code> 而不是 <code>number</code>（<code>Int64</code> 列传 <code>19.9</code> 会让 ClickHouse 整批插入失败）。若用 <code>number</code> 请保证上报整数（例如金额统一乘 100 存分）。</li>
          <li>布尔属性用 <code>boolean</code>（<code>UInt8</code>），SDK 传 <code>true</code>/<code>false</code> 可正常落 1/0。</li>
          <li>字符串属性传字符串；虽然 ClickHouse 默认能把 JSON 对象/数组当文本读进 <code>String</code> 列，但读出来是 JSON 字符串文本，不利于精确筛选和分组，建议只传扁平字符串。</li>
          <li>同一属性名一旦建成某种类型，后续所有事件上报都应保持同一种标量含义，不要今天放订单 ID 明天放商品名。详细埋点写法见 <Link to="/guide/sdk/web">Web SDK 埋点指南</Link>。</li>
        </ul>

        <h3>常见问题</h3>
        <ul>
          <li><strong>为什么点「新增属性」没反应？</strong>这是当前代码里的未实现占位按钮（TODO），不会打开弹窗。请按上文用 <code>POST /api/property/create</code> 接口创建。</li>
          <li><strong>为什么列表里找不到我刚上报的属性字段？</strong>本页只列 MySQL <code>meta_property</code> 已登记记录，不扫描事件表也不自动发现新上报字段；并且默认只查「业务属性」（<code>type = 2</code>），如果你建的是公共属性（<code>type = 1</code>）需要勾选「展示公参」。</li>
          <li><strong>为什么属性管理总数对得上，但详情里绑定事件很少或为空？</strong>因为「绑定事件」来自元数据事件-属性关联表，不是实时统计哪些事件上报过它；且建属性接口不会自动建立事件-属性关联。</li>
          <li><strong>为什么「事件详情」里把某些属性标成了「业务属性/系统属性」，这里又显示「是否公参 = 是/否」对不上？</strong>事件详情弹窗的「业务类型」列把数值 1/2 的中文文案映射写反了（1 在枚举里是公共属性、2 是业务属性）。判断公参请以本页「是否公参」列为准。</li>
          <li><strong>创建 date 类型属性时报「Unknown data type family: Date64」怎么办？</strong>后端类型映射把 ClickHouse 类型名误写成了 <code>Date64(3)</code>（应为 <code>DateTime64(3)</code>）。在代码修复前请先用 <code>string</code> 存日期字符串，或联系研发修正后端映射/手动加列并补 <code>meta_property</code> 记录。</li>
        </ul>
      </div>
    </Card>
  )
}

export default PropertyManageGuide
