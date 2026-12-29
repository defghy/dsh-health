import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { PatientRequest, PatientResult } from '@host/types'
import {
  reqAddPatient, reqCurrentPatient, reqDeletePatient, reqListPatients, reqRenamePatient, reqSelectPatient,
} from '@client/api'
import { bindingStore } from './github'

type PatientData = Extract<PatientResult, { ok: true }>
type PatientMutation = Exclude<PatientRequest, { action: 'list' | 'current' }>
type PatientFailure = { message: string; retry?: () => void }

interface PatientStore {
  data: PatientData | undefined
  failure: PatientFailure | undefined
  loading: boolean
  writing: boolean
  load: () => Promise<void>
  mutate: (request: PatientMutation, onSaved?: () => void) => Promise<void>
  clearFailure: () => void
}

const initialState = { data: undefined, failure: undefined, loading: false, writing: false }
const retryableWrites = ['patientWriteFailed', 'patientPathInvalid', 'patientConflict']

function requestPatients(request: PatientRequest): Promise<PatientResult> {
  switch (request.action) {
    case 'list':
      return reqListPatients()
    case 'current':
      return reqCurrentPatient()
    case 'select':
      return reqSelectPatient(request.key)
    case 'add':
      return reqAddPatient(request.key, request.name, request.operationId)
    case 'rename':
      return reqRenamePatient(request.key, request.name, request.operationId)
    case 'delete':
      return reqDeletePatient(request.key, request.operationId)
  }
}

const patientStore = createStore<PatientStore>()((set, get) => {
  let bindingVersion = 0
  bindingStore.subscribe((state, previous) => {
    if (state.binding?.repository?.id === previous.binding?.repository?.id) return
    bindingVersion += 1
    set(initialState)
  })

  async function run(request: PatientRequest, onSaved?: () => void) {
    const state = get()
    const repository = bindingStore.getState().binding?.repository
    if (!repository || state.loading || state.writing) return

    const loading = request.action === 'list'
    if (!loading && !state.data) return

    const version = bindingVersion
    const current = () => version === bindingVersion
    const retry = () => { if (current()) void run(request, onSaved) }
    let selectAfterAdd: string | undefined
    set({ loading, writing: !loading, failure: undefined })
    try {
      const result = await requestPatients(request)
      if (!current()) return
      if (result.ok === false) {
        set({ failure: { message: result.error, retry: loading || retryableWrites.includes(result.error) ? retry : undefined } })
      } else {
        set({ data: result })
        if (request.action === 'add' && !result.current) selectAfterAdd = request.key
        onSaved?.()
      }
    } catch {
      if (current()) set({ failure: { message: 'connectionError', retry } })
    } finally {
      if (current()) set({ loading: false, writing: false })
    }
    if (selectAfterAdd && current()) await run({ action: 'select', key: selectAfterAdd })
  }

  return {
    ...initialState,
    load: () => run({ action: 'list' }),
    mutate: run,
    clearFailure: () => set({ failure: undefined }),
  }
})

export const loadPatients = patientStore.getState().load

// 弹窗打开时记录患者，避免切换患者后把原有输入写入新档案。
export function getCurrentPatientKey() {
  return patientStore.getState().data?.current?.key
}

/** 标题栏和「患者管理」共用的患者数据和操作。 */
export function usePatients() {
  return useStore(patientStore)
}
