# 用户群画像分析 API 文档

## 1. 概述

用户群画像分析模块围绕一个目标人群、最多 5 个对比人群和可选 TGI 基准人群，提供业务应用列表、人群规则圈选与人数预估、人群用户明细、持久化分群及成员快照管理、属性/交叉/行为三维画像查询、画像模版、报告快照以及异步 Excel 导出能力。

- 后端服务：`data-dashboard-api-service`（默认端口 `8101`）。
- Controller：`apps/data-dashboard-api-service` 源码目录下 `src/api/` 中的 `user-analysis/portrait/user-portrait.controller.ts`（`UserPortraitController`），装饰器前缀为 `/user-analysis/portrait`，全局前缀为 `api`（`main.ts` 的 `app.setGlobalPrefix('api')`）。
- 路由前缀：`/api/user-analysis/portrait`。下文所有接口均给出带 `/api` 的完整路径；示例中的 `http://localhost:8101` 可按部署地址替换。
- 数据来源：业务用户与属性快照来自 ClickHouse `probe_x.users`，用户属性元数据来自 ClickHouse `probe_x.user_property_meta`，行为事件来自 ClickHouse `probe_x.final_event_log`，事件属性元数据来自 MySQL `meta_property` 中启用状态（`MetaPropertyStatus.VALID`）且存在于 `final_event_log` 列中的字段（列清单缓存 5 分钟，查询 `system.columns` 失败时降级返回有效元数据记录）。分群、模版、报告元数据存于 MySQL `probe_x` 库，分群成员物化存于 ClickHouse `probe_x.user_portrait_segment_members`。

### 1.1 登录鉴权

本 Controller 的全部 23 个接口都不在登录白名单内，受全局 `APP_GUARD`（`DashboardAuthGuard`，继承 `SsoAuthGuard`）保护：

- 请求头必须携带 `Authorization: Bearer <access_token>`。
- 只接受 JWT payload 中 `tokenType === 'access'` 的访问令牌，refresh token 不能调用业务接口；`DashboardAuthGuard` 还会调用 `userService.validateSession` 校验账号与会话是否仍有效。
- 未带令牌、令牌无效/过期、令牌类型错误或会话失效时返回 HTTP `401`，业务码 `code = 1001`（`ErrorCode.TOKEN_EXPIRED`），外层结构为 `{ code, message, data: null, timestamp }`。

请求头示例：

```http
Authorization: Bearer YOUR_ACCESS_TOKEN
Content-Type: application/json
```

### 1.2 统一响应包装与错误结构（`code === 200` 成功）

全局 `ResponseInterceptor` 会把 Controller 返回的普通对象/数组包装为 `ResponseData`。**以当前后端源码为准，HTTP 实际返回的外层字段为 `code`、`message`、`data`、`timestamp`**（`libs/shared-utils/.../entity/response.entity.ts`），而不是线上 JSON 里的 `msg`：

```json
{
  "code": 200,
  "message": "success",
  "data": {},
  "timestamp": 1797897600000
}
```

- **成功判定**：`code === 200`（本模块 Controller 返回值都不是 `ResponseData` 实例，因此成功时固定包装为 `code: 200`、`message: 'success'`）。下文接口章节的「响应 `data` 示例」均指外层 `data` 字段的内容，完整 HTTP 响应还需套上外层包装。
- **业务失败（`BusinessException`）**：`AllExceptionsFilter` 将其转为 **HTTP 状态码 `200`、业务码 `code: -100`**，例如：

```json
{
  "code": -100,
  "message": "行为数据按离线清洗统计至昨日（T+1），结束日期不能晚于昨天",
  "data": null,
  "timestamp": 1797897600000
}
```

- **权限点不足**：`PermissionGuard` 抛出 `ForbiddenException`，返回 **HTTP `403`**，`code: -1`、`message: '无操作权限'`、`data: null`。
- **非法 JSON 请求体**：`JsonBodyInterceptor` 抛出 `BadRequestException`，返回 HTTP `400`、`code: -1`。其他未预期内部异常通常为 HTTP `500`、`code: -1`、`message: 'Internal server error'`（非 `HttpException` 的默认分支）。

> **与 `{ code, msg, data }` 写法的关系（联调必读）**：仓库既有文档与前端 `IResult<T>` TypeScript 类型常写作 `{ code, msg, data }`（`msg: string`）。前端请求封装 `apps/frontend/src/lib/request/index.tsx` 在 `code === 200` 时原样返回 `res.data`；在业务失败（HTTP 200 但 `code !== 200`）reject 时额外补 `{ ...e, msg: e.message }`，所以前端组件里常读 `res.msg`。直接对接 HTTP 的第三方/脚本调用方应按实际响应读取 `message`（兼容写法：`const message = body.message ?? body.msg`），不要只读 `msg`。

### 1.3 接口权限点（`RequirePermissions`）

| 权限 key | 适用范围 | 说明 |
| --- | --- | --- |
| `data:analysis:view` | 除下载导出 2 个接口外的全部 **21 个接口** | 包括应用列表、人数预估、用户列表、分群增删改查/重算、`query`、模版增删改查、报告增删改查与重算。注意分群/模版/报告的写操作接口本身要求的权限点也是 `data:analysis:view`，再叠加下方的创建者/管理员资源规则。 |
| `data:analysis:export` | `POST /api/user-analysis/portrait/download`、`POST /api/user-analysis/portrait/download/task` | 提交 Excel 异步导出与查询导出任务进度。 |

- `PermissionGuard` 调用 `AuthorizationService.hasPermissions`：全局角色 `roleKey` 为 `admin` 或 `super_admin` 时直接放行；否则要求用户已启用的全局角色权限集合包含对应 permission key。
- 前端菜单/入口侧同样以 `admin`/`super_admin` 角色或对应 permission key 判断可见性：「下载」Excel 入口要求 `data:analysis:export`（或管理员），页面查询相关能力要求 `data:analysis:view`（或管理员）。「导出图片」与每张结果卡片头部的「下载图片」按钮都是前端本地渲染下载 PNG，不调用后端导出接口（顶部按钮要求已有查询结果；单卡按钮导出本卡 PNG，含表格态兜底柱状与独立多人群拼合图，维度报错时禁用）。
- 前端接口错误提示：请求封装（`apps/frontend/src/lib/request/index.tsx`）在 HTTP 错误与业务 `code !== 200` 时已统一弹出后端 `message`（或带 Copy 的错误详情），各弹窗/抽屉与 `model` 的 `catch` 分支只做 `console.warn` 不再重复弹通用失败 toast；非 200 兜底分支或合并冲突等本地校验失败由对应单一位置提示一次，不再出现一次失败弹两条通用提示的情况。

### 1.4 业务资源可见性与编辑规则

`PortraitScope` 取值 `'PERSONAL'`（个人）或 `'PUBLIC'`（公开）。创建分群、模版、报告时 `scope` 省略默认 `'PERSONAL'`。资源可见性适用于分群、画像模版、报告（代码中的 `canViewOwnedResource` / `canEditOwnedResource`）：

- **查看（view）**：`scope === 'PUBLIC'`，或资源 `creatorId === 当前用户 userId`，或当前用户是 admin（全局角色含 `admin` 或 `super_admin`）。否则抛业务异常（如 `无权限查看该分群`、`无权限查看该画像模版`、`无权限查看该报告`）。
- **编辑 / 删除（edit/delete）**：仅**创建者本人或 admin**，与资源是否为 `PUBLIC` 无关（公开资源其他用户可读、可选用，但不能改或删）。
- **特殊接口**：
  - 分群 `refresh`（重算）要求创建者或 admin（代码复用 `canEditOwnedResource`），失败文案为 `无权限修改该分群`。
  - 报告 `recalculate` 只要求**查看权限**（创建者、公开资源或 admin），返回新计算结果但不落库；要覆盖保存仍需调用 `report/update`，后者要求创建者或 admin。前端「报告」抽屉对非创建者且非管理员**禁用「重新计算并更新」按钮**（悬停提示「仅创建者或管理员可重算更新报告」）；若直接调 `report/update` 无权限则返回 HTTP 200 `code: -100`、`message` 为 `无权限修改该报告`，报告快照不变。`report/recalculate` 执行底层画像查询时会以**当前调用者身份**校验其中引用的 `SEGMENT` 分群是否可见，因此公开报告若引用了创建者的个人分群，其他用户重算可能报 `无权限查看该分群`。
  - 提交 `download` 且传 `reportId` 时，会先调用报告 `detail` 校验报告存在与查看权限；下载 Worker 中读取报告结果快照不再重新校验报告可见性（但会检查报告未删除）。任务进度查询要求任务发起人本人或 admin。

**列表过滤与分页规则**（`scope`/`keyword`/分页规则在分群、模版、报告中一致；`appId` 过滤仅 `segment/list` 支持）：

- `scope` 可选 `'ALL' | 'PUBLIC' | 'PERSONAL'`，省略按 `'ALL'` 处理；传其他值报 `无效的可见范围`。
  - `'PUBLIC'`：列出所有未删除的公开资源（含自己创建的公开资源）。
  - `'PERSONAL'`：只列 `scope = 'PERSONAL'` 且 `creatorId = 当前用户 userId` 的个人资源，**admin 调用也只返回 admin 自己的个人资源**。
  - `'ALL'` 或省略：admin 列出所有未删除资源；非 admin 只列出「公开资源 ∪ 自己创建的资源」（自己的个人/公开资源均包含）。
- 所有列表都排除软删除记录（`isDeleted = false`），按 `updateTime DESC` 排序。
- `keyword`：后端只对 `name` 做 `LIKE '%keyword%'` 模糊匹配（去除首尾空格，关键词按名称模糊匹配；前端各列表搜索框占位文案统一为「搜索名称」）。
- `page`：整数且 `>= 1` 时生效，否则为 `1`；`pageSize`：整数且 `>= 1` 时生效，默认 `20`，超过 `100` 截断为 `100`。
- `IPortraitSegmentListReq.appId`（仅 `segment/list`）：传 `appId` 时按 `app_id` 精确过滤（`trim` 后非空字符串，空字符串或非字符串报错 `appId 必须是非空字符串`；只匹配 `app_id` 等于该值的分群，`app_id` 为 `null` 的未绑定应用分群不返回），不传不过滤。该条件与 `isDeleted = false`、`scope`/`creatorId`、`name LIKE` 在每个 OR 分支上完整组合。前端「选择已有分群」弹窗在当前草稿设置了 `appId` 时会传入该参数。

### 1.5 接口总表（23 个）

| # | 模块 | 方法与完整路径 | 权限 key | 说明 |
| --- | --- | --- | --- | --- |
| 1 | 基础数据 | `GET /api/user-analysis/portrait/apps` | `data:analysis:view` | 查询 `users` 中出现过的应用及站点列表 |
| 2 | 人群 | `POST /api/user-analysis/portrait/audience/estimate` | `data:analysis:view` | 预估规则/分群人群抽样前后人数 |
| 3 | 人群 | `POST /api/user-analysis/portrait/audience/users` | `data:analysis:view` | 分页查询抽样后人群用户与属性明细 |
| 4 | 分群 | `POST /api/user-analysis/portrait/segment/list` | `data:analysis:view` | 分页查询可见分群列表 |
| 5 | 分群 | `POST /api/user-analysis/portrait/segment/detail` | `data:analysis:view` | 查询分群详情（含规则与快照元数据） |
| 6 | 分群 | `POST /api/user-analysis/portrait/segment/create` | `data:analysis:view` | 创建分群并同步物化首版成员快照 |
| 7 | 分群 | `POST /api/user-analysis/portrait/segment/update` | `data:analysis:view` | 修改分群信息；传 `rule` 时同步重算并切换快照 |
| 8 | 分群 | `POST /api/user-analysis/portrait/segment/refresh` | `data:analysis:view` | 按已保存规则手动重算成员快照 |
| 9 | 分群 | `POST /api/user-analysis/portrait/segment/delete` | `data:analysis:view` | 软删除分群并 best-effort 清理 CH 成员 |
| 10 | 画像 | `POST /api/user-analysis/portrait/query` | `data:analysis:view` | 执行多维画像与可选 TGI 计算 |
| 11 | 模版 | `POST /api/user-analysis/portrait/template/list` | `data:analysis:view` | 分页查询可见画像模版（不含 `config`） |
| 12 | 模版 | `POST /api/user-analysis/portrait/template/detail` | `data:analysis:view` | 查询画像模版详情（含 `config`） |
| 13 | 模版 | `POST /api/user-analysis/portrait/template/create` | `data:analysis:view` | 新建画像模版（不绑定人群） |
| 14 | 模版 | `POST /api/user-analysis/portrait/template/update` | `data:analysis:view` | 更新画像模版信息或整体替换 `config` |
| 15 | 模版 | `POST /api/user-analysis/portrait/template/delete` | `data:analysis:view` | 软删除画像模版 |
| 16 | 报告 | `POST /api/user-analysis/portrait/report/save` | `data:analysis:view` | 保存查询参数与结果快照为新报告 |
| 17 | 报告 | `POST /api/user-analysis/portrait/report/list` | `data:analysis:view` | 分页查询可见报告列表（不含参数/结果大字段） |
| 18 | 报告 | `POST /api/user-analysis/portrait/report/detail` | `data:analysis:view` | 读取报告保存的参数与结果快照 |
| 19 | 报告 | `POST /api/user-analysis/portrait/report/update` | `data:analysis:view` | 覆盖报告信息、参数或结果快照 |
| 20 | 报告 | `POST /api/user-analysis/portrait/report/recalculate` | `data:analysis:view` | 按报告保存的参数重算并只返回新结果（不落库） |
| 21 | 报告 | `POST /api/user-analysis/portrait/report/delete` | `data:analysis:view` | 软删除报告 |
| 22 | 导出 | `POST /api/user-analysis/portrait/download` | `data:analysis:export` | 提交异步 Excel 导出任务（`reportId` 或 `request` 二选一） |
| 23 | 导出 | `POST /api/user-analysis/portrait/download/task` | `data:analysis:export` | 查询异步导出任务状态与下载链接 |

---

## 2. 核心数据模型与常量

以下类型摘自 `libs/shared-types/src/lib/types/request/user-analysis/portrait.ts` 及其引用的 `data-analysis/segment.ts`、`data-analysis/common.ts`、`user-analysis/property.ts`、`entity/MetaProperty.ts`。为便于阅读，部分类型合并展示并附中文注释。

### 2.1 常量与上限

| 常量 / 限制项 | 值 | 说明 |
| --- | --- | --- |
| `MAX_PORTRAIT_COMPARISONS` | `5` | `comparisons` 最多 5 个（目标人群之外最多 5 个对比人群；第 6 个报 `最多支持 5 个对比人群`） |
| `MAX_PORTRAIT_PROPERTY_DIMENSIONS` | `12` | `PROPERTY` 维度最多 12 个 |
| `MAX_PORTRAIT_CROSS_DIMENSIONS` | `1` | `CROSS` 维度最多 1 个 |
| `MAX_PORTRAIT_BEHAVIOR_DIMENSIONS` | `6` | `BEHAVIOR` 维度最多 6 个 |
| 维度总数 | `>= 1` 且受分类上限约束 | `query` 要求 `dimensions` 至少 1 个（最多自然不超过 `12 + 1 + 6 = 19`） |
| `MAX_PORTRAIT_NUMERIC_BUCKETS` | `20` | `CUSTOM` 自定义数值区间 1~20 个，不能重叠、不能双端都为 `null` |
| `MAX_PORTRAIT_RETURNED_BUCKETS` | `100` | 一维结果最多返回 100 个候选桶（超出时 `bucketsTruncated = true`） |
| `MAX_PORTRAIT_CROSS_AXIS_BUCKETS` | `15` | `crossAxisTopN` 省略时的默认每轴候选 TopN |
| `MAX_PORTRAIT_CROSS_AXIS_LIMIT` | `50` | `crossAxisTopN` 允许范围 `1 ~ 50` 的整数 |
| `DEFAULT_PORTRAIT_TOP_N` | `20` | 前端卡片默认展示 TopN |
| `PORTRAIT_LOW_SAMPLE_THRESHOLD` | `30` | `lowSample = denominator < 30`（等于 30 不算低样本） |
| `MAX_PORTRAIT_RULE_GROUPS` | `20` | `rule.conditionGroups` 1~20 组 |
| `MAX_PORTRAIT_RULE_CONDITIONS` | `100` | 所有条件组的 `conditions` 总数不超过 100，且每组 `conditions` 非空 |
| 行为事件筛选 `filters` | 最多 `20` 条 | 圈人行为条件与行为维度的 `filters` 上限均为 20 |
| 行为事件名 `eventName` | 非空字符串，去空格后长度 `<= 255` | 前后端均校验 |
| 名称 `name` | 去空格后长度 `1 ~ 200` | 创建/更新时 `name` 或已有名称需满足；`scope` 默认 `PERSONAL` |
| 描述 `description` | `null` 或长度 `<= 500` 的字符串 | 空白字符串入库为 `null` |
| 模版 `dimensions` 长度 | `0 ~ 19` 数组 | 模版保存校验比 `query` 宽松，详见模版接口说明 |
| 报告结果大小 `MAX_REPORT_JSON_SIZE` | `10 * 1024 * 1024`（10 MiB） | 按 `JSON.stringify(result).length` 字符数判断，超限报 `报告结果数据过大，请减少画像维度后重试` |
| 时区 `TIMEZONE` | `'Asia/Shanghai'` | 日期边界、昨天（T+1 截止日期）、`profileAsOf` 次日零点均按东八区计算 |

### 2.2 枚举与筛选条件 `IAttributionAnalysisFilter`

```ts
type MetaPropertyType = 'string' | 'number' | 'float' | 'boolean' | 'date'
// 对应枚举：MetaPropertyType.STRING='string'、NUMBER='number'、FLOAT='float'、BOOLEAN='boolean'、DATE='date'

enum SegmentConditionType {
  BEHAVIOR = 'BEHAVIOR',
  PROPERTY = 'PROPERTY',
}

enum BehaviorAggregator {
  DID = 'DID',
  DID_NOT = 'DID_NOT',
  COUNT = 'COUNT',
  SUM = 'SUM', // 指标求和（配合 metricPropertyName 使用），共享类型已包含 SUM
}

enum AggregatorCompareType {
  GT = 'GT',
  GTE = 'GTE',
  LT = 'LT',
  LTE = 'LTE',
  EQ = 'EQ',
}

enum ConditionLogic {
  AND = 'AND',
  OR = 'OR',
}

type CompareType =
  | 'EQUAL' | 'NOT_EQUAL'
  | 'GREATER_THAN' | 'GREATER_THAN_OR_EQUAL' | 'LESS_THAN' | 'LESS_THAN_OR_EQUAL'
  | 'RANGE' | 'CONTAINS' | 'NOT_CONTAINS' | 'REGEX'

interface IAttributionAnalysisFilter {
  propertyName: string                                  // 属性名（用户属性名或事件属性列名）
  propertyType: MetaPropertyType                        // TS 必填；SQL 构建实际以元数据中的属性类型为准
  propertyValue: string | number | string[] | number[]  // 筛选值，不能为 undefined
  compareType: CompareType                              // 注意：这里是 EQUAL/GREATER_THAN 等，不是 GT/GTE
}
```

> **两套 `compareType` 不要混用**：
> - `IAttributionAnalysisFilter.compareType`（属性筛选与行为 `filters` 内的事件属性筛选）用 `CompareType` 字符串键：`EQUAL`、`NOT_EQUAL`、`GREATER_THAN`、`GREATER_THAN_OR_EQUAL`、`LESS_THAN`、`LESS_THAN_OR_EQUAL`、`RANGE`、`CONTAINS`、`NOT_CONTAINS`、`REGEX`。
> - `IPortraitBehaviorCondition.compareType`（`COUNT`/`SUM` 聚合值比较）用 `AggregatorCompareType`：`GT`、`GTE`、`LT`、`LTE`、`EQ`。

`CompareType` 类型限制与 SQL 语义：

| `compareType` | 支持属性类型 | 规则与注意点 |
| --- | --- | --- |
| `EQUAL` / `NOT_EQUAL` | `string`/`number`/`float`/`boolean`/`date` | 标量或数组；`EQUAL` 生成 `IN`（日期数组为多个相等条件 `OR`），`NOT_EQUAL` 生成 `NOT IN` / `NOT (... OR ...)`。布尔值支持 `true/false/1/0/'true'/'false'/'1'/'0'`；整数 `number` 属性筛选值必须是整数字符串/数字。所有条件外层都有 `expr IS NOT NULL`（或解析后非 NULL）前提，因此 **`NOT_EQUAL` 不匹配缺失/NULL 属性值的用户**。 |
| `GREATER_THAN` / `GREATER_THAN_OR_EQUAL` / `LESS_THAN` / `LESS_THAN_OR_EQUAL` | 仅 `number`、`float` | 生成 `>`、`>=`、`<`、`<=` 比较；其他类型报错 `大小比较只支持数值属性`。 |
| `RANGE` | 仅 `number`、`float`、`date` | 必须传长度为 2 的数组 `[start, end]`。数值用 `BETWEEN start AND end`（**闭区间**）；日期若 `end` 为 `YYYY-MM-DD` 则用 `>= start 且 < end + 1 天`（含结束当天），若 `end` 带时间则用 `BETWEEN`（闭区间）。注意它与数值**分桶**区间的左闭右开不同。 |
| `CONTAINS` / `NOT_CONTAINS` | `string`、`number`、`float` | 转字符串后 `position(expr, value) > 0`；数组时 `CONTAINS` 多项取 `OR`，`NOT_CONTAINS` 多项取 `AND NOT`。同样要求属性值非 NULL/可解析。 |
| `REGEX` | 仅 `string` | `propertyValue` 必须是非空字符串、长度不超过 200，且能通过 `new RegExp(...)` 语法校验；SQL 使用 `match`。 |

用户属性条件中的属性必须存在于用户属性元数据（`user_id` 作为内置 `string` 字段可用于**规则筛选条件**，可用于 `EQUAL`/`CONTAINS` 等筛选），且不能 `typeConflict = true`；否则报 `用户属性不存在或尚未上报：...` 或 `属性存在类型冲突，暂不能分析：...`。`user_id` 不能作为画像维度（见 2.4）。

### 2.3 圈人规则与人群来源

```ts
interface IPortraitBehaviorCondition {
  type: SegmentConditionType.BEHAVIOR            // 固定 'BEHAVIOR'
  eventName: string                              // 行为事件名，非空且 trim 后长度 <= 255
  filters?: IAttributionAnalysisFilter[]         // 事件属性筛选，最多 20 条，多条之间为 AND
  aggregator: BehaviorAggregator                 // 'DID' | 'DID_NOT' | 'COUNT' | 'SUM'
  metricPropertyName?: string                    // SUM 必填：数值事件属性名
  compareType?: AggregatorCompareType            // COUNT、SUM 必填：'GT'|'GTE'|'LT'|'LTE'|'EQ'
  compareValue?: number                          // COUNT 必填：>=0 整数；SUM 必填：有限数字
  timeRange: [string, string]                    // YYYY-MM-DD 闭区间，结束日期 <= 昨天（东八区）
}

interface IPortraitPropertyCondition {
  type: SegmentConditionType.PROPERTY            // 固定 'PROPERTY'
  filter: IAttributionAnalysisFilter             // 用户属性筛选条件
}

type IPortraitRuleCondition = IPortraitBehaviorCondition | IPortraitPropertyCondition

interface IPortraitRuleGroup {
  logic: ConditionLogic                          // 组内条件逻辑：'AND' 或 'OR'
  conditions: IPortraitRuleCondition[]           // 非空数组；所有组条件总数 <= 100
}

// 条件组之间为 AND，组内按 logic 组合
interface IPortraitAudienceRule {
  conditionGroups: IPortraitRuleGroup[]          // 1~20 个条件组
  appId?: string                                 // 规则内指定应用；非空字符串
  profileAsOf?: string                           // 规则内指定属性快照日期 YYYY-MM-DD
}

type PortraitAudienceSource =
  | { type: 'RULE'; rule: IPortraitAudienceRule }  // 按规则实时计算用户集
  | { type: 'SEGMENT'; segmentId: string }         // 引用已物化分群的当前 snapshotId

type PortraitTgiBaselineSource =
  | PortraitAudienceSource
  | { type: 'ALL' }                               // 全部业务用户，仅可作为 TGI 基准
```

**字段与校验细节**：

