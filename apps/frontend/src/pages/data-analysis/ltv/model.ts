import { createModel } from "@rematch/core"
import { RootModel } from "@/store/models"
import { getParamsOrQuery } from "@utils/router"
import { isEmpty } from "@probe-x/shared-utils/src"
import { message } from "antd"
import { IAttributionAnalysisFilter, ILtvAnalysisReq } from "@probe-x/shared-types/src"
import { IDataAnalysisLtvState, IQuery } from "@pages/data-analysis/ltv/type"
import { queryDownloadTask, submitDownloadTask, submitQueryTask } from "@pages/data-analysis/ltv/services"

const initState: IDataAnalysisLtvState = {}

// 筛选项是否未填写完整（事件筛选与全局筛选共用）
function isFilterIncomplete(filter: IAttributionAnalysisFilter) {
  return !filter.propertyName || !filter.propertyType || !filter.compareType || isEmpty(filter.propertyValue) || (Array.isArray(filter.propertyValue) && (filter.propertyValue.length === 0 || filter.propertyValue.some(item => isEmpty(item))))
}

// windowMode 仅用于控制页面展示，不属于后端查询入参
function buildRequest(query: IQuery) {
  const requestQuery = { ...query }
  delete requestQuery.windowMode
  return requestQuery as ILtvAnalysisReq
}

const dataAnalysisLtvModel = createModel<RootModel>()({
  name: 'dataAnalysisLtvModel',
  state: initState,
  reducers: {
    updateItem(state, payload) {
      return {
        ...state,
        ...payload,
      }
    },
  },
  effects: (dispatch) => ({
    async init() {
      await Promise.all([
        dispatch.pointModel.getEventList(),
        dispatch.pointModel.getPropertyList(),
      ])
    },
    // 校验query中的选项
    async checkQueryParams() {
      const {
        initialEvent,
        revenueEvents,
        timeRange,
        ltvWindows,
        globalFilters,
      } = getParamsOrQuery<IQuery>()
      if (!initialEvent?.eventName) {
        return '请选择初始事件'
      }
      if (!revenueEvents?.length) {
        return '请至少添加一个营收事件'
      }
      if (revenueEvents.some(event => !event.eventName || !event.valueProperty)) {
        return '请完善营收事件及金额属性'
      }
      if (!ltvWindows?.length) {
        return '请选择 LTV 窗口'
      }
      if (ltvWindows.some(day => !Number.isInteger(day) || day < 0 || day > 365)) {
        return 'LTV 窗口需为0-365的整数'
      }
      if (!timeRange?.length) {
        return '请选择时间范围'
      }
      // 维度非必填，默认按「总体」统计

      if (initialEvent.filters?.some(isFilterIncomplete) || revenueEvents.some(event => event.filters?.some(isFilterIncomplete))) {
        return '请完善事件项'
      }

      if (globalFilters?.length && globalFilters.some(isFilterIncomplete)) {
        return '请完善全局筛选项'
      }
      return ''
    },
    // 提交查询数据
    async submitQuery() {
      try {
        const query = getParamsOrQuery<IQuery>()
        // checkQueryParams 通过后必填项已齐全，这里直接按完整入参提交
        const { data, code, msg } = await submitQueryTask(buildRequest(query))
        if (code !== 200) {
          message.error(msg || '查询失败')
          return
        }
        // 储存查询结果及本次查询参数快照（结果区按快照渲染，不实时跟随筛选配置）
        dispatch.dataAnalysisLtvModel.updateItem({
          data,
          updateTime: new Date(),
          querySnapshot: query,
        })
      } catch (error) {
        // 请求层已统一 toast 错误信息，这里兜底避免未捕获的 rejection
        console.warn(error)
      }
    },
    // 下载数据
    async downloadData() {
      try {
        const query = getParamsOrQuery<IQuery>()
        const { data, code, msg } = await submitDownloadTask(buildRequest(query))
        if (code !== 200 || !data?.taskId) {
          message.error(msg || '提交下载任务失败')
          return
        }
        return data.taskId
      } catch (error) {
        // 请求层已统一 toast 错误信息，这里兜底避免未捕获的 rejection
        console.warn(error)
      }
    },
    // 查询下载任务
    async queryDownloadTask({ taskId }: { taskId: string }) {
      try {
        if (!taskId) return null
        const { data, code, msg } = await queryDownloadTask({ taskId })

        if (code !== 200 || !data) {
          message.error(msg || '查询失败')
          return
        }
        return data
      } catch (error) {
        // 请求层已统一 toast 错误信息，这里兜底避免未捕获的 rejection
        console.warn(error)
      }
    },
  }),
})

export default dataAnalysisLtvModel
