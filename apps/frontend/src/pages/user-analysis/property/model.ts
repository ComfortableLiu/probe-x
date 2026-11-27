import { createModel } from '@rematch/core'
import { message } from 'antd'
import { RootModel } from '@/store/models'
import { getParamsOrQuery } from '@utils/router'
import { getUserPropertyList, submitQueryTask } from './services'
import { IQuery, IUserPropertyAnalysisState } from './type'
import { normalizeUserPropertyQuery, validateUserPropertyQuery } from './utils'

const initState: IUserPropertyAnalysisState = {
  propertyList: [],
  propertyListLoading: false,
  loading: false,
}

const userPropertyAnalysisModel = createModel<RootModel>()({
  name: 'userPropertyAnalysisModel',
  state: initState,
  reducers: {
    updateItem(state, payload: Partial<IUserPropertyAnalysisState>) {
      return { ...state, ...payload }
    },
  },
  effects: dispatch => ({
    async loadPropertyList() {
      dispatch.userPropertyAnalysisModel.updateItem({ propertyListLoading: true })
      try {
        const { data, code, msg } = await getUserPropertyList()
        if (code !== 200) {
          message.error(msg || '用户属性加载失败')
          return
        }
        dispatch.userPropertyAnalysisModel.updateItem({ propertyList: data || [] })
      } catch (error) {
        console.warn(error)
      } finally {
        dispatch.userPropertyAnalysisModel.updateItem({ propertyListLoading: false })
      }
    },
    async checkQueryParams(_: void, rootState) {
      const query = normalizeUserPropertyQuery(getParamsOrQuery<IQuery>())
      return validateUserPropertyQuery(query, rootState.userPropertyAnalysisModel.propertyList)
    },
    async submitQuery() {
      dispatch.userPropertyAnalysisModel.updateItem({ loading: true })
      try {
        const query = normalizeUserPropertyQuery(getParamsOrQuery<IQuery>())
        const { data, code, msg } = await submitQueryTask(query)
        if (code !== 200 || !data) {
          message.error(msg || '查询失败')
          return
        }
        dispatch.userPropertyAnalysisModel.updateItem({
          data,
          updateTime: new Date(),
          querySnapshot: query,
        })
      } catch (error) {
        console.warn(error)
      } finally {
        dispatch.userPropertyAnalysisModel.updateItem({ loading: false })
      }
    },
  }),
})

export default userPropertyAnalysisModel
