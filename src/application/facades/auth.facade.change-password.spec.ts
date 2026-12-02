import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { SessionRepository } from '~application/repositories/session.repository';
import type { UserRepository } from '~application/repositories/user.repository';
import type { AuthService } from '~application/services/auth.service';
import { Role, type UserEntity, UserStatus } from '~domain/entities/user.entity';
import { ForbiddenException, IncorrectPasswordException, UnauthorizedException } from '~domain/exceptions';
import type { UserId } from '~domain/types/branded';
import { AuthFacade } from './auth.facade';

describe('AuthFacade.changePassword', () => {
  let facade: AuthFacade;
  let calls: string[];
  let mockUserRepository: {
    findById: ReturnType<typeof mock>;
    findByEmail: ReturnType<typeof mock>;
    update: ReturnType<typeof mock>;
  };
  let mockSessionRepository: { deleteByUserId: ReturnType<typeof mock> };
  let mockAuthService: {
    verifyPassword: ReturnType<typeof mock>;
    hashPassword: ReturnType<typeof mock>;
  };

  const userId = 'user-id' as UserId;
  const user: UserEntity = {
    id: userId,
    username: 'john_doe',
    email: 'john@example.com',
    password: 'old-hash',
    bio: null,
    role: Role.USER,
    status: UserStatus.ACTIVE,
    avatarId: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
  const params = { userId, currentPassword: 'old-password', newPassword: 'new-password' };

  const expectNothingWritten = () => {
    expect(mockAuthService.hashPassword).not.toHaveBeenCalled();
    expect(mockUserRepository.update).not.toHaveBeenCalled();
    expect(mockSessionRepository.deleteByUserId).not.toHaveBeenCalled();
  };

  beforeEach(() => {
    calls = [];
    mockUserRepository = {
      findById: mock(async () => user),
      findByEmail: mock(async () => user),
      update: mock(async () => {
        calls.push('update');
      }),
    };
    mockSessionRepository = {
      deleteByUserId: mock(async () => {
        calls.push('deleteSessions');
      }),
    };
    mockAuthService = {
      verifyPassword: mock(async () => true),
      hashPassword: mock(async () => 'new-hash'),
    };

    facade = new AuthFacade(
      mockUserRepository as unknown as UserRepository,
      mockSessionRepository as unknown as SessionRepository,
      mockAuthService as unknown as AuthService,
    );
  });

  it('verifies the current password, saves the new hash and deletes all sessions of the user', async () => {
    await facade.changePassword(params);

    expect(mockUserRepository.findByEmail).toHaveBeenCalledWith('john@example.com', true);
    expect(mockAuthService.verifyPassword).toHaveBeenCalledWith('old-password', 'old-hash');
    expect(mockAuthService.hashPassword).toHaveBeenCalledWith('new-password');
    expect(mockUserRepository.update).toHaveBeenCalledWith(userId, { password: 'new-hash' });
    expect(mockSessionRepository.deleteByUserId).toHaveBeenCalledWith(userId);
  });

  it('saves the new password before deleting the sessions', async () => {
    await facade.changePassword(params);

    expect(calls).toEqual(['update', 'deleteSessions']);
  });

  it('throws IncorrectPasswordException and writes nothing when the current password is wrong', async () => {
    mockAuthService.verifyPassword = mock(async () => false);

    await expect(facade.changePassword(params)).rejects.toThrow(IncorrectPasswordException);
    expectNothingWritten();
  });

  it('throws UnauthorizedException when the user no longer exists', async () => {
    mockUserRepository.findById = mock(async () => null);

    await expect(facade.changePassword(params)).rejects.toThrow(UnauthorizedException);
    expect(mockAuthService.verifyPassword).not.toHaveBeenCalled();
    expectNothingWritten();
  });

  it('throws UnauthorizedException when the user row disappears before the hash is read', async () => {
    mockUserRepository.findByEmail = mock(async () => null);

    await expect(facade.changePassword(params)).rejects.toThrow(UnauthorizedException);
    expectNothingWritten();
  });

  it('throws ForbiddenException for a banned account without checking the password', async () => {
    mockUserRepository.findById = mock(async () => ({ ...user, status: UserStatus.BANNED }));

    await expect(facade.changePassword(params)).rejects.toThrow(ForbiddenException);
    expect(mockAuthService.verifyPassword).not.toHaveBeenCalled();
    expectNothingWritten();
  });
});
