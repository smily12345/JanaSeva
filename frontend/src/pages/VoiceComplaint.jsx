import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, CheckCircle2, Globe2, Headphones, Info, Mic, MicOff, ShieldCheck, Square, Trash2, Volume2 } from 'lucide-react'
import { submitComplaint, transcribeVoice } from '../services/complaintService'
import { MOCK_MODE } from '../services/api'
import { voiceLabels } from '../translations/voice'
import '../voice.css'

const languages = [
  { value: 'auto', label: 'Detect automatically' },
  { value: 'en', label: 'English' },
  { value: 'te', label: 'Telugu' },
  { value: 'hi', label: 'Hindi' },
]
const categories = ['Water supply', 'Roads', 'Drainage', 'Garbage', 'Electricity', 'Public health', 'Other']
const errorMessage = (error, fallback) => error?.response?.data?.error?.message || error?.message || fallback
const transcriptionErrorMessage = (error, fallback) => {
  const code = error?.response?.data?.error?.code
  if (code === 'TRANSCRIPTION_NOT_CONFIGURED' || code === 'TRANSCRIPTION_INVALID_API_KEY') return 'Speech-to-text API configuration is invalid. Ask the administrator to check the backend API key.'
  if (code === 'TRANSCRIPTION_ACCESS_DENIED') return 'The configured speech API project does not have access to this transcription model.'
  if (code === 'TRANSCRIPTION_BILLING_LIMIT') return 'The speech-to-text API usage or billing limit has been reached. Contact the administrator.'
  if (code === 'TRANSCRIPTION_RATE_LIMIT') return 'The speech-to-text service is receiving too many requests. Wait briefly and retry.'
  if (code === 'TRANSCRIPTION_UNSUPPORTED_AUDIO' || code === 'TRANSCRIPTION_PROVIDER_BAD_REQUEST' || code === 'TRANSCRIPTION_PROVIDER_REJECTED') return 'The audio format or transcription request is not supported. Record again or choose a supported format.'
  if (code === 'TRANSCRIPTION_TIMEOUT') return 'Transcription took too long and timed out. Your recording is still available; please retry.'
  if (code === 'TRANSCRIPTION_UPSTREAM_UNAVAILABLE') return 'The transcription service is temporarily unavailable. Your recording is still available; please retry.'
  return errorMessage(error, fallback)
}

