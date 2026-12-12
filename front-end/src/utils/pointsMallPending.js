const PREFIX = 'elm-lite:mall-pending:'
const KEY_FORMAT = /^[A-Za-z0-9_.:-]{1,64}$/

function storageKey(userId) {
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error('无法确认当前用户')
  return PREFIX + userId
}

function valid(record) {
  return record && Number.isSafeInteger(record.itemId) && record.itemId > 0 &&
    record.quantity === 1 && typeof record.requestKey === 'string' && KEY_FORMAT.test(record.requestKey)
}

export function readMallPending(userId, storage = globalThis.sessionStorage) {
  const raw = storage.getItem(storageKey(userId))
  if (!raw) return null
  let record
  try { record = JSON.parse(raw) } catch { throw new Error('上次兑换记录无法读取，请联系管理员') }
  if (!valid(record)) throw new Error('上次兑换记录格式异常，请联系管理员')
  return { itemId: record.itemId, quantity: 1, requestKey: record.requestKey }
}

export function saveMallPending(userId, record, storage = globalThis.sessionStorage) {
  if (!valid(record)) throw new Error('兑换信息无效')
  const key = storageKey(userId)
  const text = JSON.stringify(record)
  storage.setItem(key, text)
  if (storage.getItem(key) !== text) throw new Error('浏览器无法保存兑换状态')
}

export function clearMallPending(userId, storage = globalThis.sessionStorage) {
  const key = storageKey(userId)
  storage.removeItem(key)
  if (storage.getItem(key) !== null) throw new Error('浏览器无法清除兑换状态')
}

export function newMallRequestKey(source = globalThis.crypto) {
  if (typeof source?.randomUUID === 'function') return 'mall:' + source.randomUUID()
  if (typeof source?.getRandomValues !== 'function') throw new Error('浏览器无法安全生成兑换编号')
  const bytes = new Uint8Array(16)
  source.getRandomValues(bytes)
  return 'mall:' + Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
}
