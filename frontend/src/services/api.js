import axios from 'axios'

export const MOCK_MODE = import.meta.env.VITE_USE_MOCKS === 'true'
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000',
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
})
api.interceptors.request.use(config => {
  const token = sessionStorage.getItem('janaseva_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})
api.interceptors.response.use(response => response, error => {
  if (error.response?.status === 401) {
    sessionStorage.removeItem('janaseva_token')
    sessionStorage.removeItem('janaseva_user')
  }
  return Promise.reject(error)
})
export function responseData(result) { return result?.data?.data ?? result?.data }
export function errorMessage(error) { return error.response?.data?.error?.message || error.response?.data?.message || error.message || 'Request failed' }
