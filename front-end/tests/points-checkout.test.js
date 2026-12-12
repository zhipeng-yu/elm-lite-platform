import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { applicableCoupons, couponDiscountCent } from '../src/utils/coupon.js'
import { maxCheckoutPoints, validateCheckoutPoints } from '../src/utils/pointsCheckout.js'
import { checkoutSubmitHint } from '../src/utils/checkoutValidation.js'

async function page(options = {}) {
  const source = await readFile(new URL('../src/views/order/CheckoutView.vue', import.meta.url), 'utf8')
  const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import[\s\S]*?from ['"][^'"]+['"]\s*$/gm, '')
  const state = { points: 50, addresses: [{ id: 1, isDefault: 1 }],
    items: [{ id: 10, shopId: 1, quantity: 1, stock: 5, status: 1, subtotalCent: 500 }],
    shop: { id: 1, businessStatus: 1, startPriceCent: 0, deliveryPriceCent: 200 }, coupons: [], payloads: [], redirects: [], ...options }
  const watchers = []
  const context = vm.createContext({
    ref: value => ({ value }), computed: fn => ({ get value() { return fn() } }),
    watch: (source, callback) => watchers.push({ source, callback }), onActivated() {},
    useRouter: () => ({ push() {}, replace: value => state.redirects.push(value) }),
    fetchAddresses: async () => state.addresses, fetchCartItems: async () => state.items,
    fetchShop: async () => state.shop, listMyCoupons: async () => state.coupons,
    getPointsBalance: async () => { if (state.points instanceof Error) throw state.points; return { availablePoints: state.points } },
    createOrder: async payload => { state.payloads.push(JSON.parse(JSON.stringify(payload))); return { id: 9 } },
    applicableCoupons, couponDiscountCent, maxCheckoutPoints, validateCheckoutPoints, checkoutSubmitHint,
    formatPriceCent: value => (value / 100).toFixed(2), ElMessage: { success() {} }, Number, Error
  })
  vm.runInContext(script + '\nthis.page = {load, handleSubmit, canSubmit, submitHint, selectedIds, selectedUserCouponId, availablePoints, selectedPoints, maxPoints, pointsError, pointsDiscountCent, payableTotalCent}', context)
  const flush = () => { for (let i = 0; i < 3; i++) for (const item of watchers) item.callback(item.source.value) }
  return { state, page: context.page, flush }
}

test('积分只能抵扣优惠券之后的商品金额，不能抵扣配送费', () => {
  assert.equal(maxCheckoutPoints(100, 500, 450), 50)
  assert.equal(maxCheckoutPoints(20, 500, 450), 20)
  assert.equal(maxCheckoutPoints(100, 500, 600), 0)
  assert.equal(maxCheckoutPoints(Number.MAX_SAFE_INTEGER + 1, 500, 0), 0)
  assert.equal(maxCheckoutPoints(9_999_999_999, 9_999_999_999, 0), 9_999_999_999)
  assert.equal(validateCheckoutPoints(0, 50), 0)
  for (const value of [-1, 1.5, NaN, 51, null]) assert.throws(() => validateCheckoutPoints(value, 50))
})

test('无积分抵扣时保留原下单接口，不发送 pointsToUse', async () => {
  const { state, page: p, flush } = await page()
  await p.load(); flush()
  assert.equal(p.payableTotalCent.value, 700)
  assert.equal(p.canSubmit.value, true)
  await p.handleSubmit()
  assert.equal(state.payloads.length, 1)
  assert.equal('pointsToUse' in state.payloads[0], false)
  assert.equal(state.redirects[0], '/orders/9')
})

test('使用积分时按 1 积分抵 1 分展示和提交', async () => {
  const { state, page: p, flush } = await page()
  await p.load(); flush()
  p.selectedPoints.value = 50
  assert.equal(p.maxPoints.value, 50)
  assert.equal(p.pointsDiscountCent.value, 50)
  assert.equal(p.payableTotalCent.value, 650)
  await p.handleSubmit()
  assert.equal(state.payloads[0].pointsToUse, 50)
})

test('优惠券后商品剩余金额决定积分上限，配送费保留', async () => {
  const coupons = [{ userCouponId: 7, shopId: 1, status: 'AVAILABLE', thresholdCent: 0, discountCent: 450,
    startsAt: '2020-01-01T00:00:00+08:00', expiresAt: '2099-01-01T00:00:00+08:00' }]
  const { state, page: p, flush } = await page({ points: 100, coupons })
  await p.load(); flush()
  p.selectedUserCouponId.value = 7; flush()
  assert.equal(p.maxPoints.value, 50)
  p.selectedPoints.value = 50
  assert.equal(p.payableTotalCent.value, 200)
  await p.handleSubmit()
  assert.equal(state.payloads[0].userCouponId, 7)
  assert.equal(state.payloads[0].pointsToUse, 50)
})

test('积分超限或非整数时阻止提交，购物车变化后重新限制上限', async () => {
  const { state, page: p, flush } = await page({ points: 300 })
  await p.load(); flush()
  p.selectedPoints.value = 301
  assert.equal(p.canSubmit.value, false)
  await p.handleSubmit()
  assert.equal(state.payloads.length, 0)
  p.selectedPoints.value = 1.5
  assert.equal(p.canSubmit.value, false)
  p.selectedPoints.value = 200
  p.selectedIds.value = []; flush()
  assert.equal(p.maxPoints.value, 0)
  assert.equal(p.selectedPoints.value, 0)
})

test('积分查询失败时允许不使用积分下单，且不会携带积分字段', async () => {
  const { state, page: p, flush } = await page({ points: new Error('network') })
  await p.load(); flush()
  assert.match(p.pointsError.value, /暂时无法获取/)
  assert.equal(p.availablePoints.value, 0)
  assert.equal(p.canSubmit.value, true)
  await p.handleSubmit()
  assert.equal('pointsToUse' in state.payloads[0], false)
})

test('返回结算时保留仍有效的积分，余额变化时限制到最新上限', async () => {
  const { state, page: p, flush } = await page({ points: 100 })
  await p.load(); flush()
  p.selectedPoints.value = 80
  await p.load(); flush()
  assert.equal(p.selectedPoints.value, 80)
  state.points = 30
  await p.load(); flush()
  assert.equal(p.selectedPoints.value, 30)
})
