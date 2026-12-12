import { newWalletRequestId } from './walletUi.js'

const PREFIX = 'elm-lite:wallet-payment-pending:'
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/

function key(userId) {
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error('无法确认当前用户')
  return PREFIX + userId
}

function valid(value) {
  return value && ['USER', 'MERCHANT'].includes(value.recipientType) &&
    Number.isSafeInteger(value.recipientId) && value.recipientId > 0 &&
    Number.isSafeInteger(value.amountCent) && value.amountCent > 0 && value.amountCent <= 9_999_999_999 &&
    typeof value.requestId === 'string' && REQUEST_ID.test(value.requestId) &&
    (value.useCredit === undefined || typeof value.useCredit === 'boolean')
}

export function parseRecipientId(value) {
  const text = String(value ?? '').trim()
  if (!/^\d{1,16}$/.test(text)) throw new Error('请输入正确的收款方账号编号')
  const id = Number(text)
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('请输入正确的收款方账号编号')
  return id
}

export function readPaymentPending(userId, storage = globalThis.sessionStorage) {
  const text = storage.getItem(key(userId))
  if (!text) return null
  let value
  try { value = JSON.parse(text) } catch { throw new Error('上次钱包付款记录无法读取') }
  if (!valid(value)) throw new Error('上次钱包付款记录格式异常')
  const record = { recipientType: value.recipientType, recipientId: value.recipientId, amountCent: value.amountCent, requestId: value.requestId }
  if (value.useCredit !== undefined) record.useCredit = value.useCredit
  return record
}

export function savePaymentPending(userId, value, storage = globalThis.sessionStorage) {
  if (!valid(value)) throw new Error('钱包付款信息无效')
  const storageKey = key(userId), text = JSON.stringify(value)
  storage.setItem(storageKey, text)
  if (storage.getItem(storageKey) !== text) throw new Error('浏览器无法保存钱包付款状态')
}

export function clearPaymentPending(userId, storage = globalThis.sessionStorage) {
  const storageKey = key(userId)
  storage.removeItem(storageKey)
  if (storage.getItem(storageKey) !== null) throw new Error('浏览器无法清除钱包付款状态')
}

export function newPaymentRequestId(source = globalThis.crypto) {
  return newWalletRequestId(source).replace(/^recharge_/, 'pay_')
}
