import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, Modal, Space } from 'antd'
import { useDispatch } from 'react-redux'
import { MAX_PORTRAIT_COMPARISONS } from '@probe-x/shared-types/src'
import type { IPortraitAudienceRule, IPortraitSegmentItem } from '@probe-x/shared-types/src'
import { useModel, useRouter } from '@/hooks'
import type { Dispatch } from '@/store/storeContext'
import type { IPortraitAudienceDraft, IUserPortraitAnalysisState } from '../../type'
import {
  buildAudienceSource,
  createInitialPortraitDraft,
  normalizeAudienceRule,
  stableStringify,
  updateSearchReportId,
} from '../../utils'
import { isAudienceReadyForQuery } from '../rule-readiness'
import SaveSegmentModal from '../SegmentManageDrawer/SaveSegmentModal'
import SegmentSelectorModal from '../SegmentSelectorModal'
import type { IUserListContext } from '../UserListDrawer'
import AudiencePanel from './AudiencePanel'
import * as styles from './styles.module.scss'

export interface IAudienceConfigAreaProps {
  onOpenMoreConfig: () => void
  onOpenSegmentManage: () => void
  onOpenUserList: (title: string, context: IUserListContext) => void
}

interface ISaveSegmentState {
  rule: IPortraitAudienceRule
  defaultName: string
}

