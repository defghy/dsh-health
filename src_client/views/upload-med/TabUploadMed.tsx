import React, { useEffect, useRef, useState } from 'react'
import { Toast as AntToast } from 'antd-mobile'
import { Link } from 'react-router'
import { medicalFileAccept, supportsMedicalFile } from '@host/common'
import type { MedicalFileState, MedicalStatusResult, MedicalUploadBatchResult } from '@host/types'
import { reqMedicalStatus, reqPreviewMedicalFiles, reqStartSelfSession, reqUploadMedicalFiles } from '@client/api'
import { Progress, RequestError } from '@client/components/Controls'
import { appEl, useApp } from '@client/global'
import { useModal } from '@client/hooks/useModal'
import { usePatients } from '@client/store/patients'
import { useSessionPopup } from '@client/components/modal/SessionPopup'
import { AiSessions } from './AiSessions'
import { useMedFiles } from './useMedFiles'

type Status = Extract<MedicalStatusResult, { ok: true }>
type UploadFeedback = MedicalUploadBatchResult | { ok: false; error: 'medicalFolderUnsupported' }

const fileLabels = {
  queued: '待处理',
  parsing: '处理中',
  succeeded: '成功',
  failed: '失败',
} satisfies Record<MedicalFileState, string>
const fileStates = Object.keys(fileLabels) as MedicalFileState[]

const medicalFilePickerOptions: OpenFilePickerOptions = {
  multiple: true,
  types: [{ accept: medicalFileAccept }],
}

