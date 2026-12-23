import React, { useEffect, useState } from 'react'
import { Button, Collapse, Input, Modal, Space, Table, Tag, Tooltip, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import dayjs from 'dayjs'
import {
  AggregatorCompareType,
  BehaviorAggregator,
  CompareText,
  ConditionLogic,
  SegmentConditionType,
} from '@probe-x/shared-types/src'
import type {
  IPortraitAudienceRule,
  IPortraitRuleCondition,
  IPortraitSegmentItem,
  PortraitScope,
} from '@probe-x/shared-types/src'
import { AGGREGATOR_COMPARE_TEXT } from '../../constants'
import { listPortraitSegments } from '../../services'
import * as styles from './styles.module.scss'

export interface ISegmentSelectorModalProps {
  open: boolean
  onCancel: () => void
  onSelect: (segment: IPortraitSegmentItem) => void
  onOpenManage?: () => void
  appId?: string
}

const AGG_TEXT: Record<BehaviorAggregator, string> = {
  [BehaviorAggregator.DID]: '触发过',
  [BehaviorAggregator.DID_NOT]: '未触发',
  [BehaviorAggregator.COUNT]: '触发次数',
  [BehaviorAggregator.SUM]: '累计值',
}

function formatConditionText(cond: IPortraitRuleCondition): string {
  if (cond.type === SegmentConditionType.PROPERTY) {
    const filter = cond.filter
    const compareLabel = CompareText[filter?.compareType] || filter?.compareType || ''
    const rawValue = filter?.propertyValue
    const valueText = Array.isArray(rawValue) ? rawValue.join(' ~ ') : String(rawValue ?? '')
    return `${filter?.propertyName || '-'} ${compareLabel} ${valueText}`.trim()
  }
  const aggText = AGG_TEXT[cond.aggregator] || cond.aggregator
  const isCompareAgg = cond.aggregator === BehaviorAggregator.COUNT || cond.aggregator === BehaviorAggregator.SUM
  const compareLabel = cond.compareType
    ? (AGGREGATOR_COMPARE_TEXT[cond.compareType] || cond.compareType)
    : AGGREGATOR_COMPARE_TEXT[AggregatorCompareType.GTE]
  const metricPart = cond.aggregator === BehaviorAggregator.SUM && cond.metricPropertyName
    ? `（属性：${cond.metricPropertyName}）`
    : ''
  const comparePart = isCompareAgg ? ` ${compareLabel} ${cond.compareValue ?? 0}${metricPart}` : ''
  const filterPart = cond.filters?.length ? `，事件属性筛选 ${cond.filters.length} 项` : ''
  return `${cond.eventName || '-'} ${aggText}${comparePart}（${cond.timeRange?.[0] || '-'} ~ ${cond.timeRange?.[1] || '-'}）${filterPart}`
}

export function formatRuleSummaryLines(rule: IPortraitAudienceRule): string[] {
  const groups = Array.isArray(rule?.conditionGroups) ? rule.conditionGroups : []
  const lines: string[] = []
  if (rule?.appId) lines.push(`限定应用：${rule.appId}`)
  if (rule?.profileAsOf) lines.push(`属性快照日期：${rule.profileAsOf}`)
  if (!groups.length) {
    lines.push('暂无圈选条件')
    return lines
  }
  groups.forEach((group, groupIndex) => {
    const logicText = group.logic === ConditionLogic.OR ? '或（OR）' : '且（AND）'
    const relationText = groupIndex === 0 ? '起始组' : '与上一组为「且（AND）」关系'
    lines.push(`条件组 ${groupIndex + 1}（${relationText}；组内：${logicText}）`)
    if (!group.conditions?.length) {
      lines.push('  （该组暂无条件）')
    } else {
      group.conditions.forEach((cond, condIndex) => {
        const prefix = condIndex === 0
          ? '  '
          : group.logic === ConditionLogic.OR
            ? '  或 '
            : '  且 '
        lines.push(`${prefix}${formatConditionText(cond)}`)
      })
    }
  })
  return lines
}

export function formatSegmentStatusTag(status: IPortraitSegmentItem['status']) {
  if (status === 'CALCULATING') return <Tag color="processing">计算中</Tag>
  if (status === 'FAILED') return <Tag color="warning">最近计算失败</Tag>
  return null
}

export function formatSegmentTime(value?: string | null, pattern = 'YYYY-MM-DD HH:mm'): string {
  if (!value) return '-'
  const d = dayjs(value)
  return d.isValid() ? d.format(pattern) : value
}

function SegmentSelectorModal(props: ISegmentSelectorModalProps) {
  const { open, onCancel, onSelect, onOpenManage, appId } = props
  const [searchInput, setSearchInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [list, setList] = useState<IPortraitSegmentItem[]>([])
  const [rulePreview, setRulePreview] = useState<IPortraitAudienceRule | null>(null)

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    setLoading(true)
    listPortraitSegments({
      keyword: keyword || undefined,
      scope: 'ALL',
      ...(appId ? { appId } : {}),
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
  }, [open, keyword, page, pageSize, appId])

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
      width: 160,
      render: (_, record) => (
        <Space size={6} wrap>
          <span>{Number(record.totalUsers || 0).toLocaleString()}</span>
          {record.status !== 'READY' ? formatSegmentStatusTag(record.status) : null}
        </Space>
      ),
    },
    {
      title: '可见范围',
      dataIndex: 'scope',
      width: 90,
      render: (scope: PortraitScope) => (scope === 'PUBLIC' ? '公开' : '个人'),
    },
    {
      title: '计算时间',
      dataIndex: 'calculatedAt',
      width: 150,
      render: (val?: string | null) => formatSegmentTime(val),
    },
    {
      title: '规则',
      key: 'rule',
      width: 100,
      render: (_, record) => (
        <Button type="link" size="small" htmlType="button" onClick={() => setRulePreview(record.rule)}>
          查看条件
        </Button>
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 90,
      render: (_, record) => (
        <Tooltip title={!record.snapshotId ? '分群尚未生成可用成员快照' : undefined}>
          <Button
            type="link"
            size="small"
            htmlType="button"
            disabled={!record.snapshotId}
            onClick={() => {
              onSelect(record)
              onCancel()
            }}
          >
            选用
          </Button>
        </Tooltip>
      ),
    },
  ]

  return (
    <>
      <Modal
        width={860}
        footer={null}
        title="选择已有分群"
        open={open}
        onCancel={onCancel}
        destroyOnClose
      >
        <div className={styles.toolbar}>
          <Input.Search
            style={{ maxWidth: 360 }}
            placeholder="搜索名称"
            aria-label="搜索分群名称"
            allowClear
            enterButton="搜索"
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
          {onOpenManage ? (
            <Button htmlType="button" onClick={() => onOpenManage()}>
              分群管理
            </Button>
          ) : null}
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
            showTotal: t => `共 ${t} 个分群`,
            onChange: (p, ps) => {
              setPage(ps !== pageSize ? 1 : p)
              setPageSize(ps)
            },
          }}
        />
      </Modal>
      <Modal
        width={680}
        title="分群规则条件"
        open={Boolean(rulePreview)}
        onCancel={() => setRulePreview(null)}
        footer={(
          <Button htmlType="button" onClick={() => setRulePreview(null)}>
            关闭
          </Button>
        )}
      >
        {rulePreview ? (
          <div className={styles.ruleSummary}>
            {formatRuleSummaryLines(rulePreview).map((line, index) => (
              <div className={styles.ruleLine} key={`rule_line_${index}`}>{line}</div>
            ))}
            <Collapse
              size="small"
              items={[
                {
                  key: 'raw',
                  label: '查看原始规则 JSON',
                  children: <pre className={styles.rawJson}>{JSON.stringify(rulePreview, null, 2)}</pre>,
                },
              ]}
            />
          </div>
        ) : null}
      </Modal>
    </>
  )
}

export default SegmentSelectorModal
