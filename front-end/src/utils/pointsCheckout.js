const MAX_ORDER_POINTS = 9_999_999_999

export function maxCheckoutPoints(availablePoints, productAmountCent, couponDiscountCent) {
  if (![availablePoints, productAmountCent, couponDiscountCent].every(value => Number.isSafeInteger(value) && value >= 0)) return 0
  return Math.min(availablePoints, Math.max(0, productAmountCent - couponDiscountCent), MAX_ORDER_POINTS)
}

export function validateCheckoutPoints(value, maximum) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('请输入 0 或正整数积分')
  if (!Number.isSafeInteger(maximum) || maximum < 0 || value > maximum) throw new Error('积分数量超过本单可用上限')
  return value
}
