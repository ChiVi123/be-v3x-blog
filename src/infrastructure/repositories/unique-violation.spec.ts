import { describe, expect, it } from 'bun:test';
import { ConflictException } from '~domain/exceptions';
import { isUniqueViolation, rethrowWriteError } from './unique-violation';

describe('isUniqueViolation', () => {
  it('detects the Postgres unique violation code on the error', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
  });

  it('detects the code when the driver error is wrapped in cause', () => {
    expect(isUniqueViolation(new Error('wrapped', { cause: { code: '23505' } }))).toBe(true);
  });

  it('returns false for other codes and non-object values', () => {
    expect(isUniqueViolation({ code: '23503' })).toBe(false);
    expect(isUniqueViolation(new Error('plain'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
  });
});

describe('rethrowWriteError', () => {
  it('throws ConflictException with the given message on a unique violation', () => {
    expect(() => rethrowWriteError({ code: '23505' }, 'Username already taken')).toThrow(ConflictException);
    expect(() => rethrowWriteError({ code: '23505' }, 'Username already taken')).toThrow('Username already taken');
  });

  it('rethrows any other error unchanged', () => {
    const original = new Error('connection lost');

    expect(() => rethrowWriteError(original, 'ignored')).toThrow(original);
  });
});
