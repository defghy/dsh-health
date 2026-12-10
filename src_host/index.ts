import type { Context } from '@deepseek-ai/cordis'
import { checkAuthorization, getBinding, resetBinding } from './binding'
import { resetGitHubSettings } from './store/github'
import { initCtx } from './global'
import { withRepositoryLock } from './utils/repository-lock'
import { repositorySync } from './utils/repository-sync'
import { resumePatientWrite } from './routes/patients/journal'
import { stopMedicalQueue, wakeMedicalQueue } from './medical/worker'
import { installSkills } from './templates/skills/install'
import './routes'

export const inject = ['connection', 'credentials', 'workspaceRegistry', 'sessionController', 'agents', 'sessionQuery', 'sessions']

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
  await withRepositoryLock(async () => {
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