- `conditionGroups` 之间固定用 `AND` 连接，即 `组1 AND 组2 AND ...`；组内按该组 `logic` 用 `AND` 或 `OR` 连接各条件。
- `timeRange` 是**日历日期闭区间** `[start, end]`：要求合法 `YYYY-MM-DD`、`start <= end`、`end <= getYesterdayDateStr()`（东八区昨天）。SQL 条件为 `$service_time >= toDateTime64(start 00:00:00.000, ...) AND $service_time < toDateTime64(end+1天 00:00:00.000, ..., 'Asia/Shanghai')`。结束日期传今天会报 `行为数据按离线清洗统计至昨日（T+1），结束日期不能晚于昨天`。
- 行为事件基础过滤还固定包含 `` `$uid` NOT IN (0, 18446744073709551615) ``（排除匿名/未设置 `$uid` 的 0 与 UInt64 最大值哨兵）。事件属性 `filters` 中的每个 `propertyName` 必须在可用事件属性元数据中，多个 filter 之间是 `AND`。

各 `aggregator` 字段要求：

| `aggregator` | 必填字段（除公共 `type`、`eventName`、`timeRange`） | 可选/忽略字段 | 匹配语义 |
| --- | --- | --- | --- |
| `DID`（触发过） | 无额外必填（`compareType`/`compareValue` 不需要） | `filters` | 时间范围内触发过该事件的 `event_match_key` 集合：`IN (SELECT DISTINCT ...)` |
| `DID_NOT`（未触发） | 无额外必填 | `filters` | `event_match_key NOT IN (触发过的集合)`，未触发过该事件的用户包含在内 |
| `COUNT`（触发次数） | `compareType`（`GT/GTE/LT/LTE/EQ`），`compareValue`（`>= 0` 的整数） | `filters`；`metricPropertyName` 忽略 | 按 `event_match_key` 分组 `HAVING count() ...` 后匹配；**含 0 次补集语义**，详见 4.2 |
| `SUM`（累计值） | `metricPropertyName`（数值事件属性）、`compareType`、`compareValue`（有限数字，可为小数或负数） | `filters` | 对 `sum(toFloat64OrZero(toString(metricPropertyName)))` 做 `HAVING` 比较后用 `IN` 匹配。**只有时间范围内触发过该事件的用户才进入分组子查询**，未触发用户即使满足 `EQ 0` / `LTE 0` 也不会被选中（未触发用户不自动按 0 纳入 SUM 圈人） |

**规则内 `appId` / `profileAsOf` 与请求顶层字段的优先级**：

- 对 `RULE` 来源计算基础用户集时，SQL builder 使用 `rule.appId || opts.appId`、`rule.profileAsOf || opts.profileAsOf`，即**规则内字段优先于请求顶层 `appId` / `profileAsOf`**。
- 对 `ALL`（TGI 基准）来源使用请求顶层 `appId`、`profileAsOf`。
- 对 `SEGMENT` 来源，成员用户集直接读取该分群当前 `snapshotId` 对应的物化成员，不受请求顶层 `sampleRate` 以外的人群条件重算影响（`sampleRate` 会在成员集之上做确定性抽样）；请求顶层/维度级 `profileAsOf` 仍会影响后续关联 `users` 属性快照时的取值或 `UNKNOWN` 归属，而属性快照关联按用户自身的 `(app_id, user_id)` JOIN（右侧快照子查询不再按全局 `appId` 过滤），因此引用其他应用的分群或 `rule.appId` 与全局 `appId` 不同时属性也能正确匹配。

**人群来源类型约束**：

- `target`、`comparisons`、`tgiBaseline.type === 'RULE'` 均走规则校验。
- `target`、`comparisons`、`estimate.source`、`audience/users.source` 只支持 `'RULE'` 或 `'SEGMENT'`。人数预估/用户列表传 `{ type: 'ALL' }` 会报 `预估人群来源必须是指定规则或分群`；`{ type: 'ALL' }` 只允许作为 TGI 基准。
- `SEGMENT` 来源必须传非空 `segmentId`，且该分群未删除、当前用户对它有查看权限、已生成可用 `snapshotId`。

---

### 2.4 三类画像维度配置与展示配置

```ts
type PortraitNumericMode = 'DEFAULT' | 'DISCRETE' | 'CUSTOM'
type UserPropertyDateGranularity = 'NONE' | 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'
type PortraitChartType = 'COLUMN' | 'BAR' | 'TABLE' | 'HEATMAP' | 'DONUT' | 'PIE'
type PortraitViewMode = 'INDEPENDENT' | 'MERGED'
type PortraitSortRule =
  | 'DEFAULT' | 'RATIO_DESC' | 'RATIO_ASC' | 'TGI_DESC' | 'TGI_ASC' | 'COUNT_DESC' | 'LABEL_ASC'

interface IUserPropertyNumericBucket {
  min: number | null      // 下限（含）；null 表示无下界
  max: number | null      // 上限（不含）；null 表示无上界
  label?: string          // 自定义展示名；省略时默认 `[min, max)`（无界端写 -∞ / +∞）
}

interface IPortraitNumericGrouping {
  numericMode: PortraitNumericMode
  numericBuckets?: IUserPropertyNumericBucket[] // numericMode = 'CUSTOM' 时必填，1~20 个
}

type IPortraitValueGrouping = IPortraitNumericGrouping & {
  dateGranularity?: UserPropertyDateGranularity  // 仅日期属性可设非 'NONE' 粒度
}

interface IPortraitCardDisplayConfig {
  chartType: PortraitChartType        // 6 种图型：柱状、条形、表格、热力、环形、饼图
  viewMode: PortraitViewMode          // 'INDEPENDENT' 独立展示（每人群一图）| 'MERGED' 合并视图
  sortRule: PortraitSortRule          // 排序规则
  topN: number                        // 展示分组数 TopN（前端默认 20，前端钳制 1~100）
  showTgi: boolean                    // 卡片展示配置中的 TGI 展示开关（前端状态字段）
  metricMode?: 'RATIO' | 'TGI'        // 卡片主指标切换：占比 / TGI
}

interface IPortraitDimensionBase {
  id: string                     // 维度唯一 ID，非空且同一请求内不能重复
  title?: string                 // 自定义卡片标题；空/空白时按维度默认规则生成
  profileAsOf?: string           // 该维度属性快照覆盖日期 YYYY-MM-DD（用于属性/交叉维度）
  display: IPortraitCardDisplayConfig // TS 必填；后端聚合不使用该字段，详见下文
}

type IPortraitPropertyDimension = IPortraitDimensionBase & IPortraitValueGrouping & {
  kind: 'PROPERTY'
  propertyName: string           // 用户属性名，不能为 'user_id'，同一请求 PROPERTY 间不能重复
  propertyType: MetaPropertyType // TS 必填；后端聚合以用户属性元数据类型为准，应传真实元数据类型
}

type IPortraitCrossDimension = IPortraitDimensionBase & {
  kind: 'CROSS'
  rowProperty: { propertyName: string } & IPortraitValueGrouping     // 行属性（Y 轴）
  columnProperty: { propertyName: string } & IPortraitValueGrouping  // 列属性（X 轴）
  crossAxisTopN?: number         // 每轴 Top 候选桶数，1~50 整数，默认 15
}

type IPortraitBehaviorDimensionBase = IPortraitDimensionBase & {
  kind: 'BEHAVIOR'
  eventName: string              // 行为事件名，非空且 <= 255 字
  filters?: IAttributionAnalysisFilter[] // 事件属性筛选，<= 20 条，AND 关系
  timeRange: [string, string]    // YYYY-MM-DD 闭区间，结束日期 <= 昨天
}

type IPortraitBehaviorDimension = IPortraitBehaviorDimensionBase & (
  | ({ behaviorMode: 'BEHAVIOR_METRIC'; metric: 'COUNT' | 'SUM'; metricPropertyName?: string } & IPortraitNumericGrouping)
  | { behaviorMode: 'EVENT_PROPERTY'; propertyName: string; propertyType?: MetaPropertyType; valueMode: 'FIRST' | 'LAST' | 'REACH' }
)

type PortraitDimensionConfig = IPortraitPropertyDimension | IPortraitCrossDimension | IPortraitBehaviorDimension
```

#### 维度公共与分类校验规则

1. **数量与 ID**：`dimensions` 必须是非空数组；`PROPERTY <= 12`、`CROSS <= 1`、`BEHAVIOR <= 6`；所有维度 `id` 为去空格后非空的字符串且不能重复。
2. **数值分组 `numericMode`**：
   - `DEFAULT`（默认区间）：对数值属性/指标按目标人群抽样用户做分位数预查询生成区间。数值属性取 `quantiles(0.2, 0.4, 0.6, 0.8)`（整数属性取整、浮点属性保留 4 位有效数字并去重）生成 `[min, max)` 系列区间；行为 `COUNT` 只对大于 0 的每用户次数取分位数并向上取整，首桶覆盖 `0`（如无正数分位点则桶为 `{ min: null, max: 1, label: '0' }`）；行为 `SUM` 对包含未触发用户 0 值在内的每用户累计值取分位数。
   - `DISCRETE`（离散数字/取值）：按单个值分桶，桶 key 带类型前缀（数值 `n_...`、字符串 `s_...`、布尔 `b_...`、日期 `d_...`）。对字符串/布尔/日期属性，未传 `numericMode` 或传 `DEFAULT`/`DISCRETE` 都走离散分支；前端非数值属性固定传 `DISCRETE`。
   - `CUSTOM`（自定义区间）：仅数值属性与 `BEHAVIOR_METRIC` 支持；必须提供 `numericBuckets`，长度 `1~20`，每项 `min`/`max` 至少一个非 `null` 且为有限数字，`min !== null && max !== null` 时要求 `min < max`，区间之间按左闭右开语义**不能重叠**（`[0, 10)` 与 `[10, 20)` 合法相邻，`[0, 10)` 与 `[5, 15)` 重叠报错）。非数值属性传 `CUSTOM` 报 `只有数值属性支持自定义数值区间`。
3. **日期粒度 `dateGranularity`**：只允许 `'NONE' | 'DAY' | 'WEEK' | 'MONTH' | 'YEAR'`；只有 `DATE` 类型属性支持非 `'NONE'` 粒度，其他类型传非 `'NONE'` 报 `只有日期属性支持日期粒度分组`。`'WEEK'` 按周一起算（`toStartOfWeek(..., 1, 'Asia/Shanghai')`），标签分别为 `YYYY-MM-DD`（周标签为周一日期）、`YYYY-MM`、``YYYY``；`'NONE'` 或不传使用原字符串值。
4. **`PROPERTY` 专有约束**：`propertyName !== 'user_id'`（否则报 `user_id 为高基数内置字段，不支持作为画像维度`）；属性必须在 `user_property_meta` 元数据中存在且无类型冲突；同一请求内 `PROPERTY` 维度的 `propertyName` 不能重复。`profileAsOf` 可做单维度属性快照日期覆盖（前端「属性快照日期覆盖」选择器只暴露在标签/属性分布表单）。
5. **`CROSS` 专有约束**：`rowProperty`、`columnProperty` 必填且 `propertyName` 不能相同（`交叉分布的两个属性不能相同`），均不能为 `user_id`；行、列各自独立支持 `numericMode`/`numericBuckets`/`dateGranularity`。`crossAxisTopN` 若传必须是 `1~50` 整数（`crossAxisTopN` 省略时 SQL 构建用 `15`）。交叉维度的 `profileAsOf` 同时作用于行、列属性关联的 `users` 快照（`dimension.profileAsOf || req.profileAsOf`）。
6. **`BEHAVIOR` 两种模式**：
   - 公共：`eventName` 非空且长度 `<= 255`，`timeRange` 闭区间且 `end <= 昨天`，`filters` 数组 `<= 20` 条且事件属性存在（`compareType` 为非空字符串，构建 SQL 时再校验具体 `CompareType`）。
   - `behaviorMode: 'BEHAVIOR_METRIC'`：`metric` 只能 `'COUNT'` 或 `'SUM'`；`metric === 'SUM'` 时 `metricPropertyName` 必须指向数值类型（`number`/`float`）事件属性且符合列名正则 `^[a-zA-Z_][a-zA-Z0-9_]*$`；`COUNT` 不需要 `metricPropertyName`。数值分组支持 `DEFAULT`/`DISCRETE`/`CUSTOM`（未传 `numericMode` 视为 `DEFAULT`）。未触发事件的用户指标按 `0`（`coalesce(metric_value, 0)`）计入分布。
   - `behaviorMode: 'EVENT_PROPERTY'`：`propertyName` 必须是存在的事件属性（不要求数值，字符串/数值/布尔/日期均可）；`valueMode` 只能是 `'FIRST'`、`'LAST'`、`'REACH'`。`propertyType` 在 TS 中可选，后端以事件元数据类型为准。后端固定按离散值分桶（`numericMode: 'DISCRETE'`），不支持为该模式传自定义数值区间生效。

**`display` 展示配置说明**：

- `display` 在 TS 类型中为必填，前端创建维度时总会填默认值：非交叉默认 `{ chartType: 'COLUMN', viewMode: 'INDEPENDENT', sortRule: 'DEFAULT', topN: 20, showTgi: true, metricMode: 'RATIO' }`，交叉默认 `chartType: 'HEATMAP'`，其余相同。直接调后端 API 时建议同样传完整对象（后端 `validatePortraitQueryInput` 当前不逐项校验 `display` 字段，也不读取它生成 SQL）。
- 后端分布查询不受 `display.topN`、`sortRule`、`chartType`、`viewMode` 影响，固定返回最多 100 个一维候选桶或交叉 Top 轴矩阵。前端卡片在本地根据 `display` 做排序、TopN 截取、残差行折叠和图表渲染；修改卡片图型/排序/TopN/视图模式立即生效且**不重新请求 `/query`**（前端本地状态更新）。卡片展示配置会随维度一起保存到模版 `config.dimensions` 和报告 `request.dimensions`，打开报告/应用模版时恢复。
- **前端各图型在 TGI 模式下的呈现**：柱状图（`COLUMN`）/条形图（`BAR`）在 TGI 模式画 TGI 柱/条并带 `100` 基准线（`markLine`），子图标签显示「TGI 基准线 = 100」；热力图（`HEATMAP`）用 TGI 色阶（以 `100` 为中心，色阶围绕 `100 ± max(50, max|tgi-100|)`），子图标签显示「TGI 色阶以 100 为中心」；饼图（`PIE`）/环形图（`DONUT`）**扇形面积始终按用户占比 `ratio` 绘制**（即使切到 TGI 视图，扇形 `value` 仍为 `ratio`，面积代表占比构成），不显示「基准线 = 100」标签，Tooltip 同时展示名称、`占比：xx.xx%` 与（`showTgi` 为 true 且 `tgi !== null` 时）`TGI：xxx` 数值。

**排序与图型取值对照**：

| 字段 | 取值与中文含义 |
| --- | --- |
| `chartType` | `COLUMN` 柱状图、`BAR` 条形图、`TABLE` 表格、`HEATMAP` 热力图、`DONUT` 环形图、`PIE` 饼图。`viewMode = 'MERGED'` 时，前端对 `HEATMAP`/`DONUT`/`PIE` 自动回退为柱状图对比并显示「已回退」提示（表格视图在合并视图仍按合并表格行展示）。 |
| `viewMode` | `INDEPENDENT` 独立展示（各人群子图分开渲染）、`MERGED` 合并视图（同一坐标刻度对比多人群） |
| `sortRule` | `DEFAULT` 默认顺序（后端桶顺序；交叉前端默认按目标人数降序）、`RATIO_DESC` 占比从高到低、`RATIO_ASC` 占比从低到高、`TGI_DESC` TGI从高到低、`TGI_ASC` TGI从低到高、`COUNT_DESC` 人数从高到低、`LABEL_ASC` 名称排序。排序参考目标人群（或第一个人群）指标；TGI 为 `null` 的桶在 TGI 排序时恒排最后。 |

默认 `title` 生成规则：传了非空白 `title`（去空格后非空）用 `title`；否则 `PROPERTY` 用 `propertyName`，`CROSS` 用 `${rowPropertyName} × ${columnPropertyName}`，`BEHAVIOR_METRIC` 用 `${eventName}·触发次数` 或 `${eventName}·${metricPropertyName}累计值`，`EVENT_PROPERTY` 用 `${eventName}·${propertyName}（首次|末次|触达人数）`。

---

### 2.5 画像查询请求 `IPortraitQueryReq`

```ts
interface IPortraitQueryReq {
  appId?: string                              // 可选；传入须为非空字符串（自动 trim，trim 后为空报「appId 必须是非空字符串」）；用于无 rule.appId 的基础集选人、ALL 基准与元数据范围，不用于属性快照 lu 右侧过滤；省略表示全部应用
  target: PortraitAudienceSource              // 目标人群（RULE 或 SEGMENT），必填
  comparisons?: PortraitAudienceSource[]      // 对比人群（RULE 或 SEGMENT），0~5 个，省略为 []
  dimensions: PortraitDimensionConfig[]       // 画像维度配置，至少 1 个，分类上限 12/1/6
  sampleRate?: number                         // 抽样比例，(0, 1] 有限数字，默认 1（不抽样）
  profileAsOf?: string                        // 全局属性快照日期 YYYY-MM-DD；规则内/单维度可覆盖
  enableTgi?: boolean                         // 是否开启 TGI，默认 false（Boolean(req.enableTgi)）
  tgiBaseline?: PortraitTgiBaselineSource     // TGI 基准：{type:'ALL'} / {type:'RULE',rule} / {type:'SEGMENT',segmentId}
}
```

- `enableTgi` 为 `true` 且未传 `tgiBaseline` 时，默认基准为 `{ type: 'ALL' }`（全部业务用户）。
- `tgiBaseline` 只在 `enableTgi === true` 时参与校验与计算；`enableTgi` 为 `false` 时即使传了 `tgiBaseline` 也不会计算基准，`tgiEnabled` 返回 `false`。`enableTgi === true` 时 `tgiBaseline.type` 必须是 `'ALL' | 'RULE' | 'SEGMENT'`，否则报 `TGI 基准人群 tgiBaseline.type 必须是 ALL、RULE 或 SEGMENT`。
- `sampleRate` 必须在 `(0, 1]` 内，且 `Math.round(sampleRate * 10000) >= 1`（过小时报 `抽样比例过低，请提高抽样比例`）。

### 2.6 画像查询响应模型

```ts
type PortraitFeatureBucketKind = 'VALUE' | 'RANGE' | 'UNKNOWN' | 'OTHER'

interface IPortraitBucketDef {
  key: string                              // 桶 key（如 r_0、s_北京、n_3、b_1、d_...、__unknown__、__other__）
  label: string                            // 展示文案（UNKNOWN 固定「未知」，OTHER 固定「其他」，空字符串桶显示「(空字符串)」）
  kind: PortraitFeatureBucketKind          // VALUE=离散值，RANGE=数值区间，UNKNOWN=未知，OTHER=其他
  sortOrder: number                        // 在当前返回数组中的顺序号（0 起）
  range?: { min: number | null; max: number | null } // 仅 RANGE 桶附带：区间边界
}

interface IPortraitMetricValue {
  count: number               // 该桶用户数
  ratio: number               // 主占比 = count / denominator（0~1 小数，不乘 100；分母为 0 时为 0）
  crowdRatio?: number         // 仅 FIRST/LAST 事件属性返回：count / sampledUsers（占人群抽样后总人数比例）
  tgi: number | null          // 百分制 TGI，(ratio / baselineRatio) * 100 保留两位小数；不可算或关 TGI 时为 null
}

interface IPortraitCrowdSeries {
  crowdId: string             // 'target' 或 'comparison_0' ... 'comparison_4'（与 crowdSummaries 对应）
  name: string                // 展示名称（同 crowdSummaries.name）
  role: 'TARGET' | 'COMPARISON'
  totalUsers: number          // 抽样前人数
  sampledUsers: number        // 抽样后人数
  denominator: number         // 主占比分母（FIRST/LAST 为触发该事件人数，其余为该维度分母口径，通常为 sampledUsers）
  triggeredUsers?: number     // 仅 FIRST/LAST 正常计算时返回：该人群触发过该事件的用户数
  lowSample?: boolean         // denominator < 30 时为 true（低样本提示标记）
  values: Record<string, IPortraitMetricValue>      // 一维分布：key 为 bucket.key；CROSS 时固定为 {}
  cellValues?: Record<string, IPortraitMetricValue> // CROSS 专用：key 为 `${rowKey}::${colKey}`
}

interface IPortraitDimensionResult {
  dimensionId: string                       // 对应请求 dimension.id
  kind: 'PROPERTY' | 'CROSS' | 'BEHAVIOR'
  title: string                             // 卡片标题（见默认 title 规则）
  buckets: IPortraitBucketDef[]             // 一维桶列表；CROSS 固定为 []
  rowBuckets?: IPortraitBucketDef[]         // CROSS 行桶列表（含可能存在的 __other__、__unknown__）
  columnBuckets?: IPortraitBucketDef[]      // CROSS 列桶列表
  series: IPortraitCrowdSeries[]            // 目标+对比人群序列（正常时顺序与 crowdSummaries 一致；维度报错时为 []）
  baselineSummary?: {                      // 仅 enableTgi=true 且正常路径返回；tgi 字段恒为 null
    denominator: number                    // 基准分母（FIRST/LAST 为基准触发用户数，其余为基准抽样人数）
    lowSample?: boolean                    // baseline denominator < 30
    values: Record<string, IPortraitMetricValue>      // 一维基准分布；CROSS 时为 {}
    cellValues?: Record<string, IPortraitMetricValue> // CROSS 基准矩阵；一维时不返回该字段
  }
  ratioBaseLabel: string                    // 主占比分母口径中文说明（见 4.5 表）
  ratiosMayExceedTotal: boolean             // 仅 REACH 正常路径为 true，其余 false
  bucketsTruncated: boolean                 // 一维候选桶 >100 被截断时为 true；CROSS 恒为 false
  profileAsOf?: string                      // 仅该维度显式传了 dimension.profileAsOf 时返回该值
  error?: string                            // 单维度预查询或分布 SQL 失败时的错误信息；成功时无此字段
}

interface IPortraitCrowdSummary {
  crowdId: string                  // 'target'、'comparison_0' ...
  name: string                     // 目标：'目标人群' 或 '目标人群（分群名）'；对比：'对比人群1（...）' 等（i 从 1 起）
  role: 'TARGET' | 'COMPARISON'
  source: PortraitAudienceSource   // 原始人群来源参数
  totalUsers: number               // 抽样前人数
  sampledUsers: number             // 抽样后人数
  warning?: string                 // SEGMENT 非 READY 但仍有旧快照时：'分群正在重算或上次重算未成功，本次使用最近一次可用成员快照'
}

interface IPortraitQueryRes {
  queryId: string                          // 本次查询 UUID
  updateTime: string                       // 查询完成时的 ISO 时间字符串
  appId?: string                           // 请求传入的 appId（trim 规范化后透传）
  dataEndDate: string                      // 行为数据截止日期，东八区昨天 YYYY-MM-DD
  profileAsOf?: string                     // 请求顶层传入的全局 profileAsOf（未传则无此字段值/undefined）
  sampleRate: number                       // 实际抽样比例（默认 1）
  tgiEnabled: boolean                      // 是否开启 TGI
  crowdSummaries: IPortraitCrowdSummary[]  // 目标 + 对比人群摘要，不包含基准人群
  results: IPortraitDimensionResult[]      // 与请求 dimensions 顺序一一对应
}
```

**指标字段读法速记**：

- `ratio` 是 `0~1` 的小数（REACH 单桶也是 `count / sampledUsers <= 1`，但同一用户可进多桶，所以所有桶 `ratio` 之和可以 `> 1`）。前端展示为百分比时用 `(ratio * 100).toFixed(2) + '%'`。
- `crowdRatio` 只在 `EVENT_PROPERTY` 且 `valueMode` 为 `FIRST` 或 `LAST` 时出现，表示「该桶人数占该人群抽样后总人数的比例」，不受是否触发事件影响；此时主指标 `ratio` 的分母是 `triggeredUsers`（触发过该事件的用户数）。TGI 始终用主指标 `ratio` 计算（即 FIRST/LAST 用触发用户口径占比与基准触发用户口径占比对比），不是用 `crowdRatio` 计算。
- `tgi` 是百分制数值，公式为 `Number(((targetRatio / baselineRatio) * 100).toFixed(2))`，例如 `125.40` 在 JSON 数字中表现为 `125.4`；前端 `formatTgi` 显示时再格式化为 `toFixed(2)`。`baselineRatio` 为 `0`（或无效）、分母为 `0`、未开启 TGI 时返回 `null`（前端显示 `-`）。`baselineSummary.values/cellValues` 里每项自身的 `tgi` 固定为 `null`。
- 其他 CRUD 与导出接口共用的返回类型（`IPortraitSegmentItem`、`IPortraitTemplateItem/Detail`、`IPortraitReportItem/Detail`、`ISubmitDownloadTaskRes`、`IQueryDownloadTaskRes`）在对应接口章节列出。

---

## 3. 接口详情

说明：

