import React, { memo, useCallback } from "react"
import { useQuery, useRouter } from "@/hooks"
import { IEventAnalysisInfo, Metrics } from "@probe-x/shared-types/src"
import EventItem from "@pages/data-analysis/components/EventItem"
import { IQuery } from "@pages/data-analysis/ltv/type"

function InitialEvent() {

  const {
    initialEvent,
  } = useQuery<IQuery>()

  const {
    refresh,
  } = useRouter()

  // EventItem 的值是 IEventAnalysisInfo（带 metrics），写回时转换为 LTV 的 {eventName, filters}
  const handleChange = useCallback((value: IEventAnalysisInfo) => {
    refresh({
      initialEvent: {
        eventName: value?.eventName || '',
        filters: value?.filters,
      },
    }, true)
  }, [refresh])

  return (
    <EventItem
      singleMode
      showFilter
      showMetric={false}
      eventInfo={initialEvent ? { ...initialEvent, metrics: Metrics.COUNT } : null}
      index={0}
      onChange={handleChange}
    />
  )
}

export default memo(InitialEvent)
