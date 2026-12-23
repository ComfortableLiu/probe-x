-- Probe-X MySQL 数据库初始化脚本
-- 此脚本在 MySQL 容器首次启动时自动执行

-- 设置字符集
SET NAMES utf8mb4;
SET CHARACTER SET utf8mb4;

-- 创建数据库（如果不存在）
CREATE DATABASE IF NOT EXISTS `probe_x` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE `probe_x`;

-- ==================== 用户表 ====================
CREATE TABLE IF NOT EXISTS `user` (
  `user_id` INT AUTO_INCREMENT PRIMARY KEY,
  `username` VARCHAR(50) NOT NULL UNIQUE COMMENT '用户名（唯一，用于登录）',
  `email` VARCHAR(100) NOT NULL UNIQUE COMMENT '邮箱地址（唯一）',
  `password_hash` VARCHAR(255) NOT NULL COMMENT '密码哈希值',
  `nickname` VARCHAR(50) NOT NULL COMMENT '昵称（显示名称）',
  `is_active` BOOLEAN DEFAULT TRUE COMMENT '用户是否激活',
  `token_version` INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '账号凭证版本，改密或禁用时递增',
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  `last_login` DATETIME COMMENT '最后登录时间',
  INDEX `idx_username` (`username`),
  INDEX `idx_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户表';

-- ==================== 角色表 ====================
CREATE TABLE IF NOT EXISTS `role` (
  `role_id` INT AUTO_INCREMENT PRIMARY KEY,
  `role_name` VARCHAR(50) NOT NULL UNIQUE COMMENT '角色名称',
  `description` VARCHAR(200) COMMENT '角色描述',
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色表';

-- ==================== 用户角色关联表 ====================
CREATE TABLE IF NOT EXISTS `user_role_relation` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL COMMENT '用户ID',
  `role_id` INT NOT NULL COMMENT '角色ID',
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  UNIQUE KEY `uk_user_role` (`user_id`, `role_id`),
  FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`) ON DELETE CASCADE,
  FOREIGN KEY (`role_id`) REFERENCES `role` (`role_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户角色关联表';

-- ==================== 权限表 ====================
CREATE TABLE IF NOT EXISTS `permission` (
  `permission_id` INT AUTO_INCREMENT PRIMARY KEY,
  `permission_name` VARCHAR(100) NOT NULL UNIQUE COMMENT '权限名称',
  `description` VARCHAR(200) COMMENT '权限描述',
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='权限表';

-- ==================== 埋点节点表 ====================
CREATE TABLE IF NOT EXISTS `tracking_node` (
  `code` VARCHAR(16) PRIMARY KEY COMMENT '节点编码',
  `type` ENUM('spm', 'scm') NOT NULL COMMENT '节点类型',
  `level` ENUM('1', '2', '3', '4') NOT NULL COMMENT '节点层级',
  `name` VARCHAR(100) NOT NULL COMMENT '节点名称',
  `description` VARCHAR(500) COMMENT '节点描述',
  `parent_code` VARCHAR(16) COMMENT '父节点编码',
  `status` ENUM('valid', 'invalid') DEFAULT 'valid' COMMENT '状态',
  `create_time` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `create_user_id` INT NOT NULL COMMENT '创建用户ID',
  `update_user_id` INT NOT NULL COMMENT '更新用户ID',
  `update_time` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  INDEX `idx_type` (`type`),
  INDEX `idx_level` (`level`),
  INDEX `idx_parent_code` (`parent_code`),
  FOREIGN KEY (`parent_code`) REFERENCES `tracking_node` (`code`) ON DELETE CASCADE,
  FOREIGN KEY (`create_user_id`) REFERENCES `user` (`user_id`),
  FOREIGN KEY (`update_user_id`) REFERENCES `user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='埋点节点表';

-- ==================== 仪表盘表 ====================
CREATE TABLE IF NOT EXISTS `dashboard` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL COMMENT '仪表盘名称',
  `description` VARCHAR(500) COMMENT '描述',
  `config` JSON COMMENT '仪表盘配置',
  `is_public` BOOLEAN DEFAULT FALSE COMMENT '是否公开',
  `created_by` INT NOT NULL COMMENT '创建者ID',
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  FOREIGN KEY (`created_by`) REFERENCES `user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='仪表盘表';

-- ==================== 告警规则表 ====================
CREATE TABLE IF NOT EXISTS `alert_rule` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL COMMENT '规则名称',
  `event_name` VARCHAR(100) NOT NULL COMMENT '监控事件名称',
  `window_minutes` INT NOT NULL DEFAULT 60 COMMENT '统计时间窗（分钟）',
  `check_interval_minutes` INT NOT NULL DEFAULT 5 COMMENT '巡检间隔（分钟）',
  `operator` VARCHAR(4) NOT NULL COMMENT '比较运算符（>/</>=/<=/==）',
  `threshold` DOUBLE NOT NULL COMMENT '阈值',
  `level` VARCHAR(20) NOT NULL DEFAULT 'warning' COMMENT '告警级别（info/warning/critical）',
  `webhook_url` VARCHAR(500) NOT NULL COMMENT '告警通知 Webhook 地址',
  `enabled` BOOLEAN DEFAULT TRUE COMMENT '是否启用',
  `last_checked_at` DATETIME(3) COMMENT '最后巡检时间',
  `last_triggered_at` DATETIME(3) COMMENT '最后触发时间',
  `create_user_id` INT COMMENT '创建者ID',
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  INDEX `idx_event_name` (`event_name`),
  INDEX `idx_enabled` (`enabled`),
  FOREIGN KEY (`create_user_id`) REFERENCES `user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='告警规则表';

-- ==================== 告警历史表 ====================
CREATE TABLE IF NOT EXISTS `alert_history` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `rule_id` BIGINT NOT NULL COMMENT '规则ID',
  `metric_value` DOUBLE COMMENT '触发时的指标值',
  `threshold` DOUBLE NOT NULL COMMENT '触发时的阈值',
  `level` VARCHAR(20) NOT NULL COMMENT '告警级别（info/warning/critical）',
  `webhook_status` VARCHAR(20) NOT NULL COMMENT 'Webhook 发送结果（success/failed）',
  `error` TEXT COMMENT '失败原因',
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '触发时间',
  INDEX `idx_rule_id` (`rule_id`),
  INDEX `idx_level` (`level`),
  INDEX `idx_created_at` (`created_at`),
  FOREIGN KEY (`rule_id`) REFERENCES `alert_rule` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='告警历史表';

-- ==================== 审计日志表 ====================
CREATE TABLE IF NOT EXISTS `audit_log` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT COMMENT '操作用户ID',
  `action` VARCHAR(50) NOT NULL COMMENT '操作类型',
  `resource_type` VARCHAR(50) COMMENT '资源类型',
  `resource_id` VARCHAR(100) COMMENT '资源ID',
  `details` JSON COMMENT '操作详情',
  `ip_address` VARCHAR(45) COMMENT 'IP地址',
  `user_agent` VARCHAR(500) COMMENT '用户代理',
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  INDEX `idx_user_id` (`user_id`),
  INDEX `idx_action` (`action`),
  INDEX `idx_created_at` (`created_at`),
  FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='审计日志表';

-- ==================== 计算节点表 ====================
-- 与 ComputeNodeEntity / scripts/create-missing-tables.sql 的 compute_node 保持一致，
-- 改这里请同步改那两处，否则自动注册会因为列对不上而失败
CREATE TABLE IF NOT EXISTS `compute_node` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '节点唯一ID',
  `node_id` VARCHAR(100) NULL UNIQUE COMMENT '节点自报标识（自动注册的节点以此字段幂等 upsert）',
  `node_name` VARCHAR(100) NOT NULL COMMENT '节点名称',
  `node_address` VARCHAR(255) NOT NULL COMMENT '节点地址',
  `node_port` INT NULL DEFAULT 0 COMMENT '节点端口（拨出接入的计算节点无监听端口，允许为空）',
  `node_type` VARCHAR(20) NOT NULL DEFAULT 'grpc' COMMENT '节点类型（grpc）',
  `status` VARCHAR(20) NOT NULL DEFAULT 'stopped' COMMENT '节点状态（running/stopped/error）',
  `weight` INT NOT NULL DEFAULT 100 COMMENT '权重（用于负载均衡，默认100）',
  `description` VARCHAR(255) NULL COMMENT '描述',
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间（自动填充）',
  `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间（自动更新）',
  PRIMARY KEY (`id`),
  INDEX `IDX_compute_node_id` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='计算节点配置表：存储系统中计算节点的注册配置信息';

-- ==================== 数据分析任务日志表 ====================
CREATE TABLE IF NOT EXISTS `data_analysis_task_log` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `task_id` VARCHAR(100) NOT NULL COMMENT '任务ID',
  `task_type` VARCHAR(50) NOT NULL COMMENT '任务类型',
  `status` ENUM('pending', 'running', 'completed', 'failed') DEFAULT 'pending' COMMENT '任务状态',
  `progress` INT DEFAULT 0 COMMENT '进度（0-100）',
  `result` JSON COMMENT '任务结果',
  `error_message` TEXT COMMENT '错误信息',
  `started_at` DATETIME(3) COMMENT '开始时间',
  `completed_at` DATETIME(3) COMMENT '完成时间',
  `created_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  INDEX `idx_task_id` (`task_id`),
  INDEX `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='数据分析任务日志表';

-- ==================== UTM 条目表 ====================
-- 按维度存储 ClickHouse 里出现过的 UTM 取值，附带用户维护的别名/描述与累计统计。
-- value 列显式用 utf8mb4_bin：ClickHouse 的 GROUP BY 是字节精确的，
-- 库默认的 utf8mb4_unicode_ci 会把 Google / google 判为同一条导致 upsert 撞车。
CREATE TABLE IF NOT EXISTS `utm_item` (
  `id` BIGINT AUTO_INCREMENT PRIMARY KEY,
  `dimension` ENUM('source', 'medium', 'campaign', 'term', 'content') NOT NULL COMMENT 'UTM 维度',
  `value` VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL COMMENT 'UTM 原始取值（大小写敏感）',
  `alias` VARCHAR(255) COMMENT '别名',
  `description` VARCHAR(500) COMMENT '描述',
  `event_count` BIGINT DEFAULT 0 COMMENT '累计事件数（每日累加，精确）',
  `first_seen_date` DATE COMMENT '首次出现日期',
  `last_seen_date` DATE COMMENT '末次出现日期',
  `is_deleted` TINYINT(1) DEFAULT 0 COMMENT '软删除标记（1=已删除，不再统计）',
  `deleted_at` DATETIME(3) COMMENT '删除时间',
  `deleted_user_id` INT COMMENT '删除用户ID',
  `create_time` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
  `create_user_id` INT COMMENT '创建用户ID（条目由统计任务写入，无操作人时为空）',
  `update_user_id` INT COMMENT '更新用户ID',
  `update_time` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
  UNIQUE KEY `uk_dimension_value` (`dimension`, `value`),
  INDEX `idx_is_deleted` (`is_deleted`),
  INDEX `idx_last_seen_date` (`last_seen_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='UTM 条目表';

-- ==================== 统计游标表 ====================
-- 通用 KV 形态：一行一个同步任务的进度，UTM 统计用 name = 'utm'。
-- cursor_date 语义为「已统计到的日期（含）」，只前进不回退，保证同一天不会被二次累加。
CREATE TABLE IF NOT EXISTS `sync_cursor` (
  `name` VARCHAR(64) PRIMARY KEY COMMENT '游标名称，如 utm',
  `cursor_date` DATE NOT NULL COMMENT '已统计到的日期（含）',
  `update_time` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='统计游标表';

-- ==================== 通用配置表 ====================
-- 通用 KV 形态：一行一个全局配置项，当前用于最终数据清洗调度（final_cleaning.*）。
CREATE TABLE IF NOT EXISTS `system_config` (
  `key` VARCHAR(100) PRIMARY KEY COMMENT '配置键，如 final_cleaning.daily_time',
  `value` TEXT NULL COMMENT '配置值',
  `description` VARCHAR(500) NOT NULL DEFAULT '' COMMENT '配置描述',
  `updated_at` DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='通用配置表：一行一个全局配置项';

-- ==================== 初始化数据 ====================

-- 插入默认角色
INSERT IGNORE INTO `role` (`role_name`, `description`) VALUES
  ('admin', '系统管理员'),
  ('user', '普通用户');

-- 插入默认管理员用户（密码哈希为占位符，无法直接登录）
-- 请使用初始化脚本设置密码：yarn init:admin（默认初始密码 admin123，详见 README「管理员账号初始化」）
INSERT IGNORE INTO `user` (`username`, `email`, `password_hash`, `nickname`, `is_active`) VALUES
  ('admin', 'admin@probe-x.com', '$2b$10$placeholder_hash_here', '系统管理员', TRUE);

-- 为管理员分配角色
INSERT IGNORE INTO `user_role_relation` (`user_id`, `role_id`)
SELECT u.user_id, r.role_id
FROM `user` u, `role` r
WHERE u.username = 'admin' AND r.role_name = 'admin';

-- 完成提示
SELECT 'Probe-X 数据库初始化完成！' AS message;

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
