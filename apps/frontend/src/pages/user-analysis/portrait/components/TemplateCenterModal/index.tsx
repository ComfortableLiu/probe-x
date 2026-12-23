import React, { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  message,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useDispatch } from 'react-redux'
import dayjs from 'dayjs'
import type {
  IPortraitTemplateDetail,
  IPortraitTemplateItem,
  PortraitDimensionConfig,
  PortraitScope,
} from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import type { IUserModel } from '@/store/models/user/type'
import type { IUserPortraitAnalysisState } from '../../type'
import {
  createPortraitTemplate,
  deletePortraitTemplate,
  getPortraitTemplateDetail,
  listPortraitTemplates,
  updatePortraitTemplate,
} from '../../services'
import { formatPercent } from '../../utils'
import * as styles from './styles.module.scss'

export interface ITemplateCenterModalProps {
  open: boolean
  onCancel: () => void
}

function formatTime(value?: string | null): string {
  if (!value) return '-'
  const d = dayjs(value)
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : value
}

function isAdminRoles(permissionInfo?: IUserModel['permissionInfo']): boolean {
  const roles = permissionInfo?.roles
  if (!Array.isArray(roles)) return false
  return roles.some(r => r && (r.roleKey === 'admin' || r.roleKey === 'super_admin'))
}

function describeDimension(d: PortraitDimensionConfig): string {
  if (d.kind === 'PROPERTY') {
    const extra = d.propertyType === 'date' && d.dateGranularity && d.dateGranularity !== 'NONE' ? `（按${d.dateGranularity}粒度）` : ''
    return `用户属性：${d.title?.trim() || d.propertyName}（${d.propertyName}）${extra}`
  }
  if (d.kind === 'CROSS') {
    return `交叉分析：${d.rowProperty.propertyName} × ${d.columnProperty.propertyName}`
  }
  const rangeText = `时间 ${d.timeRange?.[0] || '-'} ~ ${d.timeRange?.[1] || '-'}`
  if (d.behaviorMode === 'BEHAVIOR_METRIC') {
    const metricText = d.metric === 'SUM' ? `累计值 ${d.metricPropertyName || ''}` : '触发次数'
    return `行为指标：${d.eventName} · ${metricText}（${rangeText}）`
  }
  return `事件属性：${d.eventName} · ${d.propertyName}（${d.valueMode}，${rangeText}）`
}

interface ITemplateTableProps {
  mode: 'use' | 'manage'
  onCancelModal: () => void
  userId?: number
  isAdminUser: boolean
  onPreview: (detail: IPortraitTemplateDetail) => void
}