export default function VoiceComplaint() {
  const [uiLanguage, setUiLanguage] = useState('en')
  const [language, setLanguage] = useState('auto')
  const [recording, setRecording] = useState(false)
  const [finalizing, setFinalizing] = useState(false)
  const [micRequesting, setMicRequesting] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [audio, setAudio] = useState(null)
  const [audioUrl, setAudioUrl] = useState('')
  const [playbackError, setPlaybackError] = useState('')
  const [transcribing, setTranscribing] = useState(false)
  const [originalTranscript, setOriginalTranscript] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('')
  const [locality, setLocality] = useState('')
  const [district, setDistrict] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [result, setResult] = useState(null)
  const recorderRef = useRef(null)
  const streamRef = useRef(null)
  const audioUrlRef = useRef('')
  const mountedRef = useRef(true)
  const t = voiceLabels[uiLanguage]
  const recordingSupported = typeof window !== 'undefined' && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia
  const formattedTime = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`

  useEffect(() => {
    if (!recording) return undefined
    const timer = window.setInterval(() => setSeconds(value => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [recording])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const recorder = recorderRef.current
      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = null
        try { recorder.stop() } catch { /* the browser may already have stopped it */ }
      }
      streamRef.current?.getTracks().forEach(track => track.stop())
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    }
  }, [])

  function releaseAudio() {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current)
    audioUrlRef.current = ''
    setAudioUrl('')
    setAudio(null)
    setPlaybackError('')
    setSeconds(0)
  }

  async function startRecording() {
    if (!recordingSupported || recording || finalizing || micRequesting || transcribing) {
      if (!recordingSupported) setError(t.unsupported)
      return
    }
    setError('')
    setInfo('')
    setResult(null)
    setOriginalTranscript('')
    releaseAudio()
    setMicRequesting(true)
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mountedRef.current) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      const activeAudioTracks = stream.getAudioTracks().filter(track => track.readyState === 'live')
      if (activeAudioTracks.length === 0) {
        stream.getTracks().forEach(track => track.stop())
        throw new Error('No active microphone audio track was provided. Check your microphone and try again.')
      }
      streamRef.current = stream
      const supportedTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4']
      const mimeType = supportedTypes.find(type => MediaRecorder.isTypeSupported?.(type))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const chunks = []
      recorderRef.current = recorder
      recorder.ondataavailable = event => {
        if (event.data?.size > 0) chunks.push(event.data)
      }
      recorder.onerror = () => {
        if (mountedRef.current) {
          setError(t.recordError)
          setRecording(false)
        }
      }
      recorder.onstop = () => {
        // MediaRecorder emits its final dataavailable event before stop. Stop the
        // microphone only after collecting that event and assembling the Blob.
        const type = recorder.mimeType || chunks.find(chunk => chunk.type)?.type || 'audio/webm'
        const blob = new Blob(chunks, { type })
        stream.getTracks().forEach(track => track.stop())
        if (streamRef.current === stream) streamRef.current = null
        if (recorderRef.current === recorder) recorderRef.current = null
        if (!mountedRef.current) return
        setRecording(false)
        setFinalizing(false)
        if (!blob.size || !blob.type.startsWith('audio/')) {
          setAudio(null)
          setAudioUrl('')
          setError(t.noAudio)
          return
        }
        const url = URL.createObjectURL(blob)
        audioUrlRef.current = url
        setAudio(blob)
        setAudioUrl(url)
        setPlaybackError('')
      }
      recorder.start()
      activeAudioTracks.forEach(track => track.addEventListener('ended', () => {
        if (recorder.state !== 'inactive') {
          setError('The microphone disconnected. The recording has been stopped.');
          stopRecording();
        }
      }, { once: true }))
      setSeconds(0)
      setFinalizing(false)
      setRecording(true)
    } catch (err) {
      stream?.getTracks().forEach(track => track.stop())
      if (streamRef.current === stream) streamRef.current = null
      if (!mountedRef.current) return
      setRecording(false)
      const name = err?.name
      const message = name === 'NotAllowedError' || name === 'PermissionDeniedError'
        ? t.micDenied
        : name === 'NotFoundError' || name === 'DevicesNotFoundError'
          ? 'No microphone was found. Connect or enable a microphone and try again.'
          : name === 'NotReadableError' || name === 'TrackStartError'
            ? 'The microphone is busy or unavailable. Close other recording apps and try again.'
            : errorMessage(err, t.recordError)
      setError(message)
    } finally {
      if (mountedRef.current) setMicRequesting(false)
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current
    if (!recorder || recorder.state === 'inactive') return
    try {
      setFinalizing(true)
      recorder.stop()
      setRecording(false)
    } catch {
      streamRef.current?.getTracks().forEach(track => track.stop())
      setRecording(false)
      setFinalizing(false)
      setError(t.recordError)
    }
  }

  function clearRecording() {
    if (recording) stopRecording()
    releaseAudio()
    setOriginalTranscript('')
    setError('')
    setPlaybackError('')
    setInfo('')
    setResult(null)
    // Keep the editable complaint text: clearing a recording should not erase it.
  }

  async function handleTranscribe() {
    if (!audio || !audio.size) {
      setError(t.noAudio)
      return
    }
    setError('')
    setInfo('')
    setTranscribing(true)
    try {
      const response = await transcribeVoice(audio, language)
      const transcript = response?.transcription
      if (typeof transcript !== 'string' || !transcript.trim()) throw new Error('The transcription service returned no recognized speech.')
      setOriginalTranscript(transcript)
      setDescription(transcript)
      setInfo(response.detected_language ? `Detected language: ${response.detected_language}` : 'Transcription complete. Review and edit the text before submitting.')
    } catch (err) {
      setError(transcriptionErrorMessage(err, t.transcribeError))
    } finally {
      setTranscribing(false)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setInfo('')
    setResult(null)
    if (MOCK_MODE) {
      setError(t.backendOnly)
      return
    }
    if (!description.trim() || !category || !locality.trim() || !district.trim()) {
      setError(t.missingFields)
      return
    }
    setSubmitting(true)
    try {
      const response = await submitComplaint({ description, language, category, locality: locality.trim(), district: district.trim() })
      const id = response?.complaint_id || response?.id
      if (!id) throw new Error('The server response did not include a complaint ID.')
      setResult({ id })
    } catch (err) {
      setError(errorMessage(err, t.submitError))
    } finally {
      setSubmitting(false)
    }
  }

  return <main className="page-wrap voice-page" lang={uiLanguage === 'te' ? 'te' : 'en'}>
    <div className="page-heading voice-heading"><div><div className="eyebrow">{t.eyebrow}</div><h1>{t.title}</h1><p>{t.intro}</p></div><button type="button" className="language voice-ui-language" onClick={() => setUiLanguage(value => value === 'en' ? 'te' : 'en')} aria-label="Change interface language"><Globe2 size={16}/>{uiLanguage === 'en' ? 'తెలుగు' : 'English'}</button></div>
    <div className="voice-layout"><form className="panel voice-card" onSubmit={handleSubmit}>
      <div className="voice-language-row"><div><label htmlFor="voice-language">{t.language}</label><p>Transcription keeps your original spoken words.</p></div><select id="voice-language" value={language} onChange={event => setLanguage(event.target.value)}>{languages.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
      <div className={`record-box ${recording ? 'is-recording' : ''}`}><div className="record-icon"><Mic size={23}/></div><span className={`record-status ${recording ? 'recording-text' : ''}`}>{recording ? t.recording : finalizing ? 'Preparing audio…' : t.ready}</span><div className="record-timer" aria-live="polite">{formattedTime}</div><p>{recording ? 'Speak clearly. Your recording stays on this page until you request transcription.' : t.recordNote}</p><div className="record-actions">{recording ? <button type="button" className="button button-stop" onClick={stopRecording}><Square size={15} fill="currentColor"/> {t.stop}</button> : <button type="button" className="button button-primary" onClick={startRecording} disabled={!recordingSupported || finalizing || micRequesting || transcribing}>{micRequesting ? <><span className="spinner"/>{t.requesting}</> : finalizing ? 'Preparing audio…' : <><Mic size={16}/>{t.start}</>}</button>}</div></div>
      {!recordingSupported && <div className="alert alert-error" role="status"><Info size={17}/>{t.unsupported}</div>}
      {audioUrl && <section className="voice-audio"><div className="voice-section-heading"><div className="voice-section-icon"><Headphones size={18}/></div><div><h2>{t.listen}</h2><p>{t.duration}: {formattedTime} · {(audio.size / 1024).toFixed(1)} KB</p></div><button type="button" className="button button-quiet voice-delete" onClick={clearRecording}><Trash2 size={15}/>{t.delete}</button></div><audio controls src={audioUrl} muted={false} preload="metadata" aria-label={t.listen} onError={() => setPlaybackError('The browser could not play this recording. Try recording again in a supported browser.')}/>{playbackError && <div className="alert alert-error" role="alert"><AlertCircle size={17}/>{playbackError}</div>}<div className="voice-transcribe-row"><span><ShieldCheck size={15}/>{t.transcribeHelp}</span><button type="button" className="button button-quiet" onClick={handleTranscribe} disabled={transcribing || recording}>{transcribing ? <><span className="spinner spinner-teal"/>{t.transcribing}</> : <><Volume2 size={15}/>{t.transcribe}</>}</button></div></section>}
      <div className="voice-fields"><div className="voice-section-heading"><div className="voice-section-icon"><MicOff size={18}/></div><div><h2>{t.transcript}</h2><p>{originalTranscript ? 'Edit the recognized text if needed; the original transcription is retained.' : 'You can type a complaint here or transcribe your recording.'}</p></div></div><label htmlFor="voice-transcript">{t.transcript}</label><textarea id="voice-transcript" value={description} onChange={event => setDescription(event.target.value)} maxLength={10000} placeholder="Type your complaint or transcribe a recording…"/>{originalTranscript && description !== originalTranscript && <details className="original-transcript"><summary>{t.original}</summary><p dir="auto">{originalTranscript}</p></details>}
        <div className="voice-form-grid"><div className="field"><label htmlFor="voice-category">{t.category}</label><select id="voice-category" value={category} onChange={event => setCategory(event.target.value)} required><option value="">Select a category</option>{categories.map(value => <option key={value}>{value}</option>)}</select></div><div className="field"><label htmlFor="voice-locality">{t.locality}</label><input id="voice-locality" value={locality} onChange={event => setLocality(event.target.value)} required maxLength={120}/></div><div className="field"><label htmlFor="voice-district">{t.district}</label><input id="voice-district" value={district} onChange={event => setDistrict(event.target.value)} required maxLength={120}/></div></div>
      </div>
      <div className="voice-privacy"><ShieldCheck size={17}/><span>{t.privacy}</span></div>
      {info && <div className="alert alert-info" role="status"><Info size={17}/>{info}</div>}{error && <div className="alert alert-error" role="alert"><AlertCircle size={17}/>{error}</div>}
      {result && <div className="alert alert-success voice-success" role="status"><CheckCircle2 size={19}/><div><b>{t.success}</b><p>Complaint ID: <strong>{result.id}</strong></p><Link to="/track" state={{ complaintId: result.id }}>{t.track} <span aria-hidden="true">→</span></Link></div></div>}
      <div className="voice-submit-row"><span><ShieldCheck size={15}/> Review your text before you submit.</span><button className="button button-primary" disabled={submitting || recording || !description.trim()}>{submitting ? <><span className="spinner"/>{t.submitting}</> : <>{t.submit}<span aria-hidden="true">→</span></>}</button></div>
    </form><aside className="voice-aside"><section className="aside-card"><div className="aside-icon"><Mic size={20}/></div><h3>How voice reporting works</h3><div className="aside-step"><span>1</span><p><b>Record your report</b><small>Start recording only when you are ready.</small></p></div><div className="aside-step"><span>2</span><p><b>Listen and transcribe</b><small>Playback is local; transcription uploads the audio securely to Janaseva.</small></p></div><div className="aside-step"><span>3</span><p><b>Review and send</b><small>Edit your words and confirm before sending.</small></p></div></section><div className="privacy-card"><ShieldCheck size={18}/><div><b>Audio stays in this page</b><p>It is not saved in browser storage or attached to a complaint. It is uploaded only when you request transcription.</p></div></div><div className="voice-backend-note"><Info size={16}/><span>{MOCK_MODE ? t.backendOnly : t.transcribeHelp}</span></div></aside></div>
  </main>
}
