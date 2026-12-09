import { api, responseData } from './api'
export async function getSummary() {
  const [overview,departments]=await Promise.all([api.get('/api/dashboard/overview'),api.get('/api/dashboard/departments')])
  const o=responseData(overview), d=responseData(departments).items||[]
  const status=[['Resolved',o.resolved],['In progress',o.inProgressGrievances],['Assigned',o.assignedGrievances],['Under review',o.underReviewGrievances],['Submitted',o.submittedGrievances],['Rejected',o.rejectedGrievances]].map(([name,value])=>({name,value:value||0}))
  return {...o,departments:d.map(x=>({name:x.department,value:Object.values(x.counts).reduce((a,b)=>a+b,0)})),status,urgency:[]}
}
export async function getSla() { return responseData(await api.get('/api/sla')) }
export async function getWeekly() {
  const items=responseData(await api.get('/api/dashboard/trends')).items||[]
  return items.map(x=>({day:x.month,count:x.submitted}))
}
