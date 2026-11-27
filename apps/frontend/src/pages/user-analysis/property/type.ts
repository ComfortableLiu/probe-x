import {
  IUserPropertyAnalysisReq,
  IUserPropertyAnalysisRes,
  IUserPropertyListItem,
} from '@probe-x/shared-types/src'

export interface IUserPropertyAnalysisState {
  propertyList: IUserPropertyListItem[]
  propertyListLoading: boolean
  loading: boolean
  data?: IUserPropertyAnalysisRes
  updateTime?: Date
  querySnapshot?: IUserPropertyAnalysisReq
}

export type IQuery = IUserPropertyAnalysisReq