- 本章每个接口均在「方法与路径」行给出带 `/api` 的完整实际路由字符串，与 `UserPortraitController` 的 `@Get` / `@Post` 一一对应（共 23 个：1 个 GET + 22 个 POST）。Controller 自身的装饰器路径不含 `/api`，`/api` 来自 NestJS 全局前缀。
- 所有 POST 接口请求体为 JSON（`Content-Type: application/json`），由 `JsonBodyInterceptor` 重新解析原始请求体。
- 「业务错误」未特别说明 HTTP 状态码时，均指 `BusinessException`：HTTP `200`、外层 `code = -100`、`message` 为具体错误文案、`data = null`。权限点缺失返回 HTTP `403`（`code = -1`、`message = '无操作权限'`），未登录/令牌失效返回 HTTP `401`（`code = 1001`），各接口不再重复抄写这三类通用鉴权错误，但仍适用。
- 示例中的属性名（`age`、`city`、`member_level`）、事件名（`purchase`、`view_item`）与事件属性名（`amount`、`currency`）为说明用示例；实际调用必须替换为当前环境已上报/已启用的真实元数据名称与值，日期示例中的结束日期也不得晚于调用当天的昨天（东八区）。

### 3.1 查询应用与站点列表

- **方法与路径**：`GET /api/user-analysis/portrait/apps`
- **权限**：`data:analysis:view`
- **请求参数**：无 query 参数、无 body。
- **实现说明**：查询 ClickHouse `probe_x.users` 的 `SELECT app_id, groupUniqArray(web_site) AS web_sites FROM probe_x.users GROUP BY app_id ORDER BY app_id`。
- **响应 `data` 类型与示例**：`IUserPortraitAppItem[]`，元素含 `appId: string`（应用 ID）和 `webSites: string[]`（该应用下出现过的站点域名去重数组）。

```json
[
  { "appId": "app_mall", "webSites": ["shop.example.com", "m.example.com"] },
  { "appId": "app_content", "webSites": ["news.example.com"] }
]
```

- **业务错误场景**：无业务参数校验错误；ClickHouse 查询异常走未预期异常分支（通常 HTTP 500、`code: -1`）。

### 3.2 预估人群人数

- **方法与路径**：`POST /api/user-analysis/portrait/audience/estimate`
- **权限**：`data:analysis:view`
- **请求类型 `IAudienceEstimateReq`**：

| 字段 | 类型 | 必填 | 默认/约束 | 说明 |
| --- | --- | --- | --- | --- |
| `appId` | `string` | 否 | 非空字符串（去空格） | 应用过滤；对 `RULE` 来源若 `rule.appId` 存在则 `rule.appId` 优先 |
| `source` | `PortraitAudienceSource` | 是 | `type` 只能 `'RULE'` 或 `'SEGMENT'` | 人群来源；不支持 `'ALL'` |
| `sampleRate` | `number` | 否 | 默认 `1`，范围 `(0, 1]`，且 `Math.round(sampleRate*10000) >= 1` | 确定性哈希抽样比例 |
| `profileAsOf` | `string` | 否 | 合法 `YYYY-MM-DD`（日历日期） | 属性快照截至日期；`rule.profileAsOf` 优先于它；后端只校验日期格式与合法性，前端日期控件限制不能选今天之后 |

请求示例（属性 + 行为规则，含 SUM 与事件属性筛选）：

```json
{
  "appId": "app_mall",
  "source": {
    "type": "RULE",
    "rule": {
      "appId": "app_mall",
      "conditionGroups": [
        {
          "logic": "AND",
          "conditions": [
            {
              "type": "PROPERTY",
              "filter": {
                "propertyName": "age",
                "propertyType": "number",
                "compareType": "GREATER_THAN_OR_EQUAL",
                "propertyValue": 18
              }
            },
            {
              "type": "BEHAVIOR",
              "eventName": "purchase",
              "aggregator": "SUM",
              "metricPropertyName": "amount",
              "compareType": "GTE",
              "compareValue": 500,
              "timeRange": ["2026-11-22", "2026-12-21"],
              "filters": [
                {
                  "propertyName": "currency",
                  "propertyType": "string",
                  "compareType": "EQUAL",
                  "propertyValue": "CNY"
                }
              ]
            }
          ]
        }
      ]
    }
  },
  "sampleRate": 0.2
}
```

- **响应 `data` 类型与示例**：`IAudienceEstimateRes`。

```json
{
  "totalUsers": 4820,
  "sampledUsers": 963,
  "sampleRate": 0.2
}
```

  - `totalUsers`：未抽样用户集去重后的总人数；`sampledUsers`：抽样后人数（`sampleRate === 1` 时与 `totalUsers` 相等且只执行一次总数查询）；`sampleRate` 回传实际使用的抽样比例。`SEGMENT` 来源若处于重算/失败（`status !== 'READY'`，含 `FAILED`）但仍有 `snapshotId` 旧快照，接口继续读取旧快照正常返回人数、不抛错；本接口只返回人数，不返回 `warning` 字段（`warning` 在 `resolveSourceUserSet` 返回对象与 `/query` 的 `crowdSummaries` 中返回）。
  - 前端人群面板预估交互：规则未填写完整或含空组（`isAudienceReadyForQuery` 为 false）时不显示旧人数，人数位置显示 `-`（loading 时显示「计算中…」）；改规则、抽样比例、快照日期、`appId` 后自动 800ms 防抖预估，只改人群名称不触发重估；预估失败或非 200 会清空旧 `totalUsers`/`sampledUsers` 并记录 `error`（面板不再显示旧人数），过期响应（按 `localId` 单调递增序号比对）直接丢弃不覆盖最新人数。
- **业务错误场景**：
  - 请求体为空/数组或 `source.type` 非 `RULE`/`SEGMENT`：`查询参数不能为空` 或 `预估人群来源必须是指定规则或分群`。
  - `appId` 为空白字符串：`appId 必须是非空字符串`；`profileAsOf` 非合法日期：`profileAsOf 必须是合法的 YYYY-MM-DD 日期`。
  - `sampleRate <= 0` 或 `> 1`：`抽样比例必须在 0 到 100% 之间`；`sampleRate` 极小导致万分位阈值四舍五入后为 0：`抽样比例过低，请提高抽样比例`。
  - 规则组数为 0、超过 20 组、组内条件为空、总条件超 100、行为时间包含今天、COUNT 比较值非 `>=0` 整数、SUM 指标属性非数值事件属性等：返回对应规则校验错误文案（见 2.3、4.2）。
  - `SEGMENT`：分群不存在或已删除（`分群不存在或已被删除：...`）、无查看权限（`无权限查看该分群`）、尚未生成 `snapshotId`（`分群尚未生成可用成员快照，请先计算分群`）。

### 3.3 分页查询人群用户明细

- **方法与路径**：`POST /api/user-analysis/portrait/audience/users`
- **权限**：`data:analysis:view`
- **请求类型 `IAudienceUsersReq`**：在 `IAudienceEstimateReq` 的 `appId`、`source`（仅 `RULE`/`SEGMENT`）、`sampleRate`、`profileAsOf` 基础上增加分页字段：

| 字段 | 类型 | 必填 | 默认/约束 | 说明 |
| --- | --- | --- | --- | --- |
| `page` | `number` | 否 | 默认 `1`；非 `>=1` 整数归一为 `1` | 页码，从 1 开始 |
| `pageSize` | `number` | 否 | 默认 `20`，上限 `100`（超出截断为 100，非 `>=1` 整数归一为 20） | 每页条数 |

请求示例：

```json
{
  "appId": "app_mall",
  "source": {
    "type": "SEGMENT",
    "segmentId": "8d7f2c10-6f2b-4c9e-9d3a-2a0c6f6b1001"
  },
  "sampleRate": 0.2,
  "profileAsOf": "2026-12-20",
  "page": 1,
  "pageSize": 20
}
```

- **响应 `data` 类型 `IAudienceUsersRes` 与示例**：

```json
{
  "total": 963,
  "page": 1,
  "pageSize": 20,
  "users": [
    {
      "userId": "100023",
      "appId": "app_mall",
      "webSite": "shop.example.com",
      "updatedAt": "2026-12-20T18:22:31+08:00",
      "properties": {
        "city": "上海",
        "age": 29,
        "vip": true
      }
    }
  ]
}
```

  - `total`：注意这是**抽样后用户集的总人数**（分页 SQL 基于 `resolved.userSetSql` 统计 `count() OVER ()`），不是 `estimate` 中的抽样前 `totalUsers`。越界空页（`offset > 0` 且无行）会再发一次 count 查询补齐 `total`。
  - `users` 元素类型 `IPortraitAudienceUser`：`userId`、`appId`、`webSite`、`updatedAt`（命中属性快照行时由 `formatDateTime(lu.latest_updated_at, '%Y-%m-%dT%H:%i:%s', 'Asia/Shanghai')` 拼 `+08:00` 得到带东八区时区偏移的 ISO 时间字符串，如 `2026-12-20T18:22:31+08:00`；LEFT JOIN 未命中或 `profile_json` 为空串时返回 `''` 空字符串；前端 `dayjs` 解析任意时区准确并按本地时区格式化展示）、`properties`（截至 `profileAsOf` 次日零点前 `argMax(profile_json, (updated_at, event_id))` 解析出的 JSON 对象；解析失败或非对象时为 `{}`）。排序为 `ORDER BY u.user_id`（字符串升序）。
  - `queryUsers` 的 `latestSub` 子查询只按 `profileAsOf`（快照截止）过滤 `updated_at`，**不按 `appId` 过滤**（保留 `max(updated_at) AS latest_updated_at` 别名避免嵌套聚合）；外层 `LEFT JOIN` 条件为 `u.app_id = lu.app_id AND u.user_id = lu.user_id`，按每个用户自身的 `app_id` 精确匹配属性快照。`appId` 仅用于人群来源基础集选人过滤（`RULE`/`ALL`）。

```ts
interface IPortraitAudienceUser {
  userId: string
  appId: string
  webSite: string
  updatedAt: string
  properties: Record<string, unknown>
}
```

- **业务错误场景**：与 `audience/estimate` 相同（`source` 类型限制、抽样比例、`profileAsOf` 格式、规则合法性、`SEGMENT` 存在性/权限/快照校验）。注意 `SEGMENT` 来源的成员集本身来自物化表，若部分成员在指定 `profileAsOf` 截止前于 `users` 快照中无对应行（或无相同 `app_id` 的快照行），这些用户仍留在人群结果中，但 `properties` 为 `{}`、`updatedAt` 为空字符串 `''`。

### 3.4 分群列表

- **方法与路径**：`POST /api/user-analysis/portrait/segment/list`
- **权限**：`data:analysis:view`（另叠加 1.4 节列表可见性规则）
- **请求类型 `IPortraitSegmentListReq`**：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `keyword` | `string` | 否 | 按名称模糊匹配（`name LIKE %keyword%`） |
| `scope` | `'ALL' \| 'PERSONAL' \| 'PUBLIC'` | 否 | 默认 `'ALL'`；`'PERSONAL'` 只列自己的个人分群；`'PUBLIC'` 列所有公开分群 |
| `appId` | `string` | 否 | 传 `appId` 时按 `app_id` 精确过滤（`trim` 后非空字符串，空字符串报错 `appId 必须是非空字符串`；只匹配 `app_id` 等于该值的分群），不传不过滤 |
| `page` / `pageSize` | `number` | 否 | 默认 `1` / `20`，`pageSize` 最大 `100` |

请求示例：

```json
{
  "keyword": "高价值",
  "scope": "ALL",
  "page": 1,
  "pageSize": 20
}
```

- **响应 `data` 类型 `IPortraitSegmentListRes`**：`{ list: IPortraitSegmentItem[], total, page, pageSize }`。`IPortraitSegmentItem` 字段如下（`detail`/`create`/`update`/`refresh` 返回的单个对象也使用该结构）：

```ts
interface IPortraitSegmentItem {
  segmentId: string                       // 分群业务 ID（UUID）
  name: string                            // 名称
  description?: string | null             // 描述
  appId?: string | null                   // 分群规则 appId（未指定为 null）
  rule: IPortraitAudienceRule             // 保存的圈人规则 JSON
  scope: PortraitScope                    // 'PERSONAL' | 'PUBLIC'
  status: 'READY' | 'CALCULATING' | 'FAILED' // 最近一次物化状态；物化失败统一写 FAILED（有旧快照时仍保留旧 snapshotId/totalUsers）
  totalUsers: number                      // 当前快照物化成员总数（不抽样）
  snapshotId?: string | null              // 当前生效快照 ID；尚未成功物化时为 null
  dataEndDate?: string | null             // 物化时行为数据截止日期（昨天 YYYY-MM-DD）
  calculatedAt?: string | null            // 最近成功物化时间 ISO 字符串
  lastError?: string | null               // 最近失败原因；成功时为 null
  creatorId: number                       // 创建者用户 ID
  creatorName: string                     // 创建者昵称或用户名
  createTime: string                      // ISO 时间字符串
  updateTime: string                      // ISO 时间字符串
}
```

响应 `data` 示例：

```json
{
  "list": [
    {
      "segmentId": "8d7f2c10-6f2b-4c9e-9d3a-2a0c6f6b1001",
      "name": "近30天高付费用户",
      "description": "近30天累计支付 >= 500 且年龄 >= 18",
      "appId": "app_mall",
      "rule": {
        "appId": "app_mall",
        "conditionGroups": [
          {
            "logic": "AND",
            "conditions": [
              {
                "type": "BEHAVIOR",
                "eventName": "purchase",
                "aggregator": "SUM",
                "metricPropertyName": "amount",
                "compareType": "GTE",
                "compareValue": 500,
                "timeRange": ["2026-11-22", "2026-12-21"]
              }
            ]
          }
        ]
      },
      "scope": "PUBLIC",
      "status": "READY",
      "totalUsers": 4820,
      "snapshotId": "f2b48e10-9a6c-4d0a-a111-9a45f1e2c002",
      "dataEndDate": "2026-12-21",
      "calculatedAt": "2026-12-22T02:10:05.000Z",
      "lastError": null,
      "creatorId": 12,
      "creatorName": "zhangsan",
      "createTime": "2026-12-21T08:00:00.000Z",
      "updateTime": "2026-12-22T02:10:05.000Z"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 20
}
```

- **业务错误场景**：`scope` 非 `'ALL' | 'PERSONAL' | 'PUBLIC'` 时返回 `无效的可见范围`（`code: -100`）；`appId` 传了但非字符串或 `trim` 后为空时返回 `appId 必须是非空字符串`（`code: -100`）。未登录或缺少 `data:analysis:view` 见通用鉴权/权限错误。

### 3.5 分群详情

- **方法与路径**：`POST /api/user-analysis/portrait/segment/detail`
- **权限**：`data:analysis:view`；资源规则要求公开分群、本人创建或 admin。
- **请求体**：`IPortraitSegmentDetailReq`，`{ "segmentId": "8d7f2c10-6f2b-4c9e-9d3a-2a0c6f6b1001" }`。
- **响应 `data`**：`IPortraitSegmentItem`（字段与示例见 3.4），只读 MySQL 元数据，不重算 ClickHouse 成员。
- **业务错误场景**：
  - `segmentId` 为空、非字符串、不存在或已软删除：`分群不存在`。
  - 个人分群非创建者且非 admin：`无权限查看该分群`。

### 3.6 创建分群（同步物化首版快照）

- **方法与路径**：`POST /api/user-analysis/portrait/segment/create`
- **权限**：`data:analysis:view`
- **请求类型 `IPortraitSegmentCreateReq`**：

| 字段 | 类型 | 必填 | 约束/默认 | 说明 |
| --- | --- | --- | --- | --- |
| `name` | `string` | 是 | 去空格后 `1~200` 字 | 分群名称 |
| `description` | `string` | 否 | 统一 `validateDescription`：字符串长度 `<= 500` | 非字符串或超过 500 字抛 `BusinessException`（`描述必须是长度不超过500字的字符串`），空白字符串转 `null`，否则存 `trim()` 后字符串；校验在写 MySQL/Redis 之前完成 |
| `scope` | `'PERSONAL' \| 'PUBLIC'` | 否 | 默认 `'PERSONAL'` | 可见范围 |
| `rule` | `IPortraitAudienceRule` | 是 | 非数组对象，通过规则与元数据校验 | 圈人规则；物化结果不抽样 |

请求示例：

```json
{
  "name": "近30天上海付费用户",
  "description": "近30天在上海有支付行为的用户",
  "scope": "PERSONAL",
  "rule": {
    "appId": "app_mall",
    "conditionGroups": [
      {
        "logic": "AND",
        "conditions": [
          {
            "type": "PROPERTY",
            "filter": {
              "propertyName": "city",
              "propertyType": "string",
              "compareType": "EQUAL",
              "propertyValue": "上海"
            }
          },
          {
            "type": "BEHAVIOR",
            "eventName": "purchase",
            "aggregator": "COUNT",
            "compareType": "GTE",
            "compareValue": 1,
            "timeRange": ["2026-11-22", "2026-12-21"]
          }
        ]
      }
    ]
  }
}
```

- **执行流程（同步接口，前端 timeout 设为 120 秒）**：
  1. 先校验 `name`/`scope`、`validateDescription(data.description)`、规则对象非空，读取用户属性与事件属性元数据并预生成成员 `INSERT` SQL（做完整规则与属性/事件校验，不真正执行预检 SQL）——全部在碰 MySQL/Redis 之前完成。
  2. 生成 `segmentId = uuid` 与本次 `newSnapshotId = uuid`，**先抢 Redis 锁** `user-portrait-segment:lock:{segmentId}`（`setNx`，TTL `300` 秒）：拿不到锁立即报 `该分群正在计算中，请稍后再试`；Redis `setNx` 本身异常也直接抛错。**两种情况都不写 MySQL 分群行、不执行解锁 `del`（不会误删别人的锁）**。
  3. 拿到锁后在 `try` 内 `segmentRepo.save` 插入 `status = 'CALCULATING'`、`totalUsers = 0`、`snapshotId = null` 的记录（`creatorId/creatorName` 取当前登录用户，`creatorName` 取 `nickname || username`）。
  4. 向 ClickHouse 执行 `INSERT INTO probe_x.user_portrait_segment_members (segment_id, snapshot_id, app_id, user_id, web_site) SELECT ...`（`executeDDL` 第三参传 `{ max_execution_time: 180 }`，**物化过程不做抽样**），查询新快照成员 `count()` 作为 `totalUsers`。
  5. 成功时用**一次 MySQL `update`** 同时提交 `ruleJson`、`status='READY'`、`snapshotId=新快照ID`、`totalUsers`、`dataEndDate=昨天`、`calculatedAt=当前时间`、`lastError=null`；`finally` 释放锁后**再读取详情返回**（详情读取在物化 `try/catch` 之外）。
  6. 异常恢复与失败处理：在 `catch` 中先 best-effort 重读 MySQL 当前行，若 `fresh.snapshotId === newSnapshotId`（例如 `segmentRepo.update` 已在库内提交但网络超时 reject），视为成功恢复——**不清除新快照成员、不改回 `FAILED`**，释放锁后正常返回最新详情；若指针未切到新快照，则在已拿到 `savedEntityId` 时 best-effort 更新 `status: 'FAILED'` 与 `lastError`（更新失败仅 `console.error` 不阻断清理），对本次新 `snapshotId` 的成员执行 best-effort `ALTER TABLE ... DELETE` 清理，然后抛 `BusinessException(msg)`（`code: -100`）。
- **响应 `data`**：成功（含上述提交后恢复）时为 `status: 'READY'` 的完整 `IPortraitSegmentItem`（结构同 3.4，`snapshotId`、`totalUsers`、`calculatedAt`、`dataEndDate` 已填好）。
- **业务错误场景**：
  - `name` 空白或超 200 字：`名称不能为空且不能超过200字`；`description` 非字符串或超 500 字：`描述必须是长度不超过500字的字符串`；`scope` 非法：`无效的可见范围`；`rule` 缺失/非对象：`人群规则不能为空`。
  - 规则结构、日期范围（含今天）、COUNT/SUM 字段要求、属性不存在/类型冲突、事件属性未启用或 SUM 非数值事件属性、事件筛选超 20 条等：预检即报错（`code: -100`），不会插入分群记录、不拿锁。
  - 分群锁冲突：`该分群正在计算中，请稍后再试`（不留 MySQL 脏行）。
  - ClickHouse `INSERT` 或成员计数失败：记录落为 `FAILED`（`lastError` 记录原因），接口返回 `code: -100` 与对应错误文案。

### 3.7 更新分群

- **方法与路径**：`POST /api/user-analysis/portrait/segment/update`
- **权限**：`data:analysis:view`；资源规则要求创建者或 admin。
- **请求类型 `IPortraitSegmentUpdateReq`**：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `segmentId` | `string` | 是 | 分群 ID |
| `name` | `string` | 否 | 传入时校验 `1~200` 字并 trim |
| `description` | `string` | 否 | 传入时经 `validateDescription`：字符串长度 `<= 500`（空白转 `null`），或显式 `null` 清空 |
| `scope` | `'PERSONAL' \| 'PUBLIC'` | 否 | 传入时校验合法性 |
| `rule` | `IPortraitAudienceRule` | 否 | **只有显式传入 `rule` 才会重算成员快照**；`config` 式部分字段合并不会发生，`rule` 为整体替换 |

请求示例（同时改名称与规则，同步重算）：

```json
{
  "segmentId": "8d7f2c10-6f2b-4c9e-9d3a-2a0c6f6b1001",
  "name": "近30天上海高活付费用户",
  "description": "调整频次门槛到 >= 3 次",
  "scope": "PUBLIC",
  "rule": {
    "appId": "app_mall",
    "conditionGroups": [
      {
        "logic": "AND",
        "conditions": [
          {
            "type": "PROPERTY",
            "filter": {
              "propertyName": "city",
              "propertyType": "string",
              "compareType": "EQUAL",
              "propertyValue": "上海"
            }
          },
          {
            "type": "BEHAVIOR",
            "eventName": "purchase",
            "aggregator": "COUNT",
            "compareType": "GTE",
            "compareValue": 3,
            "timeRange": ["2026-11-22", "2026-12-21"]
          }
        ]
      }
    ]
  }
}
```

只改名称/范围/描述、不重算成员示例：`{ "segmentId": "8d7f2c10-6f2b-4c9e-9d3a-2a0c6f6b1001", "scope": "PUBLIC" }`。

- **行为细节**：
  - 不传 `rule`：仅更新有变化的 `name`/`description`/`scope` 字段并返回详情，不重算分群（即使 T+1 时间已过也不刷新成员）。
  - 传 `rule`：先校验规则与生成 `INSERT` SQL，获取 Redis 锁（300 秒），将状态置为 `CALCULATING`，写入新 `snapshotId` 的 CH 成员并计数。成功后用一次 MySQL `update` 同时写入元数据补丁与 `ruleJson`、`appId = rule.appId || null`、新 `snapshotId`、`totalUsers`、`status='READY'`、`dataEndDate=昨天`、`calculatedAt`、`lastError=null`；随后对旧 `snapshotId` 执行 best-effort `ALTER TABLE ... DELETE` 清理。
  - 传 `rule` 重算：物化 `INSERT` 的 `executeDDL` 传 `{ max_execution_time: 180 }`，读详情在锁释放后执行。
  - 传 `rule` 重算失败（指针未切到新快照）：保留旧 `snapshotId`、旧 `totalUsers` 与旧 `ruleJson` 不变，MySQL `status` 统一写为 `'FAILED'` 并写入 `lastError`（使引用侧 `segment.status !== 'READY'` 产生 `warning` 提示继续使用旧快照），best-effort 删除**新** `newSnapshotId` 成员（绝不在失败分支清理旧 `oldSnapshotId` 成员），接口抛 `code: -100` 错误；随同请求提交的 `name`/`scope`/`description` 补丁此时也不会落库。若异常发生在指针提交之后（重读发现 `fresh.snapshotId === newSnapshotId`），按成功恢复处理，不误删新成员、不改 `FAILED`。
- **响应 `data`**：更新后的 `IPortraitSegmentItem`（字段见 3.4）。
- **业务错误场景**：
  - 分群不存在/已删除：`分群不存在`；非创建者且非 admin：`无权限修改该分群`。
  - `name`/`scope`/`description` 校验失败：`名称不能为空且不能超过200字`、`无效的可见范围`、`描述必须是长度不超过500字的字符串`。
  - `rule` 校验或物化失败、锁冲突（`该分群正在计算中，请稍后再试`）：返回对应 `code: -100` 错误。

### 3.8 手动重算分群成员快照

- **方法与路径**：`POST /api/user-analysis/portrait/segment/refresh`
- **权限**：`data:analysis:view`；资源规则要求创建者或 admin（`canEditOwnedResource`）。
- **请求类型 `IPortraitSegmentRefreshReq`**：

