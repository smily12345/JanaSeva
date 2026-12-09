import React,{useCallback,useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {Activity,ArrowRight,CheckCircle2,Clock3,FileText,LogOut,RefreshCw,ShieldCheck} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {getCitizenGrievances} from '../services/complaintService'
import {errorMessage} from '../services/api'
import './citizen-dashboard.css'

const PENDING=new Set(['Submitted','Under review','Assigned'])
const formatDate=value=>value?new Intl.DateTimeFormat(undefined,{dateStyle:'medium'}).format(new Date(value)):'—'
const Stat=({label,value,icon:Icon,tone})=><article className="citizen-stat panel"><span className={`citizen-stat-icon ${tone}`}><Icon size={18}/></span><span className="citizen-stat-label">{label}</span><strong>{value}</strong></article>

export default function CitizenDashboard(){
  const {user,logout}=useAuth()
  const [items,setItems]=useState([]),[total,setTotal]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(''),[signingOut,setSigningOut]=useState(false)
  const load=useCallback(async()=>{setLoading(true);setError('');try{const result=await getCitizenGrievances();setItems(result.items);setTotal(result.total)}catch(e){setItems([]);setTotal(0);setError(errorMessage(e))}finally{setLoading(false)}},[])
  useEffect(()=>{load()},[load])
  const pending=items.filter(g=>PENDING.has(g.status)).length
  const inProgress=items.filter(g=>g.status==='In progress').length
  const resolved=items.filter(g=>g.status==='Resolved').length
  async function signOut(){setSigningOut(true);try{await logout()}catch{/* local session is cleared by AuthContext even when the API is unavailable */}}

  return <main className="page-wrap citizen-dashboard">
    <div className="citizen-dashboard-heading">
      <div><div className="eyebrow">CITIZEN SERVICES / MY ACCOUNT</div><h1>Your dashboard</h1><p>View your profile and follow the progress of your grievances.</p></div>
      <div className="citizen-dashboard-actions"><Link className="button button-primary" to="/submit">Submit a grievance <ArrowRight size={16}/></Link><button className="button button-quiet" onClick={signOut} disabled={signingOut}><LogOut size={16}/>{signingOut?'Signing out…':'Sign out'}</button></div>
    </div>

    <section className="panel citizen-profile" aria-label="Citizen profile">
      <div className="citizen-profile-avatar">{(user?.fullName||'C').trim().charAt(0).toUpperCase()}</div>
      <div className="citizen-profile-info"><span className="result-label">SIGNED IN AS</span><h2>{user?.fullName||'Citizen'}</h2><p>{user?.email||'Email unavailable'}{user?.phone?` · ${user.phone}`:''}</p></div>
      <span className="citizen-profile-role"><ShieldCheck size={15}/> Citizen account</span>
    </section>

    {error&&<div className="alert alert-error" role="alert"><span>{error}</span><button className="button button-quiet" onClick={load}><RefreshCw size={15}/> Retry</button></div>}
    <section className="citizen-stats" aria-label="Grievance statistics">
      <Stat label="Total complaints" value={loading?'…':total} icon={FileText} tone="teal"/>
      <Stat label="Pending" value={loading?'…':pending} icon={Clock3} tone="amber"/>
      <Stat label="In progress" value={loading?'…':inProgress} icon={Activity} tone="blue"/>
      <Stat label="Resolved" value={loading?'…':resolved} icon={CheckCircle2} tone="green"/>
    </section>

    <section className="panel citizen-grievances">
      <div className="citizen-grievances-heading"><div><h2>Recent grievances</h2><p>Your newest reports appear first.</p></div><span className="small-count">{loading?'Loading…':`${total} total`}</span></div>
      {loading?<div className="loading-state"><span className="spinner"/> Loading your grievances…</div>:error?null:items.length===0?<div className="citizen-empty"><div className="aside-icon"><FileText size={20}/></div><h3>No grievances yet</h3><p>When you submit a grievance, its tracking ID and status will appear here.</p><Link className="button button-primary" to="/submit">Submit your first grievance <ArrowRight size={16}/></Link></div>:<div className="table-scroll"><table className="citizen-grievance-table"><thead><tr><th>Tracking ID</th><th>Title</th><th>Department</th><th>Date</th><th>Status</th><th></th></tr></thead><tbody>{items.slice(0,10).map(g=><tr key={g.id}><td><b className="citizen-tracking-id">{g.complaint_id}</b></td><td>{g.title}</td><td>{g.dept}</td><td>{formatDate(g.submittedAt||g.date)}</td><td><span className={`status-pill ${g.status==='Resolved'?'green':g.status==='Rejected'?'red':g.status==='Submitted'?'blue':'amber'}`}>{g.status}</span></td><td><Link className="citizen-view-link" to="/track" state={{complaintId:g.complaint_id}}>View details <ArrowRight size={14}/></Link></td></tr>)}</tbody></table></div>}
    </section>
  </main>
}
