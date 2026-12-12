<template>
  <section class="surface-card credit-panel" aria-labelledby="credit-heading">
    <h2 id="credit-heading">模拟透支</h2>
    <p class="muted">查看额度和欠款；借款、还款均为课程演示。到期后可能产生利息。</p>
    <p v-if="loading" role="status">正在加载透支信息…</p>
    <p v-if="creditError" class="error-text" role="status">{{ creditError }} <button class="secondary" type="button" :disabled="loading || busy" @click="loadCredit">重试</button></p>
    <p v-if="actionError" class="error-text" role="alert">{{ actionError }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <template v-if="credit">
      <p v-if="!credit.configured" class="muted">当前钱包尚未配置透支额度。</p>
      <div class="credit-stats">
        <div><span>授信额度</span><strong>¥{{ centToYuan(credit.creditLimitCent) }}</strong></div>
        <div><span>剩余额度</span><strong>¥{{ centToYuan(credit.availableCreditCent) }}</strong></div>
        <div><span>本金</span><strong>¥{{ centToYuan(credit.principalCent) }}</strong></div>
        <div><span>已计利息</span><strong>¥{{ centToYuan(credit.interestCent) }}</strong></div>
        <div><span>总欠款</span><strong>¥{{ centToYuan(credit.totalDebtCent) }}</strong></div>
      </div>
      <p class="muted">到期日：{{ credit.dueDate || '暂无' }}<span v-if="credit.configured"> · 还款期限 {{ credit.repaymentDays }} 天 · 日利率 {{ (credit.dailyRateBasisPoints / 100).toFixed(2) }}%</span></p>
    </template>
    <div v-if="pending" class="credit-pending" role="status">
      <strong>上次{{ pending.kind === 'BORROW' ? '借款' : '还款' }}的结果待确认</strong>
      <p>金额 ¥{{ centToYuan(pending.amountCent) }}。请先查看钱包流水；重试会沿用原编号。</p>
      <button class="primary" type="button" :disabled="busy || parentBusy || loading || pending.walletId !== walletId" @click="retry">重试确认</button>
      <button class="secondary" type="button" :disabled="busy || parentBusy || loading" @click="dismiss">已查看流水，放弃重试</button>
    </div>
    <template v-if="credit">
      <form class="credit-form" @submit.prevent="submit('BORROW')">
        <label for="credit-borrow">借款金额（元）</label><input id="credit-borrow" v-model.trim="borrowAmount" inputmode="decimal" placeholder="例如 5.00" :disabled="busy || loading || parentBusy || otherPending || Boolean(pending) || !credit.configured">
        <button class="primary" type="submit" :disabled="busy || loading || parentBusy || otherPending || Boolean(pending) || !credit.configured || credit.availableCreditCent === 0">模拟借款</button>
      </form>
      <form class="credit-form" @submit.prevent="submit('REPAYMENT')">
        <label for="credit-repay">还款金额（元）</label><input id="credit-repay" v-model.trim="repayAmount" inputmode="decimal" placeholder="例如 5.00" :disabled="busy || loading || parentBusy || otherPending || Boolean(pending)">
        <button class="primary" type="submit" :disabled="busy || loading || parentBusy || otherPending || Boolean(pending) || credit.totalDebtCent === 0">模拟还款</button>
      </form>
      <p class="muted">还款优先偿还利息；冻结余额和尚未消费的充值赠金不可用于还款。</p>
    </template>
  </section>
</template>

<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { getToken } from '@/utils/auth'
import { getWalletCredit, borrowWalletCredit, repayWalletCredit } from '@/api/wallet'
import { yuanToCent, centToYuan } from '@/utils/walletUi'
import { readCreditPending, saveCreditPending, clearCreditPending, newCreditRequestId } from '@/utils/walletCreditUi'

const props = defineProps({ userId: { type: Number, required: true }, walletId: { type: Number, required: true }, parentBusy: Boolean, otherPending: Boolean, refreshKey: Number })
const emit = defineEmits(['state-change', 'updated'])
const credit = ref(null), pending = ref(null), borrowAmount = ref(''), repayAmount = ref('')
const loading = ref(false), busy = ref(false), creditError = ref(''), actionError = ref(''), notice = ref('')
const storageError = ref(false)
let loadedToken = null, loadedUserId = null, loadedWalletId = null, generation = 0

function signal() { emit('state-change', { busy: busy.value, pending: Boolean(pending.value) || storageError.value }) }
function sameContext(version = generation) {
  return version === generation && loadedToken && getToken() === loadedToken &&
    props.userId === loadedUserId && props.walletId === loadedWalletId
}
function validCredit(value) {
  return value && value.walletId === props.walletId && typeof value.configured === 'boolean' &&
    ['creditLimitCent', 'repaymentDays', 'dailyRateBasisPoints', 'principalCent', 'interestCent', 'totalDebtCent', 'availableCreditCent']
      .every(field => Number.isSafeInteger(value[field]) && value[field] >= 0)
}

async function loadCredit() {
  if (loading.value || !sameContext()) return
  const version = generation
  loading.value = true
  creditError.value = ''
  try {
    const result = await getWalletCredit()
    if (!sameContext(version)) return
    if (!validCredit(result)) throw new Error('透支信息异常')
    credit.value = result
  } catch (err) {
    if (sameContext(version)) { credit.value = null; creditError.value = err.response?.data?.msg || err.message || '无法加载透支信息' }
  } finally { if (version === generation) loading.value = false }
}

async function initialize() {
  const version = ++generation
  loadedToken = getToken(); loadedUserId = props.userId; loadedWalletId = props.walletId
  credit.value = null; pending.value = null; creditError.value = ''; actionError.value = ''; notice.value = ''
  busy.value = false; loading.value = false; storageError.value = false
  try {
    if (!sameContext(version)) throw new Error('请先登录')
    pending.value = readCreditPending(loadedUserId)
    if (pending.value && pending.value.walletId !== loadedWalletId) actionError.value = '待确认记录属于原钱包，请核对钱包流水。'
  } catch (err) { storageError.value = true; actionError.value = err.message || '无法读取透支操作状态' }
  signal()
  await loadCredit()
}

async function send(isNew) {
  const request = pending.value, version = generation
  if (!request || request.walletId !== props.walletId || !sameContext(version)) return
  actionError.value = ''; notice.value = ''
  let result
  try {
    const payload = { amountCent: request.amountCent, requestId: request.requestId }
    result = await (request.kind === 'BORROW' ? borrowWalletCredit(payload) : repayWalletCredit(payload))
  } catch (err) {
    if (!sameContext(version)) return
    const status = err.response?.status
    if (isNew && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      try { clearCreditPending(loadedUserId); pending.value = null; signal() }
      catch { actionError.value = '无法清除透支操作状态，请先查看流水。'; return }
      actionError.value = err.response?.data?.msg || '操作未成功，请刷新后重试。'
      await loadCredit()
    } else actionError.value = '操作结果暂未确认，请先查看钱包流水，再用原编号重试。'
    return
  }
  if (!sameContext(version)) return
  if (!Number.isSafeInteger(result?.transactionId) || result.transactionId <= 0 || result.amountCent !== request.amountCent ||
      !['principalPaidCent', 'interestPaidCent', 'balanceAfterCent'].every(field => Number.isSafeInteger(result[field]) && result[field] >= 0)) {
    actionError.value = '操作返回结果异常，请先查看钱包流水，再用原编号重试。'
    return
  }
  try { clearCreditPending(loadedUserId); pending.value = null; signal() }
  catch { actionError.value = '操作已返回成功，但本地状态未清除，请先查看流水。'; return }
  notice.value = request.kind === 'BORROW'
    ? `模拟借款 ¥${centToYuan(result.amountCent)} 成功。`
    : `模拟还款 ¥${centToYuan(result.amountCent)} 成功，其中本金 ¥${centToYuan(result.principalPaidCent)}，利息 ¥${centToYuan(result.interestPaidCent)}。`
  borrowAmount.value = ''; repayAmount.value = ''
  await loadCredit()
  if (sameContext(version)) emit('updated')
}

async function submit(kind) {
  if (busy.value || loading.value || props.parentBusy || props.otherPending || pending.value || storageError.value || !credit.value || !sameContext()) return
  let amountCent
  try {
    amountCent = yuanToCent(kind === 'BORROW' ? borrowAmount.value : repayAmount.value)
    if (kind === 'BORROW' && (!credit.value.configured || amountCent > credit.value.availableCreditCent)) throw new Error('借款金额不能超过剩余透支额度')
    if (kind === 'REPAYMENT' && credit.value.totalDebtCent === 0) throw new Error('当前没有欠款')
  } catch (err) { actionError.value = err.message; return }
  const version = generation
  busy.value = true; actionError.value = ''; signal()
  try {
    const label = kind === 'BORROW' ? '借款' : '还款'
    await ElMessageBox.confirm(`确认模拟${label} ¥${centToYuan(amountCent)}？`, `确认${label}`, { type: 'warning', confirmButtonText: '确认', cancelButtonText: '取消' })
    if (!sameContext(version)) throw new Error('登录状态已变化，请重新加载')
    const request = { kind, walletId: loadedWalletId, amountCent, requestId: newCreditRequestId(kind) }
    saveCreditPending(loadedUserId, request)
    pending.value = request; signal()
    await send(true)
  } catch (err) {
    if (version === generation && err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法准备透支操作，请检查浏览器存储设置'
  } finally { if (version === generation) { busy.value = false; signal() } }
}

async function retry() {
  if (busy.value || loading.value || props.parentBusy || !pending.value || pending.value.walletId !== props.walletId) return
  const version = generation
  busy.value = true; signal()
  try { await send(false) } finally { if (version === generation) { busy.value = false; signal() } }
}

async function dismiss() {
  if (busy.value || loading.value || props.parentBusy || !pending.value) return
  const version = generation
  busy.value = true; signal()
  try {
    await ElMessageBox.confirm('请先查看钱包流水。如果上次请求稍后完成，发起新操作可能再次借款或还款。确定放弃重试吗？', '放弃重试', { type: 'warning', confirmButtonText: '确定放弃', cancelButtonText: '继续检查' })
    if (!sameContext(version)) throw new Error('登录状态已变化，请重新加载')
    clearCreditPending(loadedUserId); pending.value = null; actionError.value = ''
  } catch (err) {
    if (version === generation && err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法清除透支操作状态'
  } finally { if (version === generation) { busy.value = false; signal() } }
}

watch(() => [props.userId, props.walletId], initialize)
watch(() => props.refreshKey, () => { if (sameContext()) loadCredit() })
onMounted(initialize)
onBeforeUnmount(() => { generation++; emit('state-change', { busy: false, pending: false }) })
</script>

<style scoped>
.credit-panel h2 { margin: 0 0 8px; }
.credit-stats { display: flex; flex-wrap: wrap; gap: 22px; }
.credit-stats div { display: grid; gap: 6px; color: #31577e; }
.credit-stats strong { color: #1267c4; }
.credit-form { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 12px; }
.credit-form input { min-height: 44px; width: 180px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; font: inherit; }
.credit-pending { padding: 14px; margin: 12px 0; border: 1px solid #e5b94c; border-radius: 8px; background: #fffbef; }
.credit-pending button + button { margin-left: 8px; }
.notice { color: #16713c; }
</style>
