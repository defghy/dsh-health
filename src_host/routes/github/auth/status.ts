import { checkAuthorization } from '@host/binding'

export function getAuthorizationStatus() {
  return checkAuthorization()
}
