import { checkAuthorization } from '@host/binding'

export function authorize(pat: unknown) {
  return checkAuthorization(typeof pat === 'string' ? pat.trim() : '')
}
