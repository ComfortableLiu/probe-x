import { MetaPropertyType } from "../../entity"

export interface IAnalyticsUserRecord {
  event_id: string
  app_id: string
  web_site: string
  user_id: string
  profile_json: string
  updated_at: Date | string
  received_at: Date | string
}

export interface IUserPropertyMetadataRecord {
  app_id: string
  property_name: string
  property_type: MetaPropertyType
  last_seen_at: Date | string
}