function TemplateTable(props: ITemplateTableProps) {
  const { mode, onCancelModal, userId, isAdminUser, onPreview } = props
  const dispatch = useDispatch<Dispatch>()
  const [searchInput, setSearchInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const [scopeFilter, setScopeFilter] = useState<'ALL' | PortraitScope>('ALL')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [total, setTotal] = useState(0)
  const [list, setList] = useState<IPortraitTemplateItem[]>([])
  const [loading, setLoading] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [rowBusyId, setRowBusyId] = useState<string | null>(null)

  const [editItem, setEditItem] = useState<IPortraitTemplateItem | null>(null)
  const [editSaving, setEditSaving] = useState(false)
  const [editForm] = Form.useForm<{ name: string; description?: string; scope: PortraitScope }>()

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      setErrorText(null)
      try {
        const { data, code, msg } = await listPortraitTemplates({
          keyword: keyword || undefined,
          scope: scopeFilter,
          page,
          pageSize,
        })
        if (cancelled) return
        if (code === 200 && data) {
          setList(data.list || [])
          setTotal(Number(data.total) || 0)
        } else {
          setList([])
          setTotal(0)
          setErrorText(msg || '画像模版列表加载失败')
        }
      } catch (err) {
        if (cancelled) return
        console.warn(err)
        setErrorText('画像模版列表加载失败，请稍后重试')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [keyword, scopeFilter, page, pageSize, reloadKey])

  useEffect(() => {
    if (editItem) {
      editForm.setFieldsValue({
        name: editItem.name,
        description: editItem.description || '',
        scope: editItem.scope,
      })
    }
  }, [editItem, editForm])

  const handleApply = async (item: IPortraitTemplateItem, applyMode: 'ADD' | 'REPLACE') => {
    setRowBusyId(item.templateId)
    try {
      const ok = await dispatch.userPortraitAnalysisModel.applyTemplateById({
        templateId: item.templateId,
        mode: applyMode,
        autoQuery: false,
      })
      if (ok) {
        if (applyMode === 'ADD') {
          message.success('已将模版画像信息添加到当前人群（点击查询生效）')
        } else {
          message.success('已切换画像模版，点击“查询”查看新结果')
        }
        onCancelModal()
      }
    } catch (err) {
      console.warn(err)
    } finally {
      setRowBusyId(null)
    }
  }

  const handleSwitchClick = (item: IPortraitTemplateItem) => {
    Modal.confirm({
      title: '切换画像模版',
      content: '将用该模版的画像信息替换当前草稿中的画像信息（已查询结果在重新查询前保持不变），确定继续？',
      okText: '确定',
      cancelText: '取消',
      onOk: async () => {
        await handleApply(item, 'REPLACE')
      },
    })
  }

  const handlePreviewClick = async (item: IPortraitTemplateItem) => {
    setRowBusyId(item.templateId)
    try {
      const { data, code, msg } = await getPortraitTemplateDetail({ templateId: item.templateId })
      if (code === 200 && data) {
        onPreview(data)
      } else {
        message.error(msg || '获取模版配置详情失败')
      }
    } catch (err) {
      console.warn(err)
    } finally {
      setRowBusyId(null)
    }
  }

  const handleCopy = async (item: IPortraitTemplateItem) => {
    setRowBusyId(item.templateId)
    try {
      const detailRes = await getPortraitTemplateDetail({ templateId: item.templateId })
      if (detailRes.code !== 200 || !detailRes.data) {
        message.error(detailRes.msg || '获取模版配置失败，无法复制')
        return
      }
      const detail = detailRes.data
      const { code, msg } = await createPortraitTemplate({
        name: `${item.name} 副本`.slice(0, 200),
        description: detail.description || undefined,
        scope: 'PERSONAL',
        config: detail.config,
      })
      if (code === 200) {
        message.success('已复制为我的个人模版')
        setReloadKey(k => k + 1)
      } else {
        message.error(msg || '复制模版失败')
      }
    } catch (err) {
      console.warn(err)
    } finally {
      setRowBusyId(null)
    }
  }

  const handleDelete = async (item: IPortraitTemplateItem) => {
    setRowBusyId(item.templateId)
    try {
      const { code, msg } = await deletePortraitTemplate({ templateId: item.templateId })
      if (code === 200) {
        message.success('画像模版已删除')
        if (list.length <= 1 && page > 1) {
          setPage(page - 1)
        } else {
          setReloadKey(k => k + 1)
        }
      } else {
        message.error(msg || '删除模版失败')
      }
    } catch (err) {
      console.warn(err)
    } finally {
      setRowBusyId(null)
    }
  }

  const handleEditSave = async () => {
    if (!editItem || editSaving) return
    try {
      const values = await editForm.validateFields()
      setEditSaving(true)
      const { code, msg } = await updatePortraitTemplate({
        templateId: editItem.templateId,
        name: values.name.trim(),
        description: values.description?.trim() || undefined,
        scope: values.scope,
      })
      if (code === 200) {
        message.success('模版信息已更新')
        setEditItem(null)
        setReloadKey(k => k + 1)
      } else {
        message.error(msg || '更新模版信息失败')
      }
    } catch (err) {
      if ((err as { errorFields?: unknown })?.errorFields) return
      console.warn(err)
    } finally {
      setEditSaving(false)
    }
  }

  const columns: ColumnsType<IPortraitTemplateItem> = [
    {
      title: '名称',
      key: 'name',
      render: (_: unknown, item: IPortraitTemplateItem) => (
        <div>
          <div className={styles.nameText}>{item.name}</div>
          {item.description ? <div className={styles.subText}>{item.description}</div> : null}
        </div>
      ),
    },
    {
      title: '可见范围',
      dataIndex: 'scope',
      key: 'scope',
      width: 96,
      render: (scope: PortraitScope) => (scope === 'PUBLIC' ? <Tag color="blue">公开</Tag> : <Tag>个人</Tag>),
    },
    {
      title: '创建人',
      dataIndex: 'creatorName',
      key: 'creatorName',
      width: 120,
      render: (v?: string) => v || '-',
    },
    {
      title: '更新时间',
      dataIndex: 'updateTime',
      key: 'updateTime',
      width: 150,
      render: (v?: string) => formatTime(v),
    },
    {
      title: '操作',
      key: 'action',
      width: mode === 'use' ? 270 : 310,
      render: (_: unknown, item: IPortraitTemplateItem) => {
        const rowBusy = rowBusyId === item.templateId
        if (mode === 'use') {
          return (
            <Space wrap size={4}>
              <Tooltip title="把模版维度追加到当前画像草稿，保留现有目标/对比人群">
                <Button type="link" size="small" htmlType="button" loading={rowBusy} onClick={() => void handleApply(item, 'ADD')}>
                  使用模版添加
                </Button>
              </Tooltip>
              <Button type="link" size="small" htmlType="button" disabled={rowBusy} onClick={() => handleSwitchClick(item)}>
                切换模版
              </Button>
              <Button type="link" size="small" htmlType="button" disabled={rowBusy} onClick={() => void handlePreviewClick(item)}>
                预览配置
              </Button>
            </Space>
          )
        }
        const canManage = (typeof userId === 'number' && item.creatorId === userId) || isAdminUser
        const manageTip = '仅创建者或管理员可编辑/删除'
        return (
          <Space wrap size={4}>
            <Button type="link" size="small" htmlType="button" disabled={rowBusy} onClick={() => void handlePreviewClick(item)}>
              预览配置
            </Button>
            <Tooltip title={!canManage ? manageTip : '编辑名称、描述与可见范围'}>
              <Button type="link" size="small" htmlType="button" disabled={!canManage || rowBusy} onClick={() => setEditItem(item)}>
                编辑信息
              </Button>
            </Tooltip>
            <Button type="link" size="small" htmlType="button" loading={rowBusy} onClick={() => void handleCopy(item)}>
              复制
            </Button>
            <Tooltip title={!canManage ? manageTip : '删除该模版'}>
              <Popconfirm
                title="确定删除该画像模版？"
                okText="删除"
                cancelText="取消"
                disabled={!canManage}
                onConfirm={() => void handleDelete(item)}
              >
                <Button type="link" size="small" htmlType="button" danger disabled={!canManage || rowBusy}>
                  删除
                </Button>
              </Popconfirm>
            </Tooltip>
          </Space>
        )
      },
    },
  ]

  return (
    <div className={styles.tabBody}>
      <div className={styles.toolbar}>
        <Space wrap size={8}>
          <Input.Search
            allowClear
            placeholder="搜索名称"
            aria-label="搜索画像模版"
            style={{ width: 240 }}
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            onSearch={v => {
              setPage(1)
              setKeyword(v.trim())
            }}
          />
          <Select
            aria-label="模版可见范围筛选"
            style={{ width: 130 }}
            value={scopeFilter}
            options={[
              { value: 'ALL', label: '全部' },
              { value: 'PUBLIC', label: '公开' },
              { value: 'PERSONAL', label: '我的' },
            ]}
            onChange={v => {
              setPage(1)
              setScopeFilter(v as 'ALL' | PortraitScope)
            }}
          />
        </Space>
        <Button size="small" htmlType="button" onClick={() => setReloadKey(k => k + 1)}>
          刷新
        </Button>
      </div>
      {errorText ? (
        <Alert type="error" showIcon message={errorText} />
      ) : null}
      <div role="region" aria-label="画像模版列表" tabIndex={0} className={styles.tableWrap}>
        <Table<IPortraitTemplateItem>
          size="small"
          rowKey={(r: IPortraitTemplateItem) => r.templateId}
          columns={columns}
          dataSource={list}
          loading={loading}
          scroll={{ x: 'max-content' }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            showTotal: t => `共 ${t} 个模版`,
            onChange: (p, ps) => {
              setPage(ps !== pageSize ? 1 : p)
              setPageSize(ps)
            },
          }}
        />
      </div>

      <Modal
        title="编辑模版信息"
        open={Boolean(editItem)}
        onCancel={() => setEditItem(null)}
        onOk={() => void handleEditSave()}
        confirmLoading={editSaving}
        okText="保存"
        cancelText="取消"
        okButtonProps={{ htmlType: 'button' }}
        cancelButtonProps={{ htmlType: 'button' }}
        destroyOnClose
      >
        <Form form={editForm} layout="vertical" initialValues={{ scope: 'PERSONAL' }}>
          <Form.Item
            label="名称"
            name="name"
            rules={[
              { required: true, whitespace: true, message: '请输入模版名称' },
              { max: 200, message: '名称不能超过 200 个字' },
            ]}
          >
            <Input maxLength={200} aria-label="模版名称" />
          </Form.Item>
          <Form.Item label="描述" name="description" rules={[{ max: 500, message: '描述不能超过 500 个字' }]}>
            <Input.TextArea rows={3} maxLength={500} aria-label="模版描述" />
          </Form.Item>
          <Form.Item label="可见范围" name="scope">
            <Radio.Group
              aria-label="模版可见范围"
              options={[
                { value: 'PERSONAL', label: '仅自己可见' },
                { value: 'PUBLIC', label: '公开' },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

function SaveNewTemplatePanel(props: { onCancel: () => void }) {
  const { onCancel } = props
  const { draft } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const [form] = Form.useForm<{ name: string; description?: string; scope: PortraitScope }>()
  const [saving, setSaving] = useState(false)

  const propertyCount = draft.dimensions.filter(d => d.kind === 'PROPERTY').length
  const crossCount = draft.dimensions.filter(d => d.kind === 'CROSS').length
  const behaviorCount = draft.dimensions.filter(d => d.kind === 'BEHAVIOR').length

  const handleSave = async () => {
    if (draft.dimensions.length === 0 || saving) return
    try {
      const values = await form.validateFields()
      setSaving(true)
      const { code, msg } = await createPortraitTemplate({
        name: values.name.trim(),
        description: values.description?.trim() || undefined,
        scope: values.scope,
        config: {
          dimensions: draft.dimensions,
          enableTgi: draft.enableTgi,
          tgiBaseline: draft.tgiBaseline,
          sampleRate: draft.sampleRate,
          ...(draft.profileAsOf ? { profileAsOf: draft.profileAsOf } : {}),
        },
      })
      if (code === 200) {
        message.success('画像模版已保存')
        onCancel()
      } else {
        message.error(msg || '保存画像模版失败')
      }
    } catch (err) {
      if ((err as { errorFields?: unknown })?.errorFields) return
      console.warn(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.tabBody}>
      <div className={styles.summaryCard}>
        <div className={styles.sectionTitle}>当前将保存的画像配置</div>
        <ul className={styles.summaryList}>
          <li>画像维度共 {draft.dimensions.length} 个（用户属性 {propertyCount} 个 / 交叉 {crossCount} 个 / 行为 {behaviorCount} 个）</li>
          <li>TGI 状态：{draft.enableTgi ? '已开启' : '未开启'}；抽样比例：{formatPercent(draft.sampleRate)}</li>
          <li>属性快照日期：{draft.profileAsOf || '最新属性快照'}</li>
        </ul>
      </div>
      {draft.dimensions.length === 0 ? (
        <Alert
          type="warning"
          showIcon
          message="当前还没有添加画像信息，请先在主页面添加至少 1 个画像维度后再保存模版"
        />
      ) : null}
      <Form
        form={form}
        layout="vertical"
        initialValues={{ scope: 'PERSONAL', name: '', description: '' }}
      >
        <Form.Item
          label="名称"
          name="name"
          rules={[
            { required: true, whitespace: true, message: '请输入模版名称' },
            { max: 200, message: '名称不能超过 200 个字' },
          ]}
        >
          <Input maxLength={200} placeholder="请输入模版名称" aria-label="新模版名称" />
        </Form.Item>
        <Form.Item label="描述" name="description" rules={[{ max: 500, message: '描述不能超过 500 个字' }]}>
          <Input.TextArea rows={3} maxLength={500} placeholder="选填，说明模版适用的分析场景" aria-label="新模版描述" />
        </Form.Item>
        <Form.Item label="可见范围" name="scope">
          <Radio.Group
            aria-label="新模版可见范围"
            options={[
              { value: 'PERSONAL', label: '仅自己可见' },
              { value: 'PUBLIC', label: '公开' },
            ]}
          />
        </Form.Item>
      </Form>
      <div className={styles.footerActions}>
        <Tooltip title={draft.dimensions.length === 0 ? '需先在主页面添加至少 1 个画像维度' : ''}>
          <Button
            type="primary"
            htmlType="button"
            loading={saving}
            disabled={draft.dimensions.length === 0}
            onClick={() => void handleSave()}
          >
            保存为新模版
          </Button>
        </Tooltip>
      </div>
    </div>
  )
}

function TemplateCenterModal(props: ITemplateCenterModalProps) {
  const { open, onCancel } = props
  const { userInfo, permissionInfo } = useModel<IUserModel>('userModel')
  const userId = userInfo?.userId
  const isAdminUser = isAdminRoles(permissionInfo)
  const [previewDetail, setPreviewDetail] = useState<IPortraitTemplateDetail | null>(null)

  useEffect(() => {
    if (!open) setPreviewDetail(null)
  }, [open])

  return (
    <>
      <Modal
        width={880}
        title="画像模版"
        open={open}
        onCancel={onCancel}
        footer={(
          <Button htmlType="button" onClick={onCancel}>
            关闭
          </Button>
        )}
        destroyOnClose
      >
        <div className={styles.container}>
          <Alert
            type="info"
            showIcon
            message="画像模版保存的是画像信息条件组与图表配置，不包含人群包。切换或添加模版后，在上方人群区确认目标/对比人群即可查询。"
          />
          <Tabs
            defaultActiveKey="use"
            items={[
              {
                key: 'use',
                label: '使用画像模版',
                children: (
                  <TemplateTable
                    mode="use"
                    onCancelModal={onCancel}
                    userId={userId}
                    isAdminUser={isAdminUser}
                    onPreview={setPreviewDetail}
                  />
                ),
              },
              {
                key: 'create',
                label: '另存为新模版',
                children: <SaveNewTemplatePanel onCancel={onCancel} />,
              },
              {
                key: 'manage',
                label: '模版管理',
                children: (
                  <TemplateTable
                    mode="manage"
                    onCancelModal={onCancel}
                    userId={userId}
                    isAdminUser={isAdminUser}
                    onPreview={setPreviewDetail}
                  />
                ),
              },
            ]}
          />
        </div>
      </Modal>
      <Modal
        width={640}
        title={`模版配置预览：${previewDetail?.name || ''}`}
        open={Boolean(previewDetail)}
        onCancel={() => setPreviewDetail(null)}
        footer={(
          <Button htmlType="button" onClick={() => setPreviewDetail(null)}>
            关闭
          </Button>
        )}
      >
        {previewDetail ? (
          <div className={styles.previewBody}>
            {previewDetail.description ? <p className={styles.subText}>{previewDetail.description}</p> : null}
            <div className={styles.previewMeta}>
              <Tag>{previewDetail.config?.enableTgi ? '开启 TGI' : '未开启 TGI'}</Tag>
              {previewDetail.config?.sampleRate !== undefined ? <span>抽样比例：{formatPercent(previewDetail.config.sampleRate)}</span> : null}
              {previewDetail.config?.profileAsOf ? <span>快照日期：{previewDetail.config.profileAsOf}</span> : null}
            </div>
            {previewDetail.config?.dimensions?.length ? (
              <ol className={styles.dimList}>
                {previewDetail.config.dimensions.map(d => (
                  <li key={d.id}>{describeDimension(d)}</li>
                ))}
              </ol>
            ) : (
              <Alert type="info" message="该模版暂未保存画像维度配置" />
            )}
          </div>
        ) : null}
      </Modal>
    </>
  )
}

export default TemplateCenterModal
