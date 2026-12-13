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
  const state = { token: 'session1', userId: 1, wallet: { id: 2, balanceCent: 2000, frozenBalanceCent: 0, availableBalanceCent: 2000 },
                  transactions: [], payments: [], views: [], confirms: [], storage: memoryStorage(), ...options }
  const context = vm.createContext({
    ref: value => ({ value }), onMounted() {},
    ElMessageBox: { confirm: async (...args) => state.confirmDialog ? state.confirmDialog(...args) : true },
    getToken: () => state.token, getProfile: async () => ({ id: state.userId }),
    getWallet: async () => ({ ...state.wallet }), openWallet: async () => {},
    listWalletTransactions: async () => state.transactions,
    rechargeWallet: async req => state.recharge(req), withdrawWallet: async req => state.withdraw(req),
    payWallet: async req => { state.payments.push({ ...req }); return state.pay(req) },
    getWalletPayment: async id => { state.views.push(id); return state.getPayment(id) },
    confirmWalletPayment: async id => { state.confirms.push(id); return state.confirmPayment(id) },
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
  vm.runInContext(script + '\nthis.page = {load, submitPayment, retryPayment, dismissPayment, reviewPayment, paymentPending, paymentAmount, recipientType, recipientId, wallet, notice, actionError, pending, withdrawalPending, setCreditState}', context)
  return { state, page: context.page }
}

test('透支操作待确认时阻止新的钱包付款', async () => {
  const { state, page: p } = await page()
  state.pay = async () => { throw new Error('should not call') }
  await p.load()
  p.recipientId.value = '2'; p.paymentAmount.value = '5'
  p.setCreditState({ busy: false, pending: true })
  await p.submitPayment()
  assert.equal(state.payments.length, 0)
})

test('账号编号严格校验，待确认付款按用户隔离且编号与其他操作区分', () => {
  assert.equal(parseRecipientId(' 007 '), 7)
  for (const value of ['', '0', '-1', '1.5', '1e3', '9007199254740992']) assert.throws(() => parseRecipientId(value))
  const storage = memoryStorage(), value = { recipientType: 'USER', recipientId: 2, amountCent: 500, requestId: 'pay_abc' }
  savePaymentPending(1, value, storage)
  assert.deepEqual(readPaymentPending(1, storage), value)
  assert.equal(readPaymentPending(2, storage), null)
  storage.setItem('elm-lite:wallet-payment-pending:2', '{bad')
  assert.throws(() => readPaymentPending(2, storage), /无法读取/)
  clearPaymentPending(1, storage)
  assert.equal(readPaymentPending(1, storage), null)
  assert.equal(newPaymentRequestId({ randomUUID: () => 'abcd-1234' }), 'pay_abcd-1234')
})

test('不能向自己付款，金额或编号无效时不会请求后端', async () => {
  const { state, page: p } = await page()
  state.pay = async () => { throw new Error('should not call') }
  await p.load()
  p.recipientId.value = '1'; p.paymentAmount.value = '5'
  await p.submitPayment()
  assert.match(p.actionError.value, /不能向自己付款/)
  p.recipientId.value = '2'; p.paymentAmount.value = '1.001'
  await p.submitPayment()
  assert.match(p.actionError.value, /最多两位小数/)
  assert.equal(state.payments.length, 0)
})

test('钱包付款后可查询冻结状态并由付款方确认；重复确认不再提交', async () => {
  const { state, page: p } = await page()
  let status = 'FROZEN'
  const tx = { transactionId: 31, sourceWalletId: 2, destinationWalletId: 3, amountCent: 500 }
  state.pay = async request => {
    state.wallet.balanceCent -= request.amountCent
    state.wallet.availableBalanceCent -= request.amountCent
    state.transactions = [{ id: 31, transactionType: 'PAYMENT', sourceWalletId: 2, destinationWalletId: 3, amountCent: 500 }]
    return { ...tx, status }
  }
  state.getPayment = async () => ({ ...tx, status })
  state.confirmPayment = async () => { status = 'CONFIRMED'; return { ...tx, status } }
  await p.load()
  p.recipientId.value = '2'; p.paymentAmount.value = '5'
  await p.submitPayment()
  assert.equal(p.wallet.value.availableBalanceCent, 1500)
  assert.match(p.notice.value, /资金已冻结/)
  assert.equal(readPaymentPending(1, state.storage), null)
  await p.reviewPayment(state.transactions[0])
  assert.match(p.notice.value, /已确认解冻/)
  await p.reviewPayment(state.transactions[0])
  assert.match(p.notice.value, /已确认解冻/)
  assert.equal(state.views.length, 2)
  assert.equal(state.confirms.length, 1)
})

test('付款已成功但响应丢失，重新加载后沿用原编号重试，不重复扣款', async () => {
  const { state, page: p } = await page()
  let saved
  state.pay = async request => {
    if (!saved) {
      saved = { transactionId: 31, sourceWalletId: 2, destinationWalletId: 3, amountCent: request.amountCent, status: 'FROZEN' }
      state.wallet.balanceCent -= request.amountCent
      state.wallet.availableBalanceCent -= request.amountCent
      throw new Error('lost response')
    }
    return saved
  }
  await p.load()
  p.recipientId.value = '2'; p.paymentAmount.value = '5'
  await p.submitPayment()
  assert.ok(readPaymentPending(1, state.storage))
  assert.match(p.actionError.value, /暂未确认/)
  const next = await page(state)
  await next.page.load()
  await next.page.retryPayment()
  assert.equal(state.payments.length, 2)
  assert.equal(state.payments[0].requestId, state.payments[1].requestId)
  assert.equal(state.wallet.availableBalanceCent, 1500)
  assert.equal(readPaymentPending(1, state.storage), null)
})

test('确认解冻响应丢失后查询已确认状态，不会重复提交确认', async () => {
  const { state, page: p } = await page()
  let status = 'FROZEN'
  const tx = { transactionId: 31, sourceWalletId: 2, destinationWalletId: 3, amountCent: 500 }
  const entry = { id: 31, transactionType: 'PAYMENT', sourceWalletId: 2, destinationWalletId: 3, amountCent: 500 }
  state.getPayment = async () => ({ ...tx, status })
  state.confirmPayment = async () => { status = 'CONFIRMED'; throw new Error('lost response') }
  await p.load()
  await p.reviewPayment(entry)
  assert.match(p.actionError.value, /lost response/)
  await p.reviewPayment(entry)
  assert.match(p.notice.value, /已确认解冻/)
  assert.equal(state.confirms.length, 1)
})

test('提现待确认时不发起付款；付款确认期间切换账号不发起请求', async () => {
  const storage = memoryStorage()
  saveWithdrawalPending(1, { amountCent: 200, requestId: 'withdraw_previous' }, storage)
  const { state, page: p } = await page({ storage })
  state.pay = async () => { throw new Error('should not call') }
  await p.load()
  p.recipientId.value = '2'; p.paymentAmount.value = '5'
  await p.submitPayment()
  assert.equal(state.payments.length, 0)
  clearWithdrawalPending(1, storage)
  await p.load()
  state.confirmDialog = () => { state.token = 'session2'; return true }
  await p.submitPayment()
  assert.equal(state.payments.length, 0)
  assert.match(p.actionError.value, /登录状态已变化/)
})

test('余额不足且未授权透支时显示后端拒绝', async () => {
  const { state, page: p } = await page()
  state.pay = async () => { throw { response: { status: 409, data: { msg: '余额不足' } } } }
  await p.load()
  p.recipientId.value = '2'; p.paymentAmount.value = '25'
  await p.submitPayment()
  assert.equal(state.payments.length, 1)
  assert.equal(state.payments[0].amountCent, 2500)
  assert.equal('useCredit' in state.payments[0], false)
  assert.match(p.actionError.value, /余额不足/)
})

test('确认期间表单变化不改变已确认的收款方类型', async () => {
  const { state, page: p } = await page()
  state.pay = async req => ({ transactionId: 31, sourceWalletId: 2, destinationWalletId: 3, amountCent: req.amountCent, status: 'FROZEN' })
  await p.load()
  p.recipientId.value = '2'; p.paymentAmount.value = '5'
  state.confirmDialog = () => { p.recipientType.value = 'MERCHANT'; return true }
  await p.submitPayment()
  assert.equal(state.payments[0].recipientType, 'USER')
})

test('重复点击付款只发送一次，接收方流水不显示付款方确认入口', async () => {
  const { state, page: p } = await page()
  let finish, started
  const dispatched = new Promise(resolve => { started = resolve })
  state.pay = () => new Promise(resolve => { finish = resolve; started() })
  await p.load()
  p.recipientId.value = '2'; p.paymentAmount.value = '5'
  const first = p.submitPayment()
  await dispatched
  await p.submitPayment()
  assert.equal(state.payments.length, 1)
  finish({ transactionId: 31, sourceWalletId: 2, destinationWalletId: 3, amountCent: 500, status: 'FROZEN' })
  await first
  await p.reviewPayment({ id: 32, transactionType: 'PAYMENT', sourceWalletId: 3, destinationWalletId: 2 })
  assert.equal(state.views.length, 0)
})

test('钱包支付、查询与确认请求发送到已有接口', async () => {
  const source = (await readFile(new URL('../src/api/wallet.js', import.meta.url), 'utf8'))
    .replace(/^import .*$/gm, '').replace(/^export const /gm, 'const ')
  const calls = []
  const request = { get(...args) { calls.push(['GET', ...args]); return Promise.resolve() }, post(...args) { calls.push(['POST', ...args]); return Promise.resolve() } }
  const context = vm.createContext({ request })
  vm.runInContext(source + '\nthis.api = {payWallet, getWalletPayment, confirmWalletPayment}', context)
  await context.api.payWallet({ recipientType: 'USER', recipientId: 2, amountCent: 500, requestId: 'pay_test' })
  await context.api.getWalletPayment(31)
  await context.api.confirmWalletPayment(31)
  assert.deepEqual(calls.map(row => row.slice(0, 2)), [
    ['POST', '/wallets/me/payments'], ['GET', '/wallets/me/payments/31'], ['POST', '/wallets/me/payments/31/confirm']
  ])
})
