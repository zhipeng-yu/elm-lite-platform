import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { yuanToCent, centToYuan, readWalletPending, saveWalletPending, clearWalletPending, newWalletRequestId } from '../src/utils/walletUi.js'
import { readWithdrawalPending, saveWithdrawalPending, clearWithdrawalPending, newWithdrawalRequestId } from '../src/utils/walletWithdrawalUi.js'
import { parseRecipientId, readPaymentPending, savePaymentPending, clearPaymentPending, newPaymentRequestId } from '../src/utils/walletPaymentUi.js'

function memoryStorage() {
  const data = new Map()
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }
}

async function page(options = {}) {
  const source = await readFile(new URL('../src/views/wallet/WalletView.vue', import.meta.url), 'utf8')
  const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
  const state = { token: 'session1', userId: 1, wallet: { id: 2, balanceCent: 0, frozenBalanceCent: 0, availableBalanceCent: 0 },
                  transactions: [], requests: [], storage: memoryStorage(), ...options }
  const context = vm.createContext({
    ref: value => ({ value }), onMounted() {},
    ElMessageBox: { confirm: async (...args) => state.confirm ? state.confirm(...args) : true },
    getToken: () => state.token, getProfile: async () => ({ id: state.userId }),
    getWallet: async () => { if (!state.wallet) throw { response: { status: 404 } }; return { ...state.wallet } },
    openWallet: async () => { state.opens = (state.opens || 0) + 1; state.wallet = { id: 2, balanceCent: 0, frozenBalanceCent: 0, availableBalanceCent: 0 } },
    listWalletTransactions: async () => state.transactions,
    rechargeWallet: async request => { state.requests.push({ ...request }); return state.recharge(request) },
    withdrawWallet: async request => state.withdraw(request),
    payWallet: async request => state.pay(request), getWalletPayment: async id => state.getPayment(id), confirmWalletPayment: async id => state.confirmPayment(id),
    yuanToCent, centToYuan,
    readWalletPending: user => readWalletPending(user, state.storage),
    saveWalletPending: (user, record) => saveWalletPending(user, record, state.storage),
    clearWalletPending: user => clearWalletPending(user, state.storage),
    newWalletRequestId: () => 'recharge_01234567-89ab-4cde-8fab-0123456789ab',
    readWithdrawalPending: user => readWithdrawalPending(user, state.storage),
    saveWithdrawalPending: (user, record) => saveWithdrawalPending(user, record, state.storage),
    clearWithdrawalPending: user => clearWithdrawalPending(user, state.storage),
    newWithdrawalRequestId: () => 'withdraw_01234567-89ab-4cde-8fab-0123456789ab',
    parseRecipientId, readPaymentPending: user => readPaymentPending(user, state.storage),
    savePaymentPending: (user, record) => savePaymentPending(user, record, state.storage),
    clearPaymentPending: user => clearPaymentPending(user, state.storage),
    newPaymentRequestId: () => 'pay_01234567-89ab-4cde-8fab-0123456789ab',
    Number, Error
  })
  vm.runInContext(script + '\nthis.page = {load, createWallet, submitRecharge, retryRecharge, dismissPending, profile, wallet, pending, transactions, amount, busy, notice, actionError, error}', context)
  return { state, page: context.page }
}

test('金额以整数分精确计算，限制最多两位小数和后端范围', () => {
  assert.equal(yuanToCent('0.01'), 1)
  assert.equal(yuanToCent('1000.00'), 100000)
  assert.equal(yuanToCent('99999999.99'), 9_999_999_999)
  for (const input of ['0', '0.00', '-1', '1.001', '1e3', '100000000.00', '', '.1']) assert.throws(() => yuanToCent(input))
  assert.equal(centToYuan(1), '0.01')
  assert.equal(centToYuan(9007199254740991), '90071992547409.91')
  assert.equal(centToYuan(Number.MAX_SAFE_INTEGER + 1), '—')
})

test('待确认充值按用户隔离，损坏记录不会被静默覆盖', () => {
  const storage = memoryStorage(), record = { amountCent: 100, requestId: 'recharge_abc' }
  saveWalletPending(1, record, storage)
  assert.deepEqual(readWalletPending(1, storage), record)
  assert.equal(readWalletPending(2, storage), null)
  storage.setItem('elm-lite:wallet-recharge-pending:2', '{bad')
  assert.throws(() => readWalletPending(2, storage), /无法读取/)
  clearWalletPending(1, storage)
  assert.equal(readWalletPending(1, storage), null)
  assert.match(newWalletRequestId({ randomUUID: () => 'abcd-abcd' }), /^recharge_[a-z0-9-]+$/)
  assert.throws(() => newWalletRequestId({}), /安全生成/)
})

