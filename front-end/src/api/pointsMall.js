import request from './request'

export const getPointsBalance = () => request.get('/points/me')
export const getPointsGrants = () => request.get('/points/me/grants')
export const getPointsSpends = () => request.get('/points/me/spends')
export const getMallItems = () => request.get('/points/mall/items')
export const getMallRedemptions = () => request.get('/points/mall/redemptions')
export const createMallRedemption = (data) => request.post('/points/mall/redemptions', data)
