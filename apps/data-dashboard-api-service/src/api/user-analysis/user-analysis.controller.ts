import { Body, Controller, Get, Post, Query } from '@nestjs/common'
import {
  IUserPropertyAnalysisReq,
  IUserPropertyAnalysisRes,
  IUserPropertyListItem,
} from "@probe-x/shared-types/src"
import { RequirePermissions } from '../../guard/permission.guard'
import { UserPropertyAnalysisService } from './user-property-analysis.service'

@Controller('/user-analysis')
export class UserAnalysisController {
  constructor(private readonly userPropertyAnalysisService: UserPropertyAnalysisService) {
  }

  @Get('/property/list/simple')
  @RequirePermissions('data:analysis:view')
  getUserPropertyList(@Query('appId') appId?: string): Promise<IUserPropertyListItem[]> {
    return this.userPropertyAnalysisService.getUserPropertyList(appId || undefined)
  }

  @Post('/property/query')
  @RequirePermissions('data:analysis:view')
  queryUserProperty(@Body() data: IUserPropertyAnalysisReq): Promise<IUserPropertyAnalysisRes> {
    return this.userPropertyAnalysisService.query(data)
  }
}
