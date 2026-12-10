import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { UserOutput, UserRepository } from '~application/repositories/user.repository';
import type { AccessTokenPayload } from '~application/services/auth.service';
import { Role, UserStatus } from '~domain/entities/user.entity';
import { ForbiddenException, UnauthorizedException } from '~domain/exceptions';
import type { UserId } from '~domain/types/branded';
import { ActiveUserGuard } from './active-user.guard';

describe('ActiveUserGuard', () => {
  let guard: ActiveUserGuard;
  let mockUserRepository: { findById: ReturnType<typeof mock> };

  const tokenPayload: AccessTokenPayload = {
    id: 'user-1' as UserId,
    email: 'user@example.com',
    role: Role.USER,
  };
  const createdAt = new Date('2026-01-01T00:00:00Z');
  const makeUser = (overrides: Partial<UserOutput> = {}): UserOutput => ({
    id: 'user-1' as UserId,
    username: 'user',
    email: 'user@example.com',
    role: Role.USER,
    status: UserStatus.ACTIVE,
    bio: null,
    avatarId: null,
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  });

  const createContext = (user?: AccessTokenPayload): ExecutionContext => {
    const request = { user } as unknown as Request;
    return {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }),
    } as unknown as ExecutionContext;
  };

  beforeEach(() => {
    mockUserRepository = { findById: mock(async () => makeUser()) };
    guard = new ActiveUserGuard(mockUserRepository as unknown as UserRepository);
  });

  it('throws UnauthorizedException when there is no user on the request', async () => {
    await expect(guard.canActivate(createContext())).rejects.toThrow(UnauthorizedException);
    expect(mockUserRepository.findById).not.toHaveBeenCalled();
  });

  it('throws UnauthorizedException when the user no longer exists', async () => {
    mockUserRepository.findById = mock(async () => null);

    await expect(guard.canActivate(createContext(tokenPayload))).rejects.toThrow(UnauthorizedException);
  });

  it('throws ForbiddenException when the user is banned, even with a valid token', async () => {
    mockUserRepository.findById = mock(async () => makeUser({ status: UserStatus.BANNED }));

    await expect(guard.canActivate(createContext(tokenPayload))).rejects.toThrow(ForbiddenException);
  });

  it('allows an active user without requiring the admin role', async () => {
    expect(await guard.canActivate(createContext(tokenPayload))).toBe(true);
    expect(mockUserRepository.findById).toHaveBeenCalledWith('user-1' as UserId);
  });
});
