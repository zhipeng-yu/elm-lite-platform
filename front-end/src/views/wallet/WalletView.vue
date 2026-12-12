<template>
  <main class="wallet-page">
    <header class="heading"><div><p class="eyebrow">我的账户</p><h1>我的钱包</h1><p class="muted">查看余额、模拟充值、提现、钱包付款和流水。</p></div><button class="secondary" :disabled="loading || busy || creditBusy" @click="load">刷新</button></header>
    <p v-if="loading" role="status">正在加载钱包…</p>
    <p v-if="error" class="error-text" role="alert">{{ error }} <button class="secondary" :disabled="loading" @click="load">重试</button></p>
    <template v-if="profile && !error">
      <p v-if="notice" class="notice" role="status">{{ notice }}</p>
      <p v-if="actionError" class="error-text" role="alert">{{ actionError }}</p>
      <section v-if="!wallet" class="surface-card empty-wallet">
        <h2>尚未开通钱包</h2><p class="muted">开通后可以查看钱包余额和使用模拟充值。</p>
        <p v-if="pending || withdrawalPending || paymentPending" class="error-text">本标签页有待确认的交易，无法自动开通新钱包，请先核对原钱包。</p>
        <button class="primary" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending" @click="createWallet">开通钱包</button>
      </section>
      <template v-else>
        <section class="balance surface-card" aria-label="钱包余额">
          <div><span>可用余额</span><strong>¥{{ centToYuan(wallet.availableBalanceCent) }}</strong></div>
          <div><span>总余额</span><b>¥{{ centToYuan(wallet.balanceCent) }}</b></div>
          <div><span>冻结余额</span><b>¥{{ centToYuan(wallet.frozenBalanceCent) }}</b></div>
        </section>
        <p class="muted">我的用户账号编号：<strong>{{ profile.id }}</strong>（可用于接收其他钱包付款）</p>
        <section v-if="pending" class="pending surface-card" role="status">
          <h2>上次充值的结果待确认</h2>
          <p>金额 ¥{{ centToYuan(pending.amountCent) }}。请先查看下方流水；重试会沿用原请求编号，避免重复入账。</p>
          <div class="actions"><button class="primary" :disabled="busy || loading || creditBusy" @click="retryRecharge">重试确认</button><button class="secondary" :disabled="busy || loading || creditBusy" @click="dismissPending">已查看流水，放弃重试</button></div>
        </section>
        <section v-if="withdrawalPending" class="pending surface-card" role="status">
          <h2>上次提现的结果待确认</h2>
          <p>金额 ¥{{ centToYuan(withdrawalPending.amountCent) }}。请先查看下方流水；重试会沿用原请求编号，避免重复扣款。</p>
          <div class="actions"><button class="primary" :disabled="busy || loading || creditBusy" @click="retryWithdrawal">重试确认</button><button class="secondary" :disabled="busy || loading || creditBusy" @click="dismissWithdrawal">已查看流水，放弃重试</button></div>
        </section>
        <section v-if="paymentPending" class="pending surface-card" role="status">
          <h2>上次钱包付款的结果待确认</h2>
          <p>金额 ¥{{ centToYuan(paymentPending.amountCent) }}<span v-if="paymentPending.useCredit"> · 已同意余额不足时使用透支</span>。请先查看下方流水；重试会沿用原请求编号，避免重复扣款。</p>
          <div class="actions"><button class="primary" :disabled="busy || loading || creditBusy" @click="retryPayment">重试确认</button><button class="secondary" :disabled="busy || loading || creditBusy" @click="dismissPayment">已查看流水，放弃重试</button></div>
        </section>
        <WalletCreditPanel :user-id="profile.id" :wallet-id="wallet.id" :parent-busy="busy || loading"
          :other-pending="Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending)"
          :refresh-key="creditRevision" @state-change="setCreditState" @updated="load" />
        <section class="surface-card recharge">
          <h2>模拟充值</h2><p class="muted">课程演示，不连接银行卡或真实支付渠道。奖励以当前规则和实际返回结果为准。</p>
          <form class="recharge-form" @submit.prevent="submitRecharge">
            <label for="recharge-amount">金额（元）</label>
            <input id="recharge-amount" v-model.trim="amount" inputmode="decimal" placeholder="例如 10.00" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending">
            <button class="primary" type="submit" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending">{{ busy ? '处理中…' : '模拟充值' }}</button>
          </form>
        </section>
        <section class="surface-card recharge">
          <h2>模拟提现</h2><p class="muted">课程演示，不连接银行卡。冻结余额不可提现；扣费及模拟到账金额以当前规则和实际结果为准。</p>
          <form class="recharge-form" @submit.prevent="submitWithdrawal">
            <label for="withdrawal-amount">金额（元）</label>
            <input id="withdrawal-amount" v-model.trim="withdrawalAmount" inputmode="decimal" placeholder="例如 10.00" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending">
            <button class="primary" type="submit" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending">{{ busy ? '处理中…' : '模拟提现' }}</button>
          </form>
        </section>
        <section class="surface-card recharge">
          <h2>钱包付款</h2><p class="muted">演示钱包之间的付款：收款方必须已开通钱包，到账金额先冻结，付款方确认后解冻。本操作暂未关联外卖订单。</p>
          <form class="payment-form" @submit.prevent="submitPayment">
            <label for="recipient-type">收款方类型</label><select id="recipient-type" v-model="recipientType" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending"><option value="USER">用户</option><option value="MERCHANT">商家</option></select>
            <label for="recipient-id">收款方账号编号</label><input id="recipient-id" v-model.trim="recipientId" inputmode="numeric" placeholder="输入账号编号" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending">
            <label for="payment-amount">金额（元）</label><input id="payment-amount" v-model.trim="paymentAmount" inputmode="decimal" placeholder="例如 5.00" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending">
            <label class="credit-option"><input v-model="useCredit" type="checkbox" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending">余额不足时允许透支</label>
            <button class="primary" type="submit" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending">{{ busy ? '处理中…' : '钱包付款' }}</button>
          </form>
          <p class="muted">勾选后，余额不足的差额可能计入借款；额度和实际结果以后端为准。</p>
        </section>
        <section aria-labelledby="transactions-heading">
          <div class="section-title"><h2 id="transactions-heading">钱包流水</h2><span class="muted">{{ transactions.length }} 笔</span></div>
          <p v-if="!transactions.length" class="surface-card muted">暂无钱包流水</p>
          <ul v-else class="transactions surface-card">
            <li v-for="entry in transactions" :key="entry.id"><div><strong>{{ typeName(entry.transactionType) }}</strong><p class="muted">{{ formatTime(entry.createdAt) }}<span v-if="entry.rewardCent > 0"> · {{ entry.transactionType === 'WITHDRAWAL' ? '扣回赠金' : '奖励' }} ¥{{ centToYuan(entry.rewardCent) }}</span><span v-if="entry.feeCent > 0"> · 扣费 ¥{{ centToYuan(entry.feeCent) }}</span></p></div><div class="transaction-actions"><span>{{ direction(entry) }}¥{{ centToYuan(entry.amountCent) }}</span><button v-if="entry.transactionType === 'PAYMENT' && entry.sourceWalletId === wallet.id" class="secondary" :disabled="busy || loading || Boolean(pending) || Boolean(withdrawalPending) || Boolean(paymentPending) || creditBusy || creditPending" @click="reviewPayment(entry)">查看并确认解冻</button></div></li>
          </ul>
        </section>
      </template>
    </template>
  </main>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import WalletCreditPanel from '@/views/wallet/WalletCreditPanel.vue'
