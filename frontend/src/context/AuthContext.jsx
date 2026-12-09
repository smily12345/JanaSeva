import React,{createContext,useContext,useEffect,useState} from 'react'
import {api,responseData} from '../services/api'
const AuthContext=createContext(null)
const normalizeEmail=email=>email.trim().toLowerCase()
export function AuthProvider({children}) {
  const [user,setUser]=useState(()=>{try{return JSON.parse(sessionStorage.getItem('janaseva_user')||'null')}catch{return null}})
  const [ready,setReady]=useState(false)
  useEffect(()=>{const token=sessionStorage.getItem('janaseva_token');if(!token){setReady(true);return}
    api.get('/api/auth/me').then(r=>{const u=responseData(r).user;setUser(u);sessionStorage.setItem('janaseva_user',JSON.stringify(u))}).catch(()=>{setUser(null);sessionStorage.removeItem('janaseva_user');sessionStorage.removeItem('janaseva_token')}).finally(()=>setReady(true))
  },[])
  async function login(email,password){const d=responseData(await api.post('/api/auth/login',{email:normalizeEmail(email),password}));sessionStorage.setItem('janaseva_token',d.token);sessionStorage.setItem('janaseva_user',JSON.stringify(d.user));setUser(d.user);return d.user}
  async function register(fullName,email,password,phone){const d=responseData(await api.post('/api/auth/register',{fullName,email:normalizeEmail(email),password,...(phone?{phone}:{})}));return d.user}
  async function logout(){try{await api.post('/api/auth/logout')}finally{sessionStorage.removeItem('janaseva_token');sessionStorage.removeItem('janaseva_user');setUser(null)}}
  return <AuthContext.Provider value={{user,ready,login,register,logout}}>{children}</AuthContext.Provider>
}
export const useAuth=()=>useContext(AuthContext)
