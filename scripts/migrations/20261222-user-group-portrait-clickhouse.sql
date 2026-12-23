CREATE DATABASE IF NOT EXISTS probe_x;
USE probe_x;

CREATE TABLE IF NOT EXISTS probe_x.user_portrait_segment_members (
    segment_id String COMMENT '分群业务ID',
    snapshot_id String COMMENT '成员快照版本ID',
    app_id String COMMENT '应用ID',
    user_id String COMMENT '业务用户ID',
    web_site String COMMENT '网站域名',
    created_at DateTime64(3) DEFAULT now64(3) COMMENT '写入时间'
) ENGINE = MergeTree()
ORDER BY (segment_id, snapshot_id, user_id)
SETTINGS index_granularity = 8192
COMMENT '用户群画像-持久化分群成员快照；按元数据snapshot_id精确读取';