import { ElMessageBox } from 'element-plus'
import { getToken } from '@/utils/auth'
import { getProfile } from '@/api/user'
import { getWallet, openWallet, listWalletTransactions, rechargeWallet, withdrawWallet, payWallet, getWalletPayment, confirmWalletPayment } from '@/api/wallet'
import { yuanToCent, centToYuan, readWalletPending, saveWalletPending, clearWalletPending, newWalletRequestId } from '@/utils/walletUi'
import { readWithdrawalPending, saveWithdrawalPending, clearWithdrawalPending, newWithdrawalRequestId } from '@/utils/walletWithdrawalUi'
import { parseRecipientId, readPaymentPending, savePaymentPending, clearPaymentPending, newPaymentRequestId } from '@/utils/walletPaymentUi'

const profile = ref(null), wallet = ref(null), transactions = ref([]), pending = ref(null), amount = ref('')
const withdrawalPending = ref(null), withdrawalAmount = ref('')
const paymentPending = ref(null), paymentAmount = ref(''), recipientType = ref('USER'), recipientId = ref(''), useCredit = ref(false)
const creditBusy = ref(false), creditPending = ref(false), creditRevision = ref(0)
const loading = ref(false), busy = ref(false), error = ref(''), actionError = ref(''), notice = ref('')
let loadedToken = null

