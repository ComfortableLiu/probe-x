import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useDispatch, useStore } from 'react-redux'
import { Alert, Button, Empty, Popconfirm, Segmented, Space, Spin, Tag, Tooltip, message } from 'antd'
import dayjs from 'dayjs'
import type {
  IPortraitAudienceRule,
  IPortraitCardDisplayConfig,
  IPortraitDimensionResult,
  IPortraitQueryReq,
  PortraitDimensionConfig,
  PortraitViewMode,
} from '@probe-x/shared-types/src'
import DataAnalysisHeader from '@pages/data-analysis/components/DataAnalysisHeader'
import DownloadPopup from '@pages/data-analysis/components/DownloadPopup'
import { useModel, useRouter } from '@/hooks'
import type { Dispatch, RootState } from '@/store/storeContext'
import type { IUserModel } from '@/store/models/user/type'
import { getParamsOrQuery } from '@utils/router'
import type { IPortraitDraft, IUserPortraitAnalysisState } from './type'
import { PORTRAIT_DRAFT_STORAGE_KEY, PORTRAIT_GUIDE_PATH, PORTRAIT_INCOMING_AUDIENCE_KEY, PORTRAIT_ROUTE_PATH } from './constants'
import {
  canExportPortraitData,
  createDefaultDisplay,
  createInitialPortraitDraft,
  parseIncomingAudience,
  parseStoredPortraitDraft,
  updateSearchReportId,
} from './utils'
import { queryPortraitDownloadTask, submitPortraitDownload } from './services'
import { buildCardExportOptions, downloadChartsToPng } from './chart-export'
import { isAudienceReadyForQuery } from './components/rule-readiness'
import AudienceConfigArea from './components/AudienceConfigArea'
import AddDimensionModal from './components/AddDimensionModal'
import MoreConfigModal from './components/MoreConfigModal'
import SegmentManageDrawer from './components/SegmentManageDrawer'
import UserListDrawer from './components/UserListDrawer'
import type { IUserListContext } from './components/UserListDrawer'
import CrowdSummaryBar from './components/CrowdSummaryBar'
import DimensionResultCard from './components/DimensionResultCard'
import SignificantFeatureModal from './components/SignificantFeatureModal'
import FeatureCombinationDrawer from './components/FeatureCombinationDrawer'
import TemplateCenterModal from './components/TemplateCenterModal'
import ReportCenterDrawer from './components/ReportCenterDrawer'
import * as styles from './styles.module.scss'

interface IInitUrlParams {
  reportId?: unknown
  templateId?: unknown
  appId?: unknown
}

function formatDateTime(value?: string): string {
  if (!value) return '-'
  const d = dayjs(value)
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : value
}

function dimensionDraftLabel(d: PortraitDimensionConfig): string {
  if (d.kind === 'PROPERTY') return d.title?.trim() || d.propertyName
  if (d.kind === 'CROSS') return d.title?.trim() || `${d.rowProperty.propertyName} × ${d.columnProperty.propertyName}`
  if (d.behaviorMode === 'BEHAVIOR_METRIC') {
    return d.title?.trim() || `${d.eventName}（${d.metric === 'SUM' ? `SUM ${d.metricPropertyName || ''}` : 'COUNT'}）`
  }
  return d.title?.trim() || `${d.eventName} · ${d.propertyName}`
}

