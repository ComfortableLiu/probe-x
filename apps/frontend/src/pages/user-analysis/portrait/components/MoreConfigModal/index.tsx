import React, { useEffect, useState } from 'react'
import { Button, DatePicker, InputNumber, Modal, Radio, Select, Space, Switch, message } from 'antd'
import { useDispatch } from 'react-redux'
import dayjs from 'dayjs'
import type { IPortraitSegmentItem } from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import type { IPortraitDraft, IUserPortraitAnalysisState } from '../../type'
import { listPortraitSegments } from '../../services'
import * as styles from './styles.module.scss'

export interface IMoreConfigModalProps {
  open: boolean
  onCancel: () => void
}

const SAMPLE_RATE_PRESETS = [
  { value: 1, label: '100%（不抽样）' },
  { value: 0.5, label: '50%' },
  { value: 0.2, label: '20%' },
  { value: 0.1, label: '10%' },
  { value: 0.05, label: '5%' },
  { value: 0.01, label: '1%' },
]

function MoreConfigModal(props: IMoreConfigModalProps) {
  const { open, onCancel } = props
  const dispatch = useDispatch<Dispatch>()
  const { draft, appList } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const [segments, setSegments] = useState<IPortraitSegmentItem[]>([])
  const [segmentsLoading, setSegmentsLoading] = useState(false)

  const updateDraft = (patch: Partial<IPortraitDraft>) => {
    dispatch.userPortraitAnalysisModel.updateDraft(patch)
  }

  useEffect(() => {
    if (!open || !draft.enableTgi) return undefined
    let cancelled = false
    setSegmentsLoading(true)
    listPortraitSegments({ scope: 'ALL', page: 1, pageSize: 100 })
      .then(res => {
        if (cancelled) return
        if (res.code === 200 && res.data) {
          setSegments((res.data.list || []).filter(item => Boolean(item.snapshotId)))
        } else {
          message.error(res.msg || '获取分群列表失败')
        }
      })
      .catch(err => {
        if (!cancelled) console.warn(err)
      })
      .finally(() => {
        if (!cancelled) setSegmentsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, draft.enableTgi])

  useEffect(() => {
    if (
      open
      && draft.enableTgi
      && draft.tgiBaseline?.type === 'SEGMENT'
      && !draft.tgiBaseline.segmentId
      && segments.length > 0
    ) {
      updateDraft({ tgiBaseline: { type: 'SEGMENT', segmentId: segments[0].segmentId } })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft.enableTgi, draft.tgiBaseline, segments])

  const appOptions = appList
    .filter(a => Boolean(a.appId))
    .map(a => ({ value: a.appId, label: a.appId }))
  if (draft.appId && !appOptions.some(o => o.value === draft.appId)) {
    appOptions.push({ value: draft.appId, label: draft.appId })
  }

  const baseline = draft.tgiBaseline || { type: 'ALL' as const }
  const baselineType = baseline.type
  const selectedSegmentId = baseline.type === 'SEGMENT' ? baseline.segmentId : undefined
  const segmentOptions = segments.map(s => ({
    value: s.segmentId,
    label: `${s.name}（${Number(s.totalUsers || 0).toLocaleString()}人）`,
  }))
  if (selectedSegmentId && !segmentOptions.some(o => o.value === selectedSegmentId)) {
    segmentOptions.unshift({ value: selectedSegmentId, label: `已选分群（${selectedSegmentId.slice(0, 8)}…）` })
  }

  const baselineTypeOptions: Array<{ value: string; label: string }> = [
    { value: 'ALL', label: '全部用户（默认基准）' },
    { value: 'SEGMENT', label: '指定已有分群' },
  ]
  if (baselineType === 'RULE') {
    baselineTypeOptions.push({ value: 'RULE', label: '自定义规则（来自模版/报告）' })
  }

  return (
    <Modal
      title="更多配置"
      width={640}
      open={open}
      onCancel={onCancel}
      footer={(
        <Button type="primary" htmlType="button" onClick={onCancel}>
          完成
        </Button>
      )}
      destroyOnClose
    >
      <div className={styles.container}>
        <div className={styles.section}>
          <div className={styles.label}>应用（app_id）</div>
          <Select
            allowClear
            placeholder="全部应用"
            aria-label="应用"
            style={{ width: '100%', maxWidth: 360 }}
            value={draft.appId || undefined}
            options={appOptions}
            onChange={v => updateDraft({ appId: v || undefined })}
          />
          <div className={styles.hint}>默认统计全部应用；选择应用后，人群圈选与画像分布仅统计该应用数据</div>
        </div>

        <div className={styles.section}>
          <div className={styles.label}>人群抽样比例</div>
          <Radio.Group
            aria-label="人群抽样比例预设"
            value={draft.sampleRate}
            onChange={e => updateDraft({ sampleRate: e.target.value as number })}
            options={SAMPLE_RATE_PRESETS}
          />
          <Space wrap size={8} style={{ marginTop: 8 }}>
            <span className={styles.hint}>自定义比例（%）</span>
            <InputNumber
              aria-label="自定义抽样比例百分比"
              min={0.1}
              max={100}
              step={1}
              value={Number((draft.sampleRate * 100).toFixed(2))}
              onChange={v => {
                if (typeof v === 'number' && v > 0 && v <= 100) {
                  updateDraft({ sampleRate: Number((v / 100).toFixed(6)) })
                }
              }}
            />
          </Space>
          <div className={styles.hint}>抽样对所有人群与 TGI 基准使用同一确定性哈希用户集合，抽样后占比与 TGI 口径自洽</div>
        </div>

        <div className={styles.section}>
          <div className={styles.label}>属性快照日期（标签/分群时间）</div>
          <DatePicker
            aria-label="属性快照日期"
            allowClear
            placeholder="默认使用最新用户属性快照"
            value={draft.profileAsOf && dayjs(draft.profileAsOf).isValid() ? dayjs(draft.profileAsOf) : null}
            disabledDate={current => Boolean(current && current.format('YYYY-MM-DD') > dayjs().format('YYYY-MM-DD'))}
            onChange={d => updateDraft({ profileAsOf: d ? d.format('YYYY-MM-DD') : undefined })}
          />
          <div className={styles.hint}>统一控制目标/对比人群用户属性的历史截至日期；单个属性分布维度还可单独覆盖</div>
        </div>

        <div className={styles.section}>
          <div className={styles.tgiHeader}>
            <span className={styles.label}>TGI 指数设置</span>
            <Switch
              aria-label="TGI 指数开关"
              checked={draft.enableTgi}
              checkedChildren="开启"
              unCheckedChildren="关闭"
              onChange={checked => updateDraft({ enableTgi: checked })}
            />
          </div>
          {draft.enableTgi ? (
            <div className={styles.tgiBody}>
              <div className={styles.label}>基准人群</div>
              <Radio.Group
                aria-label="TGI 基准人群类型"
                value={baselineType}
                onChange={e => {
                  const nextType = e.target.value as string
                  if (nextType === 'ALL') {
                    updateDraft({ tgiBaseline: { type: 'ALL' } })
                  } else if (nextType === 'SEGMENT') {
                    const keepId = baseline.type === 'SEGMENT' && baseline.segmentId
                      ? baseline.segmentId
                      : (segments[0]?.segmentId || '')
                    updateDraft({ tgiBaseline: { type: 'SEGMENT', segmentId: keepId } })
                  }
                }}
                options={baselineTypeOptions}
              />
              {baselineType === 'SEGMENT' ? (
                <div>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    loading={segmentsLoading}
                    style={{ width: '100%', maxWidth: 420 }}
                    placeholder={segmentsLoading ? '加载分群中…' : '选择作为基准的分群'}
                    aria-label="TGI 基准分群"
                    value={selectedSegmentId || undefined}
                    options={segmentOptions}
                    onChange={segmentId => updateDraft({ tgiBaseline: { type: 'SEGMENT', segmentId } })}
                  />
                  {!selectedSegmentId && !segmentsLoading ? (
                    <div className={styles.errorText}>请选择已生成分群快照的分群作为 TGI 基准</div>
                  ) : null}
                  <div className={styles.hint}>支持按名称搜索前 100 个可用分群，仅列出已生成成员快照的分群</div>
                </div>
              ) : null}
              {baselineType === 'RULE' ? (
                <div className={styles.hint}>当前基准为自定义规则人群（由报告/模版载入），可正常计算 TGI；也可切换为全部用户或指定分群</div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  )
}

export default MoreConfigModal
