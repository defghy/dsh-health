import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { PatientRequest, PatientResult } from '../../src_host/types'
import { reqPatients } from '../api'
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

const patientStore = createStore<PatientStore>()((set, get) => {
  let bindingVersion = 0
  bindingStore.subscribe((state, previous) => {
    if (state.binding?.repository?.id === previous.binding?.repository?.id) return
    bindingVersion += 1
    set(initialState)
  })

  async function run(request: PatientRequest, onSaved?: () => void) {
    const state = get()
    const bindingId = bindingStore.getState().binding?.repository?.id
    if (!bindingId || state.loading || state.writing) return

    const loading = request.action === 'list'
    if (!loading && state.data?.bindingId !== bindingId) return

    const version = bindingVersion
    const current = () => version === bindingVersion
    const retry = () => { if (current()) void run(request, onSaved) }
    set({ loading, writing: !loading, failure: undefined })
    try {
      const result = await reqPatients(request, bindingId)
      if (!current()) return
      if (result.ok === false) {
        set({ failure: { message: result.error, retry: loading || retryableWrites.includes(result.error) ? retry : undefined } })
      } else if (result.bindingId === bindingId) {
        set({ data: result })
        onSaved?.()
      } else {
        set({ failure: { message: 'bindingChanged' } })
      }
    } catch {
      if (current()) set({ failure: { message: 'connectionError', retry } })
    } finally {
      if (current()) set({ loading: false, writing: false })
    }
  }

  return {
    ...initialState,
    load: () => run({ action: 'list' }),
    mutate: run,
    clearFailure: () => set({ failure: undefined }),
  }
})

/** 「我的」和「患者管理」共用的患者数据和操作。 */
export function usePatients() {
  return useStore(patientStore)
}
