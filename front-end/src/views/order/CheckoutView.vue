<template>
  <div class="checkout">
    <div class="header">
      <el-button link @click="router.push('/cart')">← 返回购物车</el-button>
    </div>
    <h2>确认下单</h2>
    <div v-loading="loading" class="content">
      <el-alert
        v-if="errorMsg"
        type="error"
        :closable="false"
        show-icon
        :title="errorMsg"
        class="error"
      />
      <el-button v-if="errorMsg" :disabled="loading" @click="load">重新加载</el-button>
      <template v-else>
        <el-card class="panel">
          <template #header>
            <div class="panel-header">
              <span>收货地址</span>
              <el-button link type="primary" @click="router.push('/addresses?from=checkout')">管理地址</el-button>
            </div>
          </template>
          <el-empty
            v-if="addresses.length === 0"
            description="暂无收货地址"
            :image-size="60"
          >
            <el-button type="primary" @click="router.push('/addresses?from=checkout')">去新增地址</el-button>
          </el-empty>
          <el-radio-group v-else v-model="addressId" class="address-group">
            <el-radio v-for="address in addresses" :key="address.id" :value="address.id" border>
              {{ address.receiverName }} {{ address.receiverPhone }}
              <span class="address-detail">{{ address.addressDetail }}</span>
              <el-tag v-if="address.isDefault === 1" type="success" size="small">默认</el-tag>
            </el-radio>
          </el-radio-group>
        </el-card>

        <el-card class="panel">
          <template #header><span>商品清单</span></template>
          <el-empty v-if="cartItems.length === 0" description="购物车暂无商品"><el-button @click="router.push('/shops')">去选购</el-button></el-empty>
          <ul class="item-list">
            <li v-for="item in cartItems" :key="item.id">
              <el-checkbox :model-value="selectedIds.includes(item.id)" :aria-label="`选择 ${item.productName}`" :disabled="submitting" @change="toggle(item.id)" />
              <span class="item-name">{{ item.productName }} ×{{ item.quantity }}</span>
              <span class="item-price">¥{{ formatPriceCent(item.subtotalCent) }}</span>
            </li>
          </ul>
          <div class="summary">
            <p>商品小计：¥{{ formatPriceCent(selectedTotalCent) }}</p>
            <p>配送费：¥{{ formatPriceCent(deliveryFeeCent) }}</p>
            <p v-if="discountAmountCent > 0">优惠券：-¥{{ formatPriceCent(discountAmountCent) }}</p>
            <p v-if="pointsDiscountCent > 0">积分抵扣：-¥{{ formatPriceCent(pointsDiscountCent) }}</p>
            <p class="total">合计：¥{{ formatPriceCent(payableTotalCent) }}</p>
          </div>
        </el-card>

        <el-card class="panel">
          <template #header>
            <div class="panel-header">
              <span>优惠券</span>
              <el-button
                link
                type="primary"
                @click="router.push('/coupons/mine?from=checkout')"
              >
                查看我的券
              </el-button>
            </div>
          </template>

          <el-select
            v-model="selectedUserCouponId"
            clearable
            placeholder="不使用优惠券"
            :disabled="availableCoupons.length === 0"
          >
            <el-option
              v-for="coupon in availableCoupons"
              :key="coupon.userCouponId"
              :label="couponOptionLabel(coupon)"
              :value="coupon.userCouponId"
            />
          </el-select>

          <p
            v-if="
              myCoupons.length > 0 &&
              availableCoupons.length === 0
            "
          >
            当前订单暂无可用优惠券
          </p>
        </el-card>
        <el-card class="panel">
          <template #header><span>积分抵扣</span></template>
          <p v-if="pointsError" class="error-text" role="status">{{ pointsError }}</p>
          <template v-else>
            <p>可用 {{ availablePoints }} 积分，本单最多使用 {{ maxPoints }} 积分。</p>
            <p class="points-hint">1 积分抵扣 0.01 元商品金额，配送费不参与抵扣。</p>
            <div class="points-controls">
              <label for="checkout-points">使用积分</label>
              <el-input-number id="checkout-points" v-model="selectedPoints" :min="0" :max="maxPoints" :step="1" :precision="0" :disabled="loading || submitting || maxPoints === 0" />
              <el-button :disabled="loading || submitting || maxPoints === 0" @click="selectedPoints = maxPoints">使用本单上限</el-button>
            </div>
          </template>
        </el-card>
        <el-card class="panel">
          <template #header><span>备注</span></template>
          <el-input
            v-model="remark"
            type="textarea"
            :rows="2"
            maxlength="255"
            show-word-limit
            placeholder="选填，最多 255 个字符"
          />
        </el-card>

        <div class="footer">
          <p v-if="submitHint" role="status">{{ submitHint }}</p>
          <p v-if="submitError" role="alert" class="error-text">{{ submitError }} <el-button link @click="load">刷新订单信息</el-button> <el-button link @click="router.push('/orders')">查看是否已下单</el-button></p>
          <el-button type="primary" :loading="submitting" :disabled="!canSubmit" @click="handleSubmit">
            提交订单 · ¥{{ formatPriceCent(payableTotalCent) }}
          </el-button>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, onActivated, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useRouter } from 'vue-router'

