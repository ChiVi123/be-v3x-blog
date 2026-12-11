import { ConflictException } from '~domain/exceptions';

const UNIQUE_VIOLATION = '23505';

// Drizzle có thể bọc lỗi của driver trong `cause`, nên dò vài tầng.
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && typeof current === 'object' && current !== null; depth += 1) {
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) {
      return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

// Trùng unique thì báo ConflictException (409) với message do nơi gọi chọn; lỗi khác giữ nguyên.
export function rethrowWriteError(error: unknown, conflictMessage: string): never {
  if (isUniqueViolation(error)) {
    throw new ConflictException(conflictMessage);
  }
  throw error;
}
