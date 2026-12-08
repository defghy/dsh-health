import { onInitCtx } from '../global'
import { patientAction } from '../patients'
import type { PatientRequest } from '../types'
import { parseActionRequest } from './utils'

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/patients',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      return Response.json(await patientAction(await parseActionRequest<PatientRequest & { bindingId?: string }>(request)))
    },
  }), 'health: patient route')
})
