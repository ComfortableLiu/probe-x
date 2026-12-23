import React, { useEffect, useState } from 'react'
import { Button, Descriptions, Drawer, Form, Input, Modal, Popconfirm, Radio, Select, Space, Table, Tooltip, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import type {
  IPortraitSegmentItem,
  IUserPropertyListItem,
  PortraitScope,
} from '@probe-x/shared-types/src'
import {
  deletePortraitSegment,
  getPortraitSegmentDetail,
  listPortraitSegments,
  refreshPortraitSegment,
  updatePortraitSegment,
} from '../../services'
import { formatRuleSummaryLines, formatSegmentStatusTag, formatSegmentTime } from '../SegmentSelectorModal'
import * as styles from './styles.module.scss'

export interface ISegmentManageDrawerProps {
  open: boolean
  onClose: () => void
  onSelectSegment?: (segment: IPortraitSegmentItem) => void
  onChanged?: () => void
  userProperties?: IUserPropertyListItem[]
}

interface ISegmentEditFormValues {
  name: string
  description?: string
  scope: PortraitScope
}

function SegmentManageContent(props: Omit<ISegmentManageDrawerProps, 'open'>) {
  const { onClose, onSelectSegment, onChanged } = props
  const [searchInput, setSearchInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const [scopeFilter, setScopeFilter] = useState<'ALL' | PortraitScope>('ALL')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [total, setTotal] = useState(0)
  const [list, setList] = useState<IPortraitSegmentItem[]>([])
  const [loading, setLoading] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [rowLoadingId, setRowLoadingId] = useState<string | null>(null)

  const [detailOpen, setDetailOpen] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailRecord, setDetailRecord] = useState<IPortraitSegmentItem | null>(null)

  const [editRecord, setEditRecord] = useState<IPortraitSegmentItem | null>(null)
  const [editSaving, setEditSaving] = useState(false)
  const [editForm] = Form.useForm<ISegmentEditFormValues>()

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    listPortraitSegments({
      keyword: keyword || undefined,
      scope: scopeFilter,
      page,
      pageSize,
    })
      .then(res => {
        if (cancelled) return
        if (res.code === 200 && res.data) {
          setList(res.data.list || [])
          setTotal(Number(res.data.total) || 0)
        } else {
          message.error(res.msg || '获取分群列表失败')
        }
      })
      .catch(err => {
        if (!cancelled) console.warn(err)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [keyword, scopeFilter, page, pageSize, reloadKey])

  const triggerReload = () => setReloadKey(k => k + 1)

  const openDetail = (record: IPortraitSegmentItem) => {
    setDetailRecord(record)
    setDetailOpen(true)
    setDetailLoading(true)
    getPortraitSegmentDetail({ segmentId: record.segmentId })
      .then(res => {
        if (res.code === 200 && res.data) {
          setDetailRecord(res.data)
        } else {
          message.error(res.msg || '获取分群详情失败')
        }
      })
      .catch(err => {
        console.warn(err)
      })
      .finally(() => {
        setDetailLoading(false)
      })
  }

  const openEdit = (record: IPortraitSegmentItem) => {
    setEditRecord(record)
    editForm.setFieldsValue({
      name: record.name,
      description: record.description || '',
      scope: record.scope,
    })
  }

  const handleEditSave = async () => {
    if (!editRecord || editSaving) return
    try {
      const values = await editForm.validateFields()
      const name = String(values.name || '').trim()
      if (!name) {
        message.warning('请输入分群名称')
        return
      }
      setEditSaving(true)
      const res = await updatePortraitSegment({
        segmentId: editRecord.segmentId,
        name,
        description: (values.description || '').trim(),
        scope: values.scope,
      })
      if (res.code === 200) {
        message.success('分群信息已更新')
        setEditRecord(null)
        triggerReload()
        onChanged?.()
      } else {
        message.error(res.msg || '更新分群失败')
      }
    } catch (err) {
      console.warn(err)
    } finally {
      setEditSaving(false)
    }
  }

  const handleRefreshSegment = async (record: IPortraitSegmentItem) => {
    setRowLoadingId(record.segmentId)
    try {
      const res = await refreshPortraitSegment({ segmentId: record.segmentId })
      if (res.code === 200) {
        message.success('分群已重新计算')
        triggerReload()
        onChanged?.()
      } else {
        message.error(res.msg || '重新计算失败')
      }
    } catch (err) {
      console.warn(err)
    } finally {
      setRowLoadingId(null)
    }
  }

  const handleDeleteSegment = async (record: IPortraitSegmentItem) => {
    setRowLoadingId(record.segmentId)
    try {
      const res = await deletePortraitSegment({ segmentId: record.segmentId })
      if (res.code === 200) {
        message.success('分群已删除')
        triggerReload()
        onChanged?.()
      } else {
        message.error(res.msg || '删除分群失败')
      }
    } catch (err) {
      console.warn(err)
    } finally {
      setRowLoadingId(null)
    }
  }

  const columns: ColumnsType<IPortraitSegmentItem> = [
    {
      title: '名称',
      dataIndex: 'name',
      render: (_, record) => (
        <div>
          <div className={styles.nameText}>{record.name}</div>
          {record.description ? <div className={styles.subText}>{record.description}</div> : null}
        </div>
      ),
    },
    {
      title: '人数',
      dataIndex: 'totalUsers',
      width: 150,
      render: (_, record) => (
        <Space size={6} wrap>
          <span>{Number(record.totalUsers || 0).toLocaleString()}</span>
          {record.status !== 'READY' ? formatSegmentStatusTag(record.status) : null}
        </Space>
      ),
    },
    {
      title: '范围',
      dataIndex: 'scope',
      width: 70,
      render: (scope: PortraitScope) => (scope === 'PUBLIC' ? '公开' : '个人'),
    },
    {
      title: '数据截止',
      dataIndex: 'dataEndDate',
      width: 110,
      render: (val?: string | null) => val || '-',
    },
    {
      title: '最近计算',
      dataIndex: 'calculatedAt',
      width: 170,
      render: (_, record) => (
        <Space size={4} wrap>
          <span>{formatSegmentTime(record.calculatedAt)}</span>
          {record.lastError ? (
            <Tooltip title={record.lastError}>
              <span className={styles.errorLink}>失败原因</span>
            </Tooltip>
          ) : null}
        </Space>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 280,
      render: (_, record) => (
        <Space wrap size={4}>
          {onSelectSegment ? (
            <Tooltip title={!record.snapshotId ? '分群尚未生成可用成员快照' : undefined}>
              <Button
                type="link"
                size="small"
                htmlType="button"
                disabled={!record.snapshotId}
                onClick={() => {
                  onSelectSegment(record)
                  onClose()
                }}
              >
                选用
              </Button>
            </Tooltip>
          ) : null}
          <Button type="link" size="small" htmlType="button" onClick={() => openDetail(record)}>
            详情
          </Button>
          <Button type="link" size="small" htmlType="button" onClick={() => openEdit(record)}>
            编辑
          </Button>
          <Popconfirm
            title="按已保存规则重新计算分群成员？"
            description="分群行为数据按 T+1 离线统计至昨日，重新计算会按最新规则覆盖成员。"
            okText="确定"
            cancelText="取消"
            onConfirm={() => void handleRefreshSegment(record)}
          >
            <Button type="link" size="small" htmlType="button" loading={rowLoadingId === record.segmentId}>
              重新计算
            </Button>
          </Popconfirm>
          <Popconfirm
            title="确定删除该分群？删除后画像引用它将不可用"
            okText="删除"
            cancelText="取消"
            okButtonProps={{ danger: true, htmlType: 'button' }}
            cancelButtonProps={{ htmlType: 'button' }}
            onConfirm={() => void handleDeleteSegment(record)}
          >
            <Button type="link" size="small" danger htmlType="button" loading={rowLoadingId === record.segmentId}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  return (
    <div className={styles.container}>
      <div className={styles.toolbar}>
        <Space wrap size={8}>
          <Input.Search
            style={{ width: 240 }}
            placeholder="搜索名称"
            aria-label="搜索分群名称"
            allowClear
            value={searchInput}
            onChange={e => {
              const v = e.target.value
              setSearchInput(v)
              if (!v) {
                setKeyword('')
                setPage(1)
              }
            }}
            onSearch={v => {
              setKeyword(v.trim())
              setPage(1)
            }}
          />
          <Select
            style={{ width: 180 }}
            aria-label="可见范围筛选"
            value={scopeFilter}
            onChange={v => {
              setScopeFilter(v)
              setPage(1)
            }}
            options={[
              { value: 'ALL', label: '全部' },
              { value: 'PUBLIC', label: '公开' },
              { value: 'PERSONAL', label: '我的个人分群' },
            ]}
          />
          <Button htmlType="button" onClick={triggerReload}>
            刷新列表
          </Button>
        </Space>
        {onSelectSegment ? <span className={styles.hintText}>可直接点击行内「选用」将分群应用到人群</span> : null}
      </div>
      <Table<IPortraitSegmentItem>
        rowKey="segmentId"
        loading={loading}
        dataSource={list}
        columns={columns}
        scroll={{ x: 'max-content' }}
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          pageSizeOptions: [10, 20, 50],
          showTotal: t => `共 ${t} 个分群`,
          onChange: (p, ps) => {
            setPage(ps !== pageSize ? 1 : p)
            setPageSize(ps)
          },
        }}
      />

      <Modal
        width={760}
        title="分群详情"
        open={detailOpen}
        onCancel={() => setDetailOpen(false)}
        footer={(
          <Button htmlType="button" onClick={() => setDetailOpen(false)}>
            关闭
          </Button>
        )}
      >
        {detailRecord ? (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Descriptions
              bordered
              size="small"
              column={2}
              items={[
                { key: 'name', label: '名称', children: detailRecord.name },
                { key: 'desc', label: '描述', children: detailRecord.description || '-' },
                { key: 'scope', label: '范围', children: detailRecord.scope === 'PUBLIC' ? '公开' : '个人' },
                { key: 'total', label: '人数', children: Number(detailRecord.totalUsers || 0).toLocaleString() },
                { key: 'snapshot', label: '快照ID', children: detailRecord.snapshotId || '-' },
                { key: 'dataEnd', label: '数据截止', children: detailRecord.dataEndDate || '-' },
                { key: 'calcAt', label: '最近计算', children: formatSegmentTime(detailRecord.calculatedAt) },
                {
                  key: 'err',
                  label: '错误信息',
                  children: detailRecord.lastError
                    ? <span className={styles.errorText}>{detailRecord.lastError}</span>
                    : '无',
                },
              ]}
            />
            <div className={styles.detailRuleBox}>
              <div className={styles.detailRuleTitle}>圈选规则{detailLoading ? '（刷新中…）' : ''}</div>
              {formatRuleSummaryLines(detailRecord.rule).map((line, index) => (
                <div className={styles.detailRuleLine} key={`detail_rule_${index}`}>{line}</div>
              ))}
            </div>
          </Space>
        ) : null}
      </Modal>

      <Modal
        width={520}
        title="编辑分群"
        open={Boolean(editRecord)}
        onCancel={() => setEditRecord(null)}
        onOk={() => void handleEditSave()}
        confirmLoading={editSaving}
        okText="保存"
        okButtonProps={{ htmlType: 'button' }}
        cancelButtonProps={{ htmlType: 'button' }}
        destroyOnClose
      >
        <Form<ISegmentEditFormValues> form={editForm} layout="vertical" preserve={false}>
          <Form.Item
            label="名称"
            name="name"
            rules={[{ required: true, whitespace: true, message: '请输入分群名称' }]}
          >
            <Input maxLength={200} placeholder="请输入分群名称" aria-label="编辑分群名称" />
          </Form.Item>
          <Form.Item label="描述" name="description">
            <Input.TextArea rows={3} maxLength={500} placeholder="选填" aria-label="编辑分群描述" />
          </Form.Item>
          <Form.Item label="可见范围" name="scope">
            <Radio.Group
              aria-label="编辑可见范围"
              options={[
                { value: 'PERSONAL', label: '个人（仅自己可见）' },
                { value: 'PUBLIC', label: '公开（其他用户可使用）' },
              ]}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

function SegmentManageDrawer(props: ISegmentManageDrawerProps) {
  const { open, onClose, onSelectSegment, onChanged, userProperties } = props
  return (
    <Drawer
      width={960}
      title="分群管理"
      open={open}
      onClose={onClose}
      destroyOnClose
    >
      {open ? (
        <SegmentManageContent
          onClose={onClose}
          onSelectSegment={onSelectSegment}
          onChanged={onChanged}
          userProperties={userProperties}
        />
      ) : null}
    </Drawer>
  )
}

export default SegmentManageDrawer