```ts
interface IPortraitSegmentRefreshReq {
  segmentId: string     // 必填，已存在分群 ID
  profileAsOf?: string  // 可选，合法 YYYY-MM-DD；传入时覆盖规则内 rule.profileAsOf 作为本次物化属性快照日期并写回 ruleJson
}
```

请求示例：

```json
{
  "segmentId": "8d7f2c10-6f2b-4c9e-9d3a-2a0c6f6b1001",
  "profileAsOf": "2026-12-21"
}
```

- **行为说明**：
  - 按 MySQL 中已保存的 `ruleJson` 重新物化一个全新的 `snapshotId`，过程与 `update` 的 `rule` 分支一致（同步执行、Redis 锁 300 秒、物化 `executeDDL` 传 `{ max_execution_time: 180 }`、物化不抽样、成功后一次 MySQL `update` 原子切换 `snapshotId` 并更新 `totalUsers`/`status='READY'`/`dataEndDate=昨天`/`calculatedAt`/`lastError=null`、成功后 best-effort 清理旧快照成员、锁释放后读详情返回；失败且指针未切到新快照时保留旧 `snapshotId`/`totalUsers`/`ruleJson`、统一写 `status='FAILED'` 与 `lastError`、清理新快照残留并抛 `BusinessException`；指针已切到新快照时按成功恢复返回详情）。
  - `profileAsOf` 取值逻辑：`refresh` 传 `profileAsOf` 时覆盖规则内的 `rule.profileAsOf` 作为本次物化属性快照日期（构造 `effectiveRule = { ...rule, profileAsOf: data.profileAsOf }` 传入 SQL builder），并在成功那次原子 `segmentRepo.update` 中同步写回 `ruleJson.profileAsOf`；未传时沿用规则原 `profileAsOf`（若规则也未设置则用最新快照，`effectiveRule` 与原 `rule` 相同）。行为条件时间窗口仍按保存的规则 `timeRange` 与当前昨天上限校验/计算（规则内是固定的 `YYYY-MM-DD` 区间，不会自动滚动日期）。
  - **没有定时调度**：代码中没有 cron/定时任务自动调用 `refresh`，分群成员只在创建、带 `rule` 的更新或手动调用本接口（前端「分群管理」点击「重新计算」）时刷新。
- **响应 `data`**：重算后的 `IPortraitSegmentItem`（字段见 3.4）。
- **业务错误场景**：`分群不存在`、无权限（文案 `无权限修改该分群`）、`profileAsOf 必须是合法的 YYYY-MM-DD 日期`、规则内行为时间晚于当前昨天、规则引用的属性/事件元数据失效、锁冲突 `该分群正在计算中，请稍后再试`、CH 写入失败。

### 3.9 删除分群

- **方法与路径**：`POST /api/user-analysis/portrait/segment/delete`
- **权限**：`data:analysis:view`；资源规则要求创建者或 admin。
- **请求体**：`{ "segmentId": "8d7f2c10-6f2b-4c9e-9d3a-2a0c6f6b1001" }`
- **行为说明**：MySQL 软删除（`isDeleted = true`，不物理删行），随后 best-effort 执行 CH `ALTER TABLE probe_x.user_portrait_segment_members DELETE WHERE segment_id = ...`（清理异常被 `.catch(() => undefined)` 吞掉，不影响删除成功返回）。软删除后所有 `list`/`detail`/人群引用都会视为不存在。
- **响应 `data` 示例**：

```json
{ "success": true }
```

- **业务错误场景**：`segmentId` 空或分群不存在/已删除报 `分群不存在`；非创建者且非 admin 报 `无权限删除该分群`。删除分群**不会**自动删除已保存的报告快照（报告内已保存的 `result` 仍可查看），但会使引用该 `segmentId` 的新画像查询/人数预估/报告重算报 `分群不存在或已被删除：...`。

### 3.10 执行用户群画像查询

- **方法与路径**：`POST /api/user-analysis/portrait/query`
- **权限**：`data:analysis:view`；其中每个 `SEGMENT` 来源（目标、对比、TGI 基准）都要求当前用户可查看且已有 `snapshotId`。
- **请求类型**：`IPortraitQueryReq`（完整字段与约束见 2.5；维度见 2.4；规则见 2.3）。

完整请求示例（目标人群属性 + SUM 行为规则、1 个对比人群、`PROPERTY` + `CROSS` + `BEHAVIOR` 各一维、`sampleRate: 0.2`、`enableTgi: true`）：

```json
{
  "appId": "app_mall",
  "target": {
    "type": "RULE",
    "rule": {
      "conditionGroups": [
        {
          "logic": "AND",
          "conditions": [
            {
              "type": "PROPERTY",
              "filter": {
                "propertyName": "age",
                "propertyType": "number",
                "compareType": "GREATER_THAN_OR_EQUAL",
                "propertyValue": 18
              }
            },
            {
              "type": "BEHAVIOR",
              "eventName": "purchase",
              "aggregator": "SUM",
              "metricPropertyName": "amount",
              "compareType": "GTE",
              "compareValue": 200,
              "timeRange": ["2026-11-22", "2026-12-21"]
            }
          ]
        }
      ]
    }
  },
  "comparisons": [
    {
      "type": "RULE",
      "rule": {
        "conditionGroups": [
          {
            "logic": "AND",
            "conditions": [
              {
                "type": "BEHAVIOR",
                "eventName": "view_item",
                "aggregator": "COUNT",
                "compareType": "GTE",
                "compareValue": 1,
                "timeRange": ["2026-12-15", "2026-12-21"]
              }
            ]
          }
        ]
      }
    }
  ],
  "dimensions": [
    {
      "id": "dim_city",
      "kind": "PROPERTY",
      "propertyName": "city",
      "propertyType": "string",
      "numericMode": "DISCRETE",
      "display": {
        "chartType": "COLUMN",
        "viewMode": "INDEPENDENT",
        "sortRule": "DEFAULT",
        "topN": 20,
        "showTgi": true,
        "metricMode": "RATIO"
      }
    },
    {
      "id": "dim_level_city_cross",
      "kind": "CROSS",
      "rowProperty": {
        "propertyName": "member_level",
        "numericMode": "DISCRETE"
      },
      "columnProperty": {
        "propertyName": "city",
        "numericMode": "DISCRETE"
      },
      "crossAxisTopN": 10,
      "display": {
        "chartType": "HEATMAP",
        "viewMode": "INDEPENDENT",
        "sortRule": "DEFAULT",
        "topN": 20,
        "showTgi": true,
        "metricMode": "RATIO"
      }
    },
    {
      "id": "dim_pay_cnt",
      "kind": "BEHAVIOR",
      "behaviorMode": "BEHAVIOR_METRIC",
      "eventName": "purchase",
      "metric": "COUNT",
      "timeRange": ["2026-12-15", "2026-12-21"],
      "numericMode": "CUSTOM",
      "numericBuckets": [
        { "min": 0, "max": 1, "label": "0次" },
        { "min": 1, "max": 3, "label": "1-2次" },
        { "min": 3, "max": null, "label": "≥3次" }
      ],
      "display": {
        "chartType": "BAR",
        "viewMode": "MERGED",
        "sortRule": "DEFAULT",
        "topN": 20,
        "showTgi": true,
        "metricMode": "RATIO"
      }
    }
  ],
  "sampleRate": 0.2,
  "enableTgi": true,
  "tgiBaseline": { "type": "ALL" }
}
```

**其他人群来源替换示例**：

- 引用已保存分群作为目标或对比人群：`{ "type": "SEGMENT", "segmentId": "8d7f2c10-6f2b-4c9e-9d3a-2a0c6f6b1001" }`。
- TGI 基准指定规则人群：`"tgiBaseline": { "type": "RULE", "rule": { "conditionGroups": [{ "logic": "AND", "conditions": [{ "type": "PROPERTY", "filter": { "propertyName": "member_level", "propertyType": "string", "compareType": "EQUAL", "propertyValue": "VIP" } }] }] } }`（前端「更多配置」默认只提供全部用户/指定已有分群两个选项，自定义规则基准可由报告或模版载入并正常查询）。

**`EVENT_PROPERTY` 行为维度配置片段示例**（可替换上面任一 `dimensions` 元素，注意 `id` 不重复）：

```json
{
  "id": "dim_pay_channel_first",
  "kind": "BEHAVIOR",
  "behaviorMode": "EVENT_PROPERTY",
  "eventName": "purchase",
  "propertyName": "pay_channel",
  "propertyType": "string",
  "valueMode": "FIRST",
  "timeRange": ["2026-12-01", "2026-12-21"],
  "filters": [
    {
      "propertyName": "currency",
      "propertyType": "string",
      "compareType": "EQUAL",
      "propertyValue": "CNY"
    }
  ],
  "display": {
    "chartType": "COLUMN",
    "viewMode": "INDEPENDENT",
    "sortRule": "TGI_DESC",
    "topN": 10,
    "showTgi": true,
    "metricMode": "TGI"
  }
}
```

- **执行与容错说明**：
  - 校验请求 -> 解析目标、对比、TGI 基准的用户集 SQL 与抽样用户集 -> 并发度 `4` 统计各人群 `totalUsers`（未抽样集 count）与 `sampledUsers`（抽样集 count，未抽样时二者相同）-> 以目标人群抽样用户集做数值分位数/交叉 Top 轴预查询（并发度 `4`）-> 逐维度生成并执行分布 SQL（并发度 `4`）并由后端组装占比、基准占比、TGI、`lowSample`。
  - ClickHouse 查询统一设置 `max_execution_time: 60`（秒）以及 64 位整数/浮点 JSON 字符串输出选项（后端转为 `Number`；导出 Worker 现算查询与分群物化通过可选参数覆盖为 `max_execution_time: 180`）。前端 `queryPortraitAnalysis` axios 超时配置为 `120000` ms（120 秒）。
  - **连接级 socket 超时约束（部署重要）**：`max_execution_time` 是服务端 ClickHouse 执行时长上限，但客户端与 ClickHouse 的 socket 超时由环境变量 `CLICKHOUSE_REQUEST_TIMEOUT` 控制（默认 `30000` ms = 30 秒无响应字节即超时）。大分群物化或慢查询部署建议把 `CLICKHOUSE_REQUEST_TIMEOUT` 调至 `>= 200000`（ms），以免 30 秒无响应字节时客户端连接先断开（`INSERT ... SELECT` 非只读查询在客户端断开后服务端是否继续完成取决于 ClickHouse 配置）。本模块不改全局默认值。
  - 分位数预查询结果转数值数组时会先过滤 `null`/`undefined`/空串，再转 `Number` 并过滤非有限值（避免 `Number(null) === 0` 生成额外 0 边界区间）；`req.appId` 在 `prepareMeta` 之前校验并 `trim` 规范化（非字符串或空白报 `appId 必须是非空字符串`，返回的 `baseResponse.appId` 也是规范化后的值）。
  - **输入校验/人群来源解析失败是整单失败**：如参数不合法或引用的 `SEGMENT` 不存在/无权限/无快照，整个接口抛 `BusinessException`（HTTP 200、`code: -100`）。
  - **单维度计算失败是局部容错**：某维度的分位数/交叉轴预查询或分布 SQL 执行失败时，其他维度继续计算；该维度返回 `results[i].error = 错误文案`，`buckets: []`、`series: []`、`ratioBaseLabel: ''`、`bucketsTruncated: false`（CROSS 还带空的 `rowBuckets`/`columnBuckets`），外层 `code` 仍为 `200`。前端卡片显示「该维度计算失败」及 `error`。
  - **目标人群抽样后为 0 的短路返回**：当 `targetEntry.sampledUsers === 0` 时直接返回空桶结果，不再执行维度预查询和分布 SQL：`results` 与 `dimensions` 等长，`buckets: []`（CROSS 的 `rowBuckets`/`columnBuckets` 也为 `[]`），每个人群 `series` 项的 `denominator: 0`、`values: {}`（CROSS `cellValues: {}`）、`ratioBaseLabel: ''`、`bucketsTruncated: false`，开启 TGI 时 `baselineSummary` 的 `denominator: 0`、`values: {}`。

- **响应 `data` 类型**：`IPortraitQueryRes`（完整字段见 2.6）。下面给出与上述请求对应的精简 `data` 示例（为控制篇幅，交叉和分布桶仅保留部分真实桶用于示意；实际 `results` 会按 `buckets`/`rowBuckets`/`columnBuckets` 填满对应 `values`/`cellValues`）：

```json
{
  "queryId": "c2f8e4b1-0f3a-4d2b-9a11-5e7c8d9b0a01",
  "updateTime": "2026-12-22T06:30:00.000Z",
  "appId": "app_mall",
  "dataEndDate": "2026-12-21",
  "sampleRate": 0.2,
  "tgiEnabled": true,
  "crowdSummaries": [
    {
      "crowdId": "target",
      "name": "目标人群",
      "role": "TARGET",
      "source": {
        "type": "RULE",
        "rule": {
          "conditionGroups": [
            {
              "logic": "AND",
              "conditions": [
                { "type": "PROPERTY", "filter": { "propertyName": "age", "propertyType": "number", "compareType": "GREATER_THAN_OR_EQUAL", "propertyValue": 18 } },
                { "type": "BEHAVIOR", "eventName": "purchase", "aggregator": "SUM", "metricPropertyName": "amount", "compareType": "GTE", "compareValue": 200, "timeRange": ["2026-11-22", "2026-12-21"] }
              ]
            }
          ]
        }
      },
      "totalUsers": 5000,
      "sampledUsers": 1000
    },
    {
      "crowdId": "comparison_0",
      "name": "对比人群1",
      "role": "COMPARISON",
      "source": {
        "type": "RULE",
        "rule": {
          "conditionGroups": [
            {
              "logic": "AND",
              "conditions": [
                { "type": "BEHAVIOR", "eventName": "view_item", "aggregator": "COUNT", "compareType": "GTE", "compareValue": 1, "timeRange": ["2026-12-15", "2026-12-21"] }
              ]
            }
          ]
        }
      },
      "totalUsers": 20000,
      "sampledUsers": 4000
    }
  ],
  "results": [
    {
      "dimensionId": "dim_city",
      "kind": "PROPERTY",
      "title": "city",
      "buckets": [
        { "key": "s_上海", "label": "上海", "kind": "VALUE", "sortOrder": 0 },
        { "key": "s_北京", "label": "北京", "kind": "VALUE", "sortOrder": 1 }
      ],
      "series": [
        {
          "crowdId": "target",
          "name": "目标人群",
          "role": "TARGET",
          "totalUsers": 5000,
          "sampledUsers": 1000,
          "denominator": 1000,
          "lowSample": false,
          "values": {
            "s_上海": { "count": 250, "ratio": 0.25, "tgi": 125 },
            "s_北京": { "count": 200, "ratio": 0.2, "tgi": 80 }
          }
        },
        {
          "crowdId": "comparison_0",
          "name": "对比人群1",
          "role": "COMPARISON",
          "totalUsers": 20000,
          "sampledUsers": 4000,
          "denominator": 4000,
          "lowSample": false,
          "values": {
            "s_上海": { "count": 1000, "ratio": 0.25, "tgi": 125 },
            "s_北京": { "count": 1000, "ratio": 0.25, "tgi": 100 }
          }
        }
      ],
      "baselineSummary": {
        "denominator": 20000,
        "lowSample": false,
        "values": {
          "s_上海": { "count": 4000, "ratio": 0.2, "tgi": null },
          "s_北京": { "count": 5000, "ratio": 0.25, "tgi": null }
        }
      },
      "ratioBaseLabel": "占该人群总人数",
      "ratiosMayExceedTotal": false,
      "bucketsTruncated": false
    }
  ]
}
```

> 上例 `results` 只展开了 3 个请求维度中的第 1 个作结构示意；真实响应会返回 `dim_city`、`dim_level_city_cross`、`dim_pay_cnt` 三个元素（顺序与请求 `dimensions` 一致）。其中 CROSS 维度元素形如：`buckets: []`、`rowBuckets: [...]`、`columnBuckets: [...]`、`series[i].values: {}`、`series[i].cellValues: { "s_VIP::s_上海": { "count": 100, "ratio": 0.1, "tgi": 133.33 } }`、`baselineSummary.values: {}`、`baselineSummary.cellValues: { "s_VIP::s_上海": { "count": 1500, "ratio": 0.075, "tgi": null } }`（该 CROSS 示意假设 `denominator = 1000`、基准 `denominator = 20000`，`100/1000 = 0.1`，`1500/20000 = 0.075`，`(0.1/0.075)*100 = 133.33`）、`ratioBaseLabel: '占该人群总人数'`。`ratio` 是未四舍五入的 `count / denominator` 浮点数。

- **业务错误场景（整单 `code: -100`，除已在 2.3/2.4 说明的规则与维度细节外常见如下）**：

| 场景 | 典型错误文案 |
| --- | --- |
| 第 6 个对比人群（`comparisons.length > 5`） | `最多支持 5 个对比人群` |
| `dimensions` 为空数组 | `请至少添加 1 个画像信息` |
| 第 13 个 `PROPERTY` / 第 2 个 `CROSS` / 第 7 个 `BEHAVIOR` 维度 | `标签/属性分布最多配置 12 个条件` / `属性交叉分布最多配置 1 个条件` / `用户行为分布最多配置 6 个条件` |
| 维度 `id` 重复或为空 | `画像维度 id 不能重复：...` / `画像维度 id 必须是非空字符串` |
| `PROPERTY` 重复选同一属性或选 `user_id` | `标签/属性维度的属性不能重复：...` / `user_id 为高基数内置字段，不支持作为画像维度` |
| 交叉行列属性相同 / `crossAxisTopN` 不在 1~50 整数 | `交叉分布的两个属性不能相同` / `crossAxisTopN 必须是 1 到 50 之间的整数` |
| 行为圈选或行为维度时间范围包含今天/未来 | `行为数据按离线清洗统计至昨日（T+1），结束日期不能晚于昨天` |
| `sampleRate` 为 `0`、负数或 `> 1` | `抽样比例 sampleRate 必须是 (0, 1] 之间的有限数字`（过小而万分位阈值为 0 时报 `抽样比例过低，请提高抽样比例`） |
| `appId` 传了但为非字符串或空白字符串（如 `123`、`'   '`） | `appId 必须是非空字符串` |
| `SEGMENT` 不存在/已删除、当前用户无权查看、未生成快照 | `分群不存在或已被删除：...` / `无权限查看该分群` / `分群尚未生成可用成员快照，请先计算分群` |
| 属性不存在/类型冲突、事件属性未启用、`SUM` 非数值属性、自定义区间重叠或超限 | `用户属性不存在或尚未上报：...`、`属性存在类型冲突，暂不能分析：...`、`事件属性不存在或未启用：...`、`SUM 聚合只支持数值类型事件属性...`、`自定义数值区间不能重叠` 等 |
| `tgiBaseline` 非法（`enableTgi: true` 时） | `TGI 基准人群 tgiBaseline.type 必须是 ALL、RULE 或 SEGMENT`（基准为 `SEGMENT` 时同样做分群存在/权限/快照检查） |

---

### 3.11 画像模版列表

- **方法与路径**：`POST /api/user-analysis/portrait/template/list`
- **权限**：`data:analysis:view`（列表可见性规则见 1.4）
- **请求类型 `IPortraitTemplateListReq`**：

```ts
interface IPortraitTemplateListReq {
  keyword?: string                  // 只按 name 模糊匹配
  scope?: 'ALL' | PortraitScope     // 'ALL'（默认）| 'PUBLIC' | 'PERSONAL'（只列自己个人模版）
  page?: number                     // 默认 1
  pageSize?: number                 // 默认 20，最大 100
}
```

请求示例：`{ "scope": "ALL", "page": 1, "pageSize": 10 }`

- **响应 `data` 类型 `IPortraitTemplateListRes`**：注意 `list` 元素为 `IPortraitTemplateItem`，**不包含 `config`**（需要配置时调详情接口）。

```ts
interface IPortraitTemplateItem {
  templateId: string
  name: string
  description?: string | null
  scope: PortraitScope
  creatorId: number
  creatorName: string
  createTime: string // ISO
  updateTime: string // ISO
}
```

响应 `data` 示例：

```json
{
  "list": [
    {
      "templateId": "3b6f1d2e-8a4c-4e5f-9b10-2c3d4e5f6001",
      "name": "电商付费人群通用画像",
      "description": "城市 + 会员等级交叉 + 付费次数",
      "scope": "PUBLIC",
      "creatorId": 12,
      "creatorName": "zhangsan",
      "createTime": "2026-12-20T02:00:00.000Z",
      "updateTime": "2026-12-21T03:00:00.000Z"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 10
}
```

- **业务错误场景**：`scope` 非法报 `无效的可见范围`；未登录/无 `data:analysis:view` 见通用错误。

### 3.12 画像模版详情

- **方法与路径**：`POST /api/user-analysis/portrait/template/detail`
- **权限**：`data:analysis:view`；资源规则要求公开模版、本人创建或 admin。
- **请求体**：`IPortraitTemplateDetailReq`，`{ "templateId": "3b6f1d2e-8a4c-4e5f-9b10-2c3d4e5f6001" }`。
- **响应 `data` 类型**：`IPortraitTemplateDetail = IPortraitTemplateItem & { config: IPortraitTemplateConfig }`。`config` 原样返回保存时的 `configJson`（读接口不重新规范化字段）。

```ts
interface IPortraitTemplateConfig {
  dimensions: PortraitDimensionConfig[]      // 画像维度与展示配置（不含目标/对比人群）
  enableTgi?: boolean
  tgiBaseline?: PortraitTgiBaselineSource
  sampleRate?: number
  profileAsOf?: string
}
```

响应 `data` 示例（`config` 仅示意 1 个维度）：

```json
{
  "templateId": "3b6f1d2e-8a4c-4e5f-9b10-2c3d4e5f6001",
  "name": "电商付费人群通用画像",
  "description": "城市 + 会员等级交叉 + 付费次数",
  "scope": "PUBLIC",
  "creatorId": 12,
  "creatorName": "zhangsan",
  "createTime": "2026-12-20T02:00:00.000Z",
  "updateTime": "2026-12-21T03:00:00.000Z",
  "config": {
    "dimensions": [
      {
        "id": "tpl_dim_city",
        "kind": "PROPERTY",
        "propertyName": "city",
        "propertyType": "string",
        "numericMode": "DISCRETE",
        "display": { "chartType": "COLUMN", "viewMode": "INDEPENDENT", "sortRule": "DEFAULT", "topN": 20, "showTgi": true, "metricMode": "RATIO" }
      }
    ],
    "enableTgi": true,
    "tgiBaseline": { "type": "ALL" },
    "sampleRate": 1
  }
}
```

- **业务错误场景**：`templateId` 空/不存在/已删除：`画像模版不存在`；个人模版非创建者且非 admin：`无权限查看该画像模版`。

### 3.13 新建画像模版

- **方法与路径**：`POST /api/user-analysis/portrait/template/create`
- **权限**：`data:analysis:view`（创建后的资源 `scope` 决定谁能查看）
- **请求类型 `IPortraitTemplateCreateReq`**：

```ts
interface IPortraitTemplateCreateReq {
  name: string                 // 1~200 字（trim 后）
  description?: string         // <= 500 字，空白转 null
  scope?: PortraitScope        // 默认 'PERSONAL'
  config: IPortraitTemplateConfig
}
```

请求示例：

```json
{
  "name": "新客首周行为画像模版",
  "description": "只保存维度与抽样/TGI 配置，不包含人群",
  "scope": "PERSONAL",
  "config": {
    "dimensions": [
      {
        "id": "dim_reg_city",
        "kind": "PROPERTY",
        "propertyName": "city",
        "propertyType": "string",
        "numericMode": "DISCRETE",
        "display": { "chartType": "COLUMN", "viewMode": "INDEPENDENT", "sortRule": "DEFAULT", "topN": 20, "showTgi": true, "metricMode": "RATIO" }
      },
      {
        "id": "dim_new_cnt",
        "kind": "BEHAVIOR",
        "behaviorMode": "BEHAVIOR_METRIC",
        "eventName": "view_item",
        "metric": "COUNT",
        "timeRange": ["2026-12-15", "2026-12-21"],
        "numericMode": "DEFAULT",
        "display": { "chartType": "COLUMN", "viewMode": "MERGED", "sortRule": "DEFAULT", "topN": 20, "showTgi": true, "metricMode": "RATIO" }
      }
    ],
    "enableTgi": true,
    "tgiBaseline": { "type": "ALL" },
    "sampleRate": 0.2,
    "profileAsOf": "2026-12-21"
  }
}
```