import { fetchAddresses } from '@/api/address'
import { fetchCartItems } from '@/api/cart'
import { createOrder } from '@/api/order'
import { listMyCoupons } from '@/api/coupon'
import { fetchShop } from '@/api/shop'
import { getPointsBalance } from '@/api/pointsMall'
import { formatPriceCent } from '@/utils/format'
import { applicableCoupons, couponDiscountCent } from '@/utils/coupon'
import { maxCheckoutPoints, validateCheckoutPoints } from '@/utils/pointsCheckout'
import { checkoutSubmitHint } from '@/utils/checkoutValidation'

const router = useRouter()
const loading = ref(false)
const submitting = ref(false)
const errorMsg = ref('')
const addresses = ref([])
const cartItems = ref([])
const shop = ref(null)
const addressId = ref(null)
const selectedIds = ref([])
const remark = ref('')
const myCoupons = ref([])
const selectedUserCouponId = ref(null)
const availablePoints = ref(0)
const selectedPoints = ref(0)
const pointsError = ref('')
const submitError = ref('')
let initialized = false

const selectedItems = computed(() =>
  cartItems.value.filter((item) => selectedIds.value.includes(item.id))
)

const selectedTotalCent = computed(() =>
  selectedItems.value.reduce((sum, item) => sum + item.subtotalCent, 0)
)

const deliveryFeeCent = computed(() => shop.value?.deliveryPriceCent ?? 0)

const availableCoupons = computed(() =>
  applicableCoupons(
    myCoupons.value,
    shop.value?.id,
    selectedTotalCent.value
  )
)

const selectedCoupon = computed(() =>
  availableCoupons.value.find(
    (coupon) =>
      coupon.userCouponId === selectedUserCouponId.value
  ) ?? null
)

const discountAmountCent = computed(() =>
  couponDiscountCent(
    selectedCoupon.value,
    selectedTotalCent.value
  )
)

const maxPoints = computed(() => maxCheckoutPoints(availablePoints.value, selectedTotalCent.value, discountAmountCent.value))
const pointsSelectionError = computed(() => {
  try { validateCheckoutPoints(selectedPoints.value, maxPoints.value); return '' }
  catch (error) { return error.message }
})
const pointsDiscountCent = computed(() => pointsSelectionError.value ? 0 : selectedPoints.value)

const payableTotalCent = computed(() =>
  selectedTotalCent.value +
  deliveryFeeCent.value -
  discountAmountCent.value -
  pointsDiscountCent.value
)

watch(maxPoints, (maximum) => {
  if (Number.isSafeInteger(selectedPoints.value) && selectedPoints.value > maximum) selectedPoints.value = maximum
})

watch(availableCoupons, (coupons) => {
  const stillAvailable = coupons.some(
    (coupon) =>
      coupon.userCouponId === selectedUserCouponId.value
  )

  if (!stillAvailable) {
    selectedUserCouponId.value = null
  }
})

function couponOptionLabel(coupon) {
  return `${coupon.name}：满¥${formatPriceCent(
    coupon.thresholdCent
  )}减¥${formatPriceCent(coupon.discountCent)}`
}

const submitHint = computed(() =>
  checkoutSubmitHint({
    loading: loading.value,
    selectedItems: selectedItems.value,
    shop: shop.value,
    selectedTotalCent: selectedTotalCent.value,
    addressId: addressId.value,
    pointsSelectionError: pointsSelectionError.value
  })
)
const canSubmit = computed(() => !submitHint.value && !errorMsg.value && !submitting.value)

