import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { BullModule } from '@nestjs/bullmq'
import {
  ClickHouseModule,
  DataAnalysisAccessStatsEntity,
  DataAnalysisExportLogEntity,
  DataAnalysisQueryStatsEntity,
  DataAnalysisTaskLogEntity,
  MetaPropertyEntity,
  MinIOModule,
  UserPortraitReportEntity,
  UserPortraitSegmentEntity,
  UserPortraitTemplateEntity,
} from '@probe-x/shared-utils/src/lib/backend-common'
import { UserPropertyAnalysisService } from '../user-property-analysis.service'
import { DataAnalysisRecordService } from '../../data-analysis/record.service'
import { PortraitMetadataService } from './metadata.service'
import { UserPortraitAudienceService } from './audience.service'
import { UserPortraitSegmentService } from './segment.service'
import { UserPortraitService } from './user-portrait.service'
import { UserPortraitTemplateService } from './portrait-template.service'
import { UserPortraitReportService } from './portrait-report.service'
import { UserPortraitExportService } from './portrait-export.service'
import { UserPortraitDownloadProcessor } from './portrait-download.processor'
import { UserPortraitController } from './user-portrait.controller'
import { PORTRAIT_DOWNLOAD_QUEUE } from './portrait-export-workbook'

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserPortraitSegmentEntity,
      UserPortraitTemplateEntity,
      UserPortraitReportEntity,
      MetaPropertyEntity,
      DataAnalysisTaskLogEntity,
      DataAnalysisQueryStatsEntity,
      DataAnalysisExportLogEntity,
      DataAnalysisAccessStatsEntity,
    ]),
    ClickHouseModule,
    MinIOModule,
    BullModule.registerQueue({ name: PORTRAIT_DOWNLOAD_QUEUE }),
  ],
  controllers: [UserPortraitController],
  providers: [
    UserPropertyAnalysisService,
    PortraitMetadataService,
    UserPortraitAudienceService,
    UserPortraitSegmentService,
    UserPortraitService,
    UserPortraitTemplateService,
    UserPortraitReportService,
    UserPortraitExportService,
    UserPortraitDownloadProcessor,
    DataAnalysisRecordService,
  ],
  exports: [UserPortraitService],
})
export class UserPortraitModule {}
