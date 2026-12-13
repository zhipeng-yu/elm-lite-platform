import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { yuanToCent, centToYuan } from '../src/utils/walletUi.js'
import { readCreditPending, saveCreditPending, clearCreditPending, newCreditRequestId } from '../src/utils/walletCreditUi.js'

function memoryStorage() {
  const data = new Map()
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }
}

async function page(options = {}) {
  const source = await readFile(new URL('../src/views/wallet/WalletCreditPanel.vue', import.meta.url), 'utf8')
  const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
  const state = {
    token: 'session1', props: { userId: 1, walletId: 2, parentBusy: false, otherPending: false, refreshKey: 0 },
    credit: { configured: true, walletId: 2, creditLimitCent: 2000, repaymentDays: 30, dailyRateBasisPoints: 5,
              principalCent: 0, interestCent: 0, totalDebtCent: 0, availableCreditCent: 2000, dueDate: null },
    storage: memoryStorage(), borrows: [], repayments: [], events: [], ...options
  }
  const context = vm.createContext({
    ref: value => ({ value }), watch() {}, onMounted() {}, onBeforeUnmount() {},
    defineProps: () => state.props,
    defineEmits: () => (name, value) => state.events.push({ name, value }),
    ElMessageBox: { confirm: async (...args) => state.confirmDialog ? state.confirmDialog(...args) : true },
    getToken: () => state.token, getWalletCredit: async () => ({ ...state.credit }),
    borrowWalletCredit: async req => { state.borrows.push({ ...req }); return state.borrow(req) },
    repayWalletCredit: async req => { state.repayments.push({ ...req }); return state.repay(req) },
    yuanToCent, centToYuan,
    readCreditPending: user => readCreditPending(user, state.storage),
    saveCreditPending: (user, value) => saveCreditPending(user, value, state.storage),
    clearCreditPending: user => clearCreditPending(user, state.storage),
    newCreditRequestId: kind => kind === 'BORROW' ? 'borrow_0123' : 'repay_0123',
    Number, Error
  })
  vm.runInContext(script + '\nthis.page = {initialize, loadCredit, submit, retry, dismiss, credit, pending, borrowAmount, repayAmount, actionError, creditError, notice, busy}', context)
  return { state, page: context.page }
}

function ok(request, values = {}) {
  return { transactionId: 31, amountCent: request.amountCent, principalPaidCent: 0, interestPaidCent: 0, balanceAfterCent: 1000, ...values }
}

test('透支待确认状态按用户隔离，借款和还款使用不同编号', () => {
  const storage = memoryStorage(), entry = { kind: 'BORROW', walletId: 2, amountCent: 500, requestId: 'borrow_test' }
  saveCreditPending(1, entry, storage)
  assert.deepEqual(readCreditPending(1, storage), entry)
  assert.equal(readCreditPending(2, storage), null)
  assert.equal(newCreditRequestId('BORROW', { randomUUID: () => 'abcd' }), 'borrow_abcd')
  assert.equal(newCreditRequestId('REPAYMENT', { randomUUID: () => 'abcd' }), 'repay_abcd')
  assert.throws(() => saveCreditPending(1, { ...entry, amountCent: 0 }, storage))
  clearCreditPending(1, storage)
  assert.equal(readCreditPending(1, storage), null)
})

test('额度信息按服务端字段展示，超过剩余额度不会借款', async () => {
  const { state, page: p } = await page()
  state.borrow = async request => ok(request)
  await p.initialize()
  assert.equal(p.credit.value.availableCreditCent, 2000)
  p.borrowAmount.value = '21'
  await p.submit('BORROW')
  assert.equal(state.borrows.length, 0)
  assert.match(p.actionError.value, /剩余透支额度/)
  p.borrowAmount.value = '5'
  await p.submit('BORROW')
  assert.equal(state.borrows[0].amountCent, 500)
  assert.equal(state.borrows[0].requestId, 'borrow_0123')
  assert.equal(p.pending.value, null)
  assert.match(p.notice.value, /借款 ¥5.00 成功/)
  assert.ok(state.events.some(event => event.name === 'updated'))
})

