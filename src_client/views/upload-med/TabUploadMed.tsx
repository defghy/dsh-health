import React, { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { MedicalFileState, MedicalStatusResult } from '../../../src_host/types'
import { reqMedicalStatus, reqUploadMedicalFile } from '../../api'
import { Progress, RequestError } from '../../components/Controls'
import type { Translate } from '../../components/Controls'
import { AiSessions } from './AiSessions'
import type { SessionNavigation } from './AiSessions'

type Status = Extract<MedicalStatusResult, { ok: true }>

const fileLabels: Record<MedicalFileState, string> = {
  queued: 'medicalFileQueued',
  parsing: 'medicalFileParsing',
  succeeded: 'medicalFileSucceeded',
  failed: 'medicalFileFailed',
}

export function TabUploadMed({ bindingId, t, sessionNavigation }: {
  bindingId: string; t: Translate; sessionNavigation: SessionNavigation
}) {
  const [status, setStatus] = useState<Status>()
  const [statusError, setStatusError] = useState<string>()
  const [uploading, setUploading] = useState(false)
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>()
  const input = useRef<HTMLInputElement>(null)
  const view = useRef<object>()
  const upload = useRef(false)
  const refresh = useRef<() => void>(() => {})

  // BoundPanel remounts this view when the binding changes.
  useEffect(() => {
    const instance = {}
    view.current = instance
    let active = true
    let reading = false
    let refreshAgain = false
    let timer: ReturnType<typeof setTimeout>
    async function read() {
      clearTimeout(timer)
      if (!active || document.hidden) return
      if (reading) {
        refreshAgain = true
        return
      }
      reading = true
      refreshAgain = false
      try {
        const result = await reqMedicalStatus(bindingId)
        if (!active || refreshAgain) return
        if (result.ok === false) {
          if (result.error === 'bindingChanged') {
            setStatus(undefined)
            setFeedback(undefined)
          }
          setStatusError(result.error)
        }
        else {
          setStatusError(undefined)
          setStatus(result)
        }
      } catch {
        if (active && !refreshAgain) setStatusError('medicalStatusFailed')
      } finally {
        reading = false
        if (active && !document.hidden) {
          if (refreshAgain) void read()
          else timer = setTimeout(read, 2000)
        }
      }
    }
    refresh.current = () => { void read() }
    document.addEventListener('visibilitychange', refresh.current)
    void read()
    return () => {
      active = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh.current)
      view.current = undefined
    }
  }, [])

  async function submit(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || !status?.current || upload.current) return
    const instance = view.current
    upload.current = true
    setUploading(true)
    setFeedback(undefined)
    try {
      const result = await reqUploadMedicalFile(bindingId, file)
      if (view.current !== instance) return
      setFeedback(result.ok === false ? { message: result.error, error: true }
        : { message: result.duplicate ? 'medicalDuplicate' : 'medicalUploaded', error: false })
      refresh.current()
    } catch {
      if (view.current === instance) setFeedback({ message: 'medicalUploadFailed', error: true })
    } finally {
      upload.current = false
      if (view.current === instance) setUploading(false)
    }
  }

  return (
    <div className="health-stack">
      <AntCard className="health-card" bodyClassName="health-stack">
        <h2>{t('uploadFile')}</h2>
        <p className="health-muted">{t('uploadFileHelp')}</p>
        {status?.current ? <p>{t('currentPatient')} · <strong>{status.current.name}</strong></p>
          : status && <p className="health-muted">{t('medicalPatientRequired')}</p>}
        <input ref={input} type="file" accept="image/*,application/pdf,.pdf" hidden onChange={submit} />
        <div className="health-actions">
          <AntButton color="primary" disabled={!status?.current || !!statusError || uploading}
            onClick={() => input.current?.click()}>{t('medicalChooseFile')}</AntButton>
        </div>
        {uploading && <Progress label={t('medicalUploading')} />}
        {feedback?.error ? <RequestError message={feedback.message} t={t} />
          : feedback && <p role="status">{t(feedback.message)}</p>}
        {statusError ? <RequestError message={statusError} retry={() => refresh.current()} t={t} />
          : !status && <Progress label={t('medicalStatusLoading')} />}
      </AntCard>
      <AntCard className="health-card" bodyClassName="health-stack">
        <h2>{t('uploadFolder')}</h2>
        <p className="health-muted">{t('uploadFolderHelp')}</p>
        <div className="health-actions"><AntButton disabled>{t('unavailable')}</AntButton></div>
      </AntCard>
      <AiSessions batches={status?.batches} navigation={sessionNavigation} t={t} />
      {status && (
        <AntCard className="health-card" bodyClassName="health-stack">
          <h2>{t('medicalFiles')}</h2>
          {status.files.length ? (
            <ul className="health-list">
              {status.files.toReversed().map(file => (
                <li key={file.sequence} className="health-upload-row">
                  <span>{file.originalName}</span>
                  <span className="health-upload-state">{t(fileLabels[file.state])}</span>
                </li>
              ))}
            </ul>
          ) : <p className="health-muted">{t('medicalEmpty')}</p>}
        </AntCard>
      )}
      <style>{styles}</style>
    </div>
  )
}

const styles = `
.health-panel {
  .health-upload-row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 0;
    overflow-wrap: anywhere;
  }
  .health-upload-row + .health-upload-row { border-top: 1px solid var(--adm-color-border); }
}
`
