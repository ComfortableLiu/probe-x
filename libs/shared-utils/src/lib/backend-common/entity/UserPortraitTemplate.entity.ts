import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'

/**
 * 用户群画像分析模版实体
 * 保存维度组合、TGI 基线与抽样等展示/查询配置，不绑定具体人群
 */
@Entity('user_portrait_template', {
  comment: '用户群画像模版表：保存画像分析维度与展示配置模版',
})
@Index(['templateId'], { unique: true })
@Index(['isDeleted', 'scope'])
@Index(['creatorId', 'isDeleted'])
export class UserPortraitTemplateEntity {
  @PrimaryGeneratedColumn({ type: 'bigint', name: 'id', comment: '主键ID' })
  id?: number

  @Column({ type: 'varchar', length: 64, name: 'template_id', comment: '模版业务ID' })
  templateId?: string

  @Column({ type: 'varchar', length: 200, name: 'name', comment: '模版名称' })
  name?: string

  @Column({ type: 'varchar', length: 500, name: 'description', nullable: true, comment: '模版描述' })
  description?: string | null

  @Column({ type: 'json', name: 'config_json', comment: '模版配置JSON（IPortraitTemplateConfig）' })
  configJson?: Record<string, unknown>

  @Column({ type: 'varchar', length: 20, name: 'scope', default: 'PERSONAL', comment: '可见范围: PERSONAL-个人, PUBLIC-公共' })
  scope?: 'PERSONAL' | 'PUBLIC'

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
