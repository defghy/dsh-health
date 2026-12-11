import React, { useEffect, useRef, useState } from 'react'
import type { MedicalFileState, MedicalStatusResult, MedicalUploadBatchResult } from '../../../src_host/types'
import { reqMedicalStatus, reqUploadMedicalFiles } from '../../api'
import { Progress, RequestError } from '../../components/Controls'
import type { Translate } from '../../components/Controls'
import { AiSessions } from './AiSessions'
import type { SessionNavigation } from './AiSessions'

type Status = Extract<MedicalStatusResult, { ok: true }>
type FilePickerWindow = typeof window & {
  showOpenFilePicker: (options: {
    multiple: boolean
    types: { accept: Record<string, string[]> }[]
  }) => Promise<FileSystemFileHandle[]>
}

const fileLabels = {
  queued: 'medicalFileQueued',
  parsing: 'medicalFileParsing',
  succeeded: 'medicalFileSucceeded',
  failed: 'medicalFileFailed',
} satisfies Record<MedicalFileState, string>
const fileStates = Object.keys(fileLabels) as MedicalFileState[]

export function TabUploadMed({ bindingId, t, sessionNavigation }: {
  bindingId: string; t: Translate; sessionNavigation: SessionNavigation
}) {
  const [status, setStatus] = useState<Status>()
  const [statusError, setStatusError] = useState<string>()
  const [uploading, setUploading] = useState(false)
  const [feedback, setFeedback] = useState<MedicalUploadBatchResult>()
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

  /** 选择图片或 PDF，批量提交并显示结果。 */
  async function chooseFiles() {
    const instance = view.current
    if (!instance || !status?.current || statusError || upload.current) return
    upload.current = true
    try {
      const handles = await (window as FilePickerWindow).showOpenFilePicker({
        multiple: true,
        types: [{
          accept: {
            'image/*': ['.avif', '.bmp', '.gif', '.heic', '.heif', '.jpeg', '.jpg', '.png', '.svg', '.tif', '.tiff', '.webp'],
            'application/pdf': ['.pdf'],
          },
        }],
      }).catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return []
        throw error
      })
      if (view.current !== instance || !handles.length) return
      setUploading(true)
      setFeedback(undefined)
      const files = await Promise.all(handles.map(handle => handle.getFile()))
      if (view.current !== instance) return
      const result = await reqUploadMedicalFiles(bindingId, files)
      if (view.current !== instance) return
      setFeedback(result)
      refresh.current()
    } catch {
      if (view.current === instance) setFeedback({ ok: false, error: 'medicalUploadFailed' })
    } finally {
      upload.current = false
      if (view.current === instance) setUploading(false)
    }
  }

  return (
    <div className="health-stack">
      <AntCard className="health-card" bodyClassName="health-stack">
        <p className="health-muted">{t('uploadFileHelp')}</p>
        {status?.current ? <p>{t('currentPatient')} · <strong>{status.current.name}</strong></p>
          : status && <p className="health-muted">{t('medicalPatientRequired')}</p>}
        <div className="health-actions">
          <AntButton color="success" size="small" disabled={!status?.current || !!statusError || uploading}
            onClick={chooseFiles}>{t('uploadFile')}</AntButton>
          <AntButton color="success" size="small" disabled>{t('uploadFolder')}</AntButton>
        </div>
        {uploading && <Progress label={t('medicalUploading')} />}
        {feedback?.ok === false ? <RequestError message={feedback.error} t={t} />
          : feedback && <p role="status">
            {t('medicalUploaded')} {feedback.uploaded} · {t('medicalDuplicate')} {feedback.duplicates} · {t('medicalUploadRejected')} {feedback.failed}
          </p>}
        {statusError ? <RequestError message={statusError} retry={() => refresh.current()} t={t} />
          : !status && <Progress label={t('medicalStatusLoading')} />}
      </AntCard>
      <AiSessions batches={status?.batches} navigation={sessionNavigation} t={t} />
      {status && (
        <AntCard className="health-card" bodyClassName="health-stack">
          <h2>{t('medicalFiles')}</h2>
          <ul className="health-list">
            {fileStates.map(state => (
              <li key={state} className="health-upload-row">
                <span>{t(fileLabels[state])}</span>
                <strong>{status.counts[state]}</strong>
              </li>
            ))}
          </ul>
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
