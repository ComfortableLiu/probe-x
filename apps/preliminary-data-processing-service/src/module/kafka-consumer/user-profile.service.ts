import { Injectable } from '@nestjs/common'
import { IAnalyticsUserRecord } from "@probe-x/shared-types/src"
import { ClickHouseService } from "@probe-x/shared-utils/src/lib/backend-common"
import { normalizeUserProfile } from './user-profile'

@Injectable()
export class UserProfileService {
  constructor(private readonly clickhouseService: ClickHouseService) {
  }

  async handle(record: IAnalyticsUserRecord): Promise<void> {
    const { user, metadata } = normalizeUserProfile(record)
    await this.clickhouseService.insert('users', [user])
    if (metadata.length > 0) {
      await this.clickhouseService.insert('user_property_meta', metadata)
    }
  }
}
