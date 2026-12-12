import { formatPriceCent } from './format.js'

export function checkoutSubmitHint({
  loading, selectedItems, shop, selectedTotalCent, addressId, pointsSelectionError
}) {
  if (loading) return '正在更新订单信息…'
  if (!selectedItems.length) return '请选择要购买的商品'
  if (selectedItems.some(item => item.status !== 1 || item.stock < item.quantity)) return '部分商品已下架或库存不足，请返回购物车调整'
  if (shop?.businessStatus !== 1) return '店铺休息中，请营业后再下单'
  const shortfall = (shop?.startPriceCent ?? 0) - selectedTotalCent
  if (shortfall > 0) return `还差 ¥${formatPriceCent(shortfall)} 起送，请返回店铺加购`
  if (addressId == null) return '请选择收货地址'
  if (pointsSelectionError) return pointsSelectionError
  return ''
}
