<template>
  <main class="mall">
    <header class="mall-heading">
      <div><p class="eyebrow">我的积分</p><h1>积分商城</h1><p class="muted">使用积分兑换演示商品，订单完成后可按规则获得积分。</p></div>
      <button class="secondary" :disabled="loading || busy" @click="load">刷新</button>
    </header>

    <p v-if="loading" role="status">正在加载积分商城…</p>
    <p v-if="error" class="error-text" role="alert">{{ error }} <button class="secondary" :disabled="loading" @click="load">重试</button></p>

    <template v-if="profile && !error">
      <section class="balance surface-card" aria-label="积分余额">
        <div><span>可用积分</span><strong>{{ balance }}</strong></div>
        <p>兑换仅生成演示记录，不提供真实券或商品。</p>
      </section>
      <section v-if="pending" class="pending surface-card" role="status">
        <h2>上次兑换的结果待确认</h2>
        <p>请先查看下方兑换记录，再重试确认；重试会使用原兑换编号，避免重复扣积分。</p>
        <div class="actions"><button class="primary" :disabled="busy || loading" @click="retryPending">重试确认</button><button class="secondary" :disabled="busy || loading" @click="dismissPending">已查看记录，放弃重试</button></div>
      </section>
      <p v-if="actionError" class="error-text" role="alert">{{ actionError }}</p>
      <p v-if="notice" class="notice" role="status">{{ notice }}</p>

      <section aria-labelledby="items-heading">
        <div class="section-title"><h2 id="items-heading">可兑换商品</h2><span class="muted">{{ items.length }} 件</span></div>
        <p v-if="!loading && items.length === 0" class="surface-card muted">暂无可兑换商品</p>
        <div v-else class="item-grid">
          <article v-for="item in items" :key="item.id" class="surface-card item-card">
            <span class="item-symbol" aria-hidden="true">礼</span><h3>{{ item.name }}</h3>
            <p><strong>{{ item.pointsCost }}</strong> 积分 <span class="muted">· 库存 {{ item.stock }}</span></p>
            <button class="primary" :disabled="!canRedeem(item)" @click="redeem(item)">{{ item.stock < 1 ? '已兑完' : balance < item.pointsCost ? '积分不足' : '兑换一件' }}</button>
          </article>
        </div>
      </section>

      <section aria-labelledby="grant-heading">
        <div class="section-title"><h2 id="grant-heading">积分获取明细</h2></div>
        <p class="muted">积分在到期日当天 00:00 起失效（北京时间）。</p>
        <p v-if="grantError" class="surface-card error-text" role="status">{{ grantError }}</p>
        <p v-else-if="grants.length === 0" class="surface-card muted">暂无积分获取记录</p>
        <ul v-else class="history surface-card">
          <li v-for="entry in grants" :key="entry.id">
            <div><strong>{{ grantSource(entry.sourceType) }}</strong><p class="muted">获得于 {{ entry.earnedOn || '未知' }} · 到期日 {{ entry.expiresOn || '未知' }}</p></div>
            <div>获得 {{ entry.awardedPoints }} 积分<p class="muted">批次剩余 {{ entry.remainingPoints }} 积分 · {{ grantStatus(entry) }}</p></div>
          </li>
        </ul>
      </section>

      <section aria-labelledby="spend-heading">
        <div class="section-title"><h2 id="spend-heading">订单积分记录</h2></div>
        <p v-if="spendError" class="surface-card error-text" role="status">{{ spendError }}</p>
        <p v-else-if="spends.length === 0" class="surface-card muted">暂无订单积分记录</p>
        <ul v-else class="history surface-card">
          <li v-for="entry in spends" :key="entry.id"><div><strong>订单 #{{ entry.orderId }}</strong><p class="muted">{{ formatTime(entry.createdAt) }}</p></div><span>{{ entry.points }} 积分 · {{ spendStatus(entry.status) }}</span></li>
        </ul>
      </section>

      <section aria-labelledby="history-heading">
        <div class="section-title"><h2 id="history-heading">我的兑换记录</h2></div>
        <p v-if="history.length === 0" class="surface-card muted">暂无兑换记录</p>
        <ul v-else class="history surface-card">
          <li v-for="entry in history" :key="entry.id"><div><strong>{{ entry.itemName }}</strong><span class="muted"> × {{ entry.quantity }} · {{ formatTime(entry.createdAt) }}</span></div><span>−{{ entry.totalPoints }} 积分</span></li>
        </ul>
      </section>
    </template>
  </main>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { ElMessageBox } from 'element-plus'