- **服务端 `validateConfig` 实际校验范围（模版 CRUD 专用，注意比 `/query` 宽松）**：
  - `config` 必须是非数组普通对象；`config.dimensions` 必须是数组且长度 `<= 19`（**允许长度为 0**，前端「另存为新模版」页签按钮额外要求当前草稿至少 1 个维度）。
  - 若传 `sampleRate`：必须是 `(0, 1]` 有限数字；若传 `enableTgi`：必须是布尔值。
  - 对 `dimensions` 中每个元素：必须是非数组对象，`id` 为 trim 后非空字符串，`kind` 为 `'PROPERTY' | 'CROSS' | 'BEHAVIOR'` 之一。
  - **不在模版保存时校验**：`dimensions` 的分类上限（12/1/6）、`id` 是否互相重复、属性/事件是否存在、`timeRange` 是否截至昨天、`tgiBaseline`/`profileAsOf` 内容、`display` 字段细节等。`config` 整体原样存入 `config_json`。因此模版里的维度在真正执行 `/query` 或前端应用模版时才会接受完整校验。
- **响应 `data`**：完整 `IPortraitTemplateDetail`（含 `templateId = uuid`、`creatorId/creatorName`、ISO 时间与 `config`）。
- **业务错误场景**：
  - `name` 或 `scope` 非法：`名称不能为空且不能超过200字` / `无效的可见范围`；`description` 超 500 字或非字符串：`描述必须是长度不超过500字的字符串`。
  - `config` 非对象：`画像模版配置必须是对象`；`dimensions` 非数组或长度超 19：`画像模版 dimensions 必须是长度不超过19的数组`。
  - `sampleRate`/`enableTgi` 类型范围错误：`画像模版 sampleRate 必须是 (0, 1] 之间的数字` / `画像模版 enableTgi 必须是布尔值`。
  - 维度缺 `id` 或 `kind` 不合法：`画像模版维度必须包含非空 id` / `画像模版维度 kind 不合法：...`。

### 3.14 更新画像模版

- **方法与路径**：`POST /api/user-analysis/portrait/template/update`
- **权限**：`data:analysis:view`；资源规则要求创建者或 admin。
- **请求类型 `IPortraitTemplateUpdateReq`**：

```ts
interface IPortraitTemplateUpdateReq {
  templateId: string           // 必填
  name?: string                // 可选，传入则校验 1~200 字
  description?: string         // 可选，传入则校验 <=500 字（空白转 null）
  scope?: PortraitScope        // 可选，传入则校验
  config?: IPortraitTemplateConfig // 可选；传入时按 3.13 规则校验并**整体替换** configJson（不做字段级合并）
}
```

请求示例（只改元数据，不改 `config`）：

```json
{
  "templateId": "3b6f1d2e-8a4c-4e5f-9b10-2c3d4e5f6001",
  "name": "电商付费人群通用画像 V2",
  "scope": "PUBLIC"
}
```

请求示例（替换 `config`，需带完整 `config.dimensions`）：

```json
{
  "templateId": "3b6f1d2e-8a4c-4e5f-9b10-2c3d4e5f6001",
  "config": {
    "dimensions": [
      {
        "id": "tpl_dim_city",
        "kind": "PROPERTY",
        "propertyName": "city",
        "propertyType": "string",
        "numericMode": "DISCRETE",
        "display": { "chartType": "BAR", "viewMode": "MERGED", "sortRule": "RATIO_DESC", "topN": 10, "showTgi": true, "metricMode": "RATIO" }
      }
    ],
    "enableTgi": false,
    "sampleRate": 1
  }
}
```

- **响应 `data`**：更新后重新读取数据库返回的最新 `IPortraitTemplateDetail`（`config` 为当前保存的配置，`updateTime` 为库内实时更新时间；即使 `patch` 为空也会重读返回最新实体）。
- **业务错误场景**：模版不存在/已删除报 `画像模版不存在`；非创建者且非 admin 报 `无权限修改该画像模版`；`name`/`description`/`scope`/`config` 校验错误文案同 3.13。

### 3.15 删除画像模版

- **方法与路径**：`POST /api/user-analysis/portrait/template/delete`
- **权限**：`data:analysis:view`；资源规则要求创建者或 admin。
- **请求体**：`{ "templateId": "3b6f1d2e-8a4c-4e5f-9b10-2c3d4e5f6001" }`
- **行为说明**：MySQL 软删除（`isDeleted = true`）。不影响已经应用到页面草稿的维度配置，也不影响已保存的报告。
- **响应 `data` 示例**：

```json
{ "success": true }
```

- **业务错误场景**：`画像模版不存在`、`无权限删除该画像模版`。

### 3.16 保存画像报告（保存参数 + 结果快照）

- **方法与路径**：`POST /api/user-analysis/portrait/report/save`
- **权限**：`data:analysis:view`（创建后查看权限由 `scope`、创建者与 admin 规则决定）
- **请求类型 `IPortraitReportSaveReq`**：

```ts
interface IPortraitReportSaveReq {
  name: string                        // 1~200 字
  description?: string                // <= 500 字，未传存 null
  scope?: PortraitScope               // 默认 'PERSONAL'
  request: IPortraitQueryReq          // 产生该结果的查询参数（含人群与 display）
  result: IPortraitQueryRes           // 已查询得到的画像结果快照
  crowdSnapshot?: Record<string, unknown> // 可选：调用方自定义人群快照备注 JSON，原样保存
}
```

请求示例（`result` 结构示意，实际传 `/query` 返回的完整 `data`）：

```json
{
  "name": "12月第4周高付费用户画像",
  "description": "周一例会复盘快照",
  "scope": "PUBLIC",
  "request": {
    "appId": "app_mall",
    "target": {
      "type": "RULE",
      "rule": {
        "conditionGroups": [
          {
            "logic": "AND",
            "conditions": [
              {
                "type": "BEHAVIOR",
                "eventName": "purchase",
                "aggregator": "DID",
                "timeRange": ["2026-12-15", "2026-12-21"]
              }
            ]
          }
        ]
      }
    },
    "comparisons": [],
    "dimensions": [
      {
        "id": "dim_city",
        "kind": "PROPERTY",
        "propertyName": "city",
        "propertyType": "string",
        "numericMode": "DISCRETE",
        "display": { "chartType": "COLUMN", "viewMode": "INDEPENDENT", "sortRule": "DEFAULT", "topN": 20, "showTgi": true, "metricMode": "RATIO" }
      }
    ],
    "sampleRate": 1,
    "enableTgi": true,
    "tgiBaseline": { "type": "ALL" }
  },
  "result": {
    "queryId": "c2f8e4b1-0f3a-4d2b-9a11-5e7c8d9b0a01",
    "updateTime": "2026-12-22T06:30:00.000Z",
    "appId": "app_mall",
    "dataEndDate": "2026-12-21",
    "sampleRate": 1,
    "tgiEnabled": true,
    "crowdSummaries": [
      {
        "crowdId": "target",
        "name": "目标人群",
        "role": "TARGET",
        "source": {
          "type": "RULE",
          "rule": { "conditionGroups": [{ "logic": "AND", "conditions": [{ "type": "BEHAVIOR", "eventName": "purchase", "aggregator": "DID", "timeRange": ["2026-12-15", "2026-12-21"] }] }] }
        },
        "totalUsers": 1000,
        "sampledUsers": 1000
      }
    ],
    "results": [
      {
        "dimensionId": "dim_city",
        "kind": "PROPERTY",
        "title": "city",
        "buckets": [{ "key": "s_上海", "label": "上海", "kind": "VALUE", "sortOrder": 0 }],
        "series": [
          { "crowdId": "target", "name": "目标人群", "role": "TARGET", "totalUsers": 1000, "sampledUsers": 1000, "denominator": 1000, "lowSample": false, "values": { "s_上海": { "count": 300, "ratio": 0.3, "tgi": 150 } } }
        ],
        "baselineSummary": { "denominator": 10000, "lowSample": false, "values": { "s_上海": { "count": 2000, "ratio": 0.2, "tgi": null } } },
        "ratioBaseLabel": "占该人群总人数",
        "ratiosMayExceedTotal": false,
        "bucketsTruncated": false
      }
    ]
  },
  "crowdSnapshot": {
    "savedAt": "2026-12-22T06:31:00.000Z",
    "activeReportId": null
  }
}
```

- **行为说明**：
  - **保存时不重新查询 ClickHouse**：后端信任并存储调用方传入的 `request` 与 `result`，把 `request` 存 `request_json`、`result` 存 `result_json`、`crowdSnapshot || null` 存 `crowd_snapshot_json`。
  - 保存校验：`request` 必须是非数组普通对象（**不做完整画像参数校验**）；`result` 必须是非数组普通对象且 `result.results`、`result.crowdSummaries` 都是数组；`JSON.stringify(result).length` 不超过 `10 * 1024 * 1024`。
  - `dataAsOf` 字段由服务端设为当前保存时间 `new Date()`（`data_as_of` 列），序列化为 ISO 字符串返回；它表示报告快照写入/结果覆盖时间，不是行为 `dataEndDate`。
  - `crowdSnapshot` 只是调用方传入的 JSON 备注（前端写入 `{ savedAt, activeReportId }`），后端不从中提取或冻结人群成员，后续重算也不会读取它。
- **响应 `data`**：完整 `IPortraitReportDetail`（`reportId = uuid`、`request`、`result`，以及非空的 `crowdSnapshot`）。

```ts
interface IPortraitReportItem {
  reportId: string
  name: string
  description?: string | null
  scope: PortraitScope
  creatorId: number
  creatorName: string
  dataAsOf: string      // ISO 时间（保存或更新 result 时的服务端时间）
  createTime: string
  updateTime: string
}

type IPortraitReportDetail = IPortraitReportItem & {
  request: IPortraitQueryReq
  result: IPortraitQueryRes
  crowdSnapshot?: Record<string, unknown> // 为 null 时序列化后该字段被省略
}
```

- **业务错误场景**：
  - `name`/`scope`/`description` 不合法（见 2.1 文案）。
  - `request` 非对象或数组：`报告 request 必须是非数组对象`。
  - `result` 非对象或缺少数组字段：`报告 result 结构不合法，必须包含 results 与 crowdSummaries 数组`；超大：`报告结果数据过大，请减少画像维度后重试`。

### 3.17 报告列表

- **方法与路径**：`POST /api/user-analysis/portrait/report/list`
- **权限**：`data:analysis:view`（列表可见性规则见 1.4）
- **请求类型 `IPortraitReportListReq`**：`{ keyword?: string; scope?: 'ALL' | 'PERSONAL' | 'PUBLIC'; page?: number; pageSize?: number }`，规则与模版列表相同（`keyword` 只匹配 `name`，`pageSize` 默认 20、上限 100）。
- **响应 `data`**：`IPortraitReportListRes`：`{ list: IPortraitReportItem[], total, page, pageSize }`。`list` 元素**不含 `request`、`result`、`crowdSnapshot`**，含 `dataAsOf`。
- **响应 `data` 示例**：

```json
{
  "list": [
    {
      "reportId": "9a0b1c2d-3e4f-4a5b-8c9d-0e1f2a3b4001",
      "name": "12月第4周高付费用户画像",
      "description": "周一例会复盘快照",
      "scope": "PUBLIC",
      "creatorId": 12,
      "creatorName": "zhangsan",
      "dataAsOf": "2026-12-22T06:31:00.000Z",
      "createTime": "2026-12-22T06:31:00.000Z",
      "updateTime": "2026-12-22T06:31:00.000Z"
    }
  ],
  "total": 1,
  "page": 1,
  "pageSize": 20
}
```

- **业务错误场景**：`scope` 非法报 `无效的可见范围`；其余通用鉴权/权限错误。

### 3.18 报告详情（读取保存快照）

- **方法与路径**：`POST /api/user-analysis/portrait/report/detail`
- **权限**：`data:analysis:view`；资源规则要求公开报告、本人创建或 admin。
- **请求体**：`{ "reportId": "9a0b1c2d-3e4f-4a5b-8c9d-0e1f2a3b4001" }`
- **响应 `data`**：`IPortraitReportDetail`（结构见 3.16），包含保存时的 `request` 与 `result`。读取详情**不会重算 ClickHouse**；前端打开报告时把 `request` 还原成草稿配置、把 `result` 作为当前结果展示，并在页面顶部显示「正在查看报告快照」提示条。
- **业务错误场景**：`reportId` 空/不存在/已删除报 `报告不存在`；个人报告非创建者且非 admin 报 `无权限查看该报告`。

### 3.19 更新报告（覆盖快照）

- **方法与路径**：`POST /api/user-analysis/portrait/report/update`
- **权限**：`data:analysis:view`；资源规则要求创建者或 admin。
- **请求类型 `IPortraitReportUpdateReq`**：

```ts
interface IPortraitReportUpdateReq {
  reportId: string                      // 必填
  name?: string                         // 可选，1~200 字
  description?: string                  // 可选，<=500 字或 null
  scope?: PortraitScope                 // 可选
  request?: IPortraitQueryReq           // 可选，非数组普通对象（保存时不重查）
  result?: IPortraitQueryRes            // 可选，含 results/crowdSummaries 数组且大小 <= 10 MiB
  crowdSnapshot?: Record<string, unknown> // 可选；传 null/空值会写为 null（`data.crowdSnapshot || null`）
}
```

- **行为说明**：
  - 只更新显式传入的字段。`request` 与 `result` 彼此独立，可只更新其中一个；后端**不会自动检查 `request` 与 `result` 是否相互匹配**。
  - **只有传入 `result` 时才把 `dataAsOf` 更新为当前服务端时间 `new Date()`**；只改 `name`/`description`/`scope`/`request`/`crowdSnapshot` 不改变 `dataAsOf`。
  - 典型「确认重算后覆盖」调用序列：先调 `POST /api/user-analysis/portrait/report/recalculate` 拿到 `newResult`（此步不落库），确认后调本接口传 `{ "reportId": "...", "result": newResult }`。若要保留旧报告、把新结果另存为新报告，则调 `POST /api/user-analysis/portrait/report/save` 传新的 `name` 与对应 `request`、`result`。
  - 前端「报告」抽屉里的「重新计算并更新」按钮在 Popconfirm（确认文案「重算并覆盖」）确认后正是依次调用 `recalculate` 与 `update({ reportId, result: newResult })`（不更新 `request` 中的 `display` 快照，但 `display` 不影响重算结果）。

请求示例（覆盖结果快照）：

```json
{
  "reportId": "9a0b1c2d-3e4f-4a5b-8c9d-0e1f2a3b4001",
  "result": {
    "queryId": "d3a9f5c2-1a4b-4c3d-8e22-6f8d9e0c1b02",
    "updateTime": "2026-12-22T08:00:00.000Z",
    "appId": "app_mall",
    "dataEndDate": "2026-12-21",
    "sampleRate": 1,
    "tgiEnabled": false,
    "crowdSummaries": [
      {
        "crowdId": "target",
        "name": "目标人群",
        "role": "TARGET",
        "source": {
          "type": "RULE",
          "rule": { "conditionGroups": [{ "logic": "AND", "conditions": [{ "type": "BEHAVIOR", "eventName": "purchase", "aggregator": "DID", "timeRange": ["2026-12-15", "2026-12-21"] }] }] }
        },
        "totalUsers": 1050,
        "sampledUsers": 1050
      }
    ],
    "results": []
  }
}
```

（示例中 `results: []` 仅为展示覆盖参数结构的简写；正常报告应传重算接口返回的完整 `IPortraitQueryRes`，后端允许空 `results` 数组。）

- **响应 `data`**：更新后重新读取数据库返回的最新 `IPortraitReportDetail`（`updateTime` 实时反映本次更新，含最新 `request` 与 `result`；即使 `patch` 为空也会重读返回最新实体）。
- **业务错误场景**：报告不存在/已删除报 `报告不存在`；非创建者且非 admin 返回 HTTP 200、`code: -100`、`message` 为 `无权限修改该报告`，报告快照不变。前端「报告」抽屉的「重新计算并更新」按钮对非创建者且非管理员已禁用（悬停提示「仅创建者或管理员可重算更新报告」）；若直接调接口无权限则按上述后端 `message` 提示一次，前端不再叠加通用「报告快照更新失败」二次弹窗。`request`/`result` 结构或大小校验错误文案同 3.16。

### 3.20 报告重算（只返回新结果，不落库）

- **方法与路径**：`POST /api/user-analysis/portrait/report/recalculate`
- **权限**：`data:analysis:view`；资源规则只要求**查看权限**（`canViewOwnedResource`：公开报告、本人创建或 admin）。
- **请求体**：`IPortraitReportRecalculateReq`，仅一个字段：

```json
{ "reportId": "9a0b1c2d-3e4f-4a5b-8c9d-0e1f2a3b4001" }
```

- **行为说明**：
  - 读取报告保存的 `requestJson`，调用 `userPortraitService.query(savedRequest, currentUser)` **全量重算并只返回新的 `IPortraitQueryRes`**。
  - **绝不修改 MySQL 中的报告**：`requestJson`、`resultJson`、`crowdSnapshotJson`、`dataAsOf` 都保持不变。持久化覆盖需调用方随后确认并调 `report/update`；另存则调 `report/save`。
  - 重算使用保存时的 `IPortraitQueryReq`（包括其中固定的 `timeRange`、`sampleRate`、`profileAsOf`、维度与 TGI 配置）；响应中的 `dataEndDate` 是当前东八区昨天、`queryId`/`updateTime` 是本次新生成的值。若引用的分群成员后来手动重算过，重算会读取该分群**当前 `snapshotId`** 的成员；若引用的是规则人群，则按保存的规则条件在当前数据上现算。
  - 底层查询中的 `SEGMENT` 来源按**当前调用者**的权限检查可见性，所以公开报告引用创建者个人分群时，其他查看者可能重算失败。

- **响应 `data`**：`IPortraitQueryRes`（结构同 3.10 的 `data`）。
- **业务错误场景**：`reportId` 空/报告不存在或已删除报 `报告不存在`；无报告查看权限报 `无权限查看该报告`；报告保存的 `request` 现在校验不通过（如属性已下线、行为时间异常）或引用的 `SEGMENT` 已删除/无权限/无快照时，返回底层画像查询对应的 `code: -100` 错误。

### 3.21 删除报告

- **方法与路径**：`POST /api/user-analysis/portrait/report/delete`
- **权限**：`data:analysis:view`；资源规则要求创建者或 admin。
- **请求体**：`{ "reportId": "9a0b1c2d-3e4f-4a5b-8c9d-0e1f2a3b4001" }`
- **行为说明**：MySQL 软删除（`isDeleted = true`），不物理删除行。删除后 `detail`、`recalculate`、按 `reportId` 提交导出都视为报告不存在。在当前页面通过「报告」抽屉删除的正是当前打开的报告时，前端会同步清除报告标记与已展示的结果快照（回到当前草稿 + 空态引导，不自动重查），并用 `replace` 导航从 URL 移除 `reportId`（保留其它 query 参数）；其它已打开该链接的独立浏览器标签页刷新前仍保留本地已加载结果。
- **响应 `data` 示例**：

```json
{ "success": true }
```

- **业务错误场景**：`报告不存在`、`无权限删除该报告`。

### 3.22 提交 Excel 异步导出任务

- **方法与路径**：`POST /api/user-analysis/portrait/download`
- **权限**：`data:analysis:export`（`PermissionGuard` 对 `admin`/`super_admin` 全局角色放行）
- **请求类型 `IPortraitDownloadReq`**：`reportId` 与 `request` **必须且只能传一个**（按字段是否存在严格判断：`undefined`/`null` 视为未传；`reportId` 需为非空字符串，`request` 需为非数组普通对象；`reportId: 123` 或 `reportId: '   '` 即使同时传了合法 `request` 也会抛错拒绝，不会被忽略）。

```ts
interface IPortraitDownloadReq {
  reportId?: string              // 方式一：导出已保存报告的结果快照
  request?: IPortraitQueryReq    // 方式二：在 BullMQ Worker 内按查询参数现算再导出
}
```

方式一请求示例（导出报告保存的 `resultJson` 快照，不重查 ClickHouse）：

```json
{
  "reportId": "9a0b1c2d-3e4f-4a5b-8c9d-0e1f2a3b4001"
}
```

方式二请求示例（提交完整画像查询参数，由异步消费者现算）：

```json
{
  "request": {
    "appId": "app_mall",
    "target": {
      "type": "RULE",
      "rule": {
        "conditionGroups": [
          {
            "logic": "AND",
            "conditions": [
              { "type": "PROPERTY", "filter": { "propertyName": "city", "propertyType": "string", "compareType": "EQUAL", "propertyValue": "上海" } }
            ]
          }
        ]
      }
    },
    "comparisons": [],
    "dimensions": [
      {
        "id": "dim_city",
        "kind": "PROPERTY",
        "propertyName": "city",
        "propertyType": "string",
        "numericMode": "DISCRETE",
        "display": { "chartType": "COLUMN", "viewMode": "INDEPENDENT", "sortRule": "DEFAULT", "topN": 20, "showTgi": true, "metricMode": "RATIO" }
      }
    ],
    "sampleRate": 1,
    "enableTgi": false
  }
}
```

- **提交时与异步执行行为**：
  - 提交参数组合校验在 API 进程同步完成：两者都传（含 `undefined`/`null` 以外的非空值判断，如同时传非字符串 `reportId` 与合法 `request`）或都不传、或字段类型/非空约束不满足，统一报 `reportId 与 request 必须且只能传一个`，且不入队。
  - 传 `reportId` 时，提交前调用 `reportService.detail` 校验报告存在与当前用户**查看权限**。
  - 传 `request` 时，提交接口只检查它是非数组普通对象，**不在提交时跑画像查询校验或 ClickHouse 查询**；完整校验和查询在 Worker 内执行，因此非法的 `request` 也会先返回 `taskId`，随后任务状态变为 `'FAIL'`。
  - 提交成功：生成 `taskId = uuid`，向 Redis 写入 key `${NODE_ENV || 'development'}:data-dashboard-api-service:portrait-download:${taskId}`，初始值含 `taskId`、`createTime`、`initiator: { userId, username }`、`reportId` 或 `request`、`status: 'RUNNING'`，TTL 为 **24 小时**（`24 * 60 * 60` 秒）；调用 `recordService.recordTask` 记录任务日志（失败仅打日志不影响提交）；向 BullMQ 队列 `user-portrait-download-queue` 添加 job（job name `user-portrait-download-task`、`jobId = taskId`）。
  - **入队失败补偿**：若 `exportQueue.add` reject，best-effort 将上述 Redis 键覆盖写入 `{ ...jobData, status: 'FAIL' }`（TTL 30 分钟）并 best-effort 调 `recordService.updateTaskStatus(taskId, 3, undefined, msg, ...)` 把任务状态写为 `3`（失败），随后抛 `BusinessException('提交导出任务失败，请稍后重试')`。
  - 前端「下载」按钮：正在查看报告快照（有 `activeReportId`）时提交 `{ reportId: activeReportId }`，后端直接导出报告保存的结果快照（不重查 ClickHouse）；普通分析结果提交 `{ request }`（当前已查询参数合并最新卡片 `display`），由导出 Worker 现算后导出。提交后每 `1` 秒轮询一次 `/download/task`，最多约 300 次（超过提示「导出超时，请稍后重试」）。

- **响应 `data` 类型 `ISubmitDownloadTaskRes` 与示例**：

```json
{ "taskId": "6c5b4a39-2d1e-4f8a-9b7c-0d1e2f3a4002" }
```

- **业务错误场景**：
  - 同时传 `reportId` 和 `request`，或两者都没传/为空：`reportId 与 request 必须且只能传一个`。
  - `reportId` 不存在或已删除：`报告不存在`；当前用户无权查看该报告：`无权限查看该报告`。
  - 缺少 `data:analysis:export` 权限点（且非 admin/super_admin）：HTTP `403`（不是 `code: -100`）。若 API 提交后 Worker 消费失败（如 `request` 校验失败、CH 查询超时、MinIO 上传失败），提交响应已经是成功，失败体现在 `/download/task` 返回 `status: 'FAIL'`。

### 3.23 查询 Excel 导出任务状态

- **方法与路径**：`POST /api/user-analysis/portrait/download/task`
- **权限**：`data:analysis:export`；另要求**任务发起人本人**（`task.initiator.userId === 当前用户 userId` 且 `userId` 非 undefined）或 **admin/super_admin**。
- **请求体**：Controller 参数类型为 `{ taskId?: string }`，运行时要求 `taskId` 为非空字符串且 `taskId.trim().length <= 64`。

```json
{ "taskId": "6c5b4a39-2d1e-4f8a-9b7c-0d1e2f3a4002" }
```

- **响应 `data` 类型 `IQueryDownloadTaskRes`**：

```ts
interface IQueryDownloadTaskRes {
  status: 'SUCCESS' | 'FAIL' | 'RUNNING'
  downloadUrl?: string // 仅当 status === 'SUCCESS' 且已生成预签名链接时返回
}
```

三种状态响应 `data` 示例：

