import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AccessTokenPayload, AuthService } from '~application/services/auth.service';
import { Role } from '~domain/entities/user.entity';
import { UnauthorizedException } from '~domain/exceptions';
import type { UserId } from '~domain/types/branded';
import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard';

describe('OptionalJwtAuthGuard', () => {
  let guard: OptionalJwtAuthGuard;
  let mockAuthService: { verifyAccessToken: ReturnType<typeof mock> };

  const payload: AccessTokenPayload = { id: 'user-1' as UserId, email: 'test@example.com', role: Role.USER };

  const createContext = (request: Partial<Request>): ExecutionContext =>
    ({
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    mockAuthService = { verifyAccessToken: mock(async () => payload) };
    guard = new OptionalJwtAuthGuard(mockAuthService as unknown as AuthService);
  });

  it('lets an anonymous request through without a user', async () => {
    const request = { headers: {} } as Request;

    expect(await guard.canActivate(createContext(request))).toBe(true);
    expect(request.user).toBeUndefined();
    expect(mockAuthService.verifyAccessToken).not.toHaveBeenCalled();
  });

  it('attaches the user when the token is valid', async () => {
    const request = { headers: { authorization: 'Bearer valid.token' } } as Request;

    expect(await guard.canActivate(createContext(request))).toBe(true);
    expect(request.user).toEqual(payload);
  });

  it('throws UnauthorizedException when a token is sent but invalid', async () => {
    mockAuthService.verifyAccessToken = mock(async () => {
      throw new Error('jwt expired');
    });
    const request = { headers: { authorization: 'Bearer bad.token' } } as Request;

    await expect(guard.canActivate(createContext(request))).rejects.toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException when the scheme is not Bearer', async () => {
    const request = { headers: { authorization: 'Basic abc' } } as Request;

    await expect(guard.canActivate(createContext(request))).rejects.toThrow(UnauthorizedException);
  });
});
