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
  const state = { token: 'session1', userId: 1, wallet: { id: 2, balanceCent: 3000, frozenBalanceCent: 0, availableBalanceCent: 3000 },
                  transactions: [], withdrawals: [], recharges: [], storage: memoryStorage(), ...options }
  const context = vm.createContext({
    ref: value => ({ value }), onMounted() {},
    ElMessageBox: { confirm: async (...args) => state.confirm ? state.confirm(...args) : true },
    getToken: () => state.token, getProfile: async () => ({ id: state.userId }),
    getWallet: async () => ({ ...state.wallet }), openWallet: async () => {},
    listWalletTransactions: async () => state.transactions,
    rechargeWallet: async request => { state.recharges.push({ ...request }); return state.recharge(request) },
    withdrawWallet: async request => { state.withdrawals.push({ ...request }); return state.withdraw(request) },
    payWallet: async request => state.pay(request), getWalletPayment: async id => state.getPayment(id), confirmWalletPayment: async id => state.confirmPayment(id),
    yuanToCent, centToYuan,
    readWalletPending: user => readWalletPending(user, state.storage),
    saveWalletPending: (user, value) => saveWalletPending(user, value, state.storage),
    clearWalletPending: user => clearWalletPending(user, state.storage),
    newWalletRequestId: () => 'recharge_01234567-89ab-4cde-8fab-0123456789ab',
    readWithdrawalPending: user => readWithdrawalPending(user, state.storage),
    saveWithdrawalPending: (user, value) => saveWithdrawalPending(user, value, state.storage),
    clearWithdrawalPending: user => clearWithdrawalPending(user, state.storage),
    newWithdrawalRequestId: () => 'withdraw_01234567-89ab-4cde-8fab-0123456789ab',
    parseRecipientId, readPaymentPending: user => readPaymentPending(user, state.storage),
    savePaymentPending: (user, value) => savePaymentPending(user, value, state.storage),
    clearPaymentPending: user => clearPaymentPending(user, state.storage),
    newPaymentRequestId: () => 'pay_01234567-89ab-4cde-8fab-0123456789ab',
    Number, Error
  })
  vm.runInContext(script + '\nthis.page = {load, submitWithdrawal, retryWithdrawal, submitRecharge, withdrawalPending, withdrawalAmount, amount, pending, wallet, notice, actionError, error}', context)
  return { state, page: context.page }
}

test('提现待确认记录按账号隔离，编号符合接口规则且与充值区分', () => {
  const storage = memoryStorage(), record = { amountCent: 1000, requestId: 'withdraw_abc' }
  saveWithdrawalPending(1, record, storage)
  assert.deepEqual(readWithdrawalPending(1, storage), record)
  assert.equal(readWithdrawalPending(2, storage), null)
  storage.setItem('elm-lite:wallet-withdrawal-pending:2', '{bad')
  assert.throws(() => readWithdrawalPending(2, storage), /无法读取/)
  clearWithdrawalPending(1, storage)
  assert.equal(readWithdrawalPending(1, storage), null)
  assert.equal(newWithdrawalRequestId({ randomUUID: () => 'abcd-1234' }), 'withdraw_abcd-1234')
})

test('超过可用余额或金额格式无效时不发起提现', async () => {
  const { state, page: p } = await page({ wallet: { id: 2, balanceCent: 3000, frozenBalanceCent: 1000, availableBalanceCent: 2000 } })
  state.withdraw = async () => { throw new Error('should not call') }
  await p.load()
  p.withdrawalAmount.value = '20.01'
  await p.submitWithdrawal()
  assert.match(p.actionError.value, /不能超过可用余额/)
  p.withdrawalAmount.value = '1.001'
  await p.submitWithdrawal()
  assert.match(p.actionError.value, /最多两位小数/)
  assert.equal(state.withdrawals.length, 0)
})

