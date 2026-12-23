import React, { useEffect, useState } from 'react'
import { Alert, Form, Input, Modal, Radio, message } from 'antd'
import type { IPortraitAudienceRule, IPortraitSegmentItem, PortraitScope } from '@probe-x/shared-types/src'
import { createPortraitSegment } from '../../services'
import { getRuleReadinessError } from '../rule-readiness'
import { formatRuleSummaryLines } from '../SegmentSelectorModal'
import * as styles from './styles.module.scss'

export interface ISaveSegmentModalProps {
  open: boolean
  initialRule?: IPortraitAudienceRule
  defaultName?: string
  onCancel: () => void
  onSuccess?: (segment: IPortraitSegmentItem) => void
}

interface ISaveSegmentFormValues {
  name: string
  description?: string
  scope: PortraitScope
}

export function SaveSegmentModal(props: ISaveSegmentModalProps) {
  const { open, initialRule, defaultName, onCancel, onSuccess } = props
  const [form] = Form.useForm<ISaveSegmentFormValues>()
  const [saving, setSaving] = useState(false)

  const groups = Array.isArray(initialRule?.conditionGroups) ? initialRule.conditionGroups : []
  const totalConditions = groups.reduce((sum, g) => sum + (Array.isArray(g.conditions) ? g.conditions.length : 0), 0)
  const ruleReadinessError = getRuleReadinessError(initialRule)
  const isRuleValid = Boolean(initialRule) && ruleReadinessError === null

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        name: defaultName || '',
        description: '',
        scope: 'PERSONAL',
      })
    }
  }, [open, defaultName, form])

  const handleOk = async () => {
    if (!isRuleValid || !initialRule || saving) return
    try {
      const values = await form.validateFields()
      const name = String(values.name || '').trim()
      if (!name) {
        message.warning('请输入分群名称')
        return
      }
      setSaving(true)
      const res = await createPortraitSegment({
        name,
        description: values.description?.trim() || undefined,
        scope: values.scope,
        rule: initialRule,
      })
      if (res.code === 200 && res.data) {
        message.success('分群已保存')
        onSuccess?.(res.data)
        onCancel()
      } else {
        message.error(res.msg || '保存分群失败')
      }
    } catch (err) {
      console.warn(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="保存为分群"
      open={open}
      onCancel={onCancel}
      onOk={() => void handleOk()}
      confirmLoading={saving}
      okText="保存并计算"
      cancelText="取消"
      okButtonProps={{ disabled: !isRuleValid, htmlType: 'button' }}
      cancelButtonProps={{ htmlType: 'button' }}
      destroyOnClose
    >
      <div className={styles.container}>
        <Form<ISaveSegmentFormValues>
          form={form}
          layout="vertical"
          initialValues={{ name: defaultName || '', description: '', scope: 'PERSONAL' }}
        >
          <Form.Item
            label="名称"
            name="name"
            rules={[{ required: true, whitespace: true, message: '请输入分群名称' }]}
          >
            <Input maxLength={200} placeholder="请输入分群名称" aria-label="分群名称" />
          </Form.Item>
          <Form.Item label="描述" name="description">
            <Input.TextArea rows={2} maxLength={500} placeholder="选填，补充分群业务含义" aria-label="分群描述" />
          </Form.Item>
          <Form.Item label="可见范围" name="scope">
            <Radio.Group
              aria-label="可见范围"
              options={[
                { value: 'PERSONAL', label: '个人（仅自己可见）' },
                { value: 'PUBLIC', label: '公开（其他用户可使用）' },
              ]}
            />
          </Form.Item>
        </Form>
        <div className={styles.ruleBox}>
          {isRuleValid ? (
            <>
              <div className={styles.ruleSummaryText}>
                {`规则包含 ${totalConditions} 个条件，${groups.length} 个条件组`}
              </div>
              <div className={styles.ruleLines}>
                {initialRule
                  ? formatRuleSummaryLines(initialRule).slice(0, 8).map((line, index) => (
                    <div key={`save_rule_${index}`}>{line}</div>
                  ))
                  : null}
              </div>
            </>
          ) : (
            <Alert
              type="error"
              showIcon
              message={ruleReadinessError || '当前规则为空，请先在人群或特征组合中配置条件后再保存为分群'}
            />
          )}
        </div>
        <div className={styles.tipText}>保存时会立即计算并物化分群成员，可能需要数秒</div>
      </div>
    </Modal>
  )
}

export default SaveSegmentModal
