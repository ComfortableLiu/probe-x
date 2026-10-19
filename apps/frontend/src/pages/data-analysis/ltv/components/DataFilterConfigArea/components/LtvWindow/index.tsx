import React, { memo, useCallback, useMemo, useState } from "react"
import { Button, Checkbox, InputNumber, Radio, Tag } from "antd"
import { useQuery, useRouter } from "@/hooks"
import { IQuery, LtvWindowMode } from "@pages/data-analysis/ltv/type"
import * as styles from "./styles.module.scss"

const PRESET_WINDOWS = [0, 1, 2, 3, 7, 14, 30]

function getWindowLabel(day: number) {
  return day === 0 ? '当日' : `${day}天`
}

function createAllWindows(maxDay: number) {
  return Array.from({ length: maxDay + 1 }, (_, day) => day)
}

function isContinuousWindows(windows: number[]) {
  return windows.length > 0 && [...windows].sort((a, b) => a - b).every((day, index) => day === index)
}

function LtvWindow() {

  const {
    ltvWindows = [],
    windowMode,
  } = useQuery<IQuery>()

  const {
    refresh,
  } = useRouter()

  const [customValue, setCustomValue] = useState<number | null>(null)

  // 未记录模式时通过数组是否从 0 开始连续推断，兼容已有快照
  const currentMode = windowMode || (isContinuousWindows(ltvWindows) ? 'all' : 'key')
  const maxWindow = ltvWindows.length ? Math.max(...ltvWindows) : 30
  const customWindows = useMemo(() => ltvWindows.filter(day => !PRESET_WINDOWS.includes(day)), [ltvWindows])

  // 写回 URL：去重并升序排列
  const updateWindows = useCallback((windows: number[]) => {
    refresh({
      ltvWindows: [...new Set(windows)].sort((a, b) => a - b),
    }, true)
  }, [refresh])

  const handleModeChange = useCallback((mode: LtvWindowMode) => {
    refresh({
      windowMode: mode,
      ...(mode === 'all' ? { ltvWindows: createAllWindows(maxWindow) } : {}),
    }, true)
  }, [maxWindow, refresh])

  const togglePreset = useCallback((day: number, checked: boolean) => {
    updateWindows(checked
      ? [...ltvWindows, day]
      : ltvWindows.filter(item => item !== day))
  }, [ltvWindows, updateWindows])

  const addCustom = useCallback(() => {
    if (customValue === null) return
    updateWindows([...ltvWindows, customValue])
    setCustomValue(null)
  }, [customValue, ltvWindows, updateWindows])

  return (
    <div className={styles.container}>
      <Radio.Group
        value={currentMode}
        onChange={event => handleModeChange(event.target.value)}
        options={[{
          label: '全部窗口',
          value: 'all',
        }, {
          label: '关键窗口',
          value: 'key',
        }]}
      />
      {currentMode === 'all' ? (
        <div className={styles.allWindow}>
          <span>统计初始事件后</span>
          <InputNumber
            min={0}
            max={365}
            precision={0}
            value={maxWindow}
            onChange={value => {
              if (value !== null) updateWindows(createAllWindows(value))
            }}
          />
          <span>天内的全部窗口（0 表示当日）</span>
        </div>
      ) : (
        <>
          <div className={styles.presetList}>
            {PRESET_WINDOWS.map(day => (
              <Checkbox
                key={day}
                checked={ltvWindows.includes(day)}
                onChange={event => togglePreset(day, event.target.checked)}
              >
                {getWindowLabel(day)}
              </Checkbox>
            ))}
          </div>
          <div className={styles.customArea}>
            <InputNumber
              min={0}
              max={365}
              precision={0}
              placeholder="自定义天数"
              value={customValue}
              onChange={value => setCustomValue(value)}
            />
            <Button onClick={addCustom}>添加</Button>
            {customWindows.map(day => (
              <Tag
                key={day}
                closable
                onClose={() => updateWindows(ltvWindows.filter(item => item !== day))}
              >
                {getWindowLabel(day)}
              </Tag>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default memo(LtvWindow)
