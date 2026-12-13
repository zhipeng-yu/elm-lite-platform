const PREFIX = 'elm-lite:wallet-recharge-pending:'
const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/
const MAX_CENT = 9_999_999_999

export function yuanToCent(value) {
  const input = String(value ?? '').trim()
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(input)) throw new Error('请输入正确金额，最多两位小数')
  const [whole, fraction = ''] = input.split('.')
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(result) || result <= 0 || result > MAX_CENT) throw new Error('金额必须大于 0 且不超过 99999999.99 元')
  return result
}

export function centToYuan(value) {
  if (!Number.isSafeInteger(value) || value < 0) return '—'
  const text = String(value).padStart(3, '0')
  return text.slice(0, -2) + '.' + text.slice(-2)
}

function key(userId) {
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error('无法确认当前用户')
  return PREFIX + userId
}

function valid(value) {
  return value && Number.isSafeInteger(value.amountCent) && value.amountCent > 0 && value.amountCent <= MAX_CENT &&
    typeof value.requestId === 'string' && REQUEST_ID.test(value.requestId)
}

export function readWalletPending(userId, storage = globalThis.sessionStorage) {
  const text = storage.getItem(key(userId))
  if (!text) return null
  let value
  try { value = JSON.parse(text) } catch { throw new Error('上次充值记录无法读取') }
  if (!valid(value)) throw new Error('上次充值记录格式异常')
  return { amountCent: value.amountCent, requestId: value.requestId }
}

export function saveWalletPending(userId, value, storage = globalThis.sessionStorage) {
  if (!valid(value)) throw new Error('充值信息无效')
  const storageKey = key(userId), text = JSON.stringify(value)
  storage.setItem(storageKey, text)
  if (storage.getItem(storageKey) !== text) throw new Error('浏览器无法保存充值状态')
}

export function clearWalletPending(userId, storage = globalThis.sessionStorage) {
  const storageKey = key(userId)
  storage.removeItem(storageKey)
  if (storage.getItem(storageKey) !== null) throw new Error('浏览器无法清除充值状态')
}

export function newWalletRequestId(source = globalThis.crypto) {
  if (typeof source?.randomUUID === 'function') return 'recharge_' + source.randomUUID()
  if (typeof source?.getRandomValues !== 'function') throw new Error('浏览器无法安全生成充值编号')
  const bytes = new Uint8Array(16)
  source.getRandomValues(bytes)
  return 'recharge_' + Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
}