test('提现成功后显示服务端扣费、模拟到账及更新后的余额', async () => {
  const { state, page: p } = await page()
  state.withdraw = async req => {
    state.wallet.balanceCent -= req.amountCent
    state.wallet.availableBalanceCent -= req.amountCent
    state.transactions = [{ id: 10, transactionType: 'WITHDRAWAL', amountCent: req.amountCent, feeCent: 100 }]
    return { amountCent: req.amountCent, feeCent: 100, netCent: 900 }
  }
  await p.load()
  p.withdrawalAmount.value = '10.00'
  await p.submitWithdrawal()
  assert.equal(state.withdrawals.length, 1)
  assert.equal(state.withdrawals[0].amountCent, 1000)
  assert.equal(p.wallet.value.availableBalanceCent, 2000)
  assert.equal(readWithdrawalPending(1, state.storage), null)
  assert.match(p.notice.value, /扣费 ¥1\.00，模拟到账 ¥9\.00/)
})

test('服务已扣款但响应丢失时，重新加载后用原编号重试，不重复扣款', async () => {
  const { state, page: p } = await page()
  let saved
  state.withdraw = async req => {
    if (!saved) {
      saved = { amountCent: req.amountCent, feeCent: 100, netCent: 900 }
      state.wallet.balanceCent -= req.amountCent
      state.wallet.availableBalanceCent -= req.amountCent
      throw new Error('lost response')
    }
    return saved
  }
  await p.load()
  p.withdrawalAmount.value = '10'
  await p.submitWithdrawal()
  assert.ok(readWithdrawalPending(1, state.storage))
  assert.match(p.actionError.value, /暂未确认/)
  const next = await page(state)
  await next.page.load()
  await next.page.retryWithdrawal()
  assert.equal(state.withdrawals.length, 2)
  assert.equal(state.withdrawals[0].requestId, state.withdrawals[1].requestId)
  assert.equal(state.wallet.availableBalanceCent, 2000)
  assert.equal(readWithdrawalPending(1, state.storage), null)
})

test('提现期间的重复点击被阻止，充值待确认时不发起新提现', async () => {
  const { state, page: p } = await page()
  let finish, started
  const dispatched = new Promise(resolve => { started = resolve })
  state.withdraw = () => new Promise(resolve => { finish = resolve; started() })
  await p.load()
  p.withdrawalAmount.value = '10'
  const first = p.submitWithdrawal()
  await dispatched
  await p.submitWithdrawal()
  assert.equal(state.withdrawals.length, 1)
  finish({ amountCent: 1000, feeCent: 100, netCent: 900 })
  await first
  saveWalletPending(1, { amountCent: 200, requestId: 'recharge_old' }, state.storage)
  await p.load()
  await p.submitWithdrawal()
  assert.equal(state.withdrawals.length, 1)
})

test('明确业务拒绝后清理请求；确认期间切换账号时不扣款', async () => {
  const { state, page: p } = await page()
  state.withdraw = async () => { throw { response: { status: 409, data: { msg: '余额变化' } } } }
  await p.load()
  p.withdrawalAmount.value = '1'
  await p.submitWithdrawal()
  assert.equal(readWithdrawalPending(1, state.storage), null)
  assert.match(p.actionError.value, /余额变化/)
  state.withdrawals = []
  state.confirm = () => { state.token = 'session2'; return true }
  await p.submitWithdrawal()
  assert.equal(state.withdrawals.length, 0)
  assert.match(p.actionError.value, /登录状态已变化/)
})

test('提现接口发送到现有钱包提现路径', async () => {
  const source = (await readFile(new URL('../src/api/wallet.js', import.meta.url), 'utf8'))
    .replace(/^import .*$/gm, '').replace(/^export const /gm, 'const ')
  const calls = []
  const context = vm.createContext({ request: { get() {}, post(...args) { calls.push(args); return Promise.resolve() } } })
  vm.runInContext(source + '\nthis.withdrawWallet = withdrawWallet', context)
  await context.withdrawWallet({ amountCent: 1000, requestId: 'withdraw_test' })
  assert.equal(calls[0][0], '/wallets/me/withdrawals')
  assert.equal(calls[0][1].amountCent, 1000)
})
