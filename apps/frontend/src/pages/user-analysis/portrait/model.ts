import { createModel } from '@rematch/core'
import { message } from 'antd'
import { MAX_PORTRAIT_COMPARISONS } from '@probe-x/shared-types/src'
import type { IPortraitFeature, PortraitDimensionConfig, PortraitAudienceSource, IPortraitCardDisplayConfig, PortraitViewMode } from '@probe-x/shared-types/src'
import type { RootModel } from '@/store/models'
import {
  estimatePortraitAudience,
  getPortraitAppList,
  getPortraitReportDetail,
  getPortraitTemplateDetail,
  getPortraitUserPropertyList,
  queryPortraitAnalysis,
} from './services'
import type {
  IAudienceEstimateState,
  IPortraitAudienceDraft,
  IPortraitDraft,
  IUserPortraitAnalysisState,
} from './type'
import {
  buildAudienceSource,
  buildPortraitQuery,
  createComparisonAudienceDraft,
  createInitialPortraitDraft,
  isAudienceDraftReady,
  mergeTemplateDimensions,
  moveDimensionInList,
  patchAllDimensionViewModeInList,
  patchDimensionDisplayInList,
  requestToDraft,
  upsertFeatureList,
  validatePortraitDraft,
} from './utils'

export const initialPortraitState: IUserPortraitAnalysisState = {
  appList: [],
  appListLoading: false,
  propertyList: [],
  propertyListLoading: false,
  draft: createInitialPortraitDraft(),
  estimates: {},
  loading: false,
  features: [],
}

const estimateSeqMap = new Map<string, number>()

