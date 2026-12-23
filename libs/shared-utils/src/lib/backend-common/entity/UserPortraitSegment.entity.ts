import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'

/**
 * 用户群画像分群实体
 * 持久化画像分析保存的分群规则与最近一次成员快照元数据，成员明细存 ClickHouse
 */
@Entity('user_portrait_segment', {
  comment: '用户群画像分群表：保存圈人规则、计算状态与当前成员快照元数据',
})
@Index(['segmentId'], { unique: true })
@Index(['isDeleted', 'scope'])
@Index(['creatorId', 'isDeleted'])
@Index(['status'])
export class UserPortraitSegmentEntity {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'id', comment: '主键ID' })
  id?: number

  @Column({ type: 'varchar', length: 64, name: 'segment_id', comment: '分群业务ID' })
  segmentId?: string

  @Column({ type: 'varchar', length: 200, name: 'name', comment: '分群名称' })
  name?: string

  @Column({ type: 'varchar', length: 500, name: 'description', nullable: true, comment: '分群描述' })
  description?: string | null

  @Column({ type: 'varchar', length: 64, name: 'app_id', nullable: true, comment: '应用ID' })
  appId?: string | null

  @Column({ type: 'json', name: 'rule_json', comment: '圈人规则JSON（IPortraitAudienceRule）' })
  ruleJson?: Record<string, unknown>

  @Column({ type: 'varchar', length: 20, name: 'scope', default: 'PERSONAL', comment: '可见范围: PERSONAL-个人, PUBLIC-公共' })
  scope?: 'PERSONAL' | 'PUBLIC'

  @Column({ type: 'varchar', length: 20, name: 'status', default: 'READY', comment: '计算状态: READY-就绪, CALCULATING-计算中, FAILED-失败' })
  status?: 'READY' | 'CALCULATING' | 'FAILED'

  @Column({ type: 'bigint', name: 'total_users', default: 0, comment: '分群用户总数' })
  totalUsers?: number

  @Column({ type: 'varchar', length: 64, name: 'snapshot_id', nullable: true, comment: '当前生效成员快照ID' })
  snapshotId?: string | null

  @Column({ type: 'date', name: 'data_end_date', nullable: true, comment: '数据截止日期' })
  dataEndDate?: string | null

  @Column({ type: 'datetime', precision: 3, name: 'calculated_at', nullable: true, comment: '最近计算完成时间' })
  calculatedAt?: Date | null

  @Column({ type: 'text', name: 'last_error', nullable: true, comment: '最近计算失败原因' })
  lastError?: string | null

  @Column({ type: 'int', name: 'creator_id', comment: '创建者用户ID' })
  creatorId?: number

  @Column({ type: 'varchar', length: 100, name: 'creator_name', comment: '创建者用户名' })
  creatorName?: string

  @Column({ type: 'boolean', name: 'is_deleted', default: false, comment: '是否已删除（软删除）' })
  isDeleted?: boolean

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