function toggle(id) {
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((value) => value !== id)
  } else {
    selectedIds.value = [...selectedIds.value, id]
  }
}

async function load() {
  loading.value = true
  errorMsg.value = ''
  try {
    const [addressList, cartList, pointsResult] = await Promise.all([
      fetchAddresses(),
      fetchCartItems(),
      getPointsBalance().then(data => ({ data }), () => ({ failed: true }))
    ])
    addresses.value = addressList
    cartItems.value = cartList
    shop.value = cartList.length > 0 ? await fetchShop(cartList[0].shopId) : null
    myCoupons.value = cartList.length > 0 ? await listMyCoupons() : []
    const balance = pointsResult.data?.availablePoints
    if (pointsResult.failed || !Number.isSafeInteger(balance) || balance < 0) {
      availablePoints.value = 0
      selectedPoints.value = 0
      pointsError.value = '积分余额暂时无法获取，可不使用积分下单，或点击重新加载。'
    } else {
      availablePoints.value = balance
      pointsError.value = ''
    }
    const defaultAddress = addressList.find((address) => address.isDefault === 1)
    addressId.value = initialized
      ? (addressList.some(address => address.id === addressId.value) ? addressId.value : null)
      : defaultAddress?.id ?? addressList[0]?.id ?? null
    selectedIds.value = initialized
      ? selectedIds.value.filter(id => cartList.some(item => item.id === id))
      : cartList.map(item => item.id)
    initialized = true
  } catch (error) {
    errorMsg.value = error.response?.data?.msg || '加载失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

async function handleSubmit() {
  if (!canSubmit.value) {
    return
  }
  submitting.value = true
  submitError.value = ''
  try {
    const payload = {
      addressId: addressId.value,
      cartItemIds: selectedIds.value,
      remark: remark.value || null
    }

    if (selectedCoupon.value) {
      payload.userCouponId =
        selectedUserCouponId.value
    }

    if (selectedPoints.value > 0) payload.pointsToUse = selectedPoints.value

    const order = await createOrder(payload)
    ElMessage.success('下单成功')
    initialized = false
    remark.value = ''
    selectedUserCouponId.value = null
    selectedPoints.value = 0
    router.replace(`/orders/${order.id}`)
  } catch (error) {
    submitError.value = error.response?.data?.msg || '网络暂时中断，尚未确认下单结果，请先查看订单再重试'
  } finally {
    submitting.value = false
  }
}

onActivated(load)
</script>

<style scoped>
.checkout {
  padding: 8px 0;
}

.header {
  margin-bottom: 8px;
}

.content {
  margin-top: 8px;
}

.error {
  margin-bottom: 12px;
}

.panel {
  margin-bottom: 14px;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.address-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: stretch;
}

.address-detail {
  color: #909399;
  margin: 0 8px;
}

.item-list {
  list-style: none;
}

.item-list li {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid #f0f0f0;
}

.item-name {
  flex: 1;
}

.item-price {
  font-weight: 700;
}

.summary {
  text-align: right;
  margin-top: 8px;
  color: #606266;
}

.summary .total {
  color: #f56c6c;
  font-size: 16px;
  font-weight: 700;
}

.points-hint { color: #606266; font-size: 13px; margin: 8px 0 12px; }
.points-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }

.footer {
  text-align: right;
}

.footer p { margin-bottom: 12px; line-height: 1.6; }
.address-group :deep(.el-radio) { height: auto; min-height: 48px; margin: 0; padding: 12px; white-space: normal; }
.address-group :deep(.el-radio__label) { min-width: 0; white-space: normal; overflow-wrap: anywhere; line-height: 1.6; }
.address-detail { display: block; margin: 4px 0; }
.item-name { min-width: 0; overflow-wrap: anywhere; }
.item-price { flex-shrink: 0; }
@media (max-width: 600px) {
  .footer { position: sticky; bottom: calc(66px + env(safe-area-inset-bottom)); z-index: 6; background: white; padding: 12px; border-radius: 10px; box-shadow: 0 2px 12px #0001; }
  .footer > .el-button { width: 100%; min-height: 44px; }
}
</style>