import { getProfile } from '@/api/user'
import { getPointsBalance, getPointsGrants, getPointsSpends, getMallItems, getMallRedemptions, createMallRedemption } from '@/api/pointsMall'
import { readMallPending, saveMallPending, clearMallPending, newMallRequestKey } from '@/utils/pointsMallPending'
import { getToken } from '@/utils/auth'

const profile = ref(null), balance = ref(0), items = ref([]), history = ref([]), pending = ref(null)
const loading = ref(false), busy = ref(false), error = ref(''), actionError = ref(''), notice = ref('')
const grants = ref([]), spends = ref([]), grantError = ref(''), spendError = ref('')
let loadedToken = null

function formatTime(value) { return value ? String(value).replace('T', ' ') : '时间未知' }
function grantSource(value) { return ({ ORDER: '订单积分', REVIEW: '评论积分', ACTIVITY: '活动积分' })[value] || '其他积分' }
function grantStatus(entry) { return entry.expired ? '已过期' : entry.remainingPoints === 0 ? '已用完' : '可用' }
function spendStatus(value) { return ({ SPENT: '已抵扣', RETURNED: '已返还' })[value] || '状态未知' }
function optionalList(promise) {
  return promise.then(data => Array.isArray(data) ? { data } : { failed: true }, () => ({ failed: true }))
}
function canRedeem(item) {
  return !loading.value && !busy.value && !pending.value && loadedToken && getToken() === loadedToken && Number.isSafeInteger(item.id) && item.id > 0 &&
    Number.isSafeInteger(item.pointsCost) && item.pointsCost > 0 && Number.isSafeInteger(item.stock) && item.stock > 0 &&
    Number.isSafeInteger(balance.value) && balance.value >= item.pointsCost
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
    const [value, catalog, records, grantResult, spendResult] = await Promise.all([
      getPointsBalance(), getMallItems(), getMallRedemptions(),
      optionalList(getPointsGrants()), optionalList(getPointsSpends())
    ])
    if (!Number.isSafeInteger(value?.availablePoints) || value.availablePoints < 0 || !Array.isArray(catalog) || !Array.isArray(records)) {
      throw new Error('积分数据异常，暂时无法展示')
    }
    if (getToken() !== token) throw new Error('登录状态已变化，请重新加载')
    loadedToken = token
    profile.value = current
    balance.value = value.availablePoints
    items.value = catalog
    history.value = records
    grants.value = grantResult.data || []
    spends.value = spendResult.data || []
    grantError.value = grantResult.failed ? '积分获取明细暂时无法加载，请点击刷新重试。' : ''
    spendError.value = spendResult.failed ? '订单积分记录暂时无法加载，请点击刷新重试。' : ''
    pending.value = readMallPending(current.id)
    if (pending.value && records.some(entry => entry.requestKey === pending.value.requestKey)) {
      clearMallPending(current.id)
      pending.value = null
      notice.value = '已确认上次兑换成功，请查看兑换记录。'
    }
  } catch (err) {
    error.value = err.response?.data?.msg || err.message || '加载失败，请稍后重试'
  } finally { loading.value = false }
}