test('没有钱包时可开通，开通后显示钱包状态', async () => {
  const { page: p, state } = await page({ wallet: null })
  await p.load()
  assert.equal(p.wallet.value, null)
  await p.createWallet()
  assert.equal(state.opens, 1)
  assert.equal(p.wallet.value.balanceCent, 0)
  assert.match(p.notice.value, /钱包已开通/)
})

test('充值响应丢失时保留编号，重新加载后用同一编号重试', async () => {
  const { page: p, state } = await page()
  state.recharge = async request => {
    if (state.requests.length === 1) throw new Error('timeout')
    state.wallet.balanceCent += request.amountCent
    state.wallet.availableBalanceCent += request.amountCent
    return { amountCent: request.amountCent, rewardCent: 0 }
  }
  await p.load()
  p.amount.value = '10.01'
  await p.submitRecharge()
  assert.ok(readWalletPending(1, state.storage))
  assert.match(p.actionError.value, /未确认/)
  const next = await page(state)
  await next.page.load()
  assert.ok(next.page.pending.value)
  await next.page.retryRecharge()
  assert.equal(state.requests.length, 2)
  assert.equal(state.requests[0].requestId, state.requests[1].requestId)
  assert.equal(state.wallet.balanceCent, 1001)
  assert.equal(readWalletPending(1, state.storage), null)
  assert.match(next.page.notice.value, /充值 ¥10.01 成功/)
})

test('请求处理中重复点击不会发起第二次充值', async () => {
  const { page: p, state } = await page()
  let finish, started
  const dispatched = new Promise(resolve => { started = resolve })
  state.recharge = () => new Promise(resolve => { finish = resolve; started() })
  await p.load()
  p.amount.value = '10'
  const first = p.submitRecharge()
  await dispatched
  await p.submitRecharge()
  assert.equal(state.requests.length, 1)
  finish({ amountCent: 1000, rewardCent: 0 })
  await first
})

test('明确业务拒绝后可以重试，确认期间切换登录不会发请求', async () => {
  const { page: p, state } = await page()
  state.recharge = async () => { throw { response: { status: 409, data: { msg: '充值冲突' } } } }
  await p.load()
  p.amount.value = '1'
  await p.submitRecharge()
  assert.equal(readWalletPending(1, state.storage), null)
  assert.match(p.actionError.value, /充值冲突/)
  state.requests = []
  state.confirm = () => { state.token = 'session2'; return true }
  await p.submitRecharge()
  assert.equal(state.requests.length, 0)
  assert.match(p.actionError.value, /登录状态已变化/)
})

test('本地存储不可用时不发起充值，账户切换不读取其他账户待确认状态', async () => {
  const storage = memoryStorage()
  saveWalletPending(1, { amountCent: 500, requestId: 'recharge_previous' }, storage)
  const { page: p, state } = await page({ userId: 2, storage })
  state.recharge = async () => ({ amountCent: 100, rewardCent: 0 })
  await p.load()
  assert.equal(p.pending.value, null)
  p.amount.value = '1'
  state.storage.setItem = () => { throw new Error('storage blocked') }
  await p.submitRecharge()
  assert.equal(state.requests.length, 0)
  assert.match(p.actionError.value, /storage blocked/)
  assert.equal(readWalletPending(1, storage).amountCent, 500)
})

test('钱包页面有受保护的普通用户路由及个人账户入口', async () => {
  const router = await readFile(new URL('../src/router/index.js', import.meta.url), 'utf8')
  const layout = await readFile(new URL('../src/layouts/DefaultLayout.vue', import.meta.url), 'utf8')
  const profile = await readFile(new URL('../src/views/auth/ProfileView.vue', import.meta.url), 'utf8')
  assert.match(router, /path:\s*'wallet'[^\n]*WalletView\.vue[^\n]*accountType:\s*'USER'/)
  assert.match(layout, /to="\/wallet"/)
  assert.match(profile, /to="\/wallet"/)
})
