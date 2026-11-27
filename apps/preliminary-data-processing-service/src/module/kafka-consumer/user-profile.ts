import { IAnalyticsUserRecord, IUserPropertyMetadataRecord, MetaPropertyType } from "@probe-x/shared-types/src"

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(?:Z|[+-](\d{2}):?(\d{2}))?)?$/

function isValidIsoDate(value: string): boolean {
  const matched = ISO_DATE_PATTERN.exec(value)
  if (!matched) return false
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, , timezoneHourText, timezoneMinuteText] = matched
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  if (year < 1 || month < 1 || month > 12) return false
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (day < 1 || day > daysInMonth) return false
  if (hourText !== undefined && Number(hourText) > 23) return false
  if (minuteText !== undefined && Number(minuteText) > 59) return false
  if (secondText !== undefined && Number(secondText) > 59) return false
  if (timezoneHourText !== undefined && Number(timezoneHourText) > 23) return false
  if (timezoneMinuteText !== undefined && Number(timezoneMinuteText) > 59) return false
  return !Number.isNaN(Date.parse(value))
}

export interface INormalizedUserProfile {
  user: IAnalyticsUserRecord
  metadata: IUserPropertyMetadataRecord[]
}

export function inferUserPropertyType(value: unknown): MetaPropertyType | null {
  if (typeof value === 'boolean') return MetaPropertyType.BOOLEAN
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    return Number.isInteger(value) ? MetaPropertyType.NUMBER : MetaPropertyType.FLOAT
  }
  if (typeof value === 'string') {
    if (isValidIsoDate(value)) {
      return MetaPropertyType.DATE
    }
    return MetaPropertyType.STRING
  }
  return null
}

function parseDate(value: Date | string, field: string): Date {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${field} must be a valid date`)
  }
  return date
}

export function normalizeUserProfile(record: IAnalyticsUserRecord): INormalizedUserProfile {
  if (!record.event_id || typeof record.event_id !== 'string') {
    throw new Error('event_id is required')
  }

  let source: Record<string, unknown>
  try {
    source = JSON.parse(record.profile_json)
  } catch (error) {
    throw new Error(`profile_json must be valid JSON: ${(error as Error).message}`)
  }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('profile_json must contain an object')
  }

  const rawUserId = source.user_id
  const hasValidUserId = (typeof rawUserId === 'string' && rawUserId.trim().length > 0) ||
    (typeof rawUserId === 'number' && Number.isFinite(rawUserId))
  if (!hasValidUserId) {
    throw new Error('profile user_id is required')
  }

  const updatedAt = parseDate(record.updated_at, 'updated_at')
  const receivedAt = parseDate(record.received_at, 'received_at')
  const normalizedProfile: Record<string, unknown> = Object.create(null)
  const metadata: IUserPropertyMetadataRecord[] = []
  const userId = String(rawUserId).trim()
  normalizedProfile.user_id = userId

  Object.entries(source).forEach(([propertyName, value]) => {
    if (propertyName === 'user_id') return
    if (value === null) {
      normalizedProfile[propertyName] = null
      return
    }

    const propertyType = inferUserPropertyType(value)
    if (!propertyType || !propertyName.trim()) return
    normalizedProfile[propertyName] = value
    metadata.push({
      app_id: record.app_id,
      property_name: propertyName,
      property_type: propertyType,
      last_seen_at: receivedAt,
    })
  })

  return {
    user: {
      ...record,
      user_id: userId,
      profile_json: JSON.stringify(normalizedProfile),
      updated_at: updatedAt,
      received_at: receivedAt,
    },
    metadata,
  }
}