function setCreditState(state) { creditBusy.value = Boolean(state.busy); creditPending.value = Boolean(state.pending) }

function formatTime(value) { return value ? String(value).replace('T', ' ') : '时间未知' }
function typeName(value) { return ({ RECHARGE: '模拟充值', PAYMENT: '钱包支付', WITHDRAWAL: '模拟提现', BORROW: '模拟借款', REPAYMENT: '模拟还款', REPAY: '模拟还款', CREDIT_BORROW: '透支', CREDIT_REPAY: '透支还款' })[value] || value || '钱包交易' }
function direction(entry) {
  if (entry.sourceWalletId === wallet.value?.id && entry.destinationWalletId !== wallet.value?.id) return '−'
  if (entry.destinationWalletId === wallet.value?.id && entry.sourceWalletId !== wallet.value?.id) return '+'
  return ''
}
function validWallet(value) {
  return value && Number.isSafeInteger(value.id) && value.id > 0 &&
    ['balanceCent', 'frozenBalanceCent', 'availableBalanceCent'].every(name => Number.isSafeInteger(value[name]) && value[name] >= 0)
}

async function load() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const token = getToken()
    if (!token) throw new Error('请先登录')
    const current = await getProfile()
    if (!Number.isSafeInteger(current?.id) || current.id <= 0) throw new Error('无法确认当前用户')
    const saved = readWalletPending(current.id)
    const savedWithdrawal = readWithdrawalPending(current.id)
    const savedPayment = readPaymentPending(current.id)
    let currentWallet
    try { currentWallet = await getWallet() }
    catch (err) { if (err.response?.status === 404) currentWallet = null; else throw err }
    if (currentWallet && !validWallet(currentWallet)) throw new Error('钱包金额数据异常，暂时无法展示')
    const history = currentWallet ? await listWalletTransactions() : []
    if (!Array.isArray(history)) throw new Error('钱包流水数据异常')
    if (getToken() !== token) throw new Error('登录状态已变化，请重新加载')
    loadedToken = token
    profile.value = current
    wallet.value = currentWallet
    pending.value = saved
    withdrawalPending.value = savedWithdrawal
    paymentPending.value = savedPayment
    transactions.value = history
    creditRevision.value += 1
  } catch (err) { error.value = err.response?.data?.msg || err.message || '钱包加载失败，请重试' }
  finally { loading.value = false }
}

