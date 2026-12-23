export interface GuideEntry {
  key: string
  label: string
  path: string
  appPath?: string
  summary: string
}

export interface GuideCategory {
  key: string
  label: string
  description: string
  items: GuideEntry[]
}

export const guideCategories: GuideCategory[] = [
  {
    key: 'workbench',
    label: '首页与看板',
    description: '区分首页固定概览与自定义分析看板，掌握日期优先级、缓存与刷新口径。',
    items: [
      { key: 'homepage', label: '首页', path: '/guide/overview/home', appPath: '/', summary: '查看固定统计卡片、事件与活跃趋势以及事件流现状与统计口径。' },
      { key: 'dashboard', label: '看板', path: '/guide/overview/dashboard', appPath: '/dashboard', summary: '查看已保存的分析看板卡片，管理全局/单卡日期、图表表格切换、排序与详情跳转。' },
    ],
  },
  {
    key: 'sdk',
    label: 'SDK 接入与埋点',
    description: 'Web SDK 初始化、自定义事件与用户属性埋点、SPM/SCM/UTM 参数和落库排障。',
    items: [
      { key: 'web-sdk', label: 'Web SDK 埋点指南', path: '/guide/sdk/web', summary: '安装初始化、事件与用户属性埋点、自定义属性建列、SPM/SCM/UTM 传参、自动埋点开关与数据落库排障。' },
    ],
  },
  {
    key: 'point-manage',
    label: '埋点管理',
    description: '维护事件与属性元数据、SPM / SCM / UTM 字典和基础业务编码，让埋点规范可追踪。',
    items: [
      { key: 'point-event', label: '事件管理', path: '/guide/point-manage/event', appPath: '/point-manage/event', summary: '区分已配置与上报发现事件，补充别名描述完成注册，查看事件详情。' },
      { key: 'point-property', label: '属性管理', path: '/guide/point-manage/property', appPath: '/point-manage/property', summary: '查看事件业务属性与公共参数元数据、绑定事件以及新增属性的接口方式。' },
      { key: 'spm', label: 'SPM管理', path: '/guide/point-manage/spm', appPath: '/point-manage/spm', summary: '按业务、页面、模块、点位逐级管理 SPM 编码并配合埋点上报。' },
      { key: 'scm', label: 'SCM管理', path: '/guide/point-manage/scm', appPath: '/point-manage/scm', summary: '逐级管理内容来源、配置方式、类型与内容 ID 编码。' },
      { key: 'utm-manage', label: 'UTM管理', path: '/guide/point-manage/utm', appPath: '/point-manage/utm', summary: '维护 UTM 取值别名与软删除，理解统计游标、同步与单条重算。' },
      { key: 'basic-coding', label: '基础编码管理', path: '/guide/point-manage/basic-coding', appPath: '/point-manage/basic-coding', summary: '维护 SPM A 层业务线/站点编码，联动系统管理与 SPM 业务下拉。' },
    ],
  },
  {
    key: 'data-analysis',
    label: '数据分析',
    description: '从事件、转化和来源理解用户行为，把常用分析保存到看板。',
    items: [
      { key: 'event', label: '事件分析', path: '/guide/data-analysis/event', appPath: '/data-analysis/event', summary: '选择事件、指标与维度，比较次数和用户数。' },
      { key: 'funnel', label: '漏斗分析', path: '/guide/data-analysis/funnel', appPath: '/data-analysis/funnel', summary: '按业务步骤查看转化和流失。' },
      { key: 'retention', label: '留存分析', path: '/guide/data-analysis/retention', appPath: '/data-analysis/retention', summary: '观察初始行为后的用户在不同窗口的回访留存。' },
      { key: 'ltv', label: 'LTV 分析', path: '/guide/data-analysis/ltv', appPath: '/data-analysis/ltv', summary: '衡量初始用户群体在随后 N 天内贡献的人均商业价值。' },
      { key: 'user-path', label: '用户路径分析', path: '/guide/data-analysis/user-path', appPath: '/data-analysis/userPath', summary: '从起点或终点观察事件流转。' },
      { key: 'attribution', label: '归因分析', path: '/guide/data-analysis/attribution', appPath: '/data-analysis/attribution', summary: '比较不同归因模型下的触点贡献。' },
      { key: 'utm', label: 'UTM 分析', path: '/guide/data-analysis/utm', appPath: '/data-analysis/utm', summary: '按来源、媒介和活动分析渠道表现。' },
      { key: 'sql', label: 'SQL 查询', path: '/guide/data-analysis/sql', appPath: '/data-analysis/sql', summary: '使用只读查询检查数据与自定义统计。' },
      { key: 'dashboard-config', label: '看板设置', path: '/guide/data-analysis/dashboard-config', appPath: '/data-analysis/dashboardConfig', summary: '管理分析卡片、布局和生效日期。' },
    ],
  },
  {
    key: 'user-analysis',
    label: '用户分析',
    description: '围绕业务用户属性与人群特征进行分层、对比和画像洞察。',
    items: [
      { key: 'user-property', label: '属性分析', path: '/guide/user-analysis/property', appPath: '/user-analysis/property', summary: '按最新用户属性快照统计人数、去重与数值指标，支持筛选和最多五个分组维度。' },
      { key: 'user-portrait', label: '用户群画像分析', path: '/guide/user-analysis/portrait', appPath: '/user-analysis/portrait', summary: '配置目标与对比人群，分析属性、交叉和行为分布，查看 TGI 与显著特征并保存报告。' },
    ],
  },
  {
    key: 'system-data',
    label: '系统数据',
    description: '检查采集和清洗链路，理解成功率、节点状态、吞吐速度与阈值告警。',
    items: [
      { key: 'overview', label: '系统数据总览', path: '/guide/system-data/overview', appPath: '/system-data/overview', summary: '查看运行状态、资源与链路指标。' },
      { key: 'analysis', label: '数分数据', path: '/guide/system-data/analysis', appPath: '/system-data/analysis', summary: '查看分析查询、导出和任务统计。' },
      { key: 'meta', label: '元数据', path: '/guide/system-data/meta', appPath: '/system-data/meta', summary: '区分数据存量与清洗成功率的统计口径。' },
      { key: 'computing-node', label: '计算节点', path: '/guide/system-data/computing-node', appPath: '/system-data/computingNode', summary: '检查并发容量、清洗进度与节点总速度。' },
      { key: 'alert', label: '告警管理', path: '/guide/system-data/alert', appPath: '/system-data/alert', summary: '配置事件次数阈值告警与 Webhook 通知，查看触发历史与投递结果。' },
    ],
  },
  {
    key: 'system-config',
    label: '系统设置',
    description: '全局管理员维护用户账号、角色权限、业务系统状态、清洗调度与审计日志，用户自助维护个人资料。',
    items: [
      { key: 'user-manage', label: '用户管理', path: '/guide/system-config/user', appPath: '/system-config/user', summary: '创建与启停用户、重置密码、分配全局角色并理解权限生效条件。' },
      { key: 'system-manage', label: '系统管理', path: '/guide/system-config/system', appPath: '/system-config/system', summary: '查看与 SPM 业务线绑定的系统记录并修改启用状态。' },
      { key: 'role-manage', label: '角色管理', path: '/guide/system-config/role', appPath: '/system-config/role', summary: '创建自定义角色、分配权限并理解全局角色、半选父节点与权限树规则。' },
      { key: 'general-config', label: '通用设置', path: '/guide/system-config/general', appPath: '/system-config/general', summary: '配置每日最终清洗开关与时间，或手动触发指定日期/全部欠账清洗。' },
      { key: 'audit-log', label: '审计日志', path: '/guide/system-config/audit-log', appPath: '/system-config/audit-log', summary: '查询后台写操作请求记录，理解操作类型推断、状态码与脱敏规则。' },
      { key: 'account-center', label: '个人中心', path: '/guide/system-config/account', appPath: '/account', summary: '自助修改本人邮箱昵称与登录密码，查看角色权限及免旧密码限制。' },
    ],
  },
]

export const guideEntries = guideCategories.flatMap(category => category.items)

// 路由会自动生成 .html 别名；目录和面包屑共用规范路径。
export function normalizeGuidePath(pathname: string) {
  return pathname.replace(/\.html$/, '').replace(/\/+$/, '') || '/'
}

export function getGuideContext(pathname: string) {
  const path = normalizeGuidePath(pathname)
  const category = guideCategories.find(item => item.items.some(entry => entry.path === path))
  const entry = category?.items.find(item => item.path === path)
  return { category, entry }
}

export function getLegacyGuidePath(pageKey?: string) {
  const aliases: Record<string, string> = {
    'system-overview': 'overview',
    'system-analysis': 'analysis',
  }
  const key = pageKey ? aliases[pageKey] || pageKey : undefined
  return guideEntries.find(entry => entry.key === key)?.path
}
