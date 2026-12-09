import React from 'react'
import {Navigate,useLocation} from 'react-router-dom'
import {useAuth} from '../context/AuthContext'
export default function RequireAuth({children,roles}) {
  const {user,ready}=useAuth(),location=useLocation()
  if(!ready)return <main className="page-wrap loading-state">Checking your session…</main>
  if(!user)return <Navigate to="/login" replace state={{from:location}}/>
  if(roles&&!roles.includes(user.role))return <main className="page-wrap"><div className="alert alert-error">Your account does not have access to this workspace.</div></main>
  return children
}
