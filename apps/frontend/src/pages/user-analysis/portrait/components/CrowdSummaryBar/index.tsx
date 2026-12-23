import React from 'react'
import { Button, Spin, Tag, Tooltip } from 'antd'
import type { IPortraitCrowdSummary } from '@probe-x/shared-types/src'
import type { IUserListContext } from '../UserListDrawer'
import * as styles from './styles.module.scss'

export interface ICrowdSummaryBarProps {
  crowdSummaries: IPortraitCrowdSummary[]
  loading?: boolean
  sampleRate?: number
  profileAsOf?: string
  appId?: string
  onOpenUserList?: (title: string, context: IUserListContext) => void
}

function CrowdSummaryBar(props: ICrowdSummaryBarProps) {
  const { crowdSummaries, loading, sampleRate, profileAsOf, appId, onOpenUserList } = props

  const buildContext = (crowd: IPortraitCrowdSummary): IUserListContext => ({
    source: crowd.source,
    ...(appId !== undefined ? { appId } : {}),
    ...(sampleRate !== undefined ? { sampleRate } : {}),
    ...(profileAsOf !== undefined ? { profileAsOf } : {}),
  })

  if (!crowdSummaries || crowdSummaries.length === 0) return null

  return (
    <Spin spinning={Boolean(loading)}>
      <div className={styles.row} aria-label="人群规模摘要">
        {crowdSummaries.map(crowd => {
          const isTarget = crowd.role === 'TARGET'
          return (
            <div key={crowd.crowdId} className={styles.card}>
              <div className={styles.header}>
                <span className={styles.name} title={crowd.name}>{crowd.name}</span>
                <Tag color={isTarget ? 'blue' : 'green'}>{isTarget ? '目标人群' : '对比人群'}</Tag>
              </div>
              <div className={styles.countBlock}>
                {onOpenUserList ? (
                  <Tooltip title="点击查看抽样用户列表">
                    <button
                      type="button"
                      className={styles.countButton}
                      onClick={() => onOpenUserList(`${crowd.name} - 用户列表`, buildContext(crowd))}
                    >
                      {Number(crowd.sampledUsers || 0).toLocaleString()}
                    </button>
                  </Tooltip>
                ) : (
                  <span className={styles.count}>{Number(crowd.sampledUsers || 0).toLocaleString()}</span>
                )}
                <span className={styles.countLabel}>抽样后人数</span>
              </div>
              {crowd.totalUsers !== crowd.sampledUsers ? (
                <div className={styles.subText}>抽样前共 {Number(crowd.totalUsers || 0).toLocaleString()} 人</div>
              ) : null}
              <div className={styles.footer}>
                <span>
                  来源：{crowd.source.type === 'SEGMENT' ? '已有分群' : '规则筛选'}
                  {sampleRate !== undefined ? ` · 抽样率 ${Number((sampleRate * 100).toFixed(2))}%` : ''}
                </span>
                {crowd.warning ? (
                  <Tooltip title={crowd.warning}>
                    <span className={styles.warningDot}>注意</span>
                  </Tooltip>
                ) : null}
              </div>
              {onOpenUserList ? (
                <div className={styles.actionRow}>
                  <Button
                    type="link"
                    size="small"
                    htmlType="button"
                    className={styles.linkButton}
                    onClick={() => onOpenUserList(`${crowd.name} - 用户列表`, buildContext(crowd))}
                  >
                    查看用户列表
                  </Button>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </Spin>
  )
}

export default CrowdSummaryBar
