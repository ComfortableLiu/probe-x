import React, { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Drawer,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  message,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useDispatch } from 'react-redux'
import dayjs from 'dayjs'
import type {
  IPortraitQueryReq,
  IPortraitReportItem,
  PortraitScope,
} from '@probe-x/shared-types/src'
import { useModel, useRouter } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import type { IUserModel } from '@/store/models/user/type'
import type { IUserPortraitAnalysisState } from '../../type'
import {
  deletePortraitReport,
  listPortraitReports,
  recalculatePortraitReport,
  savePortraitReport,
  updatePortraitReport,
} from '../../services'
import { PORTRAIT_ROUTE_PATH } from '../../constants'
import { createDefaultDisplay, updateSearchReportId } from '../../utils'
import * as styles from './styles.module.scss'

export interface IReportCenterDrawerProps {
  open: boolean
  onClose: () => void
}

function formatTime(value?: string | null): string {
  if (!value) return '-'
  const d = dayjs(value)
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : value
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch (err) {
    console.warn(err)
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.style.position = 'fixed'
    textarea.style.left = '-9999px'
    textarea.style.top = '0'
    document.body.appendChild(textarea)
    try {
      textarea.select()
      return document.execCommand('copy')
    } finally {
      textarea.remove()
    }
  } catch (err) {
    console.warn(err)
    return false
  }
}

