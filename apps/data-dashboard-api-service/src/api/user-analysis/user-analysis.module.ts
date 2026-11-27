import { Module } from '@nestjs/common'
import { ClickHouseModule } from "@probe-x/shared-utils/src/lib/backend-common"
import { UserAnalysisController } from './user-analysis.controller'
import { UserPropertyAnalysisService } from './user-property-analysis.service'

@Module({
  imports: [ClickHouseModule],
  controllers: [UserAnalysisController],
  providers: [UserPropertyAnalysisService],
  exports: [UserPropertyAnalysisService],
})
export class UserAnalysisModule {
}