async function sendPending(isNew) {
  const record = pending.value
  if (!record || !profile.value) return
  if (!loadedToken || getToken() !== loadedToken) { actionError.value = '登录状态已变化，请重新加载后重试。'; return }
  actionError.value = ''
  notice.value = ''
  try {
    await createMallRedemption(record)
  } catch (err) {
    const status = err.response?.status
    if (isNew && status >= 400 && status < 500 && status !== 408 && status !== 429) {
      try { clearMallPending(profile.value.id); pending.value = null }
      catch { actionError.value = '无法清除本地兑换状态，请查看兑换记录后重试。'; return }
      actionError.value = status === 409 ? '兑换未成功：积分不足、商品已下架或库存不足。请刷新后重试。' : (err.response?.data?.msg || '兑换未成功，请刷新后重试。')
      await load()
    } else {
      actionError.value = '兑换结果暂未确认，请先查看兑换记录，再使用原编号重试。'
    }
    return
  }
  try { clearMallPending(profile.value.id); pending.value = null }
  catch { actionError.value = '兑换已成功，但本地状态未清除，请刷新后查看兑换记录。'; return }
  notice.value = '兑换成功，已更新积分与兑换记录。'
  await load()
}

async function redeem(item) {
  if (!canRedeem(item)) return
  busy.value = true
  actionError.value = ''
  try {
    await ElMessageBox.confirm(`确认使用 ${item.pointsCost} 积分兑换「${item.name}」？`, '确认兑换', { type: 'warning', confirmButtonText: '确认兑换', cancelButtonText: '取消' })
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载后兑换')
    const record = { itemId: item.id, quantity: 1, requestKey: newMallRequestKey() }
    saveMallPending(profile.value.id, record)
    pending.value = record
    await sendPending(true)
  } catch (err) {
    if (err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法准备兑换，请检查浏览器存储设置'
  } finally { busy.value = false }
}

async function retryPending() {
  if (busy.value || loading.value || !pending.value) return
  busy.value = true
  try { await sendPending(false) } finally { busy.value = false }
}

async function dismissPending() {
  if (busy.value || loading.value || !pending.value) return
  busy.value = true
  try {
    await ElMessageBox.confirm('请先查看兑换记录。如果上次请求稍后完成，再次发起新兑换可能会扣除积分。确定放弃重试吗？', '放弃重试', { type: 'warning', confirmButtonText: '确定放弃', cancelButtonText: '继续检查' })
    if (!loadedToken || getToken() !== loadedToken) throw new Error('登录状态已变化，请重新加载后操作')
    clearMallPending(profile.value.id)
    pending.value = null
    actionError.value = ''
  } catch (err) {
    if (err !== 'cancel' && err !== 'close') actionError.value = err.message || '无法清除本地兑换状态'
  } finally { busy.value = false }
}

onMounted(load)
</script>

<style scoped>
.mall { display: grid; gap: 20px; padding-bottom: 30px; }
.mall-heading, .section-title { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
.mall-heading h1, .section-title h2 { margin: 4px 0; }
.mall-heading p { margin: 6px 0; }
.balance { display: flex; align-items: center; justify-content: space-between; gap: 20px; background: #eef6ff; }
.balance div { display: grid; gap: 4px; color: #31577e; }
.balance strong { color: #1267c4; font-size: 32px; }
.balance p { color: #526b83; font-size: 14px; }
.pending { border-color: #e5b94c; background: #fffbef; }
.pending h2 { margin: 0; font-size: 18px; }
.pending p { color: #705921; }
.notice { color: #16713c; }
.item-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
.item-card { display: grid; justify-items: start; gap: 10px; }
.item-card h3, .item-card p { margin: 0; }
.item-card p strong { color: #1267c4; font-size: 22px; }
.item-symbol { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: #e6f2ff; color: #1267c4; font-weight: bold; }
.history { list-style: none; margin: 0; padding-top: 8px; padding-bottom: 8px; }
.history li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; padding: 14px 0; border-bottom: 1px solid var(--line); }
.history li p { margin: 6px 0 0; }
.history li:last-child { border-bottom: 0; }
@media (max-width: 600px) { .mall-heading, .balance { align-items: flex-start; flex-direction: column; } .item-grid { grid-template-columns: 1fr; } }
</style>
