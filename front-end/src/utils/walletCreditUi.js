import { newWalletRequestId } from './walletUi.js'

const PREFIX = 'elm-lite:wallet-credit-pending:'
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/

function key(userId) {
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error('无法确认当前用户')
  return PREFIX + userId
}

function valid(value) {
  return value && ['BORROW', 'REPAYMENT'].includes(value.kind) &&
    Number.isSafeInteger(value.walletId) && value.walletId > 0 &&
    Number.isSafeInteger(value.amountCent) && value.amountCent > 0 && value.amountCent <= 9_999_999_999 &&
    typeof value.requestId === 'string' && REQUEST_ID.test(value.requestId)
}

export function readCreditPending(userId, storage = globalThis.sessionStorage) {
  const text = storage.getItem(key(userId))
  if (!text) return null
  let value
  try { value = JSON.parse(text) } catch { throw new Error('上次透支操作记录无法读取') }
  if (!valid(value)) throw new Error('上次透支操作记录格式异常')
  return { kind: value.kind, walletId: value.walletId, amountCent: value.amountCent, requestId: value.requestId }
}

export function saveCreditPending(userId, value, storage = globalThis.sessionStorage) {
  if (!valid(value)) throw new Error('透支操作信息无效')
  const storageKey = key(userId), text = JSON.stringify(value)
  storage.setItem(storageKey, text)
  if (storage.getItem(storageKey) !== text) throw new Error('浏览器无法保存透支操作状态')
}

export function clearCreditPending(userId, storage = globalThis.sessionStorage) {
  const storageKey = key(userId)
  storage.removeItem(storageKey)
  if (storage.getItem(storageKey) !== null) throw new Error('浏览器无法清除透支操作状态')
}

export function newCreditRequestId(kind, source = globalThis.crypto) {
  if (!['BORROW', 'REPAYMENT'].includes(kind)) throw new Error('透支操作类型无效')
  return newWalletRequestId(source).replace(/^recharge_/, kind === 'BORROW' ? 'borrow_' : 'repay_')
}
