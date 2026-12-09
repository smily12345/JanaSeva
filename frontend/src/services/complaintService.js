import { api, responseData, MOCK_MODE } from './api'

const label = value => ({ SUBMITTED:'Submitted', UNDER_REVIEW:'Under review', ASSIGNED:'Assigned', IN_PROGRESS:'In progress', RESOLVED:'Resolved', REJECTED:'Rejected' }[value] || value || 'Submitted')
function normalize(g) {
  return { ...g, id:g.id, complaint_id:g.trackingId, title:g.title, description:g.description,
    original_text:g.description, status:label(g.status), category:g.category?.name || 'Uncategorized',
    dept:g.department?.name || 'Unassigned', locality:g.location, date:g.submittedAt,
    urgency:g.priority ? g.priority[0]+g.priority.slice(1).toLowerCase() : 'Medium',
    predicted_department:g.department?.name, subcategory:g.category?.name }
}
export async function submitComplaint(payload) {
  let categoryId=payload.categoryId
  if(!categoryId&&payload.category){const categories=await getCategories();categoryId=categories.find(c=>c.name===payload.category)?.id}
  if(Object.prototype.hasOwnProperty.call(payload,'categoryId')&&!categoryId) throw new Error('Select a valid complaint category before submitting.')
  const result=responseData(await api.post('/api/grievances',{title:payload.title || payload.description.trim().slice(0,120), description:payload.description, categoryId, location:[payload.locality,payload.district].filter(Boolean).join(', ')}))
  const g=result.grievance
  if(payload.image) {
    const body=new FormData(); body.append('files',payload.image)
    try { await api.post(`/api/grievances/${g.id}/attachments`,body,{headers:{'Content-Type':'multipart/form-data'}}) }
    catch(error) { return {...normalize(g),id:g.id,complaint_id:g.trackingId,duplicateMatches:result.duplicateMatches||[],attachmentError:error.response?.data?.error?.message||error.message} }
  }
  return {...normalize(g), id:g.id, complaint_id:g.trackingId, duplicateMatches:result.duplicateMatches||[]}
}
export async function getComplaint(id) {
  if(String(id).startsWith('JS-')) return trackComplaint(id)
  const result=responseData(await api.get(`/api/grievances/${encodeURIComponent(id)}`))
  return normalize(result.grievance)
}
export async function trackComplaint(trackingId) {
  const result=responseData(await api.get(`/api/grievances/track/${encodeURIComponent(trackingId)}`))
  const g=result.grievance
  return { ...g, id:g.trackingId, complaint_id:g.trackingId, status:label(g.status), date:g.submittedAt,
    history:(g.statusHistory||[]).map(x=>({label:label(x.toStatus),date:x.createdAt,done:true})) }
}
export async function listComplaints() {
  const result=responseData(await api.get('/api/grievances',{params:{limit:100}}))
  return (result.items||[]).map(normalize)
}
export async function getCitizenGrievances() {
  const limit=100
  const first=responseData(await api.get('/api/grievances',{params:{page:1,limit,sortBy:'submittedAt',sortOrder:'desc'}}))
  const pages=first.pagination?.pages||1
  const later=await Promise.all(Array.from({length:Math.max(0,pages-1)},(_,index)=>
    api.get('/api/grievances',{params:{page:index+2,limit,sortBy:'submittedAt',sortOrder:'desc'}}).then(responseData)
  ))
  const items=[...(first.items||[]),...later.flatMap(page=>page.items||[])].map(normalize)
  return {items,total:first.pagination?.total??items.length}
}
export async function getDuplicates(id) {
  const result=responseData(await api.post(`/api/grievances/${encodeURIComponent(id)}/detect-duplicates`))
  return (result.matches||[]).map(x=>({...x,id:x.id,summary:x.title,similarity:Math.round(x.score*100)}))
}
const statusCode=value=>({'Submitted':'SUBMITTED','Under review':'UNDER_REVIEW','Assigned':'ASSIGNED','In progress':'IN_PROGRESS','Resolved':'RESOLVED','Rejected':'REJECTED'}[value]||value)
export async function assignComplaint(id,payload) {
  const user=JSON.parse(sessionStorage.getItem('janaseva_user')||'null')
  if(user?.role!=='ADMINISTRATOR')throw new Error('Only an administrator can reassign a grievance.')
  const depts=responseData(await api.get('/api/departments')).items||[]
  const department=depts.find(d=>d.name===payload.department)
  if(!department)throw new Error('Select a department that exists in the backend.')
  return responseData(await api.post('/api/assignments',{grievanceId:id,departmentId:department.id}))
}
export async function updateStatus(id,payload) { return responseData(await api.patch(`/api/grievances/${encodeURIComponent(id)}`,{status:statusCode(payload.status)})) }
export async function analyzeComplaint(id) {
  const result=responseData(await api.post(`/api/grievances/${encodeURIComponent(id)}/classify`))
  const a=result.analysis || {}
  return { ...a, predicted_department:a.departmentSuggestion, subcategory:a.categorySuggestion,
    confidence:a.confidence, explanation:a.rationale, keywords:a.keywords||[], urgency:a.prioritySuggestion,
    human_review_required:true, reviewRequired:true, reviewReasons:Array.isArray(a.reviewReasons)?a.reviewReasons:[],
    confidenceCalibrated:false, abstained:Boolean(a.abstained), rawPrediction:a.rawPrediction||null,
    mappingStatus:a.mappingStatus, departmentConflict:Boolean(a.departmentConflict), assessmentType:a.assessmentType }
}
export async function getCategories() {
  const result=responseData(await api.get('/api/categories'))
  if(!Array.isArray(result?.items)) throw new Error('The categories service returned an invalid response.')
  if(!result.items.every(category=>typeof category?.id==='string'&&typeof category?.name==='string')) throw new Error('The categories service returned an invalid category record.')
  return result.items
}
export async function getDepartments() { return (responseData(await api.get('/api/departments')).items||[]) }
export async function transcribeVoice(audio, language = 'auto') {
  if (MOCK_MODE) throw new Error('Voice transcription is unavailable while demo mode is enabled. Set VITE_USE_MOCKS=false to use the backend.');
  if (!(audio instanceof Blob) || audio.size === 0) throw new Error('The recording is empty. Record your complaint again.');
  const mime = (audio.type || 'audio/webm').split(';')[0].toLowerCase();
  const extension = ({ 'audio/webm':'webm', 'audio/ogg':'ogg', 'audio/wav':'wav', 'audio/x-wav':'wav', 'audio/mp4':'m4a', 'audio/mpeg':'mp3', 'audio/flac':'flac' })[mime];
  if (!extension) throw new Error('This browser recording format is not supported for transcription.');
  const body = new FormData();
  body.append('audio', audio, `recording.${extension}`);
  body.append('language', language || 'auto');
  return responseData(await api.post('/api/transcription', body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }));
}
