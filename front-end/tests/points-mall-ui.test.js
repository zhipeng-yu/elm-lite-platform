import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { readMallPending, saveMallPending, clearMallPending, newMallRequestKey } from '../src/utils/pointsMallPending.js'

function memoryStorage() {
  const data = new Map()
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }
}

async function page(config = {}) {
  const source = await readFile(new URL('../src/views/points/PointsMallView.vue', import.meta.url), 'utf8')
  const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
  const state = { token: 'session1', userId: 1, balance: 20, items: [{ id: 3, name: '测试礼品', pointsCost: 10, stock: 3 }],
                  history: [], grants: [], spends: [], calls: [], storage: memoryStorage(), ...config }
  const context = vm.createContext({
    ref: value => ({ value }), onMounted() {},
    ElMessageBox: { confirm: async (...args) => { if (state.confirm) return state.confirm(...args); return true } },
    getProfile: async () => ({ id: state.userId }), getToken: () => state.token,
    getPointsBalance: async () => ({ availablePoints: state.balance }),
    getPointsGrants: async () => { if (state.grantsFailure) throw new Error('grants unavailable'); return state.grants },
    getPointsSpends: async () => { if (state.spendsFailure) throw new Error('spends unavailable'); return state.spends },
    getMallItems: async () => state.items,
    getMallRedemptions: async () => state.history,
    createMallRedemption: async record => { state.calls.push({ ...record }); return state.post(record) },
    readMallPending: user => readMallPending(user, state.storage),
    saveMallPending: (user, record) => saveMallPending(user, record, state.storage),
    clearMallPending: user => clearMallPending(user, state.storage),
    newMallRequestKey: () => 'mall:01234567-89ab-4cde-8fab-0123456789ab',
    Number, Error
  })
  vm.runInContext(script + '\nthis.page = {load, redeem, retryPending, dismissPending, canRedeem, pending, notice, actionError, error, busy, grants, spends, grantError, spendError, grantSource, grantStatus, spendStatus}', context)
  return { state, page: context.page }
}

test('积分明细显示发放批次、到期状态以及订单抵扣的返还状态', async () => {
  const { page: p } = await page({
    grants: [
      { id: 1, sourceType: 'ORDER', awardedPoints: 150, remainingPoints: 50, earnedOn: '2026-11-23', expiresOn: '2027-11-23', expired: false },
      { id: 2, sourceType: 'REVIEW', awardedPoints: 5, remainingPoints: 5, earnedOn: '2025-01-01', expiresOn: '2026-01-01', expired: true }
    ],
    spends: [{ id: 7, orderId: 12, points: 50, status: 'RETURNED', createdAt: '2026-11-23T11:04:00' }]
  })
  await p.load()
  assert.equal(p.error.value, '')
  assert.equal(p.grants.value.length, 2)
  assert.equal(p.grants.value[0].remainingPoints, 50)
  assert.equal(p.grants.value[0].expiresOn, '2027-11-23')
  assert.equal(p.grantSource(p.grants.value[0].sourceType), '订单积分')
  assert.equal(p.grantStatus(p.grants.value[0]), '可用')
  assert.equal(p.grantStatus(p.grants.value[1]), '已过期')
  assert.equal(p.grantStatus({ expired: false, remainingPoints: 0 }), '已用完')
  assert.equal(p.spends.value[0].points, 50)
  assert.equal(p.spendStatus(p.spends.value[0].status), '已返还')
  assert.equal(p.spendStatus('SPENT'), '已抵扣')
  assert.equal(p.spendStatus('UNKNOWN'), '状态未知')
})

test('明细读取失败不会阻止商城使用，刷新后可以恢复', async () => {
  const { page: p, state } = await page({ grantsFailure: true, spends: 'invalid' })
  state.post = async () => ({ id: 99 })
  await p.load()
  assert.equal(p.error.value, '')
  assert.match(p.grantError.value, /获取明细/)
  assert.match(p.spendError.value, /订单积分/)
  assert.equal(p.canRedeem(state.items[0]), true)
  state.grantsFailure = false
  state.grants = [{ id: 1, sourceType: 'ACTIVITY', remainingPoints: 20, expired: false }]
  state.spends = []
  await p.load()
  assert.equal(p.grantError.value, '')
  assert.equal(p.spendError.value, '')
  assert.equal(p.grants.value.length, 1)
})

