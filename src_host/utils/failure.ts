import type { HostFailure } from '@host/types'

// 只传递异常堆栈，保留业务错误包装前的原始调用位置。
export function hostFailure<T extends string>(error: T, cause: unknown): HostFailure<T> {
  if (!(cause instanceof Error)) return { ok: false, error }
  const stack = cause.cause instanceof Error
    ? `${cause.stack}\nCaused by: ${cause.cause.stack}`
    : cause.stack
  return { ok: false, error, stack }
}