function ReportCenterDrawer(props: IReportCenterDrawerProps) {
  const { open, onClose } = props
  const dispatch = useDispatch<Dispatch>()
  const { navigate, location } = useRouter()
  const { result, querySnapshot, queryDraftSnapshot, draft, activeReportId } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const { userInfo, permissionInfo } = useModel<IUserModel>('userModel')
  const userId = userInfo?.userId
  const isAdminUser = Array.isArray(permissionInfo?.roles)
    && permissionInfo.roles.some(r => r && (r.roleKey === 'admin' || r.roleKey === 'super_admin'))

  const [searchInput, setSearchInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const [scopeFilter, setScopeFilter] = useState<'ALL' | PortraitScope>('ALL')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [total, setTotal] = useState(0)
  const [list, setList] = useState<IPortraitReportItem[]>([])
  const [loading, setLoading] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [busyIds, setBusyIds] = useState<string[]>([])

  const [saveOpen, setSaveOpen] = useState(false)
  const [saveSaving, setSaveSaving] = useState(false)
  const [saveForm] = Form.useForm<{ name: string; description?: string; scope: PortraitScope }>()

  const [editItem, setEditItem] = useState<IPortraitReportItem | null>(null)
  const [editSaving, setEditSaving] = useState(false)
  const [editForm] = Form.useForm<{ name: string; description?: string; scope: PortraitScope }>()

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    const load = async () => {
      setLoading(true)
      setErrorText(null)
      try {
        const { data, code, msg } = await listPortraitReports({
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
          setErrorText(msg || '报告列表加载失败')
        }
      } catch (err) {
        if (cancelled) return
        console.warn(err)
        setErrorText('报告列表加载失败，请稍后重试')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [open, keyword, scopeFilter, page, pageSize, reloadKey])

  useEffect(() => {
    if (saveOpen) {
      saveForm.setFieldsValue({ name: '', description: '', scope: 'PERSONAL' })
    }
  }, [saveOpen, saveForm])

  useEffect(() => {
    if (editItem) {
      editForm.setFieldsValue({
        name: editItem.name,
        description: editItem.description || '',
        scope: editItem.scope,
      })
    }
  }, [editItem, editForm])

  const pushBusy = (reportId: string) => {
    setBusyIds(prev => (prev.includes(reportId) ? prev : [...prev, reportId]))
  }

  const popBusy = (reportId: string) => {
    setBusyIds(prev => prev.filter(id => id !== reportId))
  }

  const buildCurrentRequestWithLatestDisplay = (): IPortraitQueryReq | undefined => {
    if (!querySnapshot) return undefined
    return {
      ...querySnapshot,
      dimensions: querySnapshot.dimensions.map(d => {
        const display = queryDraftSnapshot?.dimensions.find(x => x.id === d.id)?.display
          || querySnapshot.dimensions.find(x => x.id === d.id)?.display
          || draft.dimensions.find(x => x.id === d.id)?.display
          || createDefaultDisplay(d.kind)
        return { ...d, display }
      }),
    }
  }

  const handleSaveClick = () => {
    if (!result || !querySnapshot) {
      message.warning('请先执行一次画像查询，有分析结果后再保存报告')
      return
    }
    setSaveOpen(true)
  }

  const handleSaveOk = async () => {
    if (!result || saveSaving) return
    const request = buildCurrentRequestWithLatestDisplay()
    if (!request) {
      message.warning('请先执行一次画像查询，有分析结果后再保存报告')
      return
    }
    try {
      const values = await saveForm.validateFields()
      setSaveSaving(true)
      const { code, msg } = await savePortraitReport({
        name: values.name.trim(),
        description: values.description?.trim() || undefined,
        scope: values.scope,
        request,
        result,
        crowdSnapshot: {
          savedAt: new Date().toISOString(),
          activeReportId: activeReportId || null,
        },
      })
      if (code === 200) {
        message.success('报告已保存')
        setSaveOpen(false)
        setPage(1)
        setReloadKey(k => k + 1)
      } else {
        message.error(msg || '保存报告失败')
      }
    } catch (err) {
      if ((err as { errorFields?: unknown })?.errorFields) return
      console.warn(err)
    } finally {
      setSaveSaving(false)
    }
  }

  const handleView = async (item: IPortraitReportItem) => {
    pushBusy(item.reportId)
    try {
      const ok = await dispatch.userPortraitAnalysisModel.loadReport({ reportId: item.reportId })
      if (ok) {
        message.success('已打开报告快照')
        navigate(
          { pathname: location.pathname, search: updateSearchReportId(location.search, item.reportId) },
          { replace: true },
        )
        onClose()
      }
    } catch (err) {
      console.warn(err)
    } finally {
      popBusy(item.reportId)
    }
  }

  const handleRecalculate = async (item: IPortraitReportItem) => {
    pushBusy(item.reportId)
    try {
      const { data: newResult, code, msg } = await recalculatePortraitReport({ reportId: item.reportId })
      if (code !== 200 || !newResult) {
        message.error(msg || '报告重算失败')
        return
      }
      const { data: updatedReport, code: updateCode, msg: updateMsg } = await updatePortraitReport({
        reportId: item.reportId,
        result: newResult,
      })
      if (updateCode === 200) {
        message.success('报告已更新')
        if (activeReportId === item.reportId) {
          dispatch.userPortraitAnalysisModel.updateItem({
            result: newResult,
            updateTime: new Date(newResult.updateTime || Date.now()),
            ...(updatedReport?.dataAsOf ? { activeReportDataAsOf: updatedReport.dataAsOf } : {}),
            ...(updatedReport?.name ? { activeReportName: updatedReport.name } : {}),
          })
        }
        setReloadKey(k => k + 1)
      } else {
        message.error(updateMsg || '报告快照更新失败')
      }
    } catch (err) {
      console.warn(err)
    } finally {
      popBusy(item.reportId)
    }
  }

  const handleCopyLink = async (item: IPortraitReportItem) => {
    const link = `${window.location.origin}${PORTRAIT_ROUTE_PATH}?reportId=${encodeURIComponent(item.reportId)}`
    const ok = await copyTextToClipboard(link)
    if (ok) {
      message.success('报告链接已复制，可直接分享给同事打开')
    } else {
      message.warning('复制失败，请手动复制浏览器地址栏链接')
    }
  }

  const handleEditSave = async () => {
    if (!editItem || editSaving) return
    try {
      const values = await editForm.validateFields()
      setEditSaving(true)
      const { data: updatedReport, code, msg } = await updatePortraitReport({
        reportId: editItem.reportId,
        name: values.name.trim(),
        description: values.description?.trim() || undefined,
        scope: values.scope,
      })
      if (code === 200) {
        message.success('报告信息已更新')
        if (editItem.reportId === activeReportId) {
          const nextName = updatedReport?.name || values.name.trim()
          if (nextName) dispatch.userPortraitAnalysisModel.updateItem({ activeReportName: nextName })
        }
        setEditItem(null)
        setReloadKey(k => k + 1)
      } else {
        message.error(msg || '更新报告信息失败')
      }
    } catch (err) {
      if ((err as { errorFields?: unknown })?.errorFields) return
      console.warn(err)
    } finally {
      setEditSaving(false)
    }
  }

  const handleDelete = async (item: IPortraitReportItem) => {
    pushBusy(item.reportId)
    try {
      const { code, msg } = await deletePortraitReport({ reportId: item.reportId })
      if (code === 200) {
        message.success('报告已删除')
        if (activeReportId === item.reportId) {
          dispatch.userPortraitAnalysisModel.clearActiveReport()
          dispatch.userPortraitAnalysisModel.updateItem({
            result: undefined,
            querySnapshot: undefined,
            queryDraftSnapshot: undefined,
            updateTime: undefined,
          })
          if (new URLSearchParams(location.search).has('reportId')) {
            navigate(
              { pathname: location.pathname, search: updateSearchReportId(location.search) },
              { replace: true },
            )
          }
        }
        if (list.length <= 1 && page > 1) {
          setPage(page - 1)
        } else {
          setReloadKey(k => k + 1)
        }
      } else {
        message.error(msg || '删除报告失败')
      }
    } catch (err) {
      console.warn(err)
    } finally {
      popBusy(item.reportId)
    }
  }

  const canSaveCurrent = Boolean(result && querySnapshot)
  const manageDisabledTip = '仅创建者或管理员可编辑/删除'

  const columns: ColumnsType<IPortraitReportItem> = [
    {
      title: '名称',
      key: 'name',
      render: (_: unknown, item: IPortraitReportItem) => (
        <div>
          <div className={styles.nameText}>
            {item.name}
            {item.reportId === activeReportId ? <Tag color="blue" style={{ marginLeft: 8 }}>当前打开</Tag> : null}
          </div>
          {item.description ? <div className={styles.subText}>{item.description}</div> : null}
        </div>
      ),
    },
    {
      title: '可见范围',
      dataIndex: 'scope',
      key: 'scope',
      width: 90,
      render: (scope: PortraitScope) => (scope === 'PUBLIC' ? <Tag color="blue">公开</Tag> : <Tag>个人</Tag>),
    },
    {
      title: '创建人',
      dataIndex: 'creatorName',
      key: 'creatorName',
      width: 110,
      render: (v?: string) => v || '-',
    },
    {
      title: '数据时间',
      dataIndex: 'dataAsOf',
      key: 'dataAsOf',
      width: 150,
      render: (v?: string) => formatTime(v),
    },
    {
      title: '操作',
      key: 'action',
      width: 330,
      render: (_: unknown, item: IPortraitReportItem) => {
        const rowBusy = busyIds.includes(item.reportId)
        const canManage = (typeof userId === 'number' && item.creatorId === userId) || isAdminUser
        return (
          <Space wrap size={4}>
            <Button type="link" size="small" htmlType="button" loading={rowBusy} onClick={() => void handleView(item)}>
              查看
            </Button>
            <Tooltip
              title={!canManage
                ? '仅创建者或管理员可重算更新报告'
                : rowBusy
                  ? '正在处理该报告，请稍候'
                  : '按报告保存的配置全量重算并覆盖快照'}
            >
              <Popconfirm
                title="将按报告保存的配置全量重算并覆盖报告快照？"
                okText="重算并覆盖"
                cancelText="取消"
                disabled={rowBusy || !canManage}
                onConfirm={() => void handleRecalculate(item)}
              >
                <Button type="link" size="small" htmlType="button" disabled={rowBusy || !canManage}>
                  重新计算并更新
                </Button>
              </Popconfirm>
            </Tooltip>
            <Button type="link" size="small" htmlType="button" onClick={() => void handleCopyLink(item)}>
              复制链接
            </Button>
            <Tooltip title={!canManage ? manageDisabledTip : '修改名称、描述与可见范围'}>
              <Button type="link" size="small" htmlType="button" disabled={!canManage || rowBusy} onClick={() => setEditItem(item)}>
                重命名/编辑
              </Button>
            </Tooltip>
            <Tooltip title={!canManage ? manageDisabledTip : '删除该报告'}>
              <Popconfirm
                title="确定删除该报告？"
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
    <>
      <Drawer
        width={920}
        title="用户群画像报告"
        open={open}
        onClose={onClose}
        destroyOnClose
      >
        <div className={styles.container}>
          <div className={styles.toolbar}>
            <Space wrap size={8}>
              <Input.Search
                allowClear
                placeholder="搜索名称"
                aria-label="搜索画像报告"
                style={{ width: 240 }}
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                onSearch={v => {
                  setPage(1)
                  setKeyword(v.trim())
                }}
              />
              <Select
                aria-label="报告可见范围筛选"
                style={{ width: 130 }}
                value={scopeFilter}
                options={[
                  { value: 'ALL', label: '全部' },
                  { value: 'PUBLIC', label: '公开' },
                  { value: 'PERSONAL', label: '个人' },
                ]}
                onChange={v => {
                  setPage(1)
                  setScopeFilter(v as 'ALL' | PortraitScope)
                }}
              />
              <Button size="small" htmlType="button" onClick={() => setReloadKey(k => k + 1)}>
                刷新
              </Button>
            </Space>
            <Tooltip title={!canSaveCurrent ? '需先执行查询' : '把当前已查询参数、最新卡片显示配置与结果快照一起保存'}>
              <Button type="primary" htmlType="button" disabled={!canSaveCurrent} onClick={handleSaveClick}>
                保存当前分析为报告
              </Button>
            </Tooltip>
          </div>
          {errorText ? <Alert type="error" showIcon message={errorText} /> : null}
          <div role="region" aria-label="画像报告列表" tabIndex={0} className={styles.tableWrap}>
            <Table<IPortraitReportItem>
              size="small"
              rowKey={(r: IPortraitReportItem) => r.reportId}
              columns={columns}
              dataSource={list}
              loading={loading}
              scroll={{ x: 'max-content' }}
              pagination={{
                current: page,
                pageSize,
                total,
                showSizeChanger: true,
                showTotal: t => `共 ${t} 份报告`,
                onChange: (p, ps) => {
                  setPage(ps !== pageSize ? 1 : p)
                  setPageSize(ps)
                },
              }}
            />
          </div>
        </div>
      </Drawer>

      <Modal
        title="保存当前分析为报告"
        open={saveOpen}
        onCancel={() => setSaveOpen(false)}
        onOk={() => void handleSaveOk()}
        confirmLoading={saveSaving}
        okText="保存报告"
        cancelText="取消"
        okButtonProps={{ htmlType: 'button' }}
        cancelButtonProps={{ htmlType: 'button' }}
        destroyOnClose
      >
        <Alert
          type="info"
          showIcon
          message="将保存当前页面已查询的人群口径、查询参数、最新卡片显示配置与结果快照；后续不会自动重算。"
          style={{ marginBottom: 16 }}
        />
        <Form form={saveForm} layout="vertical" initialValues={{ scope: 'PERSONAL' }}>
          <Form.Item
            label="报告名称"
            name="name"
            rules={[
              { required: true, whitespace: true, message: '请输入报告名称' },
              { max: 200, message: '名称不能超过 200 个字' },
            ]}
          >
            <Input maxLength={200} placeholder="请输入报告名称" aria-label="报告名称" />
          </Form.Item>
          <Form.Item label="描述" name="description" rules={[{ max: 500, message: '描述不能超过 500 个字' }]}>
            <Input.TextArea rows={3} maxLength={500} placeholder="选填，补充报告业务背景" aria-label="报告描述" />
          </Form.Item>
          <Form.Item label="可见范围" name="scope">
            <Radio.Group
              aria-label="报告可见范围"
              options={[
                { value: 'PERSONAL', label: '个人（仅自己可见）' },
                { value: 'PUBLIC', label: '公开（其他用户可查看）' },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="编辑报告信息"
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
            label="报告名称"
            name="name"
            rules={[
              { required: true, whitespace: true, message: '请输入报告名称' },
              { max: 200, message: '名称不能超过 200 个字' },
            ]}
          >
            <Input maxLength={200} aria-label="报告名称" />
          </Form.Item>
          <Form.Item label="描述" name="description" rules={[{ max: 500, message: '描述不能超过 500 个字' }]}>
            <Input.TextArea rows={3} maxLength={500} aria-label="报告描述" />
          </Form.Item>
          <Form.Item label="可见范围" name="scope">
            <Radio.Group
              aria-label="编辑报告可见范围"
              options={[
                { value: 'PERSONAL', label: '个人（仅自己可见）' },
                { value: 'PUBLIC', label: '公开（其他用户可查看）' },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>
    </>
  )
}

export default ReportCenterDrawer
