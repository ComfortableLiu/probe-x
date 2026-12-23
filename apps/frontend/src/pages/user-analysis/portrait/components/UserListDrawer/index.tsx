import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Drawer, Select, Space, Table, Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import { MetaPropertyType } from '@probe-x/shared-types/src'
import type { IPortraitAudienceUser, PortraitAudienceSource } from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { IUserPortraitAnalysisState } from '../../type'
import { queryPortraitUsers } from '../../services'
import { stableStringify } from '../../utils'
import * as styles from './styles.module.scss'

export interface IUserListContext {
  appId?: string
  sampleRate?: number
  profileAsOf?: string
  source: PortraitAudienceSource
}

export interface IUserListDrawerProps {
  open: boolean
  title?: string
  onClose: () => void
  context: IUserListContext | null
}

function renderPropValue(value: unknown): React.ReactNode {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (typeof value === 'object') {
    let text = ''
    try {
      text = JSON.stringify(value)
    } catch {
      text = String(value)
    }
    return <span style={{ wordBreak: 'break-all' }}>{text}</span>
  }
  const str = String(value)
  return str === '' ? '(空字符串)' : str
}

function formatUpdatedAt(value?: string): string {
  if (!value) return '-'
  const d = dayjs(value)
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm:ss') : value
}

interface IUserListContentProps {
  open: boolean
  context: IUserListContext | null
}

function UserListContent(props: IUserListContentProps) {
  const { open, context } = props
  const { propertyList } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<{ users: IPortraitAudienceUser[]; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedProps, setSelectedProps] = useState<string[]>([])
  const initializedColsRef = useRef(false)

  const contextKey = useMemo(() => (context ? stableStringify(context) : ''), [context])

  useEffect(() => {
    if (open) setPage(1)
  }, [open, contextKey])

  useEffect(() => {
    if (open && !initializedColsRef.current && propertyList.length > 0) {
      initializedColsRef.current = true
      setSelectedProps(
        propertyList
          .filter(p => p.propertyName !== 'user_id' && (
            p.propertyType === MetaPropertyType.STRING || p.propertyType === MetaPropertyType.BOOLEAN
          ))
          .slice(0, 3)
          .map(p => p.propertyName),
      )
    }
  }, [open, propertyList])

  useEffect(() => {
    if (!open || !context) return undefined
    if ((context.source?.type as string) === 'ALL') {
      setError('全部人群仅作为 TGI 基准，不支持查看明细')
      setData(null)
      setLoading(false)
      return undefined
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    queryPortraitUsers({
      appId: context.appId,
      sampleRate: context.sampleRate,
      profileAsOf: context.profileAsOf,
      source: context.source,
      page,
      pageSize,
    })
      .then(res => {
        if (cancelled) return
        if (res.code === 200 && res.data) {
          setData({ users: res.data.users || [], total: Number(res.data.total) || 0 })
          setError(null)
        } else {
          setData(null)
          setError(res.msg || '用户列表加载失败')
        }
      })
      .catch(err => {
        if (cancelled) return
        console.warn(err)
        setData(null)
        setError('用户列表加载失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contextKey, page, pageSize])

  const columns: ColumnsType<IPortraitAudienceUser> = [
    { title: 'user_id', dataIndex: 'userId', fixed: 'left', width: 180 },
    { title: 'app_id', dataIndex: 'appId', width: 130, render: (v?: string) => v || '-' },
    { title: 'web_site', dataIndex: 'webSite', width: 180, render: (v?: string) => v || '-' },
    { title: '更新时间', dataIndex: 'updatedAt', width: 180, render: (v?: string) => formatUpdatedAt(v) },
    ...selectedProps.map(propName => ({
      title: propName,
      key: propName,
      render: (_: unknown, row: IPortraitAudienceUser) => renderPropValue(row.properties?.[propName]),
    })),
  ]

  return (
    <div className={styles.container}>
      <div className={styles.toolbar}>
        <Space wrap size={8} align="center">
          <span className={styles.totalText}>共 {data?.total ?? 0} 人</span>
          {context?.sampleRate && context.sampleRate < 1 ? (
            <Tag color="blue">抽样 {Number((context.sampleRate * 100).toFixed(2))}%</Tag>
          ) : null}
        </Space>
        <Space wrap size={8} align="center">
          <span className={styles.hintText}>展示属性列</span>
          <Select
            mode="multiple"
            allowClear
            maxTagCount={4}
            style={{ minWidth: 260, maxWidth: 480 }}
            placeholder="选择要展示的用户属性列"
            aria-label="展示属性列"
            value={selectedProps}
            onChange={setSelectedProps}
            options={propertyList
              .filter(p => p.propertyName !== 'user_id')
              .map(p => ({ value: p.propertyName, label: p.propertyName }))}
          />
        </Space>
      </div>
      {error ? <Alert type="error" showIcon message={error} className={styles.alert} /> : null}
      <Table<IPortraitAudienceUser>
        rowKey={r => `${r.appId}:${r.userId}`}
        size="small"
        loading={loading}
        dataSource={data?.users || []}
        columns={columns}
        scroll={{ x: 'max-content' }}
        pagination={{
          current: page,
          pageSize,
          total: data?.total || 0,
          pageSizeOptions: [20, 50, 100],
          showSizeChanger: true,
          showTotal: t => `共 ${t} 人`,
          onChange: (p, ps) => {
            setPage(ps !== pageSize ? 1 : p)
            setPageSize(ps)
          },
        }}
      />
      <Typography.Text type="secondary" className={styles.footnote}>
        用户属性按当前属性快照口径展示，行为圈选数据截至昨日（T+1）。
      </Typography.Text>
    </div>
  )
}

function UserListDrawer(props: IUserListDrawerProps) {
  const { open, title, onClose, context } = props
  const contextKey = context ? stableStringify(context) : ''
  return (
    <Drawer
      width={960}
      title={title || '人群用户列表'}
      open={open}
      onClose={onClose}
      destroyOnClose
    >
      {open ? <UserListContent key={contextKey} open={open} context={context} /> : null}
    </Drawer>
  )
}

export default UserListDrawer
