import type { Context } from '@deepseek-ai/cordis'
import { checkAuthorization, getBinding, resetBinding } from './binding'
import { resetGitHubSettings } from './store/github'
import { initCtx, repoQueue } from './global'
import { repositorySync } from './utils/repository-sync'
import { resumePatientWrite } from './routes/patients/journal'
import { stopMedicalQueue, wakeMedicalQueue } from './medical/worker'
import { installSkills } from '@host/templates/install-skills'
import './routes'

export const inject = [
  'connection', 'credentials', 'workspaceRegistry', 'sessionController', 'agents', 'subagents', 'sessionQuery', 'sessions', 'permissionPresets',
]

export function apply(ctx: Context) {
  ctx.effect(() => initCtx(ctx), 'health: Host context')
  ctx.effect(() => {
    void resumeBinding().catch(() => undefined)
    return () => {
      stopMedicalQueue()
      resetBinding()
      resetGitHubSettings()
    }
  }, 'health: GitHub settings and repository sync')
}

async function resumeBinding() {
  await repoQueue.add(async () => {
    const result = await checkAuthorization()
    if (!result.ok || !result.user) return
    const binding = await getBinding()
    if (binding) {
      const worker = await repositorySync(binding)
      await installSkills(binding.localProjectPath)
        .then(paths => worker.enqueueChangedFiles(paths))
        .catch(error => console.warn('[dsh-health] Skill update failed', error))
      await resumePatientWrite(binding)
      wakeMedicalQueue(binding)
    }
  })
}
