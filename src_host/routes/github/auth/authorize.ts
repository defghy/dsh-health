import { checkAuthorization } from '../../../binding'

export function authorize(pat: unknown) {
  return checkAuthorization(typeof pat === 'string' ? pat.trim() : '')
}