```json
{ "status": "RUNNING" }
```

```json
{
  "status": "SUCCESS",
  "downloadUrl": "https://minio.example.com/probe-x/exports/2026-12-22/portrait_20261222_143000_6c5b4a39-2d1e-4f8a-9b7c-0d1e2f3a4002.xlsx?X-Amz-Signature=..."
}
```

```json
{ "status": "FAIL" }
```

  - 注意失败状态字符串是 `'FAIL'`（不是 `'FAILED'`）；`FAIL` 时接口不返回失败原因字段（失败原因写入 `data_analysis_task_log` 等任务日志与后端日志）。Redis 中任务状态在成功或失败写入时会重置为 **30 分钟 TTL**；初始 `RUNNING` 状态 TTL 为提交后的 **24 小时**。预签名 URL 有效期单独由 MinIO 配置决定（见 4.10）。
  - 返回给前端的字段只有 `status` 与可选 `downloadUrl`（Redis 中保存的 `fileKey`、`initiator` 等不会返回）。

- **业务错误场景**：
  - `taskId` 非字符串、去空格后为空或长度超过 64：`taskId 不合法`。
  - Redis 中不存在该 key（已过期或从未创建）：`任务不存在或已过期`。
  - 不是发起人且不是 admin/super_admin：`无权查看该导出任务`。
  - 缺少 `data:analysis:export`：HTTP `403`。

---

## 4. 统计与数据口径（核心必读）

### 4.1 业务用户主体、`user_key` 与行为匹配键

1. **画像用户主体是业务属性用户快照，而非「触发过任意事件的用户」**：
   - 规则（`RULE`）与全部用户基准（`ALL`）的基础用户集来自 ClickHouse `` `probe_x`.`users` ``：按 `(app_id, user_id)` 分组，取快照窗口内 `argMax(profile_json, (updated_at, event_id))` 与 `argMax(web_site, (updated_at, event_id))`，因此基础集合是**上报过用户属性快照（在 `users` 表中有记录）的业务用户**。
   - 若指定 `appId` 或 `profileAsOf` 构造基础集，`buildLatestUsersSubquery` / `buildBaseUsersSubquery` 在内层过滤 `app_id = ...` 与 `updated_at < profileAsOf 次日零点`，再做 `GROUP BY app_id, user_id`。因此只有在该截止日期之前就有 `users` 记录的用户才会进入基础用户集；截止日之后才首次写入属性的用户不在其中。
   - 画像属性分布、交叉分布及分位数预查询会把用户集与属性快照 `users` 子查询 `lu` 按 `cu.app_id = lu.app_id AND cu.user_id = lu.user_id` 做 `LEFT JOIN`（用户列表 `queryUsers` 同理按 `u.app_id = lu.app_id AND u.user_id = lu.user_id`）。**`lu` 右侧子查询只传 `profileAsOf`，不再传 `appId` 过滤**（`JOIN` 键已含 `app_id`）：普通同应用场景下与传 `appId` 完全等价，同时避免引用其他应用的 `SEGMENT` 成员或 `rule.appId` 与全局 `req.appId` 不同时因右侧被 `app_id` 预过滤而全部落入 `UNKNOWN`。因此没有匹配属性快照行的用户属性值为 NULL，进入「未知」桶，但仍计入人群分母。`appId` 只用于无 `appId` 规则/全量候选基础集选人、TGI `ALL` 基准与元数据范围。
2. **两个键的定义与用途**：
   - 人群用户主键 `user_key = concat(app_id, '|', user_id)`：跨应用隔离同一 `user_id`，用于人群集合区分与确定性哈希抽样。
   - 行为匹配键 `event_match_key`：
     - 用户侧（`users` 基础用户集、分群成员表读取）：`concat(web_site, '|', user_id)`（`users` 侧 `web_site` 取最新/快照内 `argMax(web_site, (updated_at, event_id))`，分群侧取物化时写入的成员 `web_site`）。
     - 行为侧（`probe_x.final_event_log`）：`` concat(`$web_site`, '|', toString(`$uid`)) ``。
   - 因为键里包含 `web_site`，用户侧站点与事件 `$web_site` 不一致时不会匹配（例如用户档案记录的是 A 域名、行为发生在 B 域名）。行为规则子查询和人群基础集之间都是按 `event_match_key` 做 `IN` / `NOT IN` 或 `JOIN`。
3. **匿名 `$uid` 排除**：所有行为子查询（圈人行为条件、行为指标分布、事件属性分布）固定带条件 `` `$uid` NOT IN (0, 18446744073709551615) ``，即排除 `$uid = 0` 和 UInt64 最大值 `18446744073709551615` 两个匿名/未登录哨兵。匿名行为不会关联到任何业务用户。
4. **非数值 `user_id` 的行为关联限制**：`$uid` 是数值型用户标识（业务方通过 SDK `setUser({ user_id })` 上报数值型 ID 时映射为 `$uid`）。`users.user_id` 是字符串：
   - 非数值字符串形式的 `user_id`（如 `'u_abc'`、`'wx_xxx'`）生成的 `event_match_key` 是 `站点|u_abc`，而事件侧是 `站点|<数字 $uid>`，两者不相等，**无法关联行为记录**。同样，若字符串形式与 `toString($uid)` 的规范十进制表示不一致（如前导零差异），也关联不上。
   - 后果：这类用户仍正常参与用户属性条件、`PROPERTY`/`CROSS` 属性画像与分母计数；但对行为规则/指标而言等同于「未触发」——`DID` 为 false、`DID_NOT` 可命中、`COUNT` 按 0 次处理（含 `EQ 0` 补集）、`BEHAVIOR_METRIC` 分布按指标 `0` 归入对应桶；`SUM` 圈人因为用 `IN` 子查询而不会命中（见 4.2）。

### 4.2 行为时间范围与 `COUNT` / `SUM` 比较语义

- **行为时效 T+1**：圈人行为条件与行为维度都读取离线清洗结果表 `probe_x.final_event_log`，按服务端时间 `` `$service_time` ``（时区 `'Asia/Shanghai'`）过滤，数据截至东八区**昨天**。`timeRange` 虽写作闭区间 `[start, end]`，SQL 实际转成半开时间戳区间：
  `` `$service_time` >= toDateTime64('<start> 00:00:00.000', 3, 'Asia/Shanghai') AND `$service_time` < toDateTime64('<end+1天> 00:00:00.000', 3, 'Asia/Shanghai') ``。
  结束日期大于昨天会被 `validateDateRange` 拒绝（报错含 `行为数据按离线清洗统计至昨日（T+1），结束日期不能晚于昨天`）。`profileAsOf` 只影响属性快照，不会放宽行为 T+1 限制。
- **事件属性 `filters`**：多条 filter 之间是 `AND`（与 `$event_name = ...`、`$uid NOT IN (...)`、时间范围条件一起 `AND` 连接）；每条 filter 又要求属性值有效（非 NULL/可解析），因此 `NOT_EQUAL`、`NOT_CONTAINS` 不会命中属性缺失的用户。

**`COUNT` 补集语义（关键：0 次用户被显式纳入比较）**：

`COUNT` 子查询只对触发过该事件的用户 `GROUP BY event_match_key HAVING count() ...`，直接写 `HAVING count() = 0` 或 `< k` 是查不到未触发用户的，所以代码按比较方式特判：

| `compareType` | `compareValue = k = 0` | `k > 0` | 是否包含未触发（0 次）用户 |
| --- | --- | --- | --- |
| `GT` | `event_match_key IN (HAVING count() > 0)` | `IN (HAVING count() > k)` | 否 |
| `GTE` | 固定条件 `'1 = 1'`（基础用户集全集） | `IN (HAVING count() >= k)` | 仅 `k = 0` 时包含（全部用户） |
| `LT` | 固定条件 `'0 = 1'`（空集） | `NOT IN (HAVING count() >= k)`（即触发次数不在 `>= k` 集合里的补集） | `k > 0` 时包含（0 到 k-1 次）；`k = 0` 时无人满足 `< 0` |
| `LTE` | `NOT IN (HAVING count() > 0)`（等价 `NOT IN` 所有触发过该事件的用户） | `NOT IN (HAVING count() > k)` | 是（0 到 k 次） |
| `EQ` | `event_match_key NOT IN (SELECT DISTINCT 触发过该事件的 event_match_key)`（用 `NOT IN` 补集显式实现「0 次」） | `IN (HAVING count() = k)` | 仅 `k = 0` 时包含 |

这里的「全集/补集」都相对于前面 4.1 的基础业务用户集（已应用规则 `appId`/`profileAsOf` 或请求顶层回退值过滤后的 `users` 用户集），分群物化也是在这个基础用户集上应用这些条件。

**`SUM` 与 `COUNT` 的不同**：

- `SUM` 对 `sum(toFloat64OrZero(toString(metricPropertyName)))` 计算分组和，生成 `GROUP BY event_match_key HAVING sum(...) <op> compareValue`，外层一律 `u.event_match_key IN (<该子查询>)`，**不使用 `NOT IN` 补集**。
- 因此只有时间范围内**至少有一条满足筛选条件事件记录**的用户才会出现在 `SUM` 子查询里；完全没触发事件的用户即使 `compareValue = 0` 且比较符为 `EQ` 或 `LTE` 也不会命中。`metricPropertyName` 必须是元数据类型为 `number` 或 `float` 的事件属性（列名还需匹配 `^[a-zA-Z_][a-zA-Z0-9_]*$`），单条脏字符串值在 `toFloat64OrZero` 下按 0 处理。

### 4.3 属性快照 `profileAsOf` 历史截至语义与覆盖优先级

- **SQL 语义**：`profileAsOf` 为合法 `YYYY-MM-DD`（`isValidDateOnly` 校验真实日历日期），转换为：

  ```sql
  updated_at < toDateTime64('<profileAsOf + 1 天> 00:00:00.000', 3, 'Asia/Shanghai')
  ```

  然后按 `(app_id, user_id)` 分组，以 `argMax(profile_json, (updated_at, event_id))`（以及 `web_site` 的同序 `argMax`）取截至该日 23:59:59.999（含当天更新）最新的一条画像 JSON。同一毫秒内并列以 `event_id` 做 tie-break。这与「直接覆盖字段的当前值」不同，是**历史截至快照语义**。未传 `profileAsOf` 时不加 `updated_at` 条件，取当前最新属性快照。
- **后端与前端日期限制差异**：后端只校验日期格式与日历合法性（允许今天或未来日期，未来日期等价于截至当前的最新记录）；前端「属性快照日期」与维度「属性快照日期覆盖」DatePicker 的 `disabledDate` 禁用今天**之后**的日期（允许选今天，行为数据仍受 T+1 约束）。
- **覆盖优先级汇总**：

| 计算位置 | `appId` 取值 | `profileAsOf` 取值 | 作用范围 |
| --- | --- | --- | --- |
| `RULE` 人群基础用户集（`target`/`comparisons`/基准为 `RULE`/`estimate`/`users`） | `rule.appId \|\| 请求顶层 appId` | `rule.profileAsOf \|\| 请求顶层 profileAsOf` | 决定进入规则筛选的业务用户范围与属性条件比较所用的快照 |
| `ALL`（TGI 全部用户基准） | 请求顶层 `appId` | 请求顶层 `profileAsOf` | 基准用户集范围 |
| `SEGMENT` 人群成员集 | 不重新过滤成员（直接按 `segment_id` + 当前 `snapshotId` 读物化成员） | 不重新过滤成员 | 成员名单以分群物化快照为准 |
| `PROPERTY` 维度属性值关联与分位数预查询 | 不按全局 `appId` 过滤右侧 `latestSql`（`JOIN` 带 `cu.app_id = lu.app_id AND cu.user_id = lu.user_id`，按用户自身 `app_id` 匹配） | `dimension.profileAsOf \|\| req.profileAsOf` | **单维度覆盖**：只改变该维度属性取值所用快照日期，不改变其他维度 |
| `CROSS` 维度行、列属性关联与交叉 Top 轴预查询 | 不按全局 `appId` 过滤右侧 `latestSql`（`JOIN` 带 `app_id` + `user_id`） | `dimension.profileAsOf \|\| req.profileAsOf` | 同时作用于该交叉维度的行、列属性快照日期 |
| `audience/users` 用户明细 `properties` 与 `updatedAt` 关联 | `latestSub` 不按 `appId` 过滤，且 `LEFT JOIN` 始终带 `u.app_id = lu.app_id AND u.user_id = lu.user_id` | `latestSub` 在显式传请求顶层 `profileAsOf` 时加 `updated_at < 次日零点` | 用户列表展示的属性列与 `updatedAt`（人群用户集本身仍按上面对应来源规则解析；`updatedAt` 未命中为 `''`，命中为带 `+08:00` 的 ISO 字符串） |
| 行为条件时间窗口与行为维度 | 事件表本身按 `eventName`/`timeRange`/`filters` 过滤，不单独加 `app_id` 条件（应用隔离通过 `event_match_key` 与用户集关联实现） | 不使用 `profileAsOf` | 行为时间只看 `timeRange`（T+1 截至昨天） |

  注意行为事件 SQL 不会自动追加 `app_id = ...` 过滤（除非调用方自己在事件 `filters` 中显式添加对应字段条件），应用隔离依赖 `event_match_key` 与已按 `appId` 过滤/隔离的用户集连接；当用户集是未限定 `appId` 的 `SEGMENT` 快照而请求又传了特定 `appId` 时，行为连接仍只看 `event_match_key` 是否匹配，跨应用同名 `web_site|user_id` 理论上可能互相匹配，建议同一分析显式固定一致的业务口径。

### 4.4 确定性哈希抽样

- **公式与阈值**：
  - 当 `sampleRate === undefined` 或 `sampleRate === 1`：不添加抽样过滤，`sampledUsers = totalUsers`。
  - 当 `0 < sampleRate < 1`：`threshold = Math.round(sampleRate * 10000)`（整数万分位阈值，例如 `0.2 -> 2000`、`0.15 -> 1500`），若 `threshold < 1` 抛 `抽样比例过低，请提高抽样比例`；SQL 条件为：

    ```sql
    WHERE cityHash64(user_key) % 10000 < threshold
    ```

    即按 `user_key = app_id|user_id` 的 ClickHouse `cityHash64` 哈希值取模 10000 后确定性筛选。同一用户在同一 `sampleRate` 下每次计算结果一致，且在不同人群（目标、对比、`ALL`/`RULE`/`SEGMENT` 基准）之间使用**同一个哈希判定函数**：若某用户同时属于目标人群与基准人群，它要么同时被抽中、要么同时被剔除（前提是其 `user_key` 相同），保证占比与 TGI 在相同样本口径下可比。
- **作用范围**：抽样在人群来源用户集（规则结果或 `user_portrait_segment_members` 成员子查询）之上统一包装一层 `buildSampledUserSetSubquery`，作用于 `target`、所有 `comparisons` 以及 `tgiBaseline`（`ALL`、`RULE`、`SEGMENT` 基准都抽样）。
- **分群物化不抽样**：保存/更新/重算分群写入 `user_portrait_segment_members` 时调用的是 `buildRuleUserSetSubquery`（无 `buildSampledUserSetSubquery` 包装），因此分群表保存全量成员、分群 `totalUsers` 是全量物化人数；后续在画像/预估/用户列表中引用该分群并传 `sampleRate < 1` 时，是在读取该快照成员集后再做哈希抽样。
- **返回字段**：`estimate` 返回 `totalUsers`（抽样前）、`sampledUsers`（抽样后）与 `sampleRate`；`/query` 在 `crowdSummaries` 和每个正常维度 `series` 中同时返回 `totalUsers`（抽样前）与 `sampledUsers`（抽样后）。画像分布 SQL 使用的是**抽样后用户集**。

### 4.5 三类维度的分母、`ratio`、`crowdRatio` 与 `UNKNOWN` 桶

- 通用定义：`ratio = denominator > 0 ? count / denominator : 0`（`computeRatio`，未做四舍五入的浮点小数，范围在常规分桶下为 `0~1`；各桶 `ratio` 之和是否等于 1 取决于维度类型）。`count` 为去重口径下的用户数（属性/行为指标按每用户一桶计数；REACH 在桶内按 `user_key` 去重）。画像主体分母包含「未知」桶（属性缺失/NULL 的用户也算在分母里且计入 `__unknown__` 桶）。

正常计算路径（目标抽样后人数 > 0）的分母口径如下：

| 维度类型 | 主占比 `ratio` 分母（`denominator`） | `ratioBaseLabel` 精确值 | `ratiosMayExceedTotal` | 附加字段 |
| --- | --- | --- | --- | --- |
| `PROPERTY` | 该人群抽样后总人数 `sampledUsers` | `占该人群总人数` | `false` | `values[bucket.key]`，无 `crowdRatio` |
| `CROSS`（每个单元格） | 该人群抽样后总人数 `sampledUsers` | `占该人群总人数` | `false` | `cellValues["${rowKey}::${colKey}"]`，`values` 为 `{}`；所有单元格 `count` 之和等于 `sampledUsers` |
| `BEHAVIOR` + `BEHAVIOR_METRIC`（`COUNT`/`SUM`） | 该人群抽样后总人数 `sampledUsers`（未触发用户按指标值 `0` 计入对应桶） | `占该人群总人数（未触发用户按 0 计入）` | `false` | 无 `crowdRatio`、`triggeredUsers` |
| `BEHAVIOR` + `EVENT_PROPERTY` + `FIRST` / `LAST` | 该人群在时间范围内**触发过该事件**的用户数（SQL 窗口函数 `sum(cnt) OVER (PARTITION BY crowd_id)` 汇总所有分组得到，含「未知」桶） | `占该人群触发该事件的用户数` | `false` | `triggeredUsers` 返回该分母；每项额外返回 `crowdRatio = count / sampledUsers` |
| `BEHAVIOR` + `EVENT_PROPERTY` + `REACH` | 该人群抽样后总人数 `sampledUsers` | `占该人群总人数（同一用户可属于多个分组，各组占比之和可能超过100%）` | `true` | 每个桶内按 `user_key` 去重（`SELECT DISTINCT`）；同一用户可进多个桶，各桶 `ratio` 之和可 `> 1`；无 `crowdRatio`/`triggeredUsers` |

补充说明：

- `FIRST` / `LAST` 的取值表达式：`argMin(col, tuple($service_time, $event_id))`（首次）或 `argMax(col, tuple($service_time, $event_id))`（末次），每个用户在时间范围内只归入一个属性值桶（值为 NULL 时进 `__unknown__`），所以**全量桶的 `ratio` 之和为 1**；但当后端候选桶超过 100 被截断、或前端只展示 TopN 子集时，当前返回/展示桶的 `ratio` 之和会 `< 1`，差额由前端「其余分组」残差行补齐（见 4.6）。`crowdRatio` 的分母始终是 `sampledUsers`，因此它与「全体人群中有多少比例的人触发过该事件且首次/末次取值属于该桶」等价；各桶 `crowdRatio` 之和等于「触发过该事件的用户占人群比例」，不一定为 1。
- `REACH` 分母固定是 `sampledUsers`（不是触发人数），`ratiosMayExceedTotal = true`，前端不会为它生成残差行，并在卡片展示口径提示中说明各组占比可叠加。
- **前端分母展示口径**：`FIRST`/`LAST` 维度图表子图副标题显示真实分母「触发人数 X」（`Tooltip` 显示「该人群抽样后总人数：...」），其它维度显示「人数 X」；表格占比单元格用 `Tooltip` 展示「占分母比例：`formatPercent(m.ratio)`」，当 `m.crowdRatio !== undefined` 或该维度有 `triggeredUsers` 时附一行「占人群总人数：...」（用 `m.count / s.sampledUsers` 计算，残差行同样准确）。
- **目标人群抽样后为 0 的特殊返回**：如 3.10 所述，`/query` 走短路分支时所有维度的 `ratioBaseLabel` 统一为 `''`，`buckets` 为空、`series` 中 `denominator = 0`（此分支也不输出 `triggeredUsers`），`ratiosMayExceedTotal` 仅在该维度是 `EVENT_PROPERTY + REACH` 时为 `true`；`baselineSummary` 若返回则 `denominator: 0`、无 `lowSample` 字段。

### 4.6 `UNKNOWN` / `OTHER` 桶、区间左闭右开、Top100 候选与交叉轴上限

#### 桶 key、`kind` 与标签

| `kind` | 典型 `key` | `label` | `range` 字段 | 说明 |
| --- | --- | --- | --- | --- |
| `RANGE` | `r_0`、`r_1`...（`r_` + 在生效区间数组中的下标） | `bucket.label`（非空字符串时）或 `` `[${min ?? '-∞'}, ${max ?? '+∞'})` ``，空字符串兜底显示 `(空字符串)` | 附带 `{ min, max }`（无界端为 `null`） | 数值区间分桶（`CUSTOM` 或 `DEFAULT`）；`attachBucketRanges` 按 `r_<index>` 附加生效区间边界并补齐缺失的 0 桶（只根据 `numericMode === 'CUSTOM'`/`'DEFAULT'` 取区间配置，不依赖客户端 `dimension.propertyType` 是否为 `number`/`float`，即使客户端传了过期 `propertyType: 'string'` 也会给 `r_` 桶附 `range` 并补齐 0 桶） |
| `VALUE` | 数值离散 `n_<值>`；字符串 `s_<值>`；布尔 `b_1`/`b_0`；日期 `d_<格式化值>` | 原值字符串（字符串为空字符串、key 为 `s_` 时显示 `(空字符串)`）；布尔固定映射 `b_1 -> 是`、`b_0 -> 否` | 无 | 离散值分桶（包括 `EVENT_PROPERTY` 固定离散分桶） |
| `OTHER` | `__other__` | `其他` | 无 | 非 NULL/非空值超出全部自定义数值区间，或交叉非 Top 轴值被折叠 |
| `UNKNOWN` | `__unknown__` | `未知` | 无 | 属性未上报、值为 NULL、数值解析失败或日期解析失败等 |

后端返回 `buckets` 的默认排序（`sortBucketItems`）不是 Top 排名顺序，而是：

1. `kind` 优先级：`RANGE`（0）→ `VALUE`（1）→ `OTHER`（2）→ `UNKNOWN`（3）。
2. 同 `kind` 内：`RANGE` 按 `r_` 后的下标数值升序；`VALUE` 若当前全部 VALUE 桶的 label 都能转成有限数字则按数值升序，否则按 `localeCompare` 字符串升序（平级按 key 比较）；`OTHER`/`UNKNOWN` 按 key 比较。
3. 排好后重新编号 `sortOrder` 为 `0..n-1`。

#### 数值区间边界：左闭右开 `[min, max)`

- 自定义与默认数值区间在 `buildNumericBucketExprs` 中生成条件为 `value >= min`（`min` 非 `null` 时）与 `value < max`（`max` 非 `null` 时），因此**含下限、不含上限**；`min: null` 表示 `-∞` 下无界，`max: null` 表示 `+∞` 上无界。
- 例如区间 `{ min: 0, max: 100 }` 包含 `0` 不包含 `100`；`100` 落入下一个 `min: 100` 的区间（若有），若后面没有覆盖它的区间则落入 `__other__`（「其他」）。注意区间值恰好等于某桶 `max` 时严格进入下一桶。
- 未上报/NULL/无法解析的值（`value IS NULL`）优先于所有区间条件归入 `__unknown__`（「未知」），不会落入 `[min, max)` 的开放区间。
- 自定义区间校验要求 `1~20` 个、每区间至少一个边界非 `null`、`min < max`、区间互不重叠；相邻端点（前一个 `max` 等于后一个 `min`）不视为重叠。

#### 一维 Top100 候选桶返回与前端 TopN 残差闭合

- **后端 Top100 候选截断**（`selectOneDimBuckets`，仅一维 `PROPERTY`/`BEHAVIOR`，不含 CROSS 与基准行）：
  1. 候选来自非基准人群（`target` + `comparisons`）的分布行汇总；非 `r_` 开头且总 `count <= 0` 的桶不进候选。
  2. 若候选数 `<= 100`：全部保留，`bucketsTruncated = false`。
  3. 若候选数 `> 100`：`bucketsTruncated = true`，先按「**保护桶**（`isProtected = isRange || key === '__unknown__' || key === '__other__'`，即 `r_` 区间桶、`__unknown__`、`__other__`）优先于普通桶 → 目标人群 `count` 降序 → 各非基准人群合计 `count` 降序 → `key` 字典序」排序取前 **100** 个（常量 `MAX_PORTRAIT_RETURNED_BUCKETS = 100`），再按上面的默认展示顺序重排 `buckets` 和 `sortOrder`。
  4. 保护桶最多 `20 + 2 = 22` 个（自定义区间上限 20 个 + `__unknown__` + `__other__`），留给普通桶至少 78 个槽位；因此即使 `__unknown__` 或 `__other__` 只有 1 个人计数，只要候选中有它们（非区间桶仍需总 `count > 0` 才进候选）就必定保留在返回的 100 桶内。前端卡片会提示「部分高基数分组已截断展示 Top 候选」。
