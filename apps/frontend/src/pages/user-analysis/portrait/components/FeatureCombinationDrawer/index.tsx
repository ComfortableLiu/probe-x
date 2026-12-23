import React, { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Drawer, Empty, Space, Spin, Tag, Tooltip, message } from 'antd'
import { useDispatch } from 'react-redux'
import type { IPortraitAudienceRule } from '@probe-x/shared-types/src'
import { useModel } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import type { IPortraitDraft, IUserPortraitAnalysisState } from '../../type'
import { estimatePortraitAudience } from '../../services'
import { buildFeatureCombinationRule, formatPercent, formatTgi, stableStringify } from '../../utils'
import SaveSegmentModal from '../SegmentManageDrawer/SaveSegmentModal'
import UserListDrawer from '../UserListDrawer'
import * as styles from './styles.module.scss'

export interface IFeatureCombinationDrawerProps {
  open: boolean
  onClose: () => void
}

interface IEstimateLocalState {
  totalUsers?: number
  sampledUsers?: number
  loading: boolean
  error?: string
}

function FeatureCombinationDrawer(props: IFeatureCombinationDrawerProps) {
  const { open, onClose } = props
  const dispatch = useDispatch<Dispatch>()
  const { features, draft, loading } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const [userListOpen, setUserListOpen] = useState(false)
  const [saveSegmentOpen, setSaveSegmentOpen] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [estimateState, setEstimateState] = useState<IEstimateLocalState>({ loading: false })

  const comboRule = useMemo<IPortraitAudienceRule | null>(() => {
    try {
      return buildFeatureCombinationRule(features)
    } catch {
      return null
    }
  }, [features])

  const comboRuleKey = useMemo(() => (comboRule ? stableStringify(comboRule) : ''), [comboRule])
  const effectiveRule = useMemo<IPortraitAudienceRule | null>(() => {
    if (!comboRule) return null
    return {
      ...comboRule,
      ...(draft.appId && !comboRule.appId ? { appId: draft.appId } : {}),
    }
  }, [comboRule, draft.appId])

  useEffect(() => {
    if (!open || !effectiveRule) {
      setEstimateState({ loading: false })
      return undefined
    }
    let cancelled = false
    setEstimateState(prev => ({ ...prev, loading: true, error: undefined }))
    const timer = window.setTimeout(() => {
      const run = async () => {
        try {
          const { data, code, msg } = await estimatePortraitAudience({
            source: { type: 'RULE', rule: effectiveRule },
            sampleRate: draft.sampleRate,
            ...(draft.appId ? { appId: draft.appId } : {}),
            ...(draft.profileAsOf ? { profileAsOf: draft.profileAsOf } : {}),
          })
          if (cancelled) return
          if (code === 200 && data) {
            setEstimateState({
              loading: false,
              totalUsers: Number(data.totalUsers),
              sampledUsers: Number(data.sampledUsers),
            })
          } else {
            setEstimateState({ loading: false, error: msg || '组合人数预估失败' })
          }
        } catch (err) {
          if (cancelled) return
          console.warn(err)
          setEstimateState({ loading: false, error: '组合人数预估失败，请稍后重试' })
        }
      }
      void run()
    }, 400)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, comboRuleKey, draft.sampleRate, draft.appId, draft.profileAsOf])

  useEffect(() => {
    if (!open) {
      setUserListOpen(false)
      setSaveSegmentOpen(false)
    }
  }, [open])

  const handleAnalyzePortrait = async () => {
    if (!effectiveRule || analyzing || loading) return
    setAnalyzing(true)
    try {
      const nextRule = effectiveRule
      const nextTarget = {
        localId: draft.target.localId || 'target-audience',
        name: '特征组合人群',
        source: 'RULE' as const,
        rule: nextRule,
      }
      const nextDraft: IPortraitDraft = {
        ...draft,
        target: nextTarget,
        ...(nextRule.profileAsOf ? { profileAsOf: nextRule.profileAsOf } : {}),
      }
      dispatch.userPortraitAnalysisModel.replaceDraft(nextDraft)
      const ok = await dispatch.userPortraitAnalysisModel.submitQuery()
      if (ok) {
        onClose()
      }
    } catch (err) {
      console.warn(err)
      message.error('分析特征组合画像失败，请稍后重试')
    } finally {
      setAnalyzing(false)
    }
  }

  return (
    <>
      <Drawer
        width={720}
        title={`特征组合（${features.length}）`}
        open={open}
        onClose={onClose}
        destroyOnClose
        footer={(
          <Space wrap>
            <Tooltip title={!effectiveRule ? '请先添加至少 1 个可组合的特征' : ''}>
              <Button htmlType="button" disabled={!effectiveRule} onClick={() => setUserListOpen(true)}>
                查看用户列表
              </Button>
            </Tooltip>
            <Tooltip title={!effectiveRule ? '请先添加至少 1 个可组合的特征' : ''}>
              <Button htmlType="button" disabled={!effectiveRule} onClick={() => setSaveSegmentOpen(true)}>
                保存为分群
              </Button>
            </Tooltip>
            <Tooltip title={!effectiveRule ? '请先添加至少 1 个可组合的特征' : loading ? '画像正在计算中，请稍候' : ''}>
              <Button
                type="primary"
                htmlType="button"
                loading={analyzing}
                disabled={!effectiveRule || loading}
                onClick={() => void handleAnalyzePortrait()}
              >
                分析当下特征规则的人群画像
              </Button>
            </Tooltip>
          </Space>
        )}
      >
        <div className={styles.container}>
          {features.length > 0 && new Set(features.map(f => f.profileAsOf || '')).size > 1 ? (
            <Alert
              type="info"
              showIcon
              message={`所选特征的快照日期不一致，组合圈选与人数预估将统一按当前全局属性快照日期（${draft.profileAsOf || '最新快照'}）计算，而非分别按各特征标签上的日期计算。`}
              style={{ marginBottom: 12 }}
            />
          ) : null}
          {features.length === 0 || !effectiveRule ? (
            <Empty description="尚未选择特征。可在“显著特征分析”或画像表格中点击添加特征。" />
          ) : (
            <>
              <div className={styles.sectionHeader}>
                <span className={styles.sectionTitle}>已选特征（{features.length}）</span>
                <Button
                  size="small"
                  htmlType="button"
                  danger
                  onClick={() => dispatch.userPortraitAnalysisModel.setFeatures([])}
                >
                  清空组合
                </Button>
              </div>
              <div className={styles.featureList}>
                {features.map(f => (
                  <div key={f.featureKey} className={styles.featureItem}>
                    <div className={styles.featureInfo}>
                      <div className={styles.featureTitle}>{f.title}</div>
                      <div className={styles.featureMeta}>
                        <Tag color={f.tgi > 100 ? 'green' : f.tgi < 100 ? 'blue' : undefined}>TGI {formatTgi(f.tgi)}</Tag>
                        <span>占比 {formatPercent(f.ratio)}</span>
                        <span>人数 {Number(f.count || 0).toLocaleString()}</span>
                        {f.profileAsOf ? <span>快照 {f.profileAsOf}</span> : null}
                      </div>
                    </div>
                    <Button
                      type="link"
                      size="small"
                      htmlType="button"
                      danger
                      aria-label={`移除特征 ${f.title}`}
                      onClick={() => dispatch.userPortraitAnalysisModel.removeFeature(f.featureKey)}
                    >
                      删除
                    </Button>
                  </div>
                ))}
              </div>

              <div className={styles.estimateCard}>
                <div className={styles.estimateTitle}>组合规则说明</div>
                <div className={styles.estimateHint}>
                  以上特征按「且（AND）」合并为同一条件组，重复条件已自动去重；组合人数预估与画像查询使用相同的抽样与快照口径。
                </div>
                <div className={styles.estimateTitle} style={{ marginTop: 12 }}>组合人数预估</div>
                {estimateState.error ? (
                  <Alert type="warning" showIcon message={estimateState.error} className={styles.estimateAlert} />
                ) : null}
                <div className={styles.estimateNumbers}>
                  <span>
                    特征组合人数：抽样后 <strong>{estimateState.sampledUsers !== undefined ? estimateState.sampledUsers.toLocaleString() : '-'}</strong> 人
                    {' / '}未抽样 <strong>{estimateState.totalUsers !== undefined ? estimateState.totalUsers.toLocaleString() : '-'}</strong> 人
                  </span>
                  {estimateState.loading ? <Spin size="small" /> : null}
                </div>
              </div>
            </>
          )}
        </div>
      </Drawer>
      <UserListDrawer
        open={open && userListOpen}
        title="特征组合 - 用户列表"
        context={effectiveRule ? {
          source: { type: 'RULE', rule: effectiveRule },
          ...(draft.appId ? { appId: draft.appId } : {}),
          sampleRate: draft.sampleRate,
          ...(draft.profileAsOf ? { profileAsOf: draft.profileAsOf } : {}),
        } : null}
        onClose={() => setUserListOpen(false)}
      />
      <SaveSegmentModal
        open={open && saveSegmentOpen}
        initialRule={effectiveRule || undefined}
        defaultName="特征组合分群"
        onCancel={() => setSaveSegmentOpen(false)}
      />
    </>
  )
}

export default FeatureCombinationDrawer
