const assert = require('node:assert/strict')
const { execSync } = require('node:child_process')
const { mkdirSync } = require('node:fs')
const { resolve } = require('node:path')
const { of } = require('rxjs')

const rootDir = resolve(__dirname, '..')
const entryFile = 'apps/receiving-point-service/src/api/point/point.service.ts'
const bundleFile = resolve(rootDir, 'tmp/.user-profile-receiving.bundle.cjs')

mkdirSync(resolve(rootDir, 'tmp'), { recursive: true })
execSync(
  `npx esbuild ${entryFile} --bundle --platform=node --format=cjs --tsconfig=apps/receiving-point-service/tsconfig.json --external:@nestjs/* --external:rxjs --external:uuid --outfile=tmp/.user-profile-receiving.bundle.cjs`,
  { cwd: rootDir, stdio: 'inherit' },
)

const { PointService } = require(bundleFile)
const TOPIC_PRELIMINARY_DATA_PROCESSING_POINT_META = 'meta_event.to.preliminary_data_processing'
const TOPIC_PRELIMINARY_DATA_PROCESSING_USER_PROFILE = 'user_profile.to.preliminary_data_processing'

function createHarness() {
  const calls = []
  const service = new PointService({
    emit(topic, payload) {
      calls.push({ topic, payload })
      return of(true)
    },
  })
  return { service, calls }
}

function createEvent(eventName) {
  return {
    $event_id: `${eventName}-1`,
    eventName,
    webSite: 'example.com',
    deviceId: 'device-1',
    logTime: '2026-11-27T08:00:00.000Z',
    rawData: {
      user: {
        user_id: 0,
        province: 'Zhejiang',
      },
    },
    data: { button: 'save' },
  }
}

async function run() {
  {
    const { service, calls } = createHarness()
    await service.saveBeaconData({ appId: 'app-1', events: [createEvent('$user_profile_set')] })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].topic, TOPIC_PRELIMINARY_DATA_PROCESSING_USER_PROFILE)
    assert.equal(calls[0].payload.key, '0')
    assert.equal(calls[0].payload.value.app_id, 'app-1')
    assert.equal(calls[0].payload.value.user_id, '0')
    assert.equal(calls[0].payload.value.web_site, 'example.com')
    assert.deepEqual(JSON.parse(calls[0].payload.value.profile_json), { user_id: 0, province: 'Zhejiang' })
  }

  {
    const { service, calls } = createHarness()
    await service.saveBeaconData({ appId: 'app-1', events: [createEvent('click')] })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].topic, TOPIC_PRELIMINARY_DATA_PROCESSING_POINT_META)
    assert.equal(calls[0].payload.value.$event_name, 'click')
    assert.equal(calls[0].payload.value.button, 'save')
  }

  {
    const { service, calls } = createHarness()
    const invalidProfile = createEvent('$user_profile_set')
    delete invalidProfile.rawData.user.user_id
    await assert.rejects(
      service.saveBeaconData({ appId: 'app-1', events: [createEvent('click'), invalidProfile] }),
      /1\/2/,
    )
    assert.equal(calls.length, 1, '批内普通事件应独立处理')
    assert.equal(calls[0].topic, TOPIC_PRELIMINARY_DATA_PROCESSING_POINT_META)
  }

  console.log('用户属性接收分流测试通过')
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
