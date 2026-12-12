import { newWalletRequestId } from './walletUi.js'

const PREFIX = 'elm-lite:wallet-withdrawal-pending:'
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/

function key(userId) {
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error('无法确认当前用户')
  return PREFIX + userId
}

function valid(value) {
  return value && Number.isSafeInteger(value.amountCent) && value.amountCent > 0 && value.amountCent <= 9_999_999_999 &&
    typeof value.requestId === 'string' && REQUEST_ID.test(value.requestId)
}

export function readWithdrawalPending(userId, storage = globalThis.sessionStorage) {
  const text = storage.getItem(key(userId))
  if (!text) return null
  let value
  try { value = JSON.parse(text) } catch { throw new Error('上次提现记录无法读取') }
  if (!valid(value)) throw new Error('上次提现记录格式异常')
  return { amountCent: value.amountCent, requestId: value.requestId }
}

export function saveWithdrawalPending(userId, value, storage = globalThis.sessionStorage) {
  if (!valid(value)) throw new Error('提现信息无效')
  const storageKey = key(userId), text = JSON.stringify(value)
  storage.setItem(storageKey, text)
  if (storage.getItem(storageKey) !== text) throw new Error('浏览器无法保存提现状态')
}

export function clearWithdrawalPending(userId, storage = globalThis.sessionStorage) {
  const storageKey = key(userId)
  storage.removeItem(storageKey)
  if (storage.getItem(storageKey) !== null) throw new Error('浏览器无法清除提现状态')
}

export function newWithdrawalRequestId(source = globalThis.crypto) {
  return newWalletRequestId(source).replace(/^recharge_/, 'withdraw_')
}