test('兑换中的本地记录按用户隔离，异常记录不会被静默覆盖', () => {
  const storage = memoryStorage()
  const record = { itemId: 3, quantity: 1, requestKey: 'mall:abc' }
  saveMallPending(1, record, storage)
  assert.deepEqual(readMallPending(1, storage), record)
  assert.equal(readMallPending(2, storage), null)
  storage.setItem('elm-lite:mall-pending:2', '{invalid')
  assert.throws(() => readMallPending(2, storage), /无法读取/)
  clearMallPending(1, storage)
  assert.equal(readMallPending(1, storage), null)
  assert.match(newMallRequestKey({ randomUUID: () => '01234567-89ab-4cde-8fab-0123456789ab' }), /^mall:[a-z0-9-]+$/)
  assert.throws(() => newMallRequestKey({}), /安全生成/)
})

test('积分不足不能兑换；本地存储失败时不会向后端发送兑换', async () => {
  const { page: p, state } = await page({ balance: 5 })
  state.post = async () => ({ id: 99 })
  await p.load()
  await p.redeem(state.items[0])
  assert.equal(state.calls.length, 0)
  state.balance = 20
  await p.load()
  state.storage.setItem = () => { throw new Error('storage blocked') }
  await p.redeem(state.items[0])
  assert.equal(state.calls.length, 0)
  assert.match(p.actionError.value, /storage blocked/)
})

test('网络中断后重试沿用原编号，成功后清除本地待确认状态', async () => {
  const { page: p, state } = await page()
  state.post = async record => {
    if (state.calls.length === 1) throw new Error('timeout')
    state.balance -= 10
    state.history = [{ id: 8, ...record, itemName: '测试礼品', totalPoints: 10 }]
    return { id: 8 }
  }
  await p.load()
  await p.redeem(state.items[0])
  assert.ok(p.pending.value)
  assert.match(p.actionError.value, /未确认/)
  assert.ok(readMallPending(1, state.storage))
  await p.retryPending()
  assert.equal(state.calls.length, 2)
  assert.equal(state.calls[0].requestKey, state.calls[1].requestKey)
  assert.equal(p.pending.value, null)
  assert.equal(readMallPending(1, state.storage), null)
  assert.match(p.notice.value, /兑换成功/)
})

test('响应丢失但后台已完成时，重新加载根据兑换记录确认并清除待确认状态', async () => {
  const { page: first, state } = await page()
  state.post = async record => { state.history = [{ id: 9, ...record }]; throw new Error('lost response') }
  await first.load()
  await first.redeem(state.items[0])
  assert.ok(readMallPending(1, state.storage))
  const next = await page(state)
  await next.page.load()
  assert.equal(readMallPending(1, state.storage), null)
  assert.equal(next.page.pending.value, null)
  assert.match(next.page.notice.value, /已确认上次兑换成功/)
})

test('提交过程中重复点击不会产生第二次请求', async () => {
  const { page: p, state } = await page()
  let finish, started
  const dispatched = new Promise(resolve => { started = resolve })
  state.post = () => new Promise(resolve => { finish = resolve; started() })
  await p.load()
  const first = p.redeem(state.items[0])
  await dispatched
  await p.redeem(state.items[0])
  assert.equal(state.calls.length, 1)
  finish({ id: 8 })
  await first
})

test('明确业务拒绝会允许重新选择，确认期间切换账号不会发起兑换', async () => {
  const { page: p, state } = await page()
  state.post = async () => { throw { response: { status: 409 } } }
  await p.load()
  await p.redeem(state.items[0])
  assert.equal(p.pending.value, null)
  assert.equal(readMallPending(1, state.storage), null)
  assert.match(p.actionError.value, /兑换未成功/)
  state.calls = []
  state.confirm = () => { state.token = 'session2'; return true }
  await p.redeem(state.items[0])
  assert.equal(state.calls.length, 0)
  assert.match(p.actionError.value, /登录状态已变化/)
})

test('商城通过用户登录路由及导航和个人中心入口访问', async () => {
  const router = await readFile(new URL('../src/router/index.js', import.meta.url), 'utf8')
  const layout = await readFile(new URL('../src/layouts/DefaultLayout.vue', import.meta.url), 'utf8')
  const profile = await readFile(new URL('../src/views/auth/ProfileView.vue', import.meta.url), 'utf8')
  assert.match(router, /path:\s*'points\/mall'[^\n]*PointsMallView\.vue[^\n]*accountType:\s*'USER'/)
  assert.match(layout, /to="\/points\/mall"/)
  assert.match(profile, /to="\/points\/mall"/)
})