const userPortraitAnalysisModel = createModel<RootModel>()({
  name: 'userPortraitAnalysisModel',
  state: initialPortraitState,
  reducers: {
    updateItem(state: IUserPortraitAnalysisState, payload: Partial<IUserPortraitAnalysisState>) {
      return { ...state, ...payload }
    },
    replaceDraft(state: IUserPortraitAnalysisState, draft: IPortraitDraft) {
      return { ...state, draft }
    },
    updateDraft(state: IUserPortraitAnalysisState, patch: Partial<IPortraitDraft>) {
      return { ...state, draft: { ...state.draft, ...patch } }
    },
    updateTarget(state: IUserPortraitAnalysisState, patch: Partial<IPortraitAudienceDraft>) {
      return { ...state, draft: { ...state.draft, target: { ...state.draft.target, ...patch } } }
    },
    addComparison(state: IUserPortraitAnalysisState, localId: string) {
      if (state.draft.comparisons.length >= MAX_PORTRAIT_COMPARISONS) return state
      return {
        ...state,
        draft: {
          ...state.draft,
          comparisons: [...state.draft.comparisons, createComparisonAudienceDraft(localId, state.draft.comparisons.length)],
        },
      }
    },
    updateComparison(state: IUserPortraitAnalysisState, payload: { localId: string; patch: Partial<IPortraitAudienceDraft> }) {
      return {
        ...state,
        draft: {
          ...state.draft,
          comparisons: state.draft.comparisons.map(item => (item.localId === payload.localId ? { ...item, ...payload.patch } : item)),
        },
      }
    },
    removeComparison(state: IUserPortraitAnalysisState, localId: string) {
      return {
        ...state,
        draft: {
          ...state.draft,
          comparisons: state.draft.comparisons.filter(item => item.localId !== localId),
        },
      }
    },
    setDimensions(state: IUserPortraitAnalysisState, dimensions: PortraitDimensionConfig[]) {
      return { ...state, draft: { ...state.draft, dimensions } }
    },
    addDimensions(state: IUserPortraitAnalysisState, dimensions: PortraitDimensionConfig[]) {
      return { ...state, draft: { ...state.draft, dimensions: [...state.draft.dimensions, ...dimensions] } }
    },
    updateDimension(state: IUserPortraitAnalysisState, dimension: PortraitDimensionConfig) {
      return {
        ...state,
        draft: {
          ...state.draft,
          dimensions: state.draft.dimensions.map(item => (item.id === dimension.id ? dimension : item)),
        },
      }
    },
    updateDimensionDisplay(state: IUserPortraitAnalysisState, payload: { dimensionId: string; display: Partial<IPortraitCardDisplayConfig> }) {
      return {
        ...state,
        draft: {
          ...state.draft,
          dimensions: patchDimensionDisplayInList(state.draft.dimensions, payload.dimensionId, payload.display),
        },
        ...(state.queryDraftSnapshot
          ? {
            queryDraftSnapshot: {
              ...state.queryDraftSnapshot,
              dimensions: patchDimensionDisplayInList(state.queryDraftSnapshot.dimensions, payload.dimensionId, payload.display),
            },
          }
          : {}),
      }
    },
    setAllViewMode(state: IUserPortraitAnalysisState, viewMode: PortraitViewMode) {
      return {
        ...state,
        draft: {
          ...state.draft,
          dimensions: patchAllDimensionViewModeInList(state.draft.dimensions, viewMode),
        },
        ...(state.queryDraftSnapshot
          ? {
            queryDraftSnapshot: {
              ...state.queryDraftSnapshot,
              dimensions: patchAllDimensionViewModeInList(state.queryDraftSnapshot.dimensions, viewMode),
            },
          }
          : {}),
      }
    },
    removeDimension(state: IUserPortraitAnalysisState, dimensionId: string) {
      return {
        ...state,
        draft: {
          ...state.draft,
          dimensions: state.draft.dimensions.filter(item => item.id !== dimensionId),
        },
      }
    },
    moveDimension(state: IUserPortraitAnalysisState, payload: { dimensionId: string; direction: 'UP' | 'DOWN' }) {
      return {
        ...state,
        draft: {
          ...state.draft,
          dimensions: moveDimensionInList(state.draft.dimensions, payload.dimensionId, payload.direction),
        },
      }
    },
    addFeature(state: IUserPortraitAnalysisState, feature: IPortraitFeature) {
      return { ...state, features: upsertFeatureList(state.features, feature) }
    },
    removeFeature(state: IUserPortraitAnalysisState, featureKey: string) {
      return { ...state, features: state.features.filter(item => item.featureKey !== featureKey) }
    },
    setFeatures(state: IUserPortraitAnalysisState, features: IPortraitFeature[]) {
      return { ...state, features }
    },
    setEstimate(state: IUserPortraitAnalysisState, payload: { localId: string; estimate: IAudienceEstimateState }) {
      return {
        ...state,
        estimates: {
          ...state.estimates,
          [payload.localId]: { ...(state.estimates[payload.localId] || {}), ...payload.estimate },
        },
      }
    },
    clearActiveReport(state: IUserPortraitAnalysisState) {
      return { ...state, activeReportId: undefined, activeReportName: undefined, activeReportDataAsOf: undefined }
    },
  },
  effects: dispatch => ({
    async loadAppList(): Promise<void> {
      dispatch.userPortraitAnalysisModel.updateItem({ appListLoading: true })
      try {
        const { data, code, msg } = await getPortraitAppList()
        if (code === 200) {
          dispatch.userPortraitAnalysisModel.updateItem({ appList: data || [] })
        } else {
          console.warn(msg)
        }
      } catch (error) {
        console.warn(error)
      } finally {
        dispatch.userPortraitAnalysisModel.updateItem({ appListLoading: false })
      }
    },
    async loadPropertyList(appId?: string): Promise<void> {
      dispatch.userPortraitAnalysisModel.updateItem({ propertyListLoading: true })
      try {
        const { data, code, msg } = await getPortraitUserPropertyList(appId)
        if (code === 200) {
          dispatch.userPortraitAnalysisModel.updateItem({ propertyList: data || [] })
        } else {
          console.warn(msg)
        }
      } catch (error) {
        console.warn(error)
      } finally {
        dispatch.userPortraitAnalysisModel.updateItem({ propertyListLoading: false })
      }
    },
    async loadPointMeta(): Promise<void> {
      try {
        await Promise.all([
          dispatch.pointModel.getEventList(),
          dispatch.pointModel.getPropertyList(),
        ])
      } catch (error) {
        console.warn(error)
      }
    },
    async estimateAudience(payload: {
      localId: string
      source: PortraitAudienceSource
      appId?: string
      sampleRate?: number
      profileAsOf?: string
    }): Promise<Awaited<ReturnType<typeof estimatePortraitAudience>>['data'] | null> {
      const seq = (estimateSeqMap.get(payload.localId) || 0) + 1
      estimateSeqMap.set(payload.localId, seq)
      dispatch.userPortraitAnalysisModel.setEstimate({
        localId: payload.localId,
        estimate: { loading: true, error: undefined },
      })
      try {
        const { data, code, msg } = await estimatePortraitAudience({
          source: payload.source,
          appId: payload.appId,
          sampleRate: payload.sampleRate,
          profileAsOf: payload.profileAsOf,
        })
        if (estimateSeqMap.get(payload.localId) !== seq) return null
        if (code === 200 && data) {
          dispatch.userPortraitAnalysisModel.setEstimate({
            localId: payload.localId,
            estimate: {
              totalUsers: Number(data.totalUsers),
              sampledUsers: Number(data.sampledUsers),
              loading: false,
              error: undefined,
            },
          })
          return data
        }
        dispatch.userPortraitAnalysisModel.setEstimate({
          localId: payload.localId,
          estimate: {
            loading: false,
            error: msg || '人数计算失败',
            totalUsers: undefined,
            sampledUsers: undefined,
          },
        })
        return null
      } catch (error) {
        console.warn(error)
        if (estimateSeqMap.get(payload.localId) !== seq) return null
        dispatch.userPortraitAnalysisModel.setEstimate({
          localId: payload.localId,
          estimate: {
            loading: false,
            error: '人数计算失败',
            totalUsers: undefined,
            sampledUsers: undefined,
          },
        })
        return null
      }
    },
    async estimateAllAudiences(_: void, rootState): Promise<void> {
      const draft = rootState.userPortraitAnalysisModel.draft
      const audiences = [draft.target, ...draft.comparisons]
      await Promise.all(
        audiences
          .filter(aud => isAudienceDraftReady(aud))
          .map(aud => dispatch.userPortraitAnalysisModel.estimateAudience({
            localId: aud.localId,
            source: buildAudienceSource(aud),
            appId: draft.appId,
            sampleRate: draft.sampleRate,
            profileAsOf: draft.profileAsOf,
          })),
      )
    },
    async submitQuery(_: void, rootState): Promise<boolean> {
      const draft = rootState.userPortraitAnalysisModel.draft
      const eventProperties = (rootState.pointModel?.propertyList || []).map(p => ({
        propertyName: p.propertyName,
        propertyType: p.propertyType,
      }))
      const userProperties = rootState.userPortraitAnalysisModel.propertyList || []
      const error = validatePortraitDraft(draft, { userProperties, eventProperties })
      if (error) {
        message.error(error)
        return false
      }
      const query = buildPortraitQuery(draft)
      dispatch.userPortraitAnalysisModel.updateItem({ loading: true })
      try {
        const { data, code, msg } = await queryPortraitAnalysis(query)
        if (code === 200 && data) {
          dispatch.userPortraitAnalysisModel.updateItem({
            result: data,
            querySnapshot: query,
            queryDraftSnapshot: JSON.parse(JSON.stringify(draft)),
            updateTime: new Date(),
            loading: false,
          })
          return true
        }
        message.error(msg || '画像查询失败')
        return false
      } catch (err) {
        console.warn(err)
        return false
      } finally {
        dispatch.userPortraitAnalysisModel.updateItem({ loading: false })
      }
    },
    async loadReport(payload: { reportId: string }): Promise<boolean> {
      try {
        const { data, code, msg } = await getPortraitReportDetail({ reportId: payload.reportId })
        if (code === 200 && data) {
          const mappedDraft = requestToDraft(data.request)
          dispatch.userPortraitAnalysisModel.updateItem({
            draft: mappedDraft,
            result: data.result,
            querySnapshot: data.request,
            queryDraftSnapshot: JSON.parse(JSON.stringify(mappedDraft)),
            updateTime: new Date(data.dataAsOf || data.result?.updateTime || Date.now()),
            activeReportId: data.reportId,
            activeReportName: data.name,
            activeReportDataAsOf: data.dataAsOf,
            features: [],
          })
          return true
        }
        message.error(msg || '报告加载失败，可能不存在或无权限')
        return false
      } catch (error) {
        console.warn(error)
        return false
      }
    },
    async applyTemplateById(
      payload: { templateId: string; mode: 'ADD' | 'REPLACE'; autoQuery?: boolean },
      rootState,
    ): Promise<boolean> {
      try {
        const { data, code, msg } = await getPortraitTemplateDetail({ templateId: payload.templateId })
        if (code !== 200 || !data) {
          message.error(msg || '画像模版加载失败')
          return false
        }
        const cfg = data.config || { dimensions: [] }
        const draft = rootState.userPortraitAnalysisModel.draft
        const merged = mergeTemplateDimensions(draft.dimensions, cfg.dimensions || [], payload.mode)
        if (merged.error) {
          message.error(merged.error)
          return false
        }
        const nextDraft: IPortraitDraft = payload.mode === 'REPLACE'
          ? {
            ...draft,
            dimensions: merged.dimensions,
            ...(cfg.enableTgi !== undefined ? { enableTgi: cfg.enableTgi } : {}),
            ...(cfg.sampleRate !== undefined ? { sampleRate: cfg.sampleRate } : {}),
            ...(cfg.tgiBaseline ? { tgiBaseline: cfg.tgiBaseline } : {}),
            ...(cfg.profileAsOf ? { profileAsOf: cfg.profileAsOf } : {}),
          }
          : { ...draft, dimensions: merged.dimensions }
        dispatch.userPortraitAnalysisModel.replaceDraft(nextDraft)
        if (payload.autoQuery && isAudienceDraftReady(nextDraft.target)) {
          return await dispatch.userPortraitAnalysisModel.submitQuery()
        }
        return true
      } catch (error) {
        console.warn(error)
        return false
      }
    },
  }),
})

export default userPortraitAnalysisModel
