#!/usr/bin/env node
// 同步 meta_property 中已注册的属性列到 ClickHouse 的 event_log / final_event_log。
// 背景：属性管理注册属性时会对两张表执行 ADD COLUMN；若当时 ClickHouse 不可用或表被重建，
// 元数据与表结构会不一致，分析查询（如 LTV 的金额属性）会报 Unknown identifier。
// 本脚本以 MySQL meta_property 为准，只增不删。
// 配置读取 apps/data-dashboard-api-service/config/env/.env.development(.local)，与服务运行配置一致。
const path = require('path')
const dotenv = require('dotenv')
const { createClient } = require('@clickhouse/client')
const mysql = require('mysql2/promise')

const envDir = path.resolve(__dirname, '../../apps/data-dashboard-api-service/config/env')
dotenv.config({ path: path.join(envDir, '.env.development') })
dotenv.config({ path: path.join(envDir, '.env.development.local'), override: true })

const CLICKHOUSE_DATABASE = process.env.CLICKHOUSE_DATABASE || 'probe_x'
const MYSQL_DATABASE = process.env.DB_DATABASE || 'probe_x'

const PROPERTY_TYPE_TO_CH_TYPE = {
  string: 'String',
  number: 'Int64',
  float: 'Float64',
  boolean: 'UInt8',
  date: 'Date64(3)',
}

const escapeIdentifier = (name) => `\`${String(name).replace(/`/g, '``')}\``
const escapeComment = (comment) => String(comment || '').replace(/'/g, "\\'")

async function main() {
  const ch = createClient({
    url: process.env.CLICKHOUSE_HOST,
    username: process.env.CLICKHOUSE_USER,
    password: process.env.CLICKHOUSE_PASSWORD,
    database: CLICKHOUSE_DATABASE,
  })
  const db = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: MYSQL_DATABASE,
  })

  try {
    const [props] = await db.query(
      'SELECT property_name, property_type, comment FROM meta_property ORDER BY property_name',
    )
    console.log(`[sync-meta-property-columns] meta_property 共 ${props.length} 个属性`)

    const columnsResult = await ch.query({
      query: `
        SELECT table, name
        FROM system.columns
        WHERE database = {database:String}
          AND table IN ('event_log', 'final_event_log')
      `,
      query_params: { database: CLICKHOUSE_DATABASE },
      format: 'JSONEachRow',
    })
    const columns = await columnsResult.json()
    const existingByTable = {
      event_log: new Set(columns.filter(column => column.table === 'event_log').map(column => column.name)),
      final_event_log: new Set(columns.filter(column => column.table === 'final_event_log').map(column => column.name)),
    }

    let added = 0
    for (const property of props) {
      const chType = PROPERTY_TYPE_TO_CH_TYPE[property.property_type]
      if (!chType) {
        console.warn(`[sync-meta-property-columns] 跳过未知类型：${property.property_name}(${property.property_type})`)
        continue
      }
      for (const table of ['event_log', 'final_event_log']) {
        if (existingByTable[table].has(property.property_name)) continue
        const ddl = `ALTER TABLE ${escapeIdentifier(table)} ADD COLUMN IF NOT EXISTS ${escapeIdentifier(property.property_name)} ${chType} COMMENT '${escapeComment(property.comment)}'`
        console.log(`[sync-meta-property-columns] 执行：${ddl}`)
        await ch.command({ query: ddl })
        existingByTable[table].add(property.property_name)
        added += 1
      }
    }

    console.log(added > 0
      ? `[sync-meta-property-columns] 同步完成，新增 ${added} 个列定义`
      : '[sync-meta-property-columns] 表结构已与 meta_property 一致，无需同步')
  } finally {
    await ch.close()
    await db.end()
  }
}

main().catch((error) => {
  console.error(`[sync-meta-property-columns] 同步失败：${error.message}`)
  process.exitCode = 1
})
