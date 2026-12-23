import React from 'react'
import { Button, Input, Radio, Space, Spin, Tag, Tooltip, Typography, message } from 'antd'
import { useDispatch } from 'react-redux'
import type { IPortraitAudienceRule, IPortraitSegmentItem, IUserPropertyListItem } from '@probe-x/shared-types/src'
import type { Dispatch } from '@/store/storeContext'
import type { IAudienceEstimateState, IPortraitAudienceDraft } from '../../type'
import { buildAudienceSource } from '../../utils'
import { getRuleReadinessError, isAudienceReadyForQuery } from '../rule-readiness'
import RuleGroupEditor from '../RuleGroupEditor'
import type { IUserListContext } from '../UserListDrawer'
import * as styles from './styles.module.scss'

export interface IAudiencePanelProps {
  audience: IPortraitAudienceDraft
  isTarget: boolean
  propertyList: IUserPropertyListItem[]
  estimate?: IAudienceEstimateState
  sampleRate: number
  profileAsOf?: string
  appId?: string
  cachedSegment?: IPortraitSegmentItem
  onChangeName: (name: string) => void
  onChangeSource: (source: 'RULE' | 'SEGMENT') => void
  onChangeRule: (rule: IPortraitAudienceRule) => void
  onOpenSegmentPicker: () => void
  onOpenSaveSegment: () => void
  onOpenUserList: (title: string, context: IUserListContext) => void
  onRemove?: () => void
}

function AudiencePanel(props: IAudiencePanelProps) {
  const {
    audience,
    isTarget,
    propertyList,
    estimate,
    sampleRate,
    profileAsOf,
    appId,
    cachedSegment,
    onChangeName,
    onChangeSource,
    onChangeRule,
    onOpenSegmentPicker,
    onOpenSaveSegment,
    onOpenUserList,
    onRemove,
  } = props
  const dispatch = useDispatch<Dispatch>()

  const ready = isAudienceReadyForQuery(audience)
  const readinessError = audience.source === 'RULE' ? getRuleReadinessError(audience.rule) : null
  const readyDisabledReason = audience.source === 'SEGMENT'
    ? '请先选择分群'
    : (readinessError || '请先完善圈人条件')
  const canOpenUserList = ready
  const canSaveRule = audience.source === 'RULE' && ready
  const userListDisabledReason = readyDisabledReason
  const saveDisabledReason = audience.source === 'SEGMENT'
    ? '当前已是已保存分群'
    : readyDisabledReason

  const handleEstimate = () => {
    if (!ready) {
      message.warning(readyDisabledReason)
      return
    }
    void dispatch.userPortraitAnalysisModel.estimateAudience({
      localId: audience.localId,
      source: buildAudienceSource(audience),
      appId,
      sampleRate,
      profileAsOf,
    })
  }

  return (
    <div className={isTarget ? styles.panelTarget : styles.panelComparison}>
      <div className={styles.panelHeader}>
        <Space wrap size={8} align="center">
          <Tag color={isTarget ? 'blue' : 'default'}>{isTarget ? '目标人群' : '对比人群'}</Tag>
          <Input
            style={{ width: 200 }}
            value={audience.name}
            maxLength={100}
            aria-label={isTarget ? '目标人群名称' : '对比人群名称'}
            onChange={e => onChangeName(e.target.value)}
          />
          <Radio.Group
            aria-label={`${audience.name} 圈选来源`}
            value={audience.source}
            onChange={e => onChangeSource(e.target.value as 'RULE' | 'SEGMENT')}
            options={[
              { value: 'RULE', label: '根据规则筛选' },
              { value: 'SEGMENT', label: '根据已有分群筛选' },
            ]}
          />
        </Space>
        {!isTarget && onRemove ? (
          <Button type="link" danger size="small" htmlType="button" onClick={onRemove}>
            删除对比人群
          </Button>
        ) : null}
      </div>

      {audience.source === 'SEGMENT' ? (
        <div className={styles.segmentRow}>
          {audience.segmentId ? (
            <Space wrap size={8} align="center">
              {cachedSegment ? (
                <>
                  <span className={styles.segmentName}>{cachedSegment.name}</span>
                  <Tag>{Number(cachedSegment.totalUsers || 0).toLocaleString()} 人</Tag>
                  <span className={styles.hintText}>数据截止：{cachedSegment.dataEndDate || '-'}</span>
                  {cachedSegment.status === 'CALCULATING' ? <Tag color="processing">计算中</Tag> : null}
                  {cachedSegment.status === 'FAILED' ? <Tag color="warning">最近计算失败</Tag> : null}
                </>
              ) : (
                <Tooltip title={audience.segmentId}>
                  <span className={styles.segmentName}>分群（ID: {audience.segmentId.slice(0, 8)}…）</span>
                </Tooltip>
              )}
            </Space>
          ) : (
            <span className={styles.hintText}>尚未选择分群</span>
          )}
          <Button size="small" htmlType="button" onClick={onOpenSegmentPicker}>
            {audience.segmentId ? '更换分群' : '选择分群'}
          </Button>
        </div>
      ) : (
        <RuleGroupEditor value={audience.rule} userProperties={propertyList} onChange={onChangeRule} />
      )}

      <div className={styles.statusRow}>
        <div className={styles.estimateBox}>
          {estimate?.loading ? (
            <Space size={6}>
              <Spin size="small" />
              <span className={styles.hintText}>计算中…</span>
            </Space>
          ) : ready && !estimate?.error && typeof estimate?.sampledUsers === 'number' ? (
            <Space size={6} wrap align="baseline">
              {canSaveRule ? (
                <Tooltip title="点击人数可保存为分群">
                  <Typography.Link className={styles.countLink} onClick={onOpenSaveSegment}>
                    人群数：{estimate.sampledUsers.toLocaleString()} 人
                  </Typography.Link>
                </Tooltip>
              ) : (
                <span className={styles.countText}>人群数：{estimate.sampledUsers.toLocaleString()} 人</span>
              )}
              {sampleRate < 1 && typeof estimate.totalUsers === 'number' ? (
                <span className={styles.hintText}>(总人群 {estimate.totalUsers.toLocaleString()} 人)</span>
              ) : null}
            </Space>
          ) : (
            <Tooltip title={estimate?.error || undefined}>
              <span className={styles.countText}>-</span>
            </Tooltip>
          )}
        </div>
        <Space wrap size={8}>
          <Tooltip title={!ready ? readyDisabledReason : undefined}>
            <Button size="small" htmlType="button" disabled={!ready} onClick={handleEstimate}>
              计算人数
            </Button>
          </Tooltip>
          <Tooltip title={!canOpenUserList ? userListDisabledReason : undefined}>
            <Button
              size="small"
              htmlType="button"
              disabled={!canOpenUserList}
              onClick={() => onOpenUserList(`${audience.name} - 用户列表`, {
                source: buildAudienceSource(audience),
                appId,
                sampleRate,
                profileAsOf,
              })}
            >
              查看用户列表
            </Button>
          </Tooltip>
          <Tooltip title={!canSaveRule ? saveDisabledReason : undefined}>
            <Button
              size="small"
              htmlType="button"
              disabled={!canSaveRule}
              onClick={onOpenSaveSegment}
            >
              保存为分群
            </Button>
          </Tooltip>
        </Space>
      </div>
    </div>
  )
}

export default AudiencePanel
