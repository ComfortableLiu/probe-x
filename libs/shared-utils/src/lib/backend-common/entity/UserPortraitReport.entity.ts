import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'

/**
 * 用户群画像分析报告实体
 * 保存一次画像查询的请求、结果快照与人群快照，供报告回看和重算
 */
@Entity('user_portrait_report', {
  comment: '用户群画像报告表：保存画像查询请求与结果快照',
})
@Index(['reportId'], { unique: true })
@Index(['isDeleted', 'scope'])
@Index(['creatorId', 'isDeleted'])
export class UserPortraitReportEntity {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'id', comment: '主键ID' })
  id?: number

  @Column({ type: 'varchar', length: 64, name: 'report_id', comment: '报告业务ID' })
  reportId?: string

  @Column({ type: 'varchar', length: 200, name: 'name', comment: '报告名称' })
  name?: string

  @Column({ type: 'varchar', length: 500, name: 'description', nullable: true, comment: '报告描述' })
  description?: string | null

  @Column({ type: 'json', name: 'request_json', comment: '画像查询请求JSON（IPortraitQueryReq）' })
  requestJson?: Record<string, unknown>

  @Column({ type: 'json', name: 'result_json', comment: '画像查询结果JSON（IPortraitQueryRes）' })
  resultJson?: Record<string, unknown>

  @Column({ type: 'json', name: 'crowd_snapshot_json', nullable: true, comment: '人群来源快照JSON' })
  crowdSnapshotJson?: Record<string, unknown> | null

  @Column({ type: 'varchar', length: 20, name: 'scope', default: 'PERSONAL', comment: '可见范围: PERSONAL-个人, PUBLIC-公共' })
  scope?: 'PERSONAL' | 'PUBLIC'

  @Column({ type: 'int', name: 'creator_id', comment: '创建者用户ID' })
  creatorId?: number

  @Column({ type: 'varchar', length: 100, name: 'creator_name', comment: '创建者用户名' })
  creatorName?: string

  @Column({ type: 'boolean', name: 'is_deleted', default: false, comment: '是否已删除（软删除）' })
  isDeleted?: boolean

  @Column({ type: 'datetime', precision: 3, name: 'data_as_of', comment: '报告数据截止日期' })
  dataAsOf?: Date

  @CreateDateColumn({
    name: 'create_time',
    comment: '创建时间',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  createTime?: Date

  @UpdateDateColumn({
    name: 'update_time',
    comment: '更新时间',
    type: 'datetime',
    precision: 3,
    default: () => 'CURRENT_TIMESTAMP(3)',
  })
  updateTime?: Date
}
