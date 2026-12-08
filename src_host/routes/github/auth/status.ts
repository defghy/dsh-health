import { checkAuthorization } from '../../../binding'

export function getAuthorizationStatus() {
  return checkAuthorization()
}
