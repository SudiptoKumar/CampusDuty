/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Reaction/bookmark layout-shift regressions: the stats bar used
 * to mount only after counts loaded (pushing the action bar
 * down), and the reaction icon changed size between states.
 */

const state = vi.hoisted(() => ({
  reactions: [] as any[],
  comments: [] as any[],
  bookmarks: [] as any[],
  toggleBookmark: vi.fn(),
  toggleReaction: vi.fn(),
  deletePost: vi.fn(),
}));

vi.mock('@/features/auth', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'test@example.com' } }),
}));
vi.mock('@/hooks/usePermission', () => ({
  usePermission: () => ({ isCR: false, isAdmin: false }),
}));
vi.mock('@/hooks/useProfile', () => ({
  useProfile: () => ({ data: { name: 'Test User' } }),
}));
vi.mock('@/hooks/useClassroomPosts', () => ({
  usePostReactions: () => ({ data: state.reactions }),
  usePostComments: () => ({ data: state.comments }),
  useBookmarks: () => ({ data: state.bookmarks }),
  useToggleReaction: () => ({ mutate: state.toggleReaction }),
  useDeletePost: () => ({ mutate: state.deletePost, isPending: false }),
  useTogglePinPost: () => ({ mutate: vi.fn() }),
  useToggleBookmark: () => ({ mutate: state.toggleBookmark }),
}));
vi.mock('@/features/classroom/components/MarkdownContent', () => ({
  MarkdownContent: ({ content }: any) => <p>{content}</p>,
}));
vi.mock('@/features/classroom/components/EditPostSheet', () => ({
  EditPostSheet: () => null,
}));
vi.mock('@/features/classroom/components/UserProfileSheet', () => ({
  UserProfileSheet: () => null,
}));
vi.mock('@/features/marketplace/components/MessageSheet', () => ({
  MessageSheet: () => null,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { PostCard } from '@/features/classroom/components/PostCard';

const post: any = {
  id: 'p1',
  user_id: 'u1',
  content: 'hello class',
  is_pinned: false,
  is_published: true,
  scheduled_at: null,
  created_at: new Date().toISOString(),
  visibility: 'everyone',
  tags: [],
  author: {
    name: 'Test User', avatar_url: null, username: 'test',
    role: 'student', bio: null, headline: null,
  },
};

function renderCard() {
  return render(
    <MemoryRouter>
      <PostCard post={post} />
    </MemoryRouter>,
  );
}

describe('PostCard layout stability', () => {
  it('stats bar reserves fixed height with zero reactions/comments', () => {
    state.reactions = [];
    state.comments = [];
    state.bookmarks = [];
    const { container } = renderCard();
    const stats = container.querySelector('.h-8.tabular-nums');
    expect(stats).not.toBeNull();
    // All four action buttons share one fixed height.
    const actionButtons = container.querySelectorAll('.grid-cols-4 button.h-11');
    expect(actionButtons.length).toBeGreaterThanOrEqual(4);
  });

  it('stats bar height is identical once counts arrive', () => {
    state.reactions = [{ id: 'r1', post_id: 'p1', user_id: 'u2', emoji: '👍' }];
    state.comments = [{ id: 'c1', post_id: 'p1', user_id: 'u2', content: 'hi' }];
    const { container } = renderCard();
    expect(container.querySelector('.h-8.tabular-nums')).not.toBeNull();
    expect(screen.getByText(/1 comment/)).toBeInTheDocument();
  });

  it('bookmark and reaction expose pressed state and fire on tap', () => {
    state.reactions = [{ id: 'r1', post_id: 'p1', user_id: 'u1', emoji: '❤️' }];
    state.bookmarks = [{ id: 'b1', user_id: 'u1', post_id: 'p1' }];
    renderCard();
    const save = screen.getByRole('button', { name: /Save/ });
    expect(save).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(save);
    expect(state.toggleBookmark).toHaveBeenCalledWith('p1');
    const like = screen.getByRole('button', { name: /Liked/ });
    expect(like).toHaveAttribute('aria-pressed', 'true');
  });
});
