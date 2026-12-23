import { Models } from "@rematch/core"
import { appModel } from "./app/model"
import { userModel } from "./user/model"
import { staticModel } from "@/store/models/static/model"
import { pointModel } from "@/store/models/point/model"

import pointManageEventModel from "@pages/point-manage/event/model"
import pointManagePropertyModel from "@pages/point-manage/property/model"
import pointManageSpmModel from "@pages/point-manage/spm/model"
import pointManageScmModel from "@pages/point-manage/scm/model"
import pointManageUtmModel from "@pages/point-manage/utm/model"
import pointManageBasicCodingModel from "@pages/point-manage/basic-coding/model"

import dataAnalysisEventModel from "@pages/data-analysis/event/model"
import dataAnalysisFunnelModel from "@pages/data-analysis/funnel/model"
import dataAnalysisRetentionModel from "@pages/data-analysis/retention/model"
import dataAnalysisLtvModel from "@pages/data-analysis/ltv/model"
import dataAnalysisUserPathModel from "@pages/data-analysis/user-path/model"
import dataAnalysisAttributionModel from "@pages/data-analysis/attribution/model"
import dataAnalysisUtmModel from "@pages/data-analysis/utm/model"
import dataAnalysisSqlModel from "@pages/data-analysis/sql/model"
import userPropertyAnalysisModel from "@pages/user-analysis/property/model"
import userPortraitAnalysisModel from "@pages/user-analysis/portrait/model"

import systemDataAnalysisModel from "@pages/system-data/analysis/model"
import computingNodeModel from "@pages/system-data/computing-node/model"
import systemDataMetaModel from "@pages/system-data/meta/model"
import systemDataOverviewModel from "@pages/system-data/overview/model"
import systemDataAlertModel from "@pages/system-data/alert/model"

import systemConfigUserManageModel from "@pages/system-config/user/model"
import systemConfigRoleManageModel from "@pages/system-config/role/model"
import systemConfigSystemManageModel from "@pages/system-config/system/model"
import systemConfigGeneralModel from "@pages/system-config/general/model"
import systemConfigAuditLogModel from "@pages/system-config/audit-log/model"

import homepageModel from "@pages/homepage/model"

export interface RootModel extends Models<RootModel> {
  appModel: typeof appModel
  userModel: typeof userModel
  staticModel: typeof staticModel
  pointModel: typeof pointModel

  // 首页看板
  homepageModel: typeof homepageModel

  // 埋点管理
  pointManageEventModel: typeof pointManageEventModel
  pointManagePropertyModel: typeof pointManagePropertyModel
  pointManageSpmModel: typeof pointManageSpmModel
  pointManageScmModel: typeof pointManageScmModel
  pointManageUtmModel: typeof pointManageUtmModel
  pointManageBasicCodingModel: typeof pointManageBasicCodingModel

  // 数据分析
  dataAnalysisEventModel: typeof dataAnalysisEventModel
  dataAnalysisFunnelModel: typeof dataAnalysisFunnelModel
  dataAnalysisRetentionModel: typeof dataAnalysisRetentionModel
  dataAnalysisLtvModel: typeof dataAnalysisLtvModel
  dataAnalysisUserPathModel: typeof dataAnalysisUserPathModel
  dataAnalysisAttributionModel: typeof dataAnalysisAttributionModel
  dataAnalysisUtmModel: typeof dataAnalysisUtmModel
  dataAnalysisSqlModel: typeof dataAnalysisSqlModel
  userPropertyAnalysisModel: typeof userPropertyAnalysisModel
  userPortraitAnalysisModel: typeof userPortraitAnalysisModel

  // 系统数据
  computingNodeModel: typeof computingNodeModel
  systemDataMetaModel: typeof systemDataMetaModel
  systemDataOverviewModel: typeof systemDataOverviewModel
  systemDataAnalysisModel: typeof systemDataAnalysisModel
  systemDataAlertModel: typeof systemDataAlertModel

  // 系统配置
  systemConfigUserManageModel: typeof systemConfigUserManageModel
  systemConfigRoleManageModel: typeof systemConfigRoleManageModel
  systemConfigSystemManageModel: typeof systemConfigSystemManageModel
  systemConfigGeneralModel: typeof systemConfigGeneralModel
  systemConfigAuditLogModel: typeof systemConfigAuditLogModel
}

export const models: RootModel = {
  appModel,
  userModel,
  staticModel,
  pointModel,
  homepageModel,
  pointManageEventModel,
  pointManagePropertyModel,
  pointManageSpmModel,
  pointManageScmModel,
  pointManageUtmModel,
  pointManageBasicCodingModel,
  dataAnalysisEventModel,
  dataAnalysisFunnelModel,
  dataAnalysisRetentionModel,
  dataAnalysisLtvModel,
  dataAnalysisUserPathModel,
  dataAnalysisAttributionModel,
  dataAnalysisUtmModel,
  dataAnalysisSqlModel,
  userPropertyAnalysisModel,
  userPortraitAnalysisModel,
  computingNodeModel,
  systemDataMetaModel,
  systemDataOverviewModel,
  systemDataAnalysisModel,
  systemDataAlertModel,
  systemConfigUserManageModel,
  systemConfigRoleManageModel,
  systemConfigSystemManageModel,
  systemConfigGeneralModel,
  systemConfigAuditLogModel,
}
