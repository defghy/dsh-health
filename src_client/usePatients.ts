import { useEffect, useRef, useState } from 'react'
import type { PatientRequest, PatientResult } from '../src_host/types'
import { reqPatients } from './api'

type PatientData = Extract<PatientResult, { ok: true }>
type PatientFailure = { message: string; retry?: () => void }

/** 管理「我的」和「患者管理」共用的患者状态与读写请求。 */
export function usePatients(bindingId: string, enabled: boolean, onBindingChanged: () => void) {
  const [data, setData] = useState<PatientData>()
  const [failure, setFailure] = useState<PatientFailure>()
  const [loading, setLoading] = useState(false)
  const [writing, setWriting] = useState(false)
  const version = useRef(0)

  useEffect(() => {
    if (!enabled) return
    void load()
    // Leaving 我的 invalidates any list request still in flight.
    return () => { version.current += 1 }
  }, [bindingId, enabled, onBindingChanged])

  async function load() {
    const request = ++version.current
    const current = () => version.current === request
    // Keep the latest state visible when moving between 我的 and 患者管理.
    setLoading(true)
    setFailure(undefined)
    try {
      const result = await reqPatients({ action: 'list' }, bindingId)
      if (!current()) return
      if (result.ok === false) {
        if (result.error === 'bindingChanged') onBindingChanged()
        else setFailure({ message: result.error, retry: () => void load() })
      } else if (result.bindingId === bindingId) setData(result)
    } catch {
      if (current()) setFailure({ message: 'connectionError', retry: () => void load() })
    } finally {
      if (current()) setLoading(false)
    }
  }

  async function mutate(request: PatientRequest, onSaved?: () => void) {
    const retry = () => { void mutate(request, onSaved) }
    const revision = ++version.current
    const current = () => revision === version.current
    setLoading(false)
    setWriting(true)
    setFailure(undefined)
    try {
      const result = await reqPatients(request, bindingId)
      if (!current()) return
      if (result.ok === false) {
        if (result.error === 'bindingChanged') onBindingChanged()
        else setFailure({
          message: result.error,
          retry: ['patientWriteFailed', 'patientPathInvalid', 'patientConflict'].includes(result.error) ? retry : undefined,
        })
      } else if (result.bindingId === bindingId) {
        setData(result)
        onSaved?.()
      }
    } catch {
      if (current()) setFailure({ message: 'connectionError', retry })
    } finally {
      if (current()) setWriting(false)
    }
  }

  return { data, loading, writing, failure, mutate, clearFailure: () => setFailure(undefined) }
}

export type PatientView = ReturnType<typeof usePatients>
