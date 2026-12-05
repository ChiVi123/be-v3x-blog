import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { CommentRepository, CommentRow } from '~application/repositories/comment.repository';
import type { PostRepository } from '~application/repositories/post.repository';
import type { UserOutput, UserRepository } from '~application/repositories/user.repository';
import { type CommentEntity, type PostEntity, PostStatus, Role, UserStatus } from '~domain/entities';
import { EntityNotFoundException, ForbiddenException, UnauthorizedException } from '~domain/exceptions';
import type { CategoryId, CommentId, ImageId, PostId, UserId } from '~domain/types/branded';
import { CommentFacade } from './comment.facade';

describe('CommentFacade', () => {
  let facade: CommentFacade;
  let mockCommentRepository: {
    create: ReturnType<typeof mock>;
    delete: ReturnType<typeof mock>;
    findById: ReturnType<typeof mock>;
    findRowById: ReturnType<typeof mock>;
    findRowsByPost: ReturnType<typeof mock>;
    countByPost: ReturnType<typeof mock>;
    addLike: ReturnType<typeof mock>;
    removeLike: ReturnType<typeof mock>;
  };
  let mockPostRepository: { findById: ReturnType<typeof mock> };
  let mockUserRepository: { findById: ReturnType<typeof mock> };

  const postId = 'post-1' as PostId;
  const commentId = 'comment-1' as CommentId;
  const writerId = 'writer-1' as UserId;
  const postAuthorId = 'post-author' as UserId;
  const createdAt = new Date('2026-01-01T00:00:00Z');

  const publishedPost: PostEntity = {
    id: postId,
    title: 'A post',
    slug: 'a-post',
    content: 'Content of the post.',
    readingTime: 1,
    status: PostStatus.PUBLISHED,
    publishedAt: createdAt,
    categoryId: 'category-1' as CategoryId,
    authorId: postAuthorId,
    thumbnailId: null as ImageId | null,
    createdAt,
    updatedAt: createdAt,
  };
  const draftPost: PostEntity = { ...publishedPost, status: PostStatus.DRAFT, publishedAt: null };

  const comment: CommentEntity = {
    id: commentId,
    content: 'Nice post',
    likes: [],
    postId,
    authorId: writerId,
    createdAt,
    updatedAt: createdAt,
  };

  const row: CommentRow = {
    id: commentId,
    content: 'Nice post',
    postId,
    likesCount: 0,
    likedByMe: false,
    createdAt,
    updatedAt: createdAt,
    author: { id: writerId, username: 'writer', avatar: null },
  };

  const makeUser = (overrides: Partial<UserOutput> = {}): UserOutput => ({
    id: writerId,
    username: 'writer',
    email: 'writer@example.com',
    role: Role.USER,
    status: UserStatus.ACTIVE,
    bio: null,
    avatarId: null,
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  });

  // Cấu hình người đang thao tác mà DB trả về, bất kể id được hỏi là gì.
  const setRequester = (user: UserOutput | null) => {
    mockUserRepository.findById = mock(async () => user);
  };

  beforeEach(() => {
    mockCommentRepository = {
      create: mock(async () => comment),
      delete: mock(async () => undefined),
      findById: mock(async () => comment),
      findRowById: mock(async () => row),
      findRowsByPost: mock(async () => [row]),
      countByPost: mock(async () => 1),
      addLike: mock(async () => undefined),
      removeLike: mock(async () => undefined),
    };
    mockPostRepository = { findById: mock(async () => publishedPost) };
    // Mặc định: người thao tác là user thường, đang hoạt động.
    mockUserRepository = { findById: mock(async (id: UserId) => makeUser({ id })) };

    facade = new CommentFacade(
      mockCommentRepository as unknown as CommentRepository,
      mockPostRepository as unknown as PostRepository,
      mockUserRepository as unknown as UserRepository,
    );
  });

  describe('listComments', () => {
    it('returns the rows with the total and applies default paging', async () => {
      const result = await facade.listComments({ postId });

      expect(mockCommentRepository.findRowsByPost).toHaveBeenCalledWith(
        { postId, page: 1, limit: 10, sortOrder: 'desc' },
        undefined,
      );
      expect(mockCommentRepository.countByPost).toHaveBeenCalledWith(postId);
      expect(result).toEqual({ data: [row], total: 1 });
    });

    it('passes paging, order and viewer to the repository', async () => {
      await facade.listComments({ postId, page: 2, limit: 5, sortOrder: 'asc', viewerId: writerId });

      expect(mockCommentRepository.findRowsByPost).toHaveBeenCalledWith(
        { postId, page: 2, limit: 5, sortOrder: 'asc' },
        writerId,
      );
    });

    it('throws EntityNotFoundException for a draft post', async () => {
      mockPostRepository.findById = mock(async () => draftPost);

      await expect(facade.listComments({ postId })).rejects.toThrow(EntityNotFoundException);
      expect(mockCommentRepository.findRowsByPost).not.toHaveBeenCalled();
    });

    it('throws EntityNotFoundException when the post does not exist', async () => {
      mockPostRepository.findById = mock(async () => null);

      await expect(facade.listComments({ postId })).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('createComment', () => {
    it('creates the comment and returns the public row as seen by the author', async () => {
      const result = await facade.createComment({ postId, authorId: writerId, content: 'Nice post' });

      expect(mockCommentRepository.create).toHaveBeenCalledWith({ postId, authorId: writerId, content: 'Nice post' });
      expect(mockCommentRepository.findRowById).toHaveBeenCalledWith(commentId, writerId);
      expect(result).toEqual(row);
    });

    it('throws EntityNotFoundException and writes nothing for a draft post', async () => {
      mockPostRepository.findById = mock(async () => draftPost);

      await expect(facade.createComment({ postId, authorId: writerId, content: 'Hi' })).rejects.toThrow(
        EntityNotFoundException,
      );
      expect(mockCommentRepository.create).not.toHaveBeenCalled();
    });

    it('throws EntityNotFoundException when the post does not exist', async () => {
      mockPostRepository.findById = mock(async () => null);

      await expect(facade.createComment({ postId, authorId: writerId, content: 'Hi' })).rejects.toThrow(
        EntityNotFoundException,
      );
      expect(mockCommentRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('deleteComment', () => {
    it('lets the writer delete their own comment without loading the post', async () => {
      await facade.deleteComment({ id: commentId, requesterId: writerId });

      expect(mockCommentRepository.delete).toHaveBeenCalledWith(commentId);
      expect(mockPostRepository.findById).not.toHaveBeenCalled();
    });

    it('lets the author of the post delete a comment written by someone else', async () => {
      await facade.deleteComment({ id: commentId, requesterId: postAuthorId });

      expect(mockPostRepository.findById).toHaveBeenCalledWith(postId);
      expect(mockCommentRepository.delete).toHaveBeenCalledWith(commentId);
    });

    it('lets an admin delete any comment', async () => {
      const adminId = 'admin-user' as UserId;
      setRequester(makeUser({ id: adminId, role: Role.ADMIN }));

      await facade.deleteComment({ id: commentId, requesterId: adminId });

      expect(mockCommentRepository.delete).toHaveBeenCalledWith(commentId);
    });

    it('throws ForbiddenException for an unrelated regular user', async () => {
      await expect(facade.deleteComment({ id: commentId, requesterId: 'other-user' as UserId })).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockCommentRepository.delete).not.toHaveBeenCalled();
    });

    it('uses the role stored in the database, not a role claimed by the token', async () => {
      const demotedId = 'demoted-admin' as UserId;
      setRequester(makeUser({ id: demotedId, role: Role.USER }));

      await expect(facade.deleteComment({ id: commentId, requesterId: demotedId })).rejects.toThrow(ForbiddenException);
      expect(mockCommentRepository.delete).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when the post no longer exists and the requester is unrelated', async () => {
      mockPostRepository.findById = mock(async () => null);

      await expect(facade.deleteComment({ id: commentId, requesterId: 'other-user' as UserId })).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('throws EntityNotFoundException when the comment does not exist', async () => {
      mockCommentRepository.findById = mock(async () => null);

      await expect(facade.deleteComment({ id: commentId, requesterId: writerId })).rejects.toThrow(
        EntityNotFoundException,
      );
      expect(mockCommentRepository.delete).not.toHaveBeenCalled();
    });
  });

  describe('likeComment', () => {
    it('adds the like and returns the fresh like state for the viewer', async () => {
      mockCommentRepository.findRowById = mock(async () => ({ ...row, likesCount: 1, likedByMe: true }));

      const result = await facade.likeComment({ id: commentId, userId: writerId });

      expect(mockCommentRepository.addLike).toHaveBeenCalledWith(commentId, writerId);
      expect(mockCommentRepository.findRowById).toHaveBeenCalledWith(commentId, writerId);
      expect(result).toEqual({ likesCount: 1, likedByMe: true });
    });

    it('throws EntityNotFoundException when the comment does not exist', async () => {
      mockCommentRepository.findById = mock(async () => null);

      await expect(facade.likeComment({ id: commentId, userId: writerId })).rejects.toThrow(EntityNotFoundException);
      expect(mockCommentRepository.addLike).not.toHaveBeenCalled();
    });

    it('throws EntityNotFoundException when the post is not published', async () => {
      mockPostRepository.findById = mock(async () => draftPost);

      await expect(facade.likeComment({ id: commentId, userId: writerId })).rejects.toThrow(EntityNotFoundException);
      expect(mockCommentRepository.addLike).not.toHaveBeenCalled();
    });
  });

  describe('unlikeComment', () => {
    it('removes the like and returns the fresh like state for the viewer', async () => {
      const result = await facade.unlikeComment({ id: commentId, userId: writerId });

      expect(mockCommentRepository.removeLike).toHaveBeenCalledWith(commentId, writerId);
      expect(result).toEqual({ likesCount: 0, likedByMe: false });
    });

    it('throws EntityNotFoundException when the comment does not exist', async () => {
      mockCommentRepository.findById = mock(async () => null);

      await expect(facade.unlikeComment({ id: commentId, userId: writerId })).rejects.toThrow(EntityNotFoundException);
      expect(mockCommentRepository.removeLike).not.toHaveBeenCalled();
    });
  });

  describe('requester checks', () => {
    const operations: Array<[string, () => Promise<unknown>]> = [
      ['createComment', () => facade.createComment({ postId, authorId: writerId, content: 'Hi' })],
      ['deleteComment', () => facade.deleteComment({ id: commentId, requesterId: writerId })],
      ['likeComment', () => facade.likeComment({ id: commentId, userId: writerId })],
      ['unlikeComment', () => facade.unlikeComment({ id: commentId, userId: writerId })],
    ];

    const expectNothingWritten = () => {
      expect(mockCommentRepository.create).not.toHaveBeenCalled();
      expect(mockCommentRepository.delete).not.toHaveBeenCalled();
      expect(mockCommentRepository.addLike).not.toHaveBeenCalled();
      expect(mockCommentRepository.removeLike).not.toHaveBeenCalled();
    };

    for (const [name, run] of operations) {
      it(`${name} rejects a banned requester with ForbiddenException`, async () => {
        setRequester(makeUser({ status: UserStatus.BANNED }));

        await expect(run()).rejects.toThrow(ForbiddenException);
        expectNothingWritten();
      });

      it(`${name} rejects a requester that no longer exists with UnauthorizedException`, async () => {
        setRequester(null);

        await expect(run()).rejects.toThrow(UnauthorizedException);
        expectNothingWritten();
      });
    }
  });
});