async function createWallet() {
  if (busy.value || loading.value || !profile.value || wallet.value || pending.value || withdrawalPending.value || paymentPending.value || creditBusy.value || creditPending.value) return
  if (!loadedToken || getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新加载。'; return }
  busy.value = true
  notice.value = ''
  actionError.value = ''
  try {
    await openWallet()
    notice.value = '钱包已开通。'
  } catch (err) {
    if (err.response?.status === 409) notice.value = '钱包已开通，正在刷新。'
    else actionError.value = '开户结果未确认，请刷新钱包后再操作。'
  }
  try { await load() } finally { busy.value = false }
}

async function sendRecharge(isNew) {
  const request = pending.value
  if (!request || !profile.value || !wallet.value) return
  if (!loadedToken || getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新加载。'; return }
  actionError.value = ''
  notice.value = ''
  let result
  try { result = await rechargeWallet(request) }
  catch (err) {
    const status = err.response?.status
    if (isNew && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      try { clearWalletPending(profile.value.id); pending.value = null }
      catch { actionError.value = '无法清除充值状态，请先查看流水再操作。'; return }
      actionError.value = err.response?.data?.msg || '充值未成功，请刷新后重试。'
      await load()
    } else actionError.value = '充值结果暂未确认，请先查看流水，再用原编号重试。'
    return
  }
  if (getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新登录原账号查看流水。'; return }
  if (!Number.isSafeInteger(result?.amountCent) || result.amountCent !== request.amountCent || !Number.isSafeInteger(result.rewardCent) || result.rewardCent < 0) {
    actionError.value = '充值返回结果异常，请先查看流水，再用原编号重试。'
    return
  }
  try { clearWalletPending(profile.value.id); pending.value = null }
  catch { actionError.value = '充值已返回成功，但本地状态未清除，请先查看流水。'; return }
  notice.value = `模拟充值 ¥${centToYuan(result.amountCent)} 成功，奖励 ¥${centToYuan(result.rewardCent)}。`
  amount.value = ''
  await load()
}

async function submitRecharge() {
  if (busy.value || loading.value || !profile.value || !wallet.value || pending.value || withdrawalPending.value || paymentPending.value || creditBusy.value || creditPending.value) return
  if (!loadedToken || getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新加载。'; return }
  let amountCent
  try { amountCent = yuanToCent(amount.value) } catch (err) { actionError.value = err.message; return }
  busy.value = true
  actionError.value = ''
  try {
    await ElMessageBox.confirm(`确认模拟充值 ¥${centToYuan(amountCent)}？`, '确认充值', { type: 'warning', confirmButtonText: '确认充值', cancelButtonText: '取消' })
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载')
    const request = { amountCent, requestId: newWalletRequestId() }
    saveWalletPending(profile.value.id, request)
    pending.value = request
    await sendRecharge(true)
  } catch (err) { if (err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法准备充值，请检查浏览器存储设置' }
  finally { busy.value = false }
}

async function retryRecharge() {
  if (busy.value || loading.value || creditBusy.value || !pending.value || !wallet.value) return
  busy.value = true
  try { await sendRecharge(false) } finally { busy.value = false }
}

async function dismissPending() {
  if (busy.value || loading.value || creditBusy.value || !pending.value) return
  busy.value = true
  try {
    await ElMessageBox.confirm('请先查看钱包流水。如果上次请求稍后完成，发起新充值可能再次入账。确定放弃重试吗？', '放弃重试', { type: 'warning', confirmButtonText: '确定放弃', cancelButtonText: '继续检查' })
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载')
    clearWalletPending(profile.value.id)
    pending.value = null
    actionError.value = ''
  } catch (err) { if (err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法清除充值状态' }
  finally { busy.value = false }
}

async function sendWithdrawal(isNew) {
  const request = withdrawalPending.value
  if (!request || !profile.value || !wallet.value) return
  if (!loadedToken || getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新加载。'; return }
  actionError.value = ''
  notice.value = ''
  let result
  try { result = await withdrawWallet(request) }
  catch (err) {
    const status = err.response?.status
    if (isNew && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      try { clearWithdrawalPending(profile.value.id); withdrawalPending.value = null }
      catch { actionError.value = '无法清除提现状态，请先查看流水再操作。'; return }
      actionError.value = err.response?.data?.msg || '提现未成功，请刷新后重试。'
      await load()
    } else actionError.value = '提现结果暂未确认，请先查看流水，再用原编号重试。'
    return
  }
  if (getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新登录原账号查看流水。'; return }
  if (!Number.isSafeInteger(result?.amountCent) || result.amountCent !== request.amountCent ||
      !Number.isSafeInteger(result.feeCent) || result.feeCent < 0 ||
      !Number.isSafeInteger(result.netCent) || result.netCent < 0) {
    actionError.value = '提现返回结果异常，请先查看流水，再用原编号重试。'
    return
  }
  try { clearWithdrawalPending(profile.value.id); withdrawalPending.value = null }
  catch { actionError.value = '提现已返回成功，但本地状态未清除，请先查看流水。'; return }
  notice.value = `模拟提现 ¥${centToYuan(result.amountCent)}，扣费 ¥${centToYuan(result.feeCent)}，模拟到账 ¥${centToYuan(result.netCent)}。`
  withdrawalAmount.value = ''
  await load()
}

async function submitWithdrawal() {
  if (busy.value || loading.value || !profile.value || !wallet.value || pending.value || withdrawalPending.value || paymentPending.value || creditBusy.value || creditPending.value) return
  if (!loadedToken || getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新加载。'; return }
  let amountCent
  try { amountCent = yuanToCent(withdrawalAmount.value) } catch (err) { actionError.value = err.message; return }
  if (amountCent > wallet.value.availableBalanceCent) { actionError.value = '提现金额不能超过可用余额。'; return }
  busy.value = true
  actionError.value = ''
  try {
    await ElMessageBox.confirm(`确认模拟提现 ¥${centToYuan(amountCent)}？扣费及模拟到账金额以当前规则为准。`, '确认提现', { type: 'warning', confirmButtonText: '确认提现', cancelButtonText: '取消' })
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载')
    const request = { amountCent, requestId: newWithdrawalRequestId() }
    saveWithdrawalPending(profile.value.id, request)
    withdrawalPending.value = request
    await sendWithdrawal(true)
  } catch (err) { if (err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法准备提现，请检查浏览器存储设置' }
  finally { busy.value = false }
}

async function retryWithdrawal() {
  if (busy.value || loading.value || creditBusy.value || !withdrawalPending.value || !wallet.value) return
  busy.value = true
  try { await sendWithdrawal(false) } finally { busy.value = false }
}

async function dismissWithdrawal() {
  if (busy.value || loading.value || creditBusy.value || !withdrawalPending.value) return
  busy.value = true
  try {
    await ElMessageBox.confirm('请先查看钱包流水。如果上次请求稍后完成，发起新提现可能再次扣款。确定放弃重试吗？', '放弃重试', { type: 'warning', confirmButtonText: '确定放弃', cancelButtonText: '继续检查' })
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载')
    clearWithdrawalPending(profile.value.id)
    withdrawalPending.value = null
    actionError.value = ''
  } catch (err) { if (err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法清除提现状态' }
  finally { busy.value = false }
}

async function sendPayment(isNew) {
  const request = paymentPending.value
  if (!request || !profile.value || !wallet.value) return
  if (!loadedToken || getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新加载。'; return }
  actionError.value = ''
  notice.value = ''
  let result
  try { result = await payWallet(request) }
  catch (err) {
    const status = err.response?.status
    if (isNew && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      try { clearPaymentPending(profile.value.id); paymentPending.value = null }
      catch { actionError.value = '无法清除付款状态，请先查看流水再操作。'; return }
      actionError.value = err.response?.data?.msg || '付款未成功，请刷新后重试。'
      await load()
    } else actionError.value = '付款结果暂未确认，请先查看流水，再用原编号重试。'
    return
  }
  if (getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新登录原账号查看流水。'; return }
  if (!Number.isSafeInteger(result?.transactionId) || result.transactionId <= 0 ||
      result.sourceWalletId !== wallet.value.id || result.amountCent !== request.amountCent ||
      !['FROZEN', 'CONFIRMED'].includes(result.status)) {
    actionError.value = '付款返回结果异常，请先查看流水，再用原编号重试。'
    return
  }
  try { clearPaymentPending(profile.value.id); paymentPending.value = null }
  catch { actionError.value = '付款已返回成功，但本地状态未清除，请先查看流水。'; return }
  notice.value = result.status === 'FROZEN'
    ? `钱包付款 ¥${centToYuan(result.amountCent)} 成功，收款资金已冻结，可在流水中确认解冻。`
    : `钱包付款 ¥${centToYuan(result.amountCent)} 已确认解冻。`
  paymentAmount.value = ''
  recipientId.value = ''
  await load()
}

async function submitPayment() {
  if (busy.value || loading.value || !profile.value || !wallet.value || pending.value || withdrawalPending.value || paymentPending.value || creditBusy.value || creditPending.value) return
  if (!loadedToken || getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新加载。'; return }
  const targetType = recipientType.value, allowCredit = useCredit.value === true
  let amountCent, targetId
  try {
    amountCent = yuanToCent(paymentAmount.value)
    targetId = parseRecipientId(recipientId.value)
    if (!['USER', 'MERCHANT'].includes(targetType)) throw new Error('收款方类型无效')
    if (targetType === 'USER' && targetId === profile.value.id) throw new Error('不能向自己付款')
  } catch (err) { actionError.value = err.message; return }
  busy.value = true
  actionError.value = ''
  try {
    const label = targetType === 'USER' ? '用户' : '商家'
    const creditHint = allowCredit ? '余额不足时允许透支，差额将计入欠款。' : ''
    await ElMessageBox.confirm(`确认向${label}账号 ${targetId} 付款 ¥${centToYuan(amountCent)}？收款资金将先冻结。${creditHint}`, '确认付款', { type: 'warning', confirmButtonText: '确认付款', cancelButtonText: '取消' })
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载')
    const request = { recipientType: targetType, recipientId: targetId, amountCent, requestId: newPaymentRequestId() }
    if (allowCredit) request.useCredit = true
    savePaymentPending(profile.value.id, request)
    paymentPending.value = request
    useCredit.value = false
    await sendPayment(true)
  } catch (err) { if (err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法准备付款，请检查浏览器存储设置' }
  finally { busy.value = false }
}

async function retryPayment() {
  if (busy.value || loading.value || creditBusy.value || !paymentPending.value || !wallet.value) return
  busy.value = true
  try { await sendPayment(false) } finally { busy.value = false }
}

async function dismissPayment() {
  if (busy.value || loading.value || creditBusy.value || !paymentPending.value) return
  busy.value = true
  try {
    await ElMessageBox.confirm('请先查看钱包流水。如果上次请求稍后完成，发起新付款可能再次扣款。确定放弃重试吗？', '放弃重试', { type: 'warning', confirmButtonText: '确定放弃', cancelButtonText: '继续检查' })
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载')
    clearPaymentPending(profile.value.id)
    paymentPending.value = null
    actionError.value = ''
  } catch (err) { if (err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法清除付款状态' }
  finally { busy.value = false }
}

async function reviewPayment(entry) {
  if (busy.value || loading.value || !wallet.value || pending.value || withdrawalPending.value || paymentPending.value || creditBusy.value || creditPending.value ||
      entry.transactionType !== 'PAYMENT' || entry.sourceWalletId !== wallet.value.id || !Number.isSafeInteger(entry.id) || entry.id <= 0) return
  if (!loadedToken || getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新加载。'; return }
  busy.value = true
  actionError.value = ''
  notice.value = ''
  try {
    const payment = await getWalletPayment(entry.id)
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载')
    if (payment?.transactionId !== entry.id || payment.sourceWalletId !== wallet.value.id || !['FROZEN', 'CONFIRMED'].includes(payment.status)) throw new Error('付款状态异常，请刷新后重试')
    if (payment.status === 'CONFIRMED') { notice.value = '这笔付款已确认解冻。'; return }
    await ElMessageBox.confirm('确认这笔付款已完成，允许收款方使用被冻结的资金吗？', '确认解冻', { type: 'warning', confirmButtonText: '确认解冻', cancelButtonText: '暂不确认' })
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载')
    const result = await confirmWalletPayment(entry.id)
    if (getToken() !== loadedToken || result?.transactionId !== entry.id || result.status !== 'CONFIRMED') throw new Error('确认结果暂未明确，请刷新后再次查看')
    notice.value = '已确认解冻，收款方可以使用该笔资金。'
    await load()
  } catch (err) {
    if (err !== 'cancel' && err !== 'close') actionError.value = err.response?.data?.msg || err.message || '确认结果暂未明确，请刷新后再次查看'
  } finally { busy.value = false }
}

onMounted(load)
</script>

<style scoped>
.wallet-page { display: grid; gap: 20px; padding-bottom: 30px; }
.heading, .section-title { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.heading h1, .section-title h2 { margin: 4px 0; }
.heading p { margin: 6px 0; }
.balance { display: flex; flex-wrap: wrap; align-items: center; gap: 55px; background: #eef6ff; }
.balance div { display: grid; gap: 8px; color: #31577e; }
.balance strong { font-size: 32px; color: #1267c4; }
.balance b { font-size: 20px; }
.empty-wallet h2, .recharge h2, .pending h2 { margin: 0 0 8px; }
.pending { background: #fffbef; border-color: #e5b94c; }
.pending p { color: #705921; }
.notice { color: #16713c; }
.recharge-form { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.recharge-form input { min-height: 44px; width: 180px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; font: inherit; }
.payment-form { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.payment-form input, .payment-form select { min-height: 44px; width: 170px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; font: inherit; background: white; }
.payment-form .credit-option { display: inline-flex; align-items: center; gap: 8px; }
.payment-form input[type="checkbox"] { width: 18px; min-height: 18px; height: 18px; padding: 0; }
.transaction-actions { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 12px; }
.transactions { list-style: none; margin: 0; padding-top: 8px; padding-bottom: 8px; }
.transactions li { display: flex; align-items: center; justify-content: space-between; gap: 15px; padding: 14px 0; border-bottom: 1px solid var(--line); }
.transactions li:last-child { border-bottom: 0; }
.transactions p { margin: 5px 0 0; font-size: 13px; }
@media (max-width: 600px) { .heading { align-items: flex-start; flex-direction: column; } .balance { gap: 24px; } .recharge-form, .payment-form { align-items: stretch; flex-direction: column; } .recharge-form input, .payment-form input, .payment-form select { width: 100%; } }
</style>