- **前端 `display.topN` 与「其余分组」残差闭合**（`selectCardViewModel` 纯前端计算，不改后端返回）：
  - 前端把 `topN` 钳制在 `1~100`（无效值回退默认 `20`；卡片下拉提供 5/10/20/50/100），按 `display.sortRule`（参考目标人群或首个人群指标）排序后取前 `topN` 个桶为 `selected`。
  - **一维且 `result.ratiosMayExceedTotal === false` 且 `series.length > 0`**（即 `PROPERTY`、`BEHAVIOR_METRIC`、`FIRST`/`LAST`）：对每个人群计算残差人数 `resCount = max(0, s.denominator - sum(selected 的 count))`；若至少一个人群 `resCount > 0`，在末尾追加一行虚拟桶 `{ key: '__topn_other__', label: '其余分组', kind: 'OTHER', sortOrder: 999999 }`，其 `count = resCount`、`ratio = resCount / s.denominator`（分母为 0 则 0），`tgi` 用残差目标占比与基准残差占比（`max(0, baselineDenominator - baseUsed) / baselineDenominator`）按同一 TGI 公式重算。
  - 因此前端「展示的 TopN 桶 + `其余分组`」在分母口径上**闭合到该人群分母**（即使后端 100 桶截断也一并归入残差；数值显示因百分比四舍五入可能有 0.01% 尾差）。而 `REACH` 因同一用户可属于多组（`ratiosMayExceedTotal: true`）**不生成残差行**。
  - `CROSS` 的前端表格视图把行列组合展开排序后取前 `topN` 个组合，不走上述残差行逻辑；交叉矩阵维度本身在后端已按轴 TopN 折叠为「其他」桶。

#### 交叉 `crossAxisTopN` 轴上限

- 交叉分布先生成行、列两个轴的 Top 候选预查询（输入是**目标人群抽样后用户集**，不是全部对比人群合计）：
  - `crossAxisTopN` 有效整数 `1~50` 时用它，否则默认 `MAX_PORTRAIT_CROSS_AXIS_BUCKETS = 15`。
  - 每个轴先排除 `__unknown__`、`__other__` 特殊 key，按 `count DESC, bucket_key ASC` 排序，取前 `topN` 个业务桶 key。
- 正式分布 SQL 在行列匹配时：
  - `raw_key = '__unknown__'` 的行/列保持为 `'__unknown__'`（「未知」桶保留，不占用 TopN 名额也不被折进「其他」）；
  - 在 Top 候选 key 集合中的保持原 `raw_key`；
  - 其余所有非空值一律折叠为 `'__other__'`（label `'其他'`）。
- 返回结构：`buckets` 恒为 `[]`，`rowBuckets` / `columnBuckets` 列出结果行中实际出现的行/列桶（每个轴最多 `crossAxisTopN` 个常规值桶 + 1 个 `__other__` + 1 个 `__unknown__`），`bucketsTruncated` 恒为 `false`。`cellValues` 会为返回的 `rowBuckets × columnBuckets` 的**每一对组合**都填充一项指标（key 为 `` `${rowKey}::${colKey}` ``，中间两个英文冒号），组合在结果中无用户时填 `{ count: 0, ratio: 0, tgi: ... }`（其中 `tgi` 在该人群 `denominator > 0` 且基准占比 `> 0` 时按公式算得 `0`；关 TGI、分母为 `0` 或基准占比为 `0` 时为 `null`）；基准矩阵放在 `baselineSummary.cellValues`（其 `tgi` 为 `null`）。

### 4.7 TGI 公式、空基准与低样本阈值

- **开关与默认基准**：`enableTgi` 省略/falsy 时返回 `tgiEnabled: false`，不计算基准 SQL，所有 `series` 指标的 `tgi` 为 `null`，且不返回 `baselineSummary` 字段（`results` 中无 `baselineSummary`）。`enableTgi: true` 时若省略 `tgiBaseline`，默认使用 `{ type: 'ALL' }`（同一 `appId`、`profileAsOf` 口径的全部业务用户基础集），基准同样按请求 `sampleRate` 做同一 `user_key` 哈希抽样。基准人群的用户数不进入 `crowdSummaries`（只体现在各维度 `baselineSummary.denominator`）。
- **公式**：

  ```text
  targetRatio    = count / 该人群 denominator
  baselineRatio  = 基准 count / 基准 denominator（基准的分母口径与该维度一致，例如 FIRST/LAST 也用基准触发用户数）
  tgi            = Number(((targetRatio / baselineRatio) * 100).toFixed(2))
  ```

  判定条件（`computeTgi`）：仅当 `baselineRatio` 为有限数且**严格 `> 0`**、`targetRatio` 为有限数且 `>= 0`、并且在维度组装时 `enableTgi && denominator > 0` 时返回该数值，否则返回 **`null`**。所以：
  - `baselineRatio = 0 -> tgi = null`（不是 `0` 也不是 `Infinity`；即使目标 `ratio` 也为 0 仍返回 `null`）。
  - `targetRatio = 0` 且 `baselineRatio > 0` -> `tgi = 0`。
  - 分母为 0（如人群抽样后为 0，或 FIRST/LAST 下触发用户数为 0）-> `tgi = null`。
  - TGI 保留两位小数（`toFixed(2)` 后转回 Number），是百分制指数：`100` 表示与基准占比持平，`> 100` 表示相对基准更集中，`50` 表示目标占比约为基准一半。前端展示为 `-`（当 `tgi === null`）。
  - `baselineSummary` 中每个指标自身的 `tgi` 恒为 `null`（基准不与自己比 TGI）。

- **低样本阈值 `PORTRAIT_LOW_SAMPLE_THRESHOLD = 30`**：
  - 每个正常返回的 `IPortraitCrowdSeries` 上带 `lowSample: denominator < 30`（这里用的是 `denominator`，所以 `FIRST`/`LAST` 触发用户数 `< 30` 也算低样本，即使 `sampledUsers >= 30`）。
  - `baselineSummary` 上也带 `lowSample: baseline.denominator < 30`。
  - 注意是严格小于 30（`denominator = 29` 为 `true`，`30` 为 `false`）；`crowdSummaries`（人群摘要数组）本身不含 `lowSample` 字段。
  - `lowSample` 是后端返回的结构化标记，前端页面已消费并展示：当 `tgiEnabled && dimensionResult.baselineSummary?.lowSample` 时在卡片头部元信息区与表格分母提示区渲染橙色 `<Tag color="orange">基准低样本</Tag>`（`Tooltip` 说明基准人群分母小于 30，TGI 指数波动较大）；任一 `series[i].lowSample` 为 true 时渲染橙色 `<Tag color="orange">人群低样本</Tag>`（表格提示区与卡片一致展示「人群低样本」，`Tooltip` 说明分母 < 30，FIRST/LAST 分母为触发人数）。

- **显著特征与特征组合相关口径（供理解前端与导出 Top10）**：
  - 后端导出 Excel 的「显著特征Top10」Sheet 使用后端 `pickSignificantFeatures({ result, limit: 10 })`：跳过 `error` 维度和 `CROSS` 维度，只取 `kind` 为 `VALUE` 或 `RANGE` 的业务桶（跳过 `UNKNOWN`/`OTHER`/前端残差桶），要求目标 `metric.tgi` 为有限数、`ratio >= 0.001`（默认 `minTargetRatio = 0.001`，即 0.1%）且 `count >= 10`（默认 `minCount = 10`），按 `tgi` 降序、`count` 降序、`dimensionId`/`bucketLabel` 字典序排取前 10。
  - 前端页面「显著特征分析」弹窗在前端计算 Top10 表格（默认「最低目标占比(%)」为 `0.1` 即 `0.001`、「最低人数」为 `10`，可在弹窗调整）和「用户占比 × TGI」四象限散点图（散点取过滤后前 500 个；象限横线为 `TGI = 100`，竖线为散点平均占比），同样跳过 CROSS 维度。
  - 画像表格行内的「+ 特征」支持给一维部分桶与交叉单元格添加特征（交叉单元格按行、列两个属性条件精确组合）。为保证圈选条件与原分组严格等价，`canAddFeatureForBucket` 禁止添加：`UNKNOWN`（未知）、`OTHER`（其他，含前端「其余分组」残差）、`user_id`、无上下边界的全量区间、`FIRST`/`LAST` 事件属性分组、交叉中含「未知/其他」的行或列分组，以及 `SUM` 非正数值/非正数下界区间等（按钮禁用并在 Tooltip 给出原因）；`BEHAVIOR_METRIC` 的 `COUNT` 支持数值离散桶或有边界区间，`EVENT_PROPERTY` 仅 `REACH` 的部分离散值桶支持一键圈选（`FIRST`/`LAST` 提示改用触达人数模式）。
  - 「特征组合」抽屉通过 `buildFeatureCombinationRule` 把所选特征的 `conditions` 合并到**一个 `logic: 'AND'` 条件组**中（按 `stableStringify` 去重完全相同的条件对象）；若所有特征的 `profileAsOf` 一致且非空则写入 `rule.profileAsOf`，不一致（混合，含部分未设置 `profileAsOf` 使 `Set` 大小 > 1）时不写 `rule.profileAsOf`，并在抽屉内容上方显示 `<Alert type="info">`：「所选特征的快照日期不一致，组合圈选与人数预估将统一按当前全局属性快照日期（`draft.profileAsOf || '最新快照'`）计算，而非分别按各特征标签上的日期计算。」（底层 `buildRuleUserSetSubquery` 取 `rule.profileAsOf || opts.profileAsOf`，此时 `rule.profileAsOf` 未写，预估与查询传入的 `opts.profileAsOf` 即全局 `draft.profileAsOf`）。抽屉打开时防抖 400ms 自动调 `audience/estimate` 预估组合人数（展示抽样后与未抽样人数），支持「查看用户列表」「保存为分群」以及主按钮「分析当下特征规则的人群画像」（把组合规则设为新目标人群「特征组合人群」并立即执行画像查询）。若所选特征去重后条件数超过 100 或组合数超规则上限，后续预估/查询会触发规则上限校验报错。

### 4.8 分群成员物化、快照切换与失败恢复

- **存储与读取键**：
  - MySQL 表 `user_portrait_segment` 保存规则 `rule_json`、元数据、`status`、`total_users`、当前生效指针 `snapshot_id`、`data_end_date`、`calculated_at`、`last_error` 等。
  - ClickHouse 表 `probe_x.user_portrait_segment_members` 列为 `segment_id String`、`snapshot_id String`、`app_id String`、`user_id String`、`web_site String`、`created_at DateTime64(3)`（默认 `now64(3)`），`ENGINE = MergeTree()`，`ORDER BY (segment_id, snapshot_id, user_id)`。
  - 画像/预估/用户列表引用 `SEGMENT` 时，按 MySQL 当前行的 `segment_id` 和 `snapshot_id` 两个值精确查询 CH：

    ```sql
    WHERE segment_id = {segmentId} AND snapshot_id = {当前 MySQL snapshotId}
    ```

    并对该结果 `GROUP BY` 去重。因此**一个分群同一时刻只读取一个快照版本**，物化新版本写入过程中不会污染正在读取的旧 `snapshotId`。
- **写入与切换顺序**：创建、带 `rule` 的更新、`refresh` 都是同步接口：
  1. 预检元数据/描述与规则及 `INSERT` SQL（只生成校验不执行预检 SQL），均在拿锁与写 MySQL 之前完成（`create` 额外先走统一 `validateDescription`）。
  2. 生成新的 `newSnapshotId`（UUID），获取 Redis 锁 `user-portrait-segment:lock:{segmentId}`（`setNx`，TTL 300 秒）；未拿到锁或 `setNx` 异常直接抛错，不写 MySQL、不 `del` 锁。
  3. 拿到锁后（`create` 先 `save` 一条 `status='CALCULATING'`、`snapshotId: null` 的记录；`update`/`refresh` 把状态置为 `'CALCULATING'`，旧 `snapshot_id` 保持不变），向 CH 写入新 `(segment_id, newSnapshotId)` 的全量成员（`executeDDL` 传 `{ max_execution_time: 180 }`，物化不抽样），再 `SELECT count()` 数出新快照人数。
  4. 最后对 MySQL 执行一次 `repo.update`，同时写入 `snapshot_id = newSnapshotId`、`status = 'READY'`、`total_users`、`data_end_date`（昨天）、`calculated_at`（当前时间）、`last_error = null`（创建/更新规则时一并写入 `ruleJson`/`appId`，`refresh` 一并写入 `ruleJson: effectiveRule`）。这次单行 UPDATE 即完成「当前生效快照指针」的切换。
  5. `detail()` 读取返回放在物化 `try/catch` 之外、`finally` 释放锁之后执行，避免「库内已提交但返回前详情读取异常」进入失败清理分支。
- **指针提交后保护（CR-1）与失败保留旧快照可用**：
  - 物化或 `segmentRepo.update` 抛错进入 `catch` 时，先 best-effort 重读 MySQL `fresh = await segmentRepo.findOne({ where: { id: savedEntityId } }).catch(() => null)`：**若 `fresh && fresh.snapshotId === newSnapshotId`**（指针已在库内切到新快照，如 update 提交后网络超时 reject），视为成功恢复，**绝不清除 `newSnapshotId` 成员，也不改回 `FAILED`**，释放锁后正常 `return this.detail(...)`。
  - **若指针未切到 `newSnapshotId`**（`create` 尚未 `save` 时 `fresh` 为 `null`，或 `fresh.snapshotId !== newSnapshotId`）：best-effort 更新 `status: 'FAILED'` 与 `lastError`（包在独立 `try/catch` 里，更新失败不阻断后续清理），再 best-effort 删除本次失败的孤儿 `newSnapshotId` CH 成员，最后抛 `BusinessException(msg)`（原错误是 `BusinessException` 或普通 `Error` 统一转为 `BusinessException`）。失败统一写 `'FAILED'`（`create` 首次失败也是 `'FAILED'` 且 `snapshotId` 仍为 `null`），保留旧 `snapshotId`/`totalUsers`/`ruleJson` 不变。
  - 若一个分群当前 `status !== 'READY'`（如 `'CALCULATING'` 重算中或上次失败后 `'FAILED'`）但 `snapshotId` 非空，`resolveSourceUserSet` 只检查 `snapshotId` 是否非空，不强制要求 `status === 'READY'`：会**继续读取当前 `snapshotId` 旧成员快照**（不抛错），并在解析结果与 `/query` 的 `crowdSummaries[].warning` 中返回非空提示 `分群正在重算或上次重算未成功，本次使用最近一次可用成员快照`（前端人群摘要卡显示「注意」悬浮提示，人群面板显示「最近计算失败」标签）。
  - 从未成功生成过快照（`snapshotId` 为 `null`，例如首次创建尚未完成、或首次创建失败后记录 `FAILED`）时，引用该分群会报 `分群尚未生成可用成员快照，请先计算分群`。
- **旧快照清理是 best-effort 且只在成功提交后执行**：成功切换新快照后（成功 `try` 末尾），对旧 `oldSnapshotId` 发起 CH `ALTER TABLE ... DELETE WHERE segment_id = ... AND snapshot_id = ...`（或按分群全量删除），清理异常被捕获忽略，不影响主流程成功返回。ClickHouse `ALTER TABLE ... DELETE` 是异步 mutation，旧分区数据在后台清理完成前物理上可能短暂残留，但由于读取严格带 `snapshot_id = 当前指针`，不会被读到。
- **删除与手动重算 / 规则修改真实路径**：删除分群是 MySQL 软删除 + CH 按 `segment_id` best-effort 删除所有成员。分群没有定时自动重算任务；T+1 新一天行为数据或属性更新后，已保存分群的成员不会自动刷新，分群管理弹窗支持改名称/描述/可见范围、手动「重新计算」（调 `segment/refresh`）、查看规则详情（「详情」）与删除，**不在分群管理弹窗内直接编辑圈选规则或时间窗口**。如需修改圈选规则或固定日期窗口，可在人群配置区用规则编辑后点击「保存为分群」另存新分群，或直接调 `POST /segment/update` 传 `rule`（原子重算并切换成员快照）；固定 `rule.profileAsOf` 的分群在重算时会沿用该快照日期（也可通过 `segment/refresh` 接口显式传 `profileAsOf` 覆盖并写回规则）。规则中的 `timeRange` 是保存时的具体 `YYYY-MM-DD` 字符串，重算不会自动把日期窗口平移到「最近 N 天」。

### 4.9 画像模版与报告的区别（含重算落库语义）

| 对比项 | 画像模版（`user_portrait_template`） | 报告（`user_portrait_report`） |
| --- | --- | --- |
| 保存内容 | `configJson`：`IPortraitTemplateConfig`（`dimensions` + 可选 `enableTgi`、`tgiBaseline`、`sampleRate`、`profileAsOf`） | `requestJson`（完整 `IPortraitQueryReq`，含 `target`、`comparisons`、维度及 `display`）、`resultJson`（`IPortraitQueryRes` 结果快照）、可选 `crowdSnapshotJson`（自定义备注 JSON） |
| 是否绑定人群包 | **不绑定人群包**：不保存 `target`/`comparisons` 字段 | **绑定保存时的查询人群口径**：`request` 里完整记录目标/对比人群来源（规则 JSON 或 `segmentId`） |
| 是否保存计算结果 | 不保存结果，只保存配置 | 保存结果快照 `resultJson`，打开报告无需重算即可查看保存时结果 |
| 应用/打开方式 | `detail` 取 `config`：前端「使用模版添加」（`ADD`）只把维度追加到当前草稿（不改目标/对比人群，也不套用模版的抽样/TGI/快照全局字段；校验属性名不重复、12/1/6 分类上限，冲突 `id` 自动加 `__tpl` 后缀改名）；「切换模版」（`REPLACE`）用模版维度替换草稿维度，并覆盖式填入模版中**已定义/非空**的 `enableTgi`/`sampleRate`/`tgiBaseline`/`profileAsOf`（未定义的字段保留当前草稿原值，`appId` 不动），两者默认都不自动查询，需点击「查询」生效（URL `?templateId=` 进入页面时除外，满足条件会自动查询，见第 6 节） | `detail` 直接返回 `request` 与 `result`：前端把 `request` 映射回草稿 `draft`、`result` 设为当前结果并进入「正在查看报告快照」状态，不自动重算。`reportId` 链接可分享，但接收方仍须登录且有报告查看权限（及重算时分群查看权限） |
| 创建校验严格度 | 只校验 `config` 外层、`dimensions` 数组长度 `0~19`、每项 `id` 非空且 `kind` 合法、`sampleRate`/`enableTgi` 类型范围（见 3.13），**不查元数据、不查维度分类上限** | `save`/`update` 只校验 `request` 为非数组对象、`result` 含 `results`/`crowdSummaries` 数组且大小不超 10 MiB；**保存时不重查 ClickHouse，也不校验 `request` 与 `result` 是否一致** |
| 重算与更新 | 无重算接口；把模版应用到草稿后由用户点击「查询」（调 `/query`）计算 | `report/recalculate` 按数据库保存的 `requestJson` 以**当前用户**身份重算，**只返回新 `IPortraitQueryRes`，绝不写库**。确认后：① 调 `report/update`（创建者或 admin）传 `{ reportId, result: 新结果 }` 覆盖原报告快照并刷新 `dataAsOf`；或 ② 调 `report/save` 传新名称、`request` 与结果，`report/save` 另存为新报告（保留旧报告） |
| 编辑/删除权限 | 创建者或 admin（查看按 `scope`） | `update`/`delete` 创建者或 admin；`recalculate` 只要有查看权限 |
| 软删除影响 | 不影响已套用到草稿的配置和已保存报告 | 删除后不能再 `detail`/`recalculate` 或按 `reportId` 导出；已保存 `resultJson` 不再可访问 |

### 4.10 下载导出（异步任务、快照 vs 现算、Excel Sheet、Redis 与预签名 URL）

#### 执行位置与两种数据源

- 下载由 BullMQ 队列 `user-portrait-download-queue`（job name `user-portrait-download-task`）异步处理，处理器 `UserPortraitDownloadProcessor` 注册在 `UserPortraitModule` 的 `providers` 中，**随 `data-dashboard-api-service` 服务进程一起运行**（部署时需保证 API 服务进程在线且能连接 Redis、ClickHouse、MinIO）。
- **`reportId` 模式（导出保存快照，不重查 CH 画像）**：提交接口先调 `reportService.detail` 校验报告未删除且提交人有查看权限；Worker 内调用 `reportService.getResultSnapshot(reportId)` 读取 MySQL 保存的 `resultJson`（只查 MySQL，不重新执行画像 ClickHouse 查询；仅检查报告存在未删除，不在 Worker 里再次校验提交人可见性）。随后直接用这个 `result` 构建 Excel。若报告在任务入队后、Worker 执行前被软删除，Worker 会报 `报告不存在或已删除` 并把任务标为 `'FAIL'`。
- **`request` 模式（Worker 内现算）**：Worker 用任务里保存的 `initiator` 重建 `{ userId, username }` 作为当前用户，调用 `portraitService.query(job.data.request, user, { ...PORTRAIT_CH_SETTINGS, max_execution_time: 180 })` **重新查询 ClickHouse 计算画像**（查询 `max_execution_time` 为 180 秒；分群查看权限按发起人 `userId` 在 Worker 执行时校验，admin 角色也按 `userId` 实时查）。现算结果受执行时刻的 T+1 昨日数据、分群当前快照等影响。Worker 使用 `request` 查询时不重新合并前端 `display`（即使传了 `display` 也不影响查询结果和 Excel 行集合）。注意客户端连接级 socket 超时仍受 `CLICKHOUSE_REQUEST_TIMEOUT`（默认 `30000` ms）约束，大查询部署建议调至 `>= 200000` ms（见 3.10）。
- 文件名与存储：生成 Excel 后通过 `MinioService.uploadStream` 上传 `.xlsx`（MIME `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`）。传给 `uploadStream` 的文件名为 `portrait_YYYYMMDD_HHmmss_<taskId>.xlsx`（时间部分按任务 `createTime` 格式化），`MinioService.uploadStream` 内部自动拼接 `exports/<上传时 UTC 日期 YYYY-MM-DD>/` 前缀，因此 MinIO 存储对象键 `fileKey` 格式为 `exports/YYYY-MM-DD/portrait_YYYYMMDD_HHmmss_<taskId>.xlsx`（示例：`exports/2026-12-22/portrait_20261222_143000_6c5b4a39-....xlsx`）。上传 bucket 为 MinIO 默认配置 bucket（`MINIO_BUCKET`，`configuration.ts` 默认 `'probe-x'`），随后调用 `getPresignedDownloadUrl(fileKey)` 生成预签名下载 URL（URL 路径形如 `https://<minio-host>/probe-x/exports/2026-12-22/portrait_....xlsx?X-Amz-Signature=...`）。

#### Excel Sheet 名称与内容（`buildPortraitWorkbook`）

工作簿的 Sheet **名称与顺序固定**如下；前 4 个 Sheet **无论是否有数据都会创建**，第 5 个只在 `result.tgiEnabled === true` 时创建。人群列顺序按 `result.crowdSummaries`（目标人群在前，对比人群依次在后；不含 TGI 基准人群列）：

| 顺序 | Sheet 名称（精确字符串） | 生成条件 | 列与行口径 |
| --- | --- | --- | --- |
| 1 | `人群概览` | 总是生成 | 上半部分两列「项目 / 值」：`分析名称`（固定 `用户群画像分析`）、`生成时间`（`result.updateTime`）、`行为数据截止日期`（`result.dataEndDate`）、`属性快照日期`（`result.profileAsOf || '最新快照'`）、`抽样比例`（`result.sampleRate`，单元格格式 `0.00%`）、`TGI开关`（`开启`/`关闭`）。空一行后是人群表头：`人群名称`、`角色`（`目标人群`/`对比人群`）、`人群ID`（`crowdId`）、`来源类型`（`SEGMENT` -> `已有分群`，`RULE` -> `规则筛选`）、`抽样前人数`、`抽样后参与人数`、`备注`（`crowd.warning || ''`） |
| 2 | `属性分布` | 总是生成 | 只取 `kind === 'PROPERTY'` 且**无 `error`** 的维度；固定列 `画像维度`（`dim.title`）、`分组值`（`bucket.label ?? bucket.key`），随后每个人群 2 列 `名称·人数`、`名称·占比`；若 `result.tgiEnabled === true` 再追加 `名称·TGI`。遍历维度返回的全部 `dim.buckets`（不按卡片 `display.topN` 再截取） |
| 3 | `属性交叉分布` | 总是生成 | 只取无 `error` 的 `CROSS` 维度；固定列 `画像维度`、`行分组`、`列分组` + 各人群指标列。遍历 `rowBuckets × columnBuckets` 的笛卡尔积，按 key `` `${rowKey}::${colKey}` `` 从 `series[i].cellValues` 取值 |
| 4 | `用户行为分布` | 总是生成 | 只取无 `error` 的 `BEHAVIOR` 维度；固定列 `画像维度`、`分组值`、`占比口径`（`dim.ratioBaseLabel`）+ 各人群指标列，并在所有人群现有指标列之后追加一列组：每个 `crowdSummaries` 人群对应一列 `${c.name}·触发人数`（对 `dim.series` 找到对应 `crowdId` 的 series：`series.triggeredUsers !== undefined ? series.triggeredUsers : null` 写入值，`null` 写空单元格——即 `FIRST`/`LAST` 有值，其它行为模式为空）。遍历 `dim.buckets` |
| 5 | `显著特征Top10` | **仅 `result.tgiEnabled === true` 时生成** | 列：`排名`（1 起）、`画像维度`、`特征值`、`目标占比`、`基准占比`、`TGI`。数据来自后端 `pickSignificantFeatures({ result, limit: 10 })`（非交叉、仅 VALUE/RANGE、`tgi` 有效、默认 `ratio >= 0.001` 且 `count >= 10`） |

