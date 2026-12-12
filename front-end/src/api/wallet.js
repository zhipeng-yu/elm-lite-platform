import request from './request'

export const getWallet = () => request.get('/wallets/me')
export const openWallet = () => request.post('/wallets/me')
export const listWalletTransactions = () => request.get('/wallets/me/transactions')
export const rechargeWallet = (data) => request.post('/wallets/me/recharges', data)
export const withdrawWallet = (data) => request.post('/wallets/me/withdrawals', data)
export const payWallet = (data) => request.post('/wallets/me/payments', data)
export const getWalletPayment = (id) => request.get(`/wallets/me/payments/${id}`)
export const confirmWalletPayment = (id) => request.post(`/wallets/me/payments/${id}/confirm`)
export const getWalletCredit = () => request.get('/wallets/me/credit')
export const borrowWalletCredit = (data) => request.post('/wallets/me/credit/borrows', data)
export const repayWalletCredit = (data) => request.post('/wallets/me/credit/repayments', data)