test('还款结果按服务端本金与利息展示', async () => {
  const { state, page: p } = await page()
  state.credit = { ...state.credit, principalCent: 900, interestCent: 100, totalDebtCent: 1000, availableCreditCent: 1000 }
  state.repay = async request => ok(request, { principalPaidCent: 400, interestPaidCent: 100 })
  await p.initialize()
  p.repayAmount.value = '5'
  await p.submit('REPAYMENT')
  assert.equal(state.repayments[0].requestId, 'repay_0123')
  assert.match(p.notice.value, /本金 ¥4.00，利息 ¥1.00/)
  assert.equal(p.pending.value, null)
})

test('响应丢失后重新加载并以相同编号重试', async () => {
  const { state, page: first } = await page()
  state.borrow = async request => { if (state.borrows.length === 1) throw new Error('timeout'); return ok(request) }
  await first.initialize()
  first.borrowAmount.value = '5'
  await first.submit('BORROW')
  assert.ok(first.pending.value)
  assert.match(first.actionError.value, /未确认/)
  const next = await page(state)
  await next.page.initialize()
  await next.page.retry()
  assert.equal(state.borrows.length, 2)
  assert.equal(state.borrows[0].requestId, state.borrows[1].requestId)
  assert.equal(next.page.pending.value, null)
  assert.equal(readCreditPending(1, state.storage), null)
})

test('首次明确业务拒绝可重新选择；响应字段异常时保留原编号', async () => {
  const { state, page: p } = await page()
  await p.initialize()
  p.borrowAmount.value = '5'
  state.borrow = async () => { throw { response: { status: 409, data: { msg: '额度不足' } } } }
  await p.submit('BORROW')
  assert.equal(p.pending.value, null)
  assert.match(p.actionError.value, /额度不足/)
  state.borrow = async request => ({ amountCent: request.amountCent })
  await p.submit('BORROW')
  assert.ok(p.pending.value)
  assert.match(p.actionError.value, /返回结果异常/)
  assert.equal(readCreditPending(1, state.storage).requestId, 'borrow_0123')
})

test('旧钱包的待确认记录不会被新钱包重试', async () => {
  const storage = memoryStorage()
  saveCreditPending(1, { kind: 'BORROW', walletId: 9, amountCent: 500, requestId: 'borrow_old' }, storage)
  const { state, page: p } = await page({ storage })
  state.borrow = async request => ok(request)
  await p.initialize()
  await p.retry()
  assert.equal(state.borrows.length, 0)
  assert.match(p.actionError.value, /原钱包/)
  assert.ok(readCreditPending(1, storage))
})

test('重复点击和账号切换不会额外发送借款', async () => {
  const { state, page: p } = await page()
  let finish, started
  const dispatched = new Promise(resolve => { started = resolve })
  state.borrow = request => new Promise(resolve => { finish = () => resolve(ok(request)); started() })
  await p.initialize()
  p.borrowAmount.value = '5'
  const first = p.submit('BORROW')
  await dispatched
  await p.submit('BORROW')
  assert.equal(state.borrows.length, 1)
  finish()
  await first
  const next = await page()
  next.state.borrow = async request => ok(request)
  next.state.confirmDialog = () => { next.state.token = 'session2'; return true }
  await next.page.initialize()
  next.page.borrowAmount.value = '5'
  await next.page.submit('BORROW')
  assert.equal(next.state.borrows.length, 0)
})

test('浏览器存储失败或其他钱包操作待确认时不发起新操作', async () => {
  const storage = memoryStorage()
  const { state, page: p } = await page({ storage })
  state.borrow = async request => ok(request)
  await p.initialize()
  p.borrowAmount.value = '5'
  state.props.otherPending = true
  await p.submit('BORROW')
  assert.equal(state.borrows.length, 0)
  state.props.otherPending = false
  storage.setItem = () => { throw new Error('storage blocked') }
  await p.submit('BORROW')
  assert.equal(state.borrows.length, 0)
  assert.match(p.actionError.value, /storage blocked/)
})

test('透支页面连接现有查询、借款和还款接口', async () => {
  const api = await readFile(new URL('../src/api/wallet.js', import.meta.url), 'utf8')
  const parent = await readFile(new URL('../src/views/wallet/WalletView.vue', import.meta.url), 'utf8')
  assert.match(api, /request\.get\('\/wallets\/me\/credit'\)/)
  assert.match(api, /request\.post\('\/wallets\/me\/credit\/borrows'/)
  assert.match(api, /request\.post\('\/wallets\/me\/credit\/repayments'/)
  assert.match(parent, /<WalletCreditPanel/)
})