function createComparisonLocalId(): string {
  return `cmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

function AudienceConfigArea(props: IAudienceConfigAreaProps) {
  const { onOpenMoreConfig, onOpenSegmentManage, onOpenUserList } = props
  const dispatch = useDispatch<Dispatch>()
  const { navigate, location } = useRouter()
  const { draft, propertyList, estimates, loading } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const [segmentMapCache, setSegmentMapCache] = useState<Record<string, IPortraitSegmentItem>>({})
  const [segmentPickerFor, setSegmentPickerFor] = useState<string | null>(null)
  const [saveSegmentState, setSaveSegmentState] = useState<ISaveSegmentState | null>(null)
  const latestDraftRef = useRef(draft)
  latestDraftRef.current = draft

  const estimateInputKey = useMemo(() => stableStringify({
    audiences: [draft.target, ...draft.comparisons].map(a => ({
      localId: a.localId,
      ready: isAudienceReadyForQuery(a),
      source: isAudienceReadyForQuery(a) ? buildAudienceSource(a) : null,
    })),
    appId: draft.appId,
    sampleRate: draft.sampleRate,
    profileAsOf: draft.profileAsOf,
  }), [draft.target, draft.comparisons, draft.appId, draft.sampleRate, draft.profileAsOf])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const currentDraft = latestDraftRef.current
      const readyAudiences = [currentDraft.target, ...currentDraft.comparisons].filter(a => isAudienceReadyForQuery(a))
      if (!readyAudiences.length) return
      void Promise.all(
        readyAudiences.map(a => dispatch.userPortraitAnalysisModel.estimateAudience({
          localId: a.localId,
          source: buildAudienceSource(a),
          appId: currentDraft.appId,
          sampleRate: currentDraft.sampleRate,
          profileAsOf: currentDraft.profileAsOf,
        })),
      )
    }, 800)
    return () => window.clearTimeout(timer)
  }, [estimateInputKey, dispatch])

  const updateAudience = (aud: IPortraitAudienceDraft, patch: Partial<IPortraitAudienceDraft>) => {
    if (aud.localId === draft.target.localId) {
      dispatch.userPortraitAnalysisModel.updateTarget(patch)
    } else {
      dispatch.userPortraitAnalysisModel.updateComparison({ localId: aud.localId, patch })
    }
  }

  const handleSelectSegment = (seg: IPortraitSegmentItem) => {
    setSegmentMapCache(prev => ({ ...prev, [seg.segmentId]: seg }))
    if (segmentPickerFor) {
      if (segmentPickerFor === draft.target.localId) {
        dispatch.userPortraitAnalysisModel.updateTarget({ segmentId: seg.segmentId })
      } else {
        dispatch.userPortraitAnalysisModel.updateComparison({
          localId: segmentPickerFor,
          patch: { segmentId: seg.segmentId },
        })
      }
    }
    setSegmentPickerFor(null)
  }

  const openSaveSegment = (aud: IPortraitAudienceDraft) => {
    if (aud.source !== 'RULE' || !isAudienceReadyForQuery(aud)) return
    const rule = normalizeAudienceRule({
      ...aud.rule,
      ...(draft.profileAsOf ? { profileAsOf: draft.profileAsOf } : {}),
      ...(draft.appId ? { appId: draft.appId } : {}),
    })
    setSaveSegmentState({
      rule,
      defaultName: `${aud.name}分群`,
    })
  }

  const handleReset = () => {
    Modal.confirm({
      title: '重置确认',
      content: '确定重置人群、画像信息与当前结果草稿？',
      okText: '确定',
      cancelText: '取消',
      okButtonProps: { htmlType: 'button' },
      cancelButtonProps: { htmlType: 'button' },
      onOk: () => {
        dispatch.userPortraitAnalysisModel.replaceDraft(createInitialPortraitDraft())
        dispatch.userPortraitAnalysisModel.updateItem({
          estimates: {},
          result: undefined,
          querySnapshot: undefined,
          queryDraftSnapshot: undefined,
        })
        dispatch.userPortraitAnalysisModel.clearActiveReport()
        dispatch.userPortraitAnalysisModel.setFeatures([])
        setSegmentMapCache({})
        if (new URLSearchParams(location.search).has('reportId')) {
          navigate(
            { pathname: location.pathname, search: updateSearchReportId(location.search) },
            { replace: true },
          )
        }
      },
    })
  }

  const renderAudiencePanel = (aud: IPortraitAudienceDraft, isTarget: boolean) => (
    <AudiencePanel
      key={aud.localId}
      audience={aud}
      isTarget={isTarget}
      propertyList={propertyList}
      estimate={estimates[aud.localId]}
      sampleRate={draft.sampleRate}
      profileAsOf={draft.profileAsOf}
      appId={draft.appId}
      cachedSegment={aud.segmentId ? segmentMapCache[aud.segmentId] : undefined}
      onChangeName={name => updateAudience(aud, { name })}
      onChangeSource={source => updateAudience(aud, { source })}
      onChangeRule={rule => updateAudience(aud, { rule })}
      onOpenSegmentPicker={() => setSegmentPickerFor(aud.localId)}
      onOpenSaveSegment={() => openSaveSegment(aud)}
      onOpenUserList={onOpenUserList}
      onRemove={isTarget ? undefined : () => dispatch.userPortraitAnalysisModel.removeComparison(aud.localId)}
    />
  )

  const sampleRatePercent = Number((draft.sampleRate * 100).toFixed(2))

  return (
    <Card
      title="人群配置"
      className={styles.card}
      styles={{ body: { padding: 16 } }}
      extra={(
        <Space wrap>
          <Button htmlType="button" onClick={onOpenMoreConfig}>
            更多配置
          </Button>
          <Button htmlType="button" onClick={onOpenSegmentManage}>
            分群管理
          </Button>
        </Space>
      )}
    >
      <div className={styles.container}>
        <div className={styles.scopeNote}>
          {`行为圈选数据截至昨日（T+1），按服务端时间统计；用户属性快照：${draft.profileAsOf || '最新'}；当前抽样：${sampleRatePercent}%`}
        </div>

        <div className={styles.audienceSection}>
          {renderAudiencePanel(draft.target, true)}
        </div>

        <div className={styles.comparisonSection}>
          <div className={styles.comparisonHeader}>
            <span className={styles.sectionTitle}>对比人群（{draft.comparisons.length} / {MAX_PORTRAIT_COMPARISONS}）</span>
            <Button
              type="dashed"
              htmlType="button"
              disabled={draft.comparisons.length >= MAX_PORTRAIT_COMPARISONS}
              onClick={() => dispatch.userPortraitAnalysisModel.addComparison(createComparisonLocalId())}
            >
              + 添加对比人群
            </Button>
          </div>
          {draft.comparisons.map(aud => renderAudiencePanel(aud, false))}
        </div>

        <div className={styles.footerBar}>
          <Space wrap size={12}>
            <Button
              type="primary"
              size="large"
              htmlType="button"
              loading={loading}
              onClick={() => void dispatch.userPortraitAnalysisModel.submitQuery()}
            >
              查询
            </Button>
            <Button
              size="large"
              htmlType="button"
              disabled={loading}
              onClick={handleReset}
            >
              重置
            </Button>
          </Space>
        </div>
      </div>

      <SegmentSelectorModal
        open={segmentPickerFor !== null}
        onCancel={() => setSegmentPickerFor(null)}
        onSelect={handleSelectSegment}
        onOpenManage={onOpenSegmentManage}
        appId={draft.appId}
      />
      <SaveSegmentModal
        open={saveSegmentState !== null}
        initialRule={saveSegmentState?.rule}
        defaultName={saveSegmentState?.defaultName}
        onCancel={() => setSaveSegmentState(null)}
        onSuccess={seg => {
          setSegmentMapCache(prev => ({ ...prev, [seg.segmentId]: seg }))
        }}
      />
    </Card>
  )
}

export default AudienceConfigArea
