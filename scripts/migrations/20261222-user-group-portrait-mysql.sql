-- 用户群画像分析：分群、模版与报告表
CREATE DATABASE IF NOT EXISTS probe_x DEFAULT CHARACTER SET utf8mb4;
USE probe_x;

-- ==================== 用户群画像分群表 ====================
CREATE TABLE IF NOT EXISTS `user_portrait_segment` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID',
  `segment_id` VARCHAR(64) NOT NULL COMMENT '分群业务ID',
  `name` VARCHAR(200) NOT NULL COMMENT '分群名称',
  `description` VARCHAR(500) NULL COMMENT '分群描述',
  `app_id` VARCHAR(64) NULL COMMENT '应用ID',
  `rule_json` JSON NOT NULL COMMENT '圈人规则JSON（IPortraitAudienceRule）',
  `scope` VARCHAR(20) NOT NULL DEFAULT 'PERSONAL' COMMENT '可见范围: PERSONAL-个人, PUBLIC-公共',
  `status` VARCHAR(20) NOT NULL DEFAULT 'READY' COMMENT '计算状态: READY-就绪, CALCULATING-计算中, FAILED-失败',
  `total_users` BIGINT NOT NULL DEFAULT 0 COMMENT '分群用户总数',
  `snapshot_id` VARCHAR(64) NULL COMMENT '当前生效成员快照ID',
  `data_end_date` DATE NULL COMMENT '数据截止日期',
  `calculated_at` DATETIME(3) NULL COMMENT '最近计算完成时间',
  `last_error` TEXT NULL COMMENT '最近计算失败原因',
  `creator_id` INT NOT NULL COMMENT '创建者用户ID',
  `creator_name` VARCHAR(100) NOT NULL COMMENT '创建者用户名',
  `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '是否已删除（软删除）',
  `create_time` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `update_time` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY `uk_portrait_segment_segment_id` (`segment_id`),
  INDEX `idx_portrait_segment_scope_deleted` (`is_deleted`, `scope`),
  INDEX `idx_portrait_segment_creator_deleted` (`creator_id`, `is_deleted`),
  INDEX `idx_portrait_segment_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户群画像分群表：保存圈人规则、计算状态与当前成员快照元数据';

-- ==================== 用户群画像模版表 ====================
CREATE TABLE IF NOT EXISTS `user_portrait_template` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID',
  `template_id` VARCHAR(64) NOT NULL COMMENT '模版业务ID',
  `name` VARCHAR(200) NOT NULL COMMENT '模版名称',
  `description` VARCHAR(500) NULL COMMENT '模版描述',
  `config_json` JSON NOT NULL COMMENT '模版配置JSON（IPortraitTemplateConfig）',
  `scope` VARCHAR(20) NOT NULL DEFAULT 'PERSONAL' COMMENT '可见范围: PERSONAL-个人, PUBLIC-公共',
  `creator_id` INT NOT NULL COMMENT '创建者用户ID',
  `creator_name` VARCHAR(100) NOT NULL COMMENT '创建者用户名',
  `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '是否已删除（软删除）',
  `create_time` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `update_time` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY `uk_portrait_template_template_id` (`template_id`),
  INDEX `idx_portrait_template_scope_deleted` (`is_deleted`, `scope`),
  INDEX `idx_portrait_template_creator_deleted` (`creator_id`, `is_deleted`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户群画像模版表：保存画像分析维度与展示配置模版';

-- ==================== 用户群画像报告表 ====================
CREATE TABLE IF NOT EXISTS `user_portrait_report` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID',
  `report_id` VARCHAR(64) NOT NULL COMMENT '报告业务ID',
  `name` VARCHAR(200) NOT NULL COMMENT '报告名称',
  `description` VARCHAR(500) NULL COMMENT '报告描述',
  `request_json` JSON NOT NULL COMMENT '画像查询请求JSON（IPortraitQueryReq）',
  `result_json` JSON NOT NULL COMMENT '画像查询结果JSON（IPortraitQueryRes）',
  `crowd_snapshot_json` JSON NULL COMMENT '人群来源快照JSON',
  `scope` VARCHAR(20) NOT NULL DEFAULT 'PERSONAL' COMMENT '可见范围: PERSONAL-个人, PUBLIC-公共',
  `creator_id` INT NOT NULL COMMENT '创建者用户ID',
  `creator_name` VARCHAR(100) NOT NULL COMMENT '创建者用户名',
  `is_deleted` BOOLEAN NOT NULL DEFAULT FALSE COMMENT '是否已删除（软删除）',
  `data_as_of` DATETIME(3) NOT NULL COMMENT '报告数据截止日期',
  `create_time` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `update_time` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY `uk_portrait_report_report_id` (`report_id`),
  INDEX `idx_portrait_report_scope_deleted` (`is_deleted`, `scope`),
  INDEX `idx_portrait_report_creator_deleted` (`creator_id`, `is_deleted`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户群画像报告表：保存画像查询请求与结果快照';
