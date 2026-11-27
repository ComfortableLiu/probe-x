CREATE DATABASE IF NOT EXISTS probe_x;
USE probe_x;

CREATE TABLE IF NOT EXISTS users (
    event_id String COMMENT 'profile 上报事件 ID，端到端幂等键',
    app_id LowCardinality(String) DEFAULT '' COMMENT '应用 ID',
    web_site LowCardinality(String) DEFAULT '' COMMENT '网站域名',
    user_id String COMMENT '业务用户 ID',
    profile_json String COMMENT '完整用户属性快照（JSON）',
    updated_at DateTime64(3) COMMENT '客户端 profile 更新时间',
    received_at DateTime64(3) COMMENT '服务端接收时间'
) ENGINE = MergeTree()
ORDER BY (app_id, user_id, updated_at, event_id)
SETTINGS index_granularity = 8192
COMMENT '业务用户属性快照历史；查询时按应用和用户取最新快照';

CREATE TABLE IF NOT EXISTS user_property_meta (
    app_id LowCardinality(String) DEFAULT '' COMMENT '应用 ID',
    property_name String COMMENT '用户属性名',
    property_type LowCardinality(String) COMMENT '观察到的属性类型',
    last_seen_at DateTime64(3) COMMENT '最近接收时间'
) ENGINE = MergeTree()
ORDER BY (app_id, property_name, property_type)
SETTINGS index_granularity = 8192
COMMENT '用户属性及观察到的标量类型元数据';