export function TabUploadMed() {
  const { t } = useApp()
  const [status, setStatus] = useState<Status>()
  const [statusError, setStatusError] = useState<string>()
  const [progress, setProgress] = useState<string>()
  const [selfError, setSelfError] = useState<string>()
  const [feedback, setFeedback] = useState<UploadFeedback>()
  const view = useRef<object>(undefined)
  const upload = useRef(false)
  const refresh = useRef<() => void>(() => {})
  const { chooseFiles, chooseDir } = useMedFiles()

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
        const result = await reqMedicalStatus()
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

  /** 读取所选资料，批量提交并显示结果。 */
  async function uploadFiles(folder: boolean) {
    const instance = view.current
    if (!instance || !status?.current || statusError || upload.current) return
    upload.current = true
    try {
      let files = folder
        ? (await chooseDir()).filter(supportsMedicalFile)
        : await chooseFiles(medicalFilePickerOptions)
      if (view.current !== instance) return
      if (!folder && !files.length) return
      setFeedback(undefined)
      let duplicates = 0
      let failed = 0
      if (folder) {
        if (!files.length) {
          await confirmFolder(0, 0, status.current.name)
          return
        }
        setProgress(t(`正在检查文件…`))
        const preview = await reqPreviewMedicalFiles(files)
        if (view.current !== instance) return
        if (preview.ok === false) return setFeedback(preview)
        duplicates = preview.duplicates
        failed = preview.failed
        files = preview.files.map(({ index }) => files[index])
        setProgress(undefined)
        if (!files.length) setFeedback({ ok: true, uploaded: 0, duplicates, failed })
        const decision = await confirmFolder(files.length, duplicates, status.current.name)
        if (decision !== 'confirm' || view.current !== instance) return
      }
      setProgress(t(`正在上传…`))
      const result = await reqUploadMedicalFiles(files)
      if (view.current !== instance) return
      setFeedback(result.ok ? { ...result, duplicates: result.duplicates + duplicates, failed: result.failed + failed } : result)
      if (result.ok && result.uploaded > 0) {
        AntToast.show({
          getContainer: appEl,
          position: 'center',
          maskClassName: 'health-queue-toast',
          content: t(`{count}个原始报告已加入队列，准备开始解析`).replace('{count}', String(result.uploaded)),
          duration: 2500,
        })
      }
      refresh.current()
    } catch (error) {
      if (view.current !== instance || (error instanceof DOMException && error.name === 'AbortError')) return
      const unsupported = error instanceof DOMException && error.name === 'NotSupportedError'
      setFeedback({ ok: false, error: unsupported ? 'medicalFolderUnsupported' : 'medicalUploadFailed' })
    } finally {
      upload.current = false
      if (view.current === instance) setProgress(undefined)
    }
  }

  const { data: patients } = usePatients()
  const uploadDisabled = !status?.current || !!statusError || !!progress
  const { confirm, alert } = useModal()
  const popupSession = useSessionPopup()

  async function openSelf(trigger: HTMLElement) {
    const instance = view.current
    if (!instance || !status?.current) return
    setSelfError(undefined)
    try {
      const result = await reqStartSelfSession(status.current.key)
      if (view.current !== instance) return
      if (result.ok === false) return setSelfError(result.error)
      popupSession(result, trigger)
    } catch {
      if (view.current === instance) setSelfError('selfSessionFailed')
    }
  }

  function confirmFolder(count: number, duplicates: number, name: string) {
    const title = t(`批量导入医疗报告`)
    const summary = t(`待处理文件 {count} 个，重复文件 {duplicates} 个。`)
      .replace('{count}', String(count))
      .replace('{duplicates}', String(duplicates))
    if (!count) return alert({ title, content: summary + t(`无需处理`) })

    return confirm({
      title,
      content: (
        <>
          <strong>{summary}{t(`将使用 agent 对待处理文件进行 JSON 解析（需花费 token），是否继续？`)}</strong>
          <ul style={{ paddingLeft: '1.2em', listStyle: 'disc' }}>
            <li>{t(`导入文件夹及子文件夹中的图片、PDF、电子表格和文本文档`)}</li>
            <li>{t(`保证文件夹下的报告属于同一患者，否则原始报告无法提取患者时，会认定属于 {name}`).replace('{name}', () => name)}</li>
          </ul>
        </>
      ),
      confirmText: t(`继续`),
    })
  }

  const [patientPromptBefore, patientPromptAfter] = t(`请先在「{patients}」中选择当前患者。`).split('{patients}')

  return (
    <div className="health-stack">
      <AntCard className="health-card" bodyClassName="health-stack">
        {status && !status.current && <p className="health-muted">
            {patientPromptBefore}<Link to="/me/patients">{t(`患者管理`)}</Link>{patientPromptAfter}
          </p>}
        <div className="health-actions">
          <AntButton color="success" size="small" disabled={uploadDisabled}
            onClick={() => void uploadFiles(false)}>{t(`文件`)}</AntButton>
          <AntButton color="success" size="small" disabled={uploadDisabled}
            onClick={() => void uploadFiles(true)}>{t(`文件夹`)}</AntButton>
          <span className="health-muted" style={{ flex: 1 }}>{t(`图片,文档,电子表格`)}</span>
        </div>
        <div className="health-actions">
          <AntButton color="primary" size="small" disabled={uploadDisabled || patients?.current?.key !== status?.current?.key}
            loading="auto" aria-haspopup="dialog" onClick={event => openSelf(event.currentTarget)}>
            {t('自述')}
          </AntButton>
          <span className="health-muted">{t(`自述&记录 病史/症状/饮食`)}</span>
        </div>
        {selfError && <RequestError message={selfError} />}
        {progress && <Progress label={progress} />}
        {feedback?.ok === false ? <RequestError message={feedback.error} />
          : feedback && <p role="status">
            {t(`已提交`)} {feedback.uploaded} · {t(`重复`)} {feedback.duplicates} · {t(`失败`)} {feedback.failed}
          </p>}
        {statusError ? <RequestError message={statusError} retry={() => refresh.current()} />
          : !status && <Progress label={t(`正在读取解析状态…`)} />}
      </AntCard>
      {status && (
        <AntCard className="health-card" bodyClassName="health-stack">
          <h2>{t(`报告解析`)}</h2>
          <div className="health-actions">
            {fileStates.map(state => (
              <span key={state} style={{ whiteSpace: 'nowrap' }}>
                {t(fileLabels[state])} <strong>{status.counts[state]}</strong>
              </span>
            ))}
          </div>
          <AiSessions batches={status.batches} />
        </AntCard>
      )}
    </div>
  )
}