- 人群指标列格式：占比单元格 `numFmt = '0.00%'`（写入的是 0~1 小数 `ratio`），TGI 单元格 `numFmt = '0.00'`；若某桶在该人群 `values` 中缺失，导出兜底写 `count = 0`、`ratio = 0`（`tgi` 写 `null`）。基准人群没有独立列，因为基准占比只参与 TGI 计算。`用户行为分布` 末尾追加的 `名称·触发人数` 列排在所有 `人数`/`占比`/`TGI` 列之后，不套用百分比/TGI 格式（`percentCols`/`tgiCols` 列索引不受追加列影响），无触发人数时写 `null` 空单元格。
- 各 Sheet 前 3 列宽 `28`，其余默认宽 `18`（`人群概览` 使用自定义列宽数组）。

#### Redis 任务状态时效、预签名 URL 时效与归属校验

- **Redis key**：`PORTRAIT_DOWNLOAD_TASK_KEY` 前缀为 `` `${process.env.NODE_ENV || 'development'}:data-dashboard-api-service:portrait-download:` ``，完整 key 为该前缀拼接 `taskId`。
- **TTL 规则**：
  - 提交时写入 `status: 'RUNNING'` 与任务参数，TTL = `24 * 60 * 60` 秒（**提交后 24 小时**）。若任务排队/执行超过 24 小时，查询会因 key 不存在报 `任务不存在或已过期`。
  - Worker 处理成功写入 `{ ...job.data, status: 'SUCCESS', downloadUrl, fileKey }`，或失败写入 `{ ...job.data, status: 'FAIL' }` 时，TTL 重新设为 `30 * 60` 秒（**完成/失败后状态保留 30 分钟**）。30 分钟后即使 `downloadUrl` 本身尚未到预签名过期时间，`/download/task` 也会因 Redis key 过期而报 `任务不存在或已过期`，请调用方拿到链接后及时下载。
- **预签名 URL 时效**：`MinioService.getPresignedDownloadUrl(fileKey)` 默认过期时间取配置 `minio.downloadExpires`（秒），即环境变量 `MINIO_DOWNLOAD_EXPIRES`（`configuration.ts` 代码兜底默认 `1800` 秒 = 30 分钟；本仓库 `apps/data-dashboard-api-service/config/env/.env.*` 模板中配置为 `86400` 秒 = 24 小时，请以实际部署环境变量为准）。预签名 URL 过期后需重新导出（重新调 `/download`），因为已过期任务若 Redis key 还在也只会返回旧 `downloadUrl`（接口不会为旧任务重新签发链接）。MinIO 中的对象文件本身代码没有写自动删除逻辑（bucket 生命周期策略如另行配置除外）。
- **任务归属与权限校验**：
  - 两个下载接口都要求权限点 `data:analysis:export`（或全局 `admin`/`super_admin` 角色）。
  - `/download` 传 `reportId` 额外要求报告查看权限。
  - `/download/task` 校验 Redis 记录中的 `initiator.userId` 与当前用户 `userId` 严格相等（且 `userId !== undefined`），或者当前用户是 admin（`admin`/`super_admin`）；否则报 `无权查看该导出任务`。接口不校验调用方是否是当初查询里的分群创建者（那是 Worker 执行 `request` 查询时处理的事）。

---

## 5. 数据库与部署迁移

### 5.1 新增表清单（3 张 MySQL 表 + 1 张 ClickHouse 表）

#### MySQL（库名 `probe_x`）

| 表名 | 用途 | 关键字段与索引 |
| --- | --- | --- |
| `user_portrait_segment` | 用户群画像分群表：保存圈人规则、可见范围、计算状态与当前成员快照元数据指针 | 自增 `id` 主键；`segment_id`（业务 UUID，唯一键 `uk_portrait_segment_segment_id`）、`name`、`description`、`app_id`、`rule_json`（JSON）、`scope`（默认 `'PERSONAL'`）、`status`（`READY`/`CALCULATING`/`FAILED`）、`total_users`（默认 0）、`snapshot_id`（可空）、`data_end_date`（DATE）、`calculated_at`（DATETIME(3)）、`last_error`、`creator_id`、`creator_name`、`is_deleted`（软删除默认 FALSE）、`create_time`/`update_time`；普通索引 `(is_deleted, scope)`、`(creator_id, is_deleted)`、`status` |
| `user_portrait_template` | 用户群画像模版表：保存画像维度、展示与 TGI/抽样等配置（不绑定人群） | `id` 主键；`template_id`（唯一键 `uk_portrait_template_template_id`）、`name`、`description`、`config_json`（JSON）、`scope`、`creator_id`、`creator_name`、`is_deleted`、`create_time`/`update_time`；普通索引 `(is_deleted, scope)`、`(creator_id, is_deleted)` |
| `user_portrait_report` | 用户群画像报告表：保存画像查询请求 JSON、结果快照 JSON 与可选人群快照备注 | `id` 主键；`report_id`（唯一键 `uk_portrait_report_report_id`）、`name`、`description`、`request_json`（JSON）、`result_json`（JSON）、`crowd_snapshot_json`（JSON，可空）、`scope`、`creator_id`、`creator_name`、`is_deleted`、`data_as_of`（DATETIME(3)）、`create_time`/`update_time`；普通索引 `(is_deleted, scope)`、`(creator_id, is_deleted)` |

三张表均 `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`，删除均为软删除（`is_deleted = TRUE`），`scope` 默认 `'PERSONAL'`。

#### ClickHouse（库名 `probe_x`）

| 表名 | 用途 | 结构与排序键 |
| --- | --- | --- |
| `probe_x.user_portrait_segment_members` | 用户群画像持久化分群成员快照表：按 `(segment_id, snapshot_id)` 存物化成员，供画像、预估、用户列表按 MySQL 当前 `snapshot_id` 指针读取 | 列：`segment_id String`、`snapshot_id String`、`app_id String`、`user_id String`、`web_site String`、`created_at DateTime64(3) DEFAULT now64(3)`；`ENGINE = MergeTree()`，`ORDER BY (segment_id, snapshot_id, user_id)`，`SETTINGS index_granularity = 8192` |

> 该表是**普通 `MergeTree`**（不是 `ReplacingMergeTree`）：切换快照靠「新 `snapshot_id` 整体写入 + MySQL 指针切换 + 旧 `snapshot_id` 异步 `ALTER TABLE ... DELETE` 清理」实现版本隔离，不能对同一 `(segment_id, snapshot_id)` 重复执行物化插入（否则会重复计数）。正常代码路径每次物化都生成全新 UUID `snapshotId`，不会复用同一 `snapshotId` 重复插入。

### 5.2 迁移 SQL 文件路径与执行顺序

本次功能对应两个显式迁移文件（均已提交在工作区，部署包需包含它们）：

1. MySQL 迁移：`scripts/migrations/20261222-user-group-portrait-mysql.sql`
2. ClickHouse 迁移：`scripts/migrations/20261222-user-group-portrait-clickhouse.sql`

两个文件都包含 `CREATE DATABASE IF NOT EXISTS probe_x` 与 `USE probe_x`（表均使用 `CREATE TABLE IF NOT EXISTS`），分别只操作 MySQL 元数据表和 ClickHouse 成员表，**两者之间没有跨库 DDL 依赖**：

- **推荐顺序**：在升级后的后端实例对外提供服务之前，**先执行 MySQL 迁移，再执行 ClickHouse 迁移**；因为表集合相互独立，反过来或并行执行在 DDL 层面也可以，只要两个都在使用画像功能前完成即可。
- 示例命令（用户名、密码/Host 与库账号按实际部署环境替换；ClickHouse 客户端用多语句模式 `--multiquery`）：

```bash
# 1. MySQL：3 张元数据表
mysql -h <MYSQL_HOST> -P 3306 -u <USER> -p < scripts/migrations/20261222-user-group-portrait-mysql.sql

# 2. ClickHouse：1 张分群成员表
clickhouse-client --host <CH_HOST> --port 9000 --user <USER> --password <PASSWORD> --multiquery < scripts/migrations/20261222-user-group-portrait-clickhouse.sql
```

- 幂等性说明：`IF NOT EXISTS` 保证重复执行不会报「表已存在」，但也意味着**不会修改已存在表的字段定义**；老环境正常首次执行会创建上述完整结构。执行后可用 `SHOW TABLES FROM probe_x LIKE 'user_portrait%';`（MySQL 中可再加 `user_portrait_%` 核对 3 张表）以及 ClickHouse 的 `SHOW TABLES FROM probe_x LIKE 'user_portrait%'` 验证 4 张表均已存在。

### 5.3 Docker 新环境初始化 vs 老环境升级（重点）

- 仓库初始化脚本**已经包含**这 4 张新表的 DDL：
  - `scripts/init-db.sql`：已包含 `user_portrait_segment`、`user_portrait_template`、`user_portrait_report` 三张 MySQL 表的 `CREATE TABLE IF NOT EXISTS`。
  - `scripts/init-clickhouse.sql`：已包含 `probe_x.user_portrait_segment_members` 的建表语句。
- `docker-compose.yml` 中的挂载方式：
  - MySQL 服务：`./scripts/init-db.sql:/docker-entrypoint-initdb.d/init.sql:ro`（宿主机数据卷 `mysql_data`）。
  - ClickHouse 服务：`./scripts/init-clickhouse.sql:/docker-entrypoint-initdb.d/init.sql:ro`（宿主机数据卷 `clickhouse_data`）。
- **只有空数据卷首次初始化才会执行 `/docker-entrypoint-initdb.d/`**：这是官方 MySQL / ClickHouse 容器入口脚本的机制。数据卷非空（已有业务数据的存量 Docker 环境）时，重启容器或仅替换新镜像挂载了新的 `init.sql`，**不会自动执行这两个脚本**。
- 因此：
  - **全新环境（空 `mysql_data` / `clickhouse_data` 卷）首次 `docker compose up`**：容器初始化会自动执行 `scripts/init-db.sql` 与 `scripts/init-clickhouse.sql` 创建全部表（含画像 4 张表）。
  - **老环境 / 已有数据卷升级**：**必须人工手工执行** `scripts/migrations/20261222-user-group-portrait-mysql.sql` 和 `scripts/migrations/20261222-user-group-portrait-clickhouse.sql`（建议升级后端前执行），不能依赖重启容器触发初始化 SQL。也不要为触发 init 脚本去删除生产数据卷。

### 5.4 `DB_SYNCHRONIZE`（TypeORM 自动同步）说明与边界

- 后端配置 `apps/data-dashboard-api-service/config/configuration.ts`：`database.synchronize = process.env.DB_SYNCHRONIZE === 'true'`，传给 MySQL `TypeOrmModule` 的 `synchronize`。
- 这 3 张 MySQL 表对应的实体（`UserPortraitSegmentEntity`、`UserPortraitTemplateEntity`、`UserPortraitReportEntity`）已在 `UserPortraitModule` 的 `TypeOrmModule.forFeature([...])` 注册。因此当 `DB_SYNCHRONIZE=true` 时，后端启动时 TypeORM **可以自动创建/同步这 3 张 MySQL 实体表及实体声明的索引**（对缺表环境能起到建表作用）。
- 但生产与老环境仍**应显式执行迁移 SQL、并保持 `DB_SYNCHRONIZE=false`**：
  - 本仓库 `.env.example`、`.env.development`、`.env.production` 中 `DB_SYNCHRONIZE` 均配置为 `false`（生产建议关闭自动 DDL 同步，避免实体变更在重启时不可控地改表/索引/列类型）；虽然根 `docker-compose.yml` 部分服务编排环境变量写了 `DB_SYNCHRONIZE: "true"`，也不应把生产建表依赖在启动同步上。显式迁移 SQL 还包含脚本中写明的字符集、排序规则、索引名与表注释，便于审计与版本化发布。
- **ClickHouse 完全不受 TypeORM 管理**：TypeORM 在这里只连接 MySQL，`probe_x.user_portrait_segment_members` 不是 TypeORM 实体，**无论 `DB_SYNCHRONIZE` 是 `true` 还是 `false` 都不会由后端自动创建**。老环境必须执行 ClickHouse 迁移 SQL（或全新空卷由 `init-clickhouse.sql` 初始化），否则分群保存/重算或引用分群查询会因 CH 表不存在而失败。

### 5.5 上线检查清单

1. 数据库：MySQL `probe_x` 下 3 张表、ClickHouse `probe_x` 下 `user_portrait_segment_members` 均已创建；后端能正常查询 ClickHouse `users`、`user_property_meta`、`final_event_log`。
2. 权限：相关角色已分配 `data:analysis:view`（页面/查询/分群/模版/报告操作）与 `data:analysis:export`（Excel 下载及任务查询），分配后用户重新登录或刷新权限信息。
3. Redis 与 BullMQ：API 服务可连接 Redis（分群计算锁、BullMQ 队列、导出任务状态都依赖 Redis）；BullMQ 使用与 RedisService 相同的 Redis 配置环境变量。
4. MinIO：如需 Excel 下载，确认 `MINIO_HOST`/`MINIO_PORT`/`MINIO_ACCESS_KEY`/`MINIO_SECRET_KEY`/`MINIO_BUCKET`/`MINIO_USE_SSL` 正确且 bucket 存在，并根据需要配置 `MINIO_DOWNLOAD_EXPIRES`（预签名下载链接有效期秒数）。
5. 迁移后冒烟顺序建议：调 `GET /api/user-analysis/portrait/apps` → `audience/estimate`（规则人群）→ `segment/create` 一个小规则分群（确认 CH 成员表与 MySQL 快照指针落库）→ 以 `SEGMENT` 或 `RULE` 调 `query` → `report/save` 与 `report/recalculate` → 按 `download` + `download/task` 验证 Excel 导出与 MinIO 链接可下载。

---

## 6. 前端入口、说明页与 URL 参数

### 6.1 菜单、路由与说明页路径

- **左侧菜单入口**：「用户分析 → 用户群画像分析」（路由配置 `apps/frontend/src/router/page/UserAnalysis.tsx`，菜单名 `用户群画像分析`，在「属性分析」之后）。
- **页面访问路径**：
  - `/user-analysis/portrait`
  - `/user-analysis/portrait.html`（前端路由 `buildPageAliases` 会为每个非 `/` 的完整路径自动生成 `${fullPath}.html` 别名）
- **系统说明页（页面内指南）**：
  - 菜单/目录隐藏项「系统说明 → 用户分析 → 用户群画像分析」，页面标题「用户群画像分析说明」。
  - 路径：`/guide/user-analysis/portrait`（路由别名机制同样支持 `/guide/user-analysis/portrait.html`）。画像页面顶部 `DataAnalysisHeader` 的说明入口通过 `guidePath` 指向该路径；系统说明总目录 `apps/frontend/src/pages/guide/catalog.ts` 也在「用户分析」分组下收录了「用户群画像分析」卡片（`appPath: '/user-analysis/portrait'`，可一键跳转分析页）。

### 6.2 URL 查询参数（`reportId`、`templateId`、`appId`）

页面初始化时通过 `getParamsOrQuery(window.location.search)` 读取 URL 参数，并只在挂载初始化执行一次（`initRef` 防重复）。参数优先级与行为严格按 `index.tsx` 初始化代码如下：

| URL 参数 | 取值 | 行为与优先级 |
| --- | --- | --- |
| `?reportId=<报告ID>` | 非空字符串（自动 trim） | **最高优先级**。存在 `reportId` 时直接调用 `report/detail`（`loadReport`）：成功后用报告 `request` 还原草稿 `draft`、将报告保存的 `result` 设为当前结果（**不请求 `/query` 重算**），记录 `activeReportId` 并清空已选特征组合，页面顶部展示信息提示条：`正在查看报告快照：<报告名>（数据时间：<dataAsOf>）`，附按钮「复制报告链接」「退出报告快照」，然后 `return`（不再恢复 sessionStorage 草稿、不处理 `appId`/模版参数）。若报告不存在或当前用户无查看权限，按接口错误提示展示后端 `message`（`loadReport` 详情请求失败走拦截器弹 1 次错误，`code !== 200` 或 `data` 为空兜底弹 `msg || '报告加载失败，可能不存在或无权限'`，外层 `init` 不再重复弹窗），同样 `return`，**不会回退去加载 `templateId` 或本地草稿**。 |
| `?appId=<应用ID>` | 非空字符串（自动 `trim`，`trim` 后为空则不生效） | 仅在**没有 `reportId`** 的分支生效：先尝试从 `sessionStorage` 键 `user-portrait-draft:v1` 恢复上次草稿，然后用该 URL `appId` 覆盖草稿的 `draft.appId`。它会在后续规则人群基础集选人、`ALL` 基准、元数据范围与分群列表过滤中作为顶层 `appId` 使用（属性快照 `lu` 关联按用户自身 `app_id` JOIN，不按该全局 `appId` 预过滤）。 |
| `?templateId=<模版ID>` | 非空字符串（自动 trim） | 仅在没有 `reportId`、且没有触发 sessionStorage 传入人群（`portrait:incoming-audience`，见下）时执行。调用 `applyTemplateById({ templateId, mode: 'REPLACE', autoQuery: false })`：用模版维度 `REPLACE` 替换草稿维度，并填入模版中非空/已定义的 TGI、抽样比例、基准与快照配置（保留 `appId` 和目标/对比人群）。加载失败按接口错误提示（后端 `message` 或兜底「画像模版加载失败」/合并冲突原因）提示一次，外层不再重复弹窗。随后检查**当前草稿**：若 `dimensions.length > 0` 且目标人群满足查询条件（`isAudienceReadyForQuery`），自动执行一次「查询」更新结果；否则只把配置放入草稿，不自动查询，等待用户配好人群后手动点「查询」。 |

**完整的无 `reportId` 初始化顺序**（避免与其他入口冲突时产生误解）：

1. 恢复 `sessionStorage['user-portrait-draft:v1']` 草稿（若存在且可解析），再用 URL `appId`（若传）覆盖草稿 `appId`。
2. 检查 `sessionStorage['portrait:incoming-audience']`（其他页面跳入画像页携带规则人群时使用的暂存键）：若存在，读出后立即从 sessionStorage 删除，把目标人群替换为名为传入名称（缺省 `'目标人群'`）的 `RULE` 人群；若已有维度数大于 0 且目标人群就绪则自动执行画像查询，然后 **`return`（不再处理 `templateId`）**。
3. 若第 2 步没有 incoming audience，则按上表处理 `templateId`（如有）。

初始化完成后（`hydratedRef` 置位），草稿后续每次变化会以 `500ms` 防抖自动写入 `sessionStorage` 键 `user-portrait-draft:v1`，刷新页面时可用于恢复草稿（但不会持久化已查询结果，报告快照结果以服务端 `report` 表为准）。

### 6.3 URL 与报告快照联动细节

- 打开报告链接示例：`https://<前端域名>/user-analysis/portrait?reportId=9a0b1c2d-3e4f-4a5b-8c9d-0e1f2a3b4001`（页面快照条上的「复制报告链接」复制的正是 `${origin}/user-analysis/portrait?reportId=<id>`）。
- 报告快照提示条的说明文案为「结果来自保存时的快照；点击人群配置底部的「查询」可按当前人群重新计算。」。报告相关 URL 更新统一用 **`navigate({ pathname: location.pathname, search: nextSearch }, { replace: true })`**（`nextSearch` 保留除 `reportId` 外的其它 query 参数），不产生多余的 push 历史：
  - 从报告抽屉点击「查看」：`loadReport` 成功后用 `replace` 导航把 URL `reportId` 设为该报告 ID（保留其它 query 参数），并关闭抽屉。
  - 点击「退出报告快照」：除 `clearActiveReport()` 清除本地 `activeReportId`/名称/数据时间外，**同时清空已加载的报告结果**（`updateItem({ result: undefined, querySnapshot: undefined, queryDraftSnapshot: undefined, updateTime: undefined })`，保留当前 `draft` 草稿不动），回到「当前草稿 + 空态引导」（不自动重查），并用 `replace` 导航从 URL 移除 `reportId`（保留其它 query 参数）。
  - 删除当前打开的报告：报告抽屉删除成功且 `item.reportId === activeReportId` 时，清除报告标记与上述已展示结果快照字段，并在当前 URL 带 `reportId` 时用 `replace` 导航清掉 URL `reportId`（不会出现 URL 还指向已删报告）。
  - 重置人群配置：确认「重置」后清空 `draft`/`estimates`/`result`/`querySnapshot`/`queryDraftSnapshot`/特征并 `clearActiveReport()`，若 URL 含 `reportId` 则用 `replace` 导航清掉 URL `reportId`。
  - 重算当前打开的报告并更新（抽屉「重新计算并更新」）：`report/update` 返回 `updateCode === 200` 后，除更新 `result` 与 `updateTime` 外，用返回的最新实体同步 `activeReportDataAsOf`（`updatedReport?.dataAsOf`）与 `activeReportName`（`updatedReport?.name`）。编辑当前打开报告名称保存成功时同步更新 `activeReportName` 让顶部提示条显示新名称。
  - 在查看报告快照时修改人群并点击人群配置底部的「查询」：当查询从 `loading` 结束且结果对象发生变化时，前端会自动清除 `activeReportId` 并用 `replace` 导航删除 URL 中的 `reportId` 参数，避免界面仍标着「报告快照」但内容已是新查询结果。此后可通过「报告」抽屉的「保存当前分析为报告」（弹窗确认按钮文案「保存报告」）另存为新报告，或在「报告」列表用「重新计算并更新」（确认文案「重算并覆盖」）按报告原保存 `request` 重算并覆盖原报告结果快照。
  - 已知边界：浏览器前进/后退按钮不会自动重放加载历史报告快照（URL 与快照加载不做完整历史重放机制，配置与快照变化以页面内显式操作为准）。
- `?templateId=` 链接示例：`https://<前端域名>/user-analysis/portrait?templateId=3b6f1d2e-8a4c-4e5f-9b10-2c3d4e5f6001&appId=app_mall`。`appId` 会在模版应用前写入草稿且模版 `REPLACE` 不修改 `appId`，因此可同时用 URL 指定目标应用和画像模版；若模版加载后草稿已有维度且默认目标人群就绪，会自动发起首次查询。

---

## 7. 附：旧版数据分析用户分群接口的关系

`apps/data-dashboard-api-service/src/api/data-analysis/data-analysis.controller.ts` 下还有早期的 `/api/data-analysis/segment/create`、`/api/data-analysis/segment/query`、`/api/data-analysis/segment/export`（见 `./data-analysis-api.md` 的「用户分群 API」章节）。那套接口调用 `UserSegmentationService`：算出 `user_id` 列表后仅写入 Redis（key 前缀 `${NODE_ENV}:data-dashboard-api-service:segment:`，TTL `3600` 秒即约 1 小时，最多缓存前 1,000,000 个用户），没有持久化分群表与分群列表管理，前端「用户群画像分析」**不依赖**这套旧接口。

本模块（`/api/user-analysis/portrait` 前缀下）的分群接口使用 `/segment/list|detail|create|update|refresh|delete`（全部带 `/api` 完整路径见 1.5 与 3.4~3.9 节），数据落在 MySQL `user_portrait_segment` + ClickHouse `user_portrait_segment_members`，支持 `PERSONAL`/`PUBLIC` 权限、持久化列表管理、成员快照原子切换与手动重算，并可直接作为 `PortraitAudienceSource`（`{ type: 'SEGMENT', segmentId }`）传给预估、用户列表和画像查询。接入时注意不要混淆旧的 `/api/data-analysis/segment` 前缀接口与本模块 `/api/user-analysis/portrait` 前缀下的分群接口。