function dimensionKindTag(kind: PortraitDimensionConfig['kind']) {
  if (kind === 'PROPERTY') return <Tag color="blue">属性</Tag>
  if (kind === 'CROSS') return <Tag color="purple">交叉</Tag>
  return <Tag color="green">行为</Tag>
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

function UserGroupPortraitAnalysis() {
  const dispatch = useDispatch<Dispatch>()
  const store = useStore<RootState>()
  const { navigate, location } = useRouter()
  const {
    draft,
    result,
    querySnapshot,
    queryDraftSnapshot,
    updateTime,
    loading,
    activeReportId,
    activeReportName,
    activeReportDataAsOf,
    features,
  } = useModel<IUserPortraitAnalysisState>('userPortraitAnalysisModel')
  const { permissionInfo } = useModel<IUserModel>('userModel')

  const [addDimOpen, setAddDimOpen] = useState(false)
  const [moreConfigOpen, setMoreConfigOpen] = useState(false)
  const [segmentManageOpen, setSegmentManageOpen] = useState(false)
  const [featureModalOpen, setFeatureModalOpen] = useState(false)
  const [featureDrawerOpen, setFeatureDrawerOpen] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [userListState, setUserListState] = useState<{
    open: boolean
    title: string
    context: IUserListContext | null
  }>({ open: false, title: '', context: null })

  const [downloadOpen, setDownloadOpen] = useState(false)
  const [downloadUrl, setDownloadUrl] = useState<string | undefined>(undefined)
  const [downloadSubmitting, setDownloadSubmitting] = useState(false)
  const [exportingImage, setExportingImage] = useState(false)
  const [hydratedTick, setHydratedTick] = useState(0)

  const pollTimer = useRef<number | null>(null)
  const downloadSessionRef = useRef(0)
  const prevLoadingRef = useRef(loading)
  const prevResultRef = useRef(result)
  const initRef = useRef(false)
  const hydratedRef = useRef(false)
  const mountedRef = useRef(true)
  const paramsRef = useRef<IInitUrlParams | null>(null)
  if (paramsRef.current === null) {
    paramsRef.current = getParamsOrQuery<IInitUrlParams>(window.location.search)
  }

  const canExport = canExportPortraitData(permissionInfo)

  const clearPollTimer = useCallback(() => {
    if (pollTimer.current !== null) {
      window.clearInterval(pollTimer.current)
      pollTimer.current = null
    }
  }, [])

  const clearTimerHandle = useCallback((timerId: number | null) => {
    if (timerId === null) return
    window.clearInterval(timerId)
    if (pollTimer.current === timerId) {
      pollTimer.current = null
    }
  }, [])

  const openUserList = useCallback((title: string, context: IUserListContext) => {
    setUserListState({ open: true, title, context })
  }, [])

  useEffect(() => {
    if (initRef.current) return undefined
    initRef.current = true
    mountedRef.current = true
    void dispatch.userPortraitAnalysisModel.loadAppList()
    void dispatch.userPortraitAnalysisModel.loadPropertyList()
    void dispatch.userPortraitAnalysisModel.loadPointMeta()

    const init = async () => {
      try {
        const params = paramsRef.current || {}
        const reportId = typeof params.reportId === 'string' && params.reportId.trim() ? params.reportId.trim() : undefined
        const templateId = typeof params.templateId === 'string' && params.templateId.trim() ? params.templateId.trim() : undefined
        const urlAppId = typeof params.appId === 'string' && params.appId.trim() ? params.appId.trim() : undefined

        if (reportId) {
          await dispatch.userPortraitAnalysisModel.loadReport({ reportId })
          return
        }

        let restored: IPortraitDraft | null = null
        try {
          restored = parseStoredPortraitDraft(window.sessionStorage.getItem(PORTRAIT_DRAFT_STORAGE_KEY))
        } catch (err) {
          console.warn(err)
        }
        if (restored) dispatch.userPortraitAnalysisModel.replaceDraft(restored)
        if (urlAppId) dispatch.userPortraitAnalysisModel.updateDraft({ appId: urlAppId })

        let incoming: { name?: string; rule: IPortraitAudienceRule } | null = null
        try {
          const raw = window.sessionStorage.getItem(PORTRAIT_INCOMING_AUDIENCE_KEY)
          if (raw) {
            window.sessionStorage.removeItem(PORTRAIT_INCOMING_AUDIENCE_KEY)
            incoming = parseIncomingAudience(raw)
          }
        } catch (err) {
          console.warn(err)
        }

        if (incoming) {
          const baseDraft = store.getState().userPortraitAnalysisModel.draft
          const nextDraft: IPortraitDraft = {
            ...baseDraft,
            target: {
              localId: baseDraft.target.localId || 'target-audience',
              name: incoming.name || '目标人群',
              source: 'RULE',
              rule: incoming.rule,
            },
          }
          dispatch.userPortraitAnalysisModel.replaceDraft(nextDraft)
          if (nextDraft.dimensions.length > 0 && isAudienceReadyForQuery(nextDraft.target)) {
            await dispatch.userPortraitAnalysisModel.submitQuery()
          }
          return
        }

        if (templateId) {
          await dispatch.userPortraitAnalysisModel.applyTemplateById({
            templateId,
            mode: 'REPLACE',
            autoQuery: false,
          })
          const latestDraft = store.getState().userPortraitAnalysisModel.draft
          if (latestDraft.dimensions.length > 0 && isAudienceReadyForQuery(latestDraft.target)) {
            await dispatch.userPortraitAnalysisModel.submitQuery()
          }
        }
      } catch (err) {
        console.warn(err)
        if (mountedRef.current) message.error('初始化画像配置失败，请稍后重试')
      } finally {
        hydratedRef.current = true
        if (mountedRef.current) setHydratedTick(t => t + 1)
      }
    }
    void init()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!hydratedRef.current) return undefined
    const timer = window.setTimeout(() => {
      try {
        window.sessionStorage.setItem(PORTRAIT_DRAFT_STORAGE_KEY, JSON.stringify(draft))
      } catch (err) {
        console.warn(err)
      }
    }, 500)
    return () => window.clearTimeout(timer)
  }, [draft, hydratedTick])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      downloadSessionRef.current += 1
      clearPollTimer()
    }
  }, [clearPollTimer])

  useEffect(() => {
    if (
      prevLoadingRef.current === true
      && loading === false
      && prevResultRef.current !== result
      && activeReportId
    ) {
      dispatch.userPortraitAnalysisModel.clearActiveReport()
      const nextParams = new URLSearchParams(location.search)
      nextParams.delete('reportId')
      const searchStr = nextParams.toString()
      navigate(
        { pathname: location.pathname, search: searchStr ? '?' + searchStr : '' },
        { replace: true },
      )
    }
    prevLoadingRef.current = loading
    prevResultRef.current = result
  }, [loading, result, activeReportId, location.pathname, location.search, dispatch, navigate])

  const resolveDisplay = (dimRes: IPortraitDimensionResult): IPortraitCardDisplayConfig =>
    queryDraftSnapshot?.dimensions.find(d => d.id === dimRes.dimensionId)?.display
    || querySnapshot?.dimensions.find(d => d.id === dimRes.dimensionId)?.display
    || draft.dimensions.find(d => d.id === dimRes.dimensionId)?.display
    || createDefaultDisplay(dimRes.kind)

  const buildRequestWithLatestDisplay = (): IPortraitQueryReq | undefined => {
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

  const handleDownload = async () => {
    if (!querySnapshot || !result) {
      message.warning('请先执行画像查询后再下载数据')
      return
    }
    downloadSessionRef.current += 1
    const sessionId = downloadSessionRef.current
    clearPollTimer()
    setDownloadUrl(undefined)
    setDownloadOpen(false)
    setDownloadSubmitting(true)
    try {
      const request = buildRequestWithLatestDisplay() || querySnapshot
      const { data, code, msg } = await submitPortraitDownload(
        activeReportId ? { reportId: activeReportId } : { request },
      )
      if (!mountedRef.current || downloadSessionRef.current !== sessionId) return
      if (code === 200 && data?.taskId) {
        const taskId = data.taskId
        setDownloadOpen(true)
        let pollCount = 0
        let inFlight = false
        let timerId: number | null = null
        const stopLocalTimer = () => {
          clearTimerHandle(timerId)
        }
        const poll = async () => {
          try {
            const res = await queryPortraitDownloadTask({ taskId })
            if (downloadSessionRef.current !== sessionId) {
              stopLocalTimer()
              return
            }
            if (res.code === 200 && res.data) {
              if (res.data.status === 'SUCCESS' && res.data.downloadUrl) {
                stopLocalTimer()
                setDownloadUrl(res.data.downloadUrl)
              } else if (res.data.status === 'FAIL') {
                stopLocalTimer()
                setDownloadOpen(false)
                message.error('导出任务失败，请重试')
              }
            }
          } catch (err) {
            if (downloadSessionRef.current !== sessionId) {
              stopLocalTimer()
              return
            }
            console.warn(err)
            stopLocalTimer()
            setDownloadOpen(false)
            message.error('查询下载进度失败')
          } finally {
            inFlight = false
          }
        }
        const tick = () => {
          if (downloadSessionRef.current !== sessionId) {
            stopLocalTimer()
            return
          }
          pollCount += 1
          if (pollCount > 300) {
            if (downloadSessionRef.current !== sessionId) {
              stopLocalTimer()
              return
            }
            stopLocalTimer()
            setDownloadOpen(false)
            message.warning('导出超时，请稍后重试')
            return
          }
          if (inFlight) return
          inFlight = true
          void poll()
        }
        timerId = window.setInterval(tick, 1000)
        pollTimer.current = timerId
      } else {
        setDownloadOpen(false)
        message.error(msg || '提交导出任务失败')
      }
    } catch (err) {
      if (downloadSessionRef.current !== sessionId) return
      console.warn(err)
      if (mountedRef.current) {
        setDownloadOpen(false)
      }
    } finally {
      if (mountedRef.current && downloadSessionRef.current === sessionId) {
        setDownloadSubmitting(false)
      }
    }
  }

  const handleCloseDownload = () => {
    downloadSessionRef.current += 1
    clearPollTimer()
    setDownloadOpen(false)
    setDownloadUrl(undefined)
    setDownloadSubmitting(false)
  }

  const handleExportImages = async () => {
    if (!result || !result.results.length) {
      message.warning('暂无画像结果可导出图片')
      return
    }
    setExportingImage(true)
    try {
      const sections = result.results
        .filter(r => !r.error)
        .map(r => ({
          title: r.title,
          charts: buildCardExportOptions(r, resolveDisplay(r), result.tgiEnabled),
        }))
      const count = await downloadChartsToPng(sections, '用户群画像分析')
      if (count > 0) {
        message.success(count > 1 ? `图片已导出（共分 ${count} 批下载）` : '图片已导出')
      } else {
        message.warning('暂无可导出的图表')
      }
    } catch (err) {
      console.warn(err)
      message.error('导出图片失败，请重试')
    } finally {
      setExportingImage(false)
    }
  }

  const handleExitReportSnapshot = () => {
    dispatch.userPortraitAnalysisModel.clearActiveReport()
    dispatch.userPortraitAnalysisModel.updateItem({
      result: undefined,
      querySnapshot: undefined,
      queryDraftSnapshot: undefined,
      updateTime: undefined,
    })
    navigate(
      { pathname: location.pathname, search: updateSearchReportId(location.search) },
      { replace: true },
    )
  }

  const handleCopyReportLink = async () => {
    if (!activeReportId) return
    const link = `${window.location.origin}${PORTRAIT_ROUTE_PATH}?reportId=${encodeURIComponent(activeReportId)}`
    const ok = await copyTextToClipboard(link)
    if (ok) {
      message.success('报告链接已复制，可直接分享给同事打开')
    } else {
      message.warning('复制失败，请手动复制浏览器地址栏链接')
    }
  }

  const allMerged = draft.dimensions.length > 0
    && draft.dimensions.every(d => (d.display?.viewMode || 'INDEPENDENT') === 'MERGED')

  const headerExtra = (
    <Space wrap size={8}>
      <Button type="primary" htmlType="button" onClick={() => setAddDimOpen(true)}>
        添加画像信息
      </Button>
      <Tooltip title={!result?.tgiEnabled ? '需先开启 TGI 并查询出结果后查看' : ''}>
        <Button htmlType="button" disabled={!result?.tgiEnabled} onClick={() => setFeatureModalOpen(true)}>
          显著特征分析
        </Button>
      </Tooltip>
      <Button htmlType="button" onClick={() => setFeatureDrawerOpen(true)}>
        特征组合{features.length ? `（${features.length}）` : ''}
      </Button>
      <Button htmlType="button" onClick={() => setTemplateOpen(true)}>
        画像模版
      </Button>
      <Button htmlType="button" onClick={() => setReportOpen(true)}>
        报告
      </Button>
      <Tooltip title={!result ? '需先查询出画像结果后再导出图片' : '导出当前所有画像卡片为 PNG 图片，图表较多时会分批下载多张 PNG'}>
        <Button
          htmlType="button"
          loading={exportingImage}
          disabled={!result}
          onClick={() => void handleExportImages()}
        >
          导出图片
        </Button>
      </Tooltip>
      <Button htmlType="button" onClick={() => setMoreConfigOpen(true)}>
        更多配置
      </Button>
    </Space>
  )

  return (
    <div className={styles.container}>
      <DataAnalysisHeader
        title="用户群画像分析"
        updateTime={updateTime}
        guidePath={PORTRAIT_GUIDE_PATH}
        download={canExport && querySnapshot ? handleDownload : undefined}
        extra={headerExtra}
      />

      {activeReportId ? (
        <Alert
          type="info"
          showIcon
          message={`正在查看报告快照：${activeReportName || '未命名报告'}（数据时间：${formatDateTime(activeReportDataAsOf)}）`}
          description="结果来自保存时的快照；点击人群配置底部的「查询」可按当前人群重新计算。"
          action={(
            <Space wrap size={8}>
              <Button size="small" htmlType="button" onClick={() => void handleCopyReportLink()}>
                复制报告链接
              </Button>
              <Button size="small" htmlType="button" onClick={handleExitReportSnapshot}>
                退出报告快照
              </Button>
            </Space>
          )}
        />
      ) : null}

      <Alert
        type="info"
        showIcon
        closable
        className={styles.scopeAlert}
        message="统计口径说明"
        description={(
          <div className={styles.scopeList}>
            <div>1. 画像主体为上报过用户属性的业务用户（users 快照），「标签/属性分布」基于当前用户属性快照。</div>
            <div>{`2. 行为圈选与行为分布来自 final_event_log，按服务端时间 $service_time 统计且 T+1 截至昨日（${result?.dataEndDate || '昨天'}），非数值 user_id 无法关联 $uid 行为记录。`}</div>
            <div>3. TGI 默认以全部业务用户为基准（可在「更多配置」调整），触达（REACH）分布各组占比之和可超过 100%。</div>
          </div>
        )}
      />

      <AudienceConfigArea
        onOpenMoreConfig={() => setMoreConfigOpen(true)}
        onOpenSegmentManage={() => setSegmentManageOpen(true)}
        onOpenUserList={openUserList}
      />

      <div className={styles.card}>
        <div className={styles.dimHeader}>
          <span className={styles.cardTitle}>{`画像信息（草稿 ${draft.dimensions.length}）`}</span>
          <Space wrap size={12}>
            <Segmented
              size="small"
              aria-label="全部卡片视图模式"
              value={allMerged ? 'MERGED' : 'INDEPENDENT'}
              options={[
                { label: '独立展示', value: 'INDEPENDENT' },
                { label: '合并视图', value: 'MERGED' },
              ]}
              onChange={v => dispatch.userPortraitAnalysisModel.setAllViewMode(v as PortraitViewMode)}
            />
            <Tooltip title={draft.dimensions.length === 0 ? '当前草稿暂无画像信息可清空' : ''}>
              <Popconfirm
                title="确定清空草稿中的全部画像信息？"
                description="已展示的查询结果在重新查询前保持不变。"
                okText="清空"
                cancelText="取消"
                disabled={draft.dimensions.length === 0}
                onConfirm={() => dispatch.userPortraitAnalysisModel.setDimensions([])}
              >
                <Button size="small" htmlType="button" danger disabled={draft.dimensions.length === 0}>
                  清空画像信息
                </Button>
              </Popconfirm>
            </Tooltip>
          </Space>
        </div>
        <div className={styles.dimHint}>
          此处调整人群和画像信息为草稿，点击人群配置底部的「查询」后更新下方分析结果。上移/下移顺序将在下次查询生效。
        </div>
        {draft.dimensions.length === 0 ? (
          <div className={styles.emptyDimHint}>尚未添加画像信息，点击右上角「添加画像信息」或「画像模版」开始配置。</div>
        ) : (
          <div className={styles.chipList}>
            {draft.dimensions.map((d, index) => {
              const label = dimensionDraftLabel(d)
              return (
                <div key={d.id} className={styles.chip}>
                  {dimensionKindTag(d.kind)}
                  <span className={styles.chipLabel} title={label}>{label}</span>
                  <span className={styles.chipActions}>
                    <Tooltip title={index === 0 ? '已在首位，无法上移' : ''}>
                      <Button
                        type="link"
                        size="small"
                        htmlType="button"
                        disabled={index === 0}
                        onClick={() => dispatch.userPortraitAnalysisModel.moveDimension({ dimensionId: d.id, direction: 'UP' })}
                      >
                        上移
                      </Button>
                    </Tooltip>
                    <Tooltip title={index === draft.dimensions.length - 1 ? '已在末位，无法下移' : ''}>
                      <Button
                        type="link"
                        size="small"
                        htmlType="button"
                        disabled={index === draft.dimensions.length - 1}
                        onClick={() => dispatch.userPortraitAnalysisModel.moveDimension({ dimensionId: d.id, direction: 'DOWN' })}
                      >
                        下移
                      </Button>
                    </Tooltip>
                    <Tooltip title="移除该画像信息">
                      <button
                        type="button"
                        className={styles.chipRemove}
                        aria-label={`移除画像信息 ${label}`}
                        onClick={() => dispatch.userPortraitAnalysisModel.removeDimension(d.id)}
                      >
                        ×
                      </button>
                    </Tooltip>
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <Spin spinning={loading} tip="画像计算中…">
        <div className={styles.resultContent}>
          {result ? (
            <>
              <CrowdSummaryBar
                crowdSummaries={result.crowdSummaries}
                sampleRate={result.sampleRate}
                profileAsOf={result.profileAsOf}
                appId={querySnapshot?.appId || result.appId}
                onOpenUserList={openUserList}
              />
              {result.results.length > 0 ? (
                <div className={styles.resultGrid}>
                  {result.results.map(dimRes => (
                    <DimensionResultCard
                      key={dimRes.dimensionId}
                      dimensionResult={dimRes}
                      display={resolveDisplay(dimRes)}
                      tgiEnabled={result.tgiEnabled}
                      onDisplayChange={patch => dispatch.userPortraitAnalysisModel.updateDimensionDisplay({
                        dimensionId: dimRes.dimensionId,
                        display: patch,
                      })}
                    />
                  ))}
                </div>
              ) : (
                <div className={`${styles.card} ${styles.emptyBox}`}>
                  <Empty description="本次查询未返回维度结果，请检查画像信息配置后重试" />
                </div>
              )}
            </>
          ) : (
            <div className={`${styles.card} ${styles.emptyBox}`}>
              <Empty description="尚未查询。请配置目标人群与画像信息，然后点击人群配置底部的「查询」；也可在右上角选择画像模版或打开报告查看。" />
            </div>
          )}
        </div>
      </Spin>

      <AddDimensionModal open={addDimOpen} onCancel={() => setAddDimOpen(false)} />
      <MoreConfigModal open={moreConfigOpen} onCancel={() => setMoreConfigOpen(false)} />
      <SegmentManageDrawer open={segmentManageOpen} onClose={() => setSegmentManageOpen(false)} />
      <UserListDrawer
        open={userListState.open}
        title={userListState.title}
        context={userListState.context}
        onClose={() => setUserListState(prev => ({ ...prev, open: false }))}
      />
      <SignificantFeatureModal open={featureModalOpen} onCancel={() => setFeatureModalOpen(false)} />
      <FeatureCombinationDrawer open={featureDrawerOpen} onClose={() => setFeatureDrawerOpen(false)} />
      <TemplateCenterModal open={templateOpen} onCancel={() => setTemplateOpen(false)} />
      <ReportCenterDrawer open={reportOpen} onClose={() => setReportOpen(false)} />
      <DownloadPopup
        show={downloadOpen}
        downloadUrl={downloadUrl}
        onClose={handleCloseDownload}
      />
    </div>
  )
}

export default UserGroupPortraitAnalysis
