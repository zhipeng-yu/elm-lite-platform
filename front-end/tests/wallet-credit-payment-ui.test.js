import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { yuanToCent, centToYuan, readWalletPending, saveWalletPending, clearWalletPending, newWalletRequestId } from '../src/utils/walletUi.js'
import { readWithdrawalPending, saveWithdrawalPending, clearWithdrawalPending, newWithdrawalRequestId } from '../src/utils/walletWithdrawalUi.js'
import { parseRecipientId, readPaymentPending, savePaymentPending, clearPaymentPending, newPaymentRequestId } from '../src/utils/walletPaymentUi.js'

function storage() {
  const data = new Map()
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) }
}

async function page(options = {}) {
  const source = await readFile(new URL('../src/views/wallet/WalletView.vue', import.meta.url), 'utf8')
  const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
  const state = { token: 'session1', wallet: { id: 2, balanceCent: 2000, frozenBalanceCent: 0, availableBalanceCent: 2000 },
                  payments: [], dialogs: [], storage: storage(), ...options }
  const context = vm.createContext({
    ref: value => ({ value }), onMounted() {},
    ElMessageBox: { confirm: async (...args) => { state.dialogs.push(args); return state.confirm ? state.confirm() : true } },
    getToken: () => state.token, getProfile: async () => ({ id: 1 }),
    getWallet: async () => ({ ...state.wallet }), openWallet: async () => {}, listWalletTransactions: async () => [],
    rechargeWallet: async () => {}, withdrawWallet: async () => {},
    payWallet: async req => { state.payments.push({ ...req }); return state.pay(req) },
    getWalletPayment: async () => {}, confirmWalletPayment: async () => {},
    yuanToCent, centToYuan,
    readWalletPending: user => readWalletPending(user, state.storage),
    saveWalletPending: (user, value) => saveWalletPending(user, value, state.storage),
    clearWalletPending: user => clearWalletPending(user, state.storage), newWalletRequestId,
    readWithdrawalPending: user => readWithdrawalPending(user, state.storage),
    saveWithdrawalPending: (user, value) => saveWithdrawalPending(user, value, state.storage),
    clearWithdrawalPending: user => clearWithdrawalPending(user, state.storage), newWithdrawalRequestId,
    parseRecipientId, readPaymentPending: user => readPaymentPending(user, state.storage),
    savePaymentPending: (user, value) => savePaymentPending(user, value, state.storage),
    clearPaymentPending: user => clearPaymentPending(user, state.storage),
    newPaymentRequestId: () => 'pay_01234567-89ab-4cde-8fab-0123456789ab', Number, Error
  })
  vm.runInContext(script + '\nthis.page = {load, submitPayment, retryPayment, paymentPending, paymentAmount, recipientId, useCredit, actionError}', context)
  return { state, page: context.page, source }
}

function paid(req) {
  return { transactionId: 31, sourceWalletId: 2, destinationWalletId: 3, amountCent: req.amountCent, status: 'FROZEN' }
}

test('透支授权写入待确认记录，并兼容旧记录', () => {
  const s = storage(), old = { recipientType: 'USER', recipientId: 2, amountCent: 2500, requestId: 'pay_old' }
  savePaymentPending(1, old, s)
  assert.deepEqual(readPaymentPending(1, s), old)
  const credit = { ...old, requestId: 'pay_credit', useCredit: true }
  savePaymentPending(1, credit, s)
  assert.deepEqual(readPaymentPending(1, s), credit)
  assert.throws(() => savePaymentPending(1, { ...old, useCredit: 'true' }, s), /无效/)
})

test('默认付款不授权透支，勾选后明确携带授权和确认提示', async () => {
  const { state, page: p, source } = await page()
  state.pay = async req => paid(req)
  await p.load()
  assert.equal(p.useCredit.value, false)
  p.recipientId.value = '2'; p.paymentAmount.value = '25'
  await p.submitPayment()
  assert.equal('useCredit' in state.payments[0], false)
  p.useCredit.value = true; p.recipientId.value = '2'; p.paymentAmount.value = '25'
  await p.submitPayment()
  assert.equal(state.payments[1].useCredit, true)
  assert.match(state.dialogs[1][0], /透支/)
  assert.equal(p.useCredit.value, false)
  assert.match(source, /v-model="useCredit"/)
})

test('透支付款结果不确定时，刷新重试保留原编号和原授权', async () => {
  const { state, page: p } = await page()
  state.pay = async req => { if (state.payments.length === 1) throw new Error('lost response'); return paid(req) }
  await p.load()
  p.useCredit.value = true; p.recipientId.value = '2'; p.paymentAmount.value = '25'
  await p.submitPayment()
  assert.equal(readPaymentPending(1, state.storage).useCredit, true)
  const next = await page(state)
  await next.page.load()
  await next.page.retryPayment()
  assert.equal(state.payments.length, 2)
  assert.equal(state.payments[0].requestId, state.payments[1].requestId)
  assert.equal(state.payments[1].useCredit, true)
  assert.equal(readPaymentPending(1, state.storage), null)
})

test('确认对话框期间更改表单不会改变已确认的透支选择', async () => {
  const { state, page: p } = await page()
  state.pay = async req => paid(req)
  await p.load()
  p.useCredit.value = true; p.recipientId.value = '2'; p.paymentAmount.value = '25'
  state.confirm = () => { p.useCredit.value = false; return true }
  await p.submitPayment()
  assert.equal(state.payments[0].useCredit, true)
})

test('旧付款待确认记录重试时仍不附加透支授权', async () => {
  const s = storage(), old = { recipientType: 'USER', recipientId: 2, amountCent: 500, requestId: 'pay_old' }
  savePaymentPending(1, old, s)
  const { state, page: p } = await page({ storage: s })
  state.pay = async req => paid(req)
  await p.load()
  await p.retryPayment()
  assert.equal(state.payments[0].requestId, 'pay_old')
  assert.equal('useCredit' in state.payments[0], false)
})
