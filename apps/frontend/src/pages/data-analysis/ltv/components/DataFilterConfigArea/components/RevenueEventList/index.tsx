import React, { memo, useCallback, useMemo } from "react"
import { Button, InputNumber, Select, Tooltip } from "antd"
import { Delete, Plus } from "@icon-park/react"
import { useModel, useQuery, useRouter } from "@/hooks"
import { IPointState } from "@/store/models/point/type"
import { IEventAnalysisInfo, ILtvRevenueEvent, MetaPropertyType, Metrics } from "@probe-x/shared-types/src"
import EventItem from "@pages/data-analysis/components/EventItem"
import { IQuery } from "@pages/data-analysis/ltv/type"
import * as styles from "./styles.module.scss"

function RevenueEventList() {

  const {
    revenueEvents = [],
  } = useQuery<IQuery>()

  const {
    propertyList = [],
  } = useModel<IPointState>('pointModel')

  const {
    refresh,
  } = useRouter()

  // 当前 pointModel 没有事件-属性关系数据，列出全部数值型属性供选择
  const propertyOptions = useMemo(() => propertyList
    .filter(property => property.propertyType === MetaPropertyType.NUMBER || property.propertyType === MetaPropertyType.FLOAT)
    .map(property => ({
      label: property.propertyName,
      value: property.propertyName,
    })), [propertyList])

  const updateEvents = useCallback((events: ILtvRevenueEvent[]) => {
    refresh({
      revenueEvents: events,
    }, true)
  }, [refresh])

  const updateEvent = useCallback((index: number, value: Partial<ILtvRevenueEvent>) => {
    updateEvents(revenueEvents.map((event, eventIndex) => eventIndex === index ? {
      ...event,
      ...value,
    } : event))
  }, [revenueEvents, updateEvents])

  const handleEventChange = useCallback((index: number, value: IEventAnalysisInfo) => {
    updateEvent(index, {
      eventName: value?.eventName || '',
      filters: value?.filters,
    })
  }, [updateEvent])

  const addEvent = useCallback(() => {
    updateEvents([...revenueEvents, {
      eventName: '',
      valueProperty: '',
      coefficient: 1,
      filters: [],
    }])
  }, [revenueEvents, updateEvents])

  const removeEvent = useCallback((index: number) => {
    updateEvents(revenueEvents.filter((_, eventIndex) => eventIndex !== index))
  }, [revenueEvents, updateEvents])

  return (
    <div className={styles.container}>
      {revenueEvents.map((event, index) => (
        <div className={styles.revenueItem} key={index}>
          <EventItem
            singleMode
            showFilter
            showMetric={false}
            eventInfo={{ ...event, metrics: Metrics.COUNT }}
            index={index}
            onChange={value => handleEventChange(index, value)}
          />
          <div className={styles.config}>
            <span>金额属性</span>
            <Select
              showSearch
              optionFilterProp="label"
              className={styles.propertySelect}
              placeholder="选择数值型金额属性"
              options={propertyOptions}
              value={event.valueProperty || undefined}
              onChange={valueProperty => updateEvent(index, { valueProperty })}
            />
            <Tooltip title="利润比例">
              <span>营收系数</span>
            </Tooltip>
            <InputNumber
              className={styles.coefficientInput}
              min={0.01}
              max={1}
              step={0.1}
              value={event.coefficient ?? 1}
              onChange={coefficient => updateEvent(index, { coefficient: coefficient ?? 1 })}
            />
            <Button
              type="text"
              danger
              onClick={() => removeEvent(index)}
            >
              <Delete theme="outline" size="14" fill="currentColor" />
              删除
            </Button>
          </div>
        </div>
      ))}
      <Button
        type="dashed"
        className={styles.addButton}
        onClick={addEvent}
      >
        <Plus theme="outline" size="14" fill="currentColor" />
        添加营收事件
      </Button>
    </div>
  )
}

export default memo(RevenueEventList)
