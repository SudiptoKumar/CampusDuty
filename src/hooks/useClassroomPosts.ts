import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { uniqueChannelTopic } from '@/lib/realtime';
import { toast } from 'sonner';
import { useEffect } from 'react';
import { useAuth } from '@/features/auth';
import {
  applyOptimistic,
  beginOptimistic,
  enqueueSerial, enqueueDesired,
  invalidateLists,
  isLatestSeq,
  patchById,
  removeById,
  replaceTempById,
  rollbackOptimistic,
  settleToggle,
  tempId,
  upsertById,
  type OptimisticContext,
} from '@/lib/optimistic';

import type { AppRole } from './usePermission';

export interface ClassroomPost {
  id: string;
  user_id: string;
  content: string;
  is_pinned: boolean;
  is_published: boolean;
  scheduled_at: string | null;
  created_at: string;
  updated_at: string;
  visibility: string;
  tags: string[];
  attachments?: { name: string; url: string; type: string; size: number }[];
  author?: {
    name: string;
    avatar_url: string | null;
    username: string | null;
    role: AppRole;
    bio: string | null;
    headline: string | null;
  };
}

export interface PostReaction {
  id: string;
  post_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface PostComment {
  id: string;
  post_id: string;
  user_id: string;
  content: string;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
  author?: {
    name: string;
    avatar_url: string | null;
  };
}

export interface PostBookmark {
  id: string;
  user_id: string;
  post_id: string;
  created_at: string;
}

type Ctx = OptimisticContext & { tempId?: string };
const desiredReaction = new Map<string, string | null>();
const desiredBookmark = new Map<string, boolean>();

const POST_KEYS = [['classroom-posts'], ['scheduled-posts'], ['public-post']];

function sortPosts(posts: ClassroomPost[]): ClassroomPost[] {
  return [...posts].sort((a, b) =>
    Number(b.is_pinned) - Number(a.is_pinned) ||
    new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

/**
 * The Neon compat client reports success with zero affected rows
 * when a filter matches nothing (wrong id, RLS scope). Treating
 * that as success is how delete/edit showed a success toast while
 * the stale row stayed on screen until reload.
 */
function assertRowsChanged(data: unknown, count: number | undefined, action: string): void {
  const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
  if (rows === 0 && (count === undefined || count === 0)) {
    throw new Error(`Post was not ${action}. It may already be gone or not yours to change.`);
  }
}

export function useClassroomPosts() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['classroom-posts'],
    queryFn: async () => {
      const { data: posts, error } = await supabase
        .from('classroom_posts')
        .select('*')
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false });

      if (error) throw error;

      const userIds = [...new Set((posts || []).map(p => p.user_id))];
      const { data: profiles } = userIds.length
        ? await supabase.rpc('get_public_profiles', { _user_ids: userIds })
        : { data: [] };

      const profileMap = new Map(
        (profiles || []).map((p: any) => [
          p.user_id,
          { name: p.name, avatar_url: p.avatar_url, username: p.username, role: p.role, bio: p.bio, headline: p.headline }
        ])
      );

      const postsWithAuthors = (posts || []).map(post => ({
        ...post,
        tags: (post as any).tags || [],
        visibility: (post as any).visibility || 'everyone',
        author: profileMap.get(post.user_id) || { name: 'Unknown', avatar_url: null, username: null, role: 'student' as AppRole, bio: null, headline: null },
      }));

      return postsWithAuthors as unknown as ClassroomPost[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannelTopic('classroom-posts-changes'))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'classroom_posts' },
        async (payload) => {
          queryClient.invalidateQueries({ queryKey: ['classroom-posts'] });
          const { data: { user } } = await supabase.auth.getUser();
          if (user && payload.new && payload.new.user_id !== user.id) {
            const { data: profiles } = await supabase.rpc('get_public_profiles', { _user_ids: [payload.new.user_id] });
            const profile = profiles?.[0];
            const authorName = profile?.name || 'Someone';
            const content = payload.new.content as string || '';
            import('@/lib/notifications').then(({ showClassroomPostNotification }) => {
              showClassroomPostNotification(authorName, content);
            });
          }
        }
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'classroom_posts' }, () => {
        queryClient.invalidateQueries({ queryKey: ['classroom-posts'] });
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'classroom_posts' }, () => {
        queryClient.invalidateQueries({ queryKey: ['classroom-posts'] });
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

export function useCreatePost() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async ({
      content, scheduledAt, faculty, semester, attachments, visibility = 'everyone', tags = [],
    }: {
      content: string;
      scheduledAt?: string;
      faculty: 'Agriculture' | 'CSE' | 'FBA' | 'Fisheries' | 'ESDM' | 'NFS' | 'LLA';
      semester: number;
      attachments?: { name: string; url: string; type: string; size: number }[];
      visibility?: string;
      tags?: string[];
    }) => {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) throw new Error('Not authenticated');

      const insertData: Record<string, unknown> = {
        user_id: authUser.id, content, is_published: !scheduledAt,
        faculty, semester, scheduled_at: scheduledAt || null,
        visibility, tags,
      };
      if (attachments && attachments.length > 0) insertData.attachments = attachments;

      const { data, error } = await supabase
        .from('classroom_posts')
        .insert(insertData as any)
        .select()
        .single();

      if (error) throw error;
      return { data, isScheduled: !!scheduledAt };
    },
    onMutate: async (variables): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, POST_KEYS);
      if (!user) return ctx;
      const id = tempId('post');
      const now = new Date().toISOString();
      if (variables.scheduledAt) {
        // Scheduled posts appear in Scheduled instantly, and must
        // not flash into the published feed.
        applyOptimistic<ClassroomPost>(queryClient, ['scheduled-posts'], (list) =>
          upsertById(list, {
            id,
            user_id: user.id,
            content: variables.content,
            is_pinned: false,
            is_published: false,
            scheduled_at: variables.scheduledAt,
            created_at: now,
            updated_at: now,
            visibility: variables.visibility ?? 'everyone',
            tags: variables.tags ?? [],
            attachments: variables.attachments,
          }),
        );
        return { ...ctx, tempId: id };
      }
      applyOptimistic<ClassroomPost>(queryClient, ['classroom-posts'], (list) =>
        upsertById(list, {
          id,
          user_id: user.id,
          content: variables.content,
          is_pinned: false,
          is_published: true,
          scheduled_at: null,
          created_at: now,
          updated_at: now,
          visibility: variables.visibility ?? 'everyone',
          tags: variables.tags ?? [],
          attachments: variables.attachments,
          author: {
            name: user.user_metadata?.name || 'You',
            avatar_url: null, username: null,
            role: 'student' as AppRole, bio: null, headline: null,
          },
        }),
      );
      return { ...ctx, tempId: id };
    },
    onSuccess: (result, _variables, ctx) => {
      if (ctx?.tempId && result.data) {
        const key = result.isScheduled ? ['scheduled-posts'] : ['classroom-posts'];
        applyOptimistic<ClassroomPost>(queryClient, key, (list) =>
          sortPosts(replaceTempById(list, ctx.tempId!, result.data as ClassroomPost)),
        );
      }
      toast.success(result.isScheduled ? 'Post scheduled!' : 'Post published!');
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to create post: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, POST_KEYS),
  });
}

export function useScheduledPosts() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['scheduled-posts', user?.id],
    queryFn: async () => {
      if (!user) return [];
      const { data, error } = await supabase
        .from('classroom_posts')
        .select('*')
        .eq('user_id', user.id)
        .eq('is_published', false)
        .not('scheduled_at', 'is', null)
        .order('scheduled_at', { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
}

export function useUpdatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ postId, content, scheduledAt, isPublished }: {
      postId: string; content: string; scheduledAt?: string | null; isPublished?: boolean;
    }) => {
      const updateData: { content: string; updated_at: string; scheduled_at?: string | null; is_published?: boolean } = {
        content,
        updated_at: new Date().toISOString(),
      };
      if (scheduledAt !== undefined) updateData.scheduled_at = scheduledAt;
      if (isPublished !== undefined) updateData.is_published = isPublished;
      const { data, error, count } = await supabase
        .from('classroom_posts').update(updateData).eq('id', postId).select();
      if (error) throw error;
      assertRowsChanged(data, count, 'updated');
      return data;
    },
    onMutate: async ({ postId, content, scheduledAt, isPublished }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, POST_KEYS, `post-${postId}`);
      const patch: Partial<ClassroomPost> = {
        content,
        updated_at: new Date().toISOString(),
        ...(scheduledAt !== undefined ? { scheduled_at: scheduledAt } : {}),
        ...(isPublished !== undefined ? { is_published: isPublished } : {}),
      };
      applyOptimistic<ClassroomPost>(queryClient, ['classroom-posts'], (list) =>
        patchById(list, postId, patch),
      );
      applyOptimistic<ClassroomPost>(queryClient, ['scheduled-posts'], (list) =>
        // Publishing from the editor removes it from Scheduled now,
        // not after the refetch.
        isPublished ? removeById(list, postId) : patchById(list, postId, patch),
      );
      return ctx;
    },
    onSuccess: () => { toast.success('Post updated!'); },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update post: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, POST_KEYS),
  });
}

export function usePublishNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (postId: string) => {
      const { data, error, count } = await supabase.from('classroom_posts')
        .update({ is_published: true, scheduled_at: null, updated_at: new Date().toISOString() })
        .eq('id', postId)
        .select();
      if (error) throw error;
      assertRowsChanged(data, count, 'published');
    },
    onMutate: async (postId): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, POST_KEYS, `post-${postId}`);
      applyOptimistic<ClassroomPost>(queryClient, ['scheduled-posts'], (list) =>
        removeById(list, postId),
      );
      applyOptimistic<ClassroomPost>(queryClient, ['classroom-posts'], (list) =>
        patchById(list, postId, { is_published: true, scheduled_at: null }),
      );
      return ctx;
    },
    onSuccess: () => { toast.success('Post published!'); },
    onError: (error, _postId, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to publish post: ' + error.message);
    },
    onSettled: () => invalidateLists(queryClient, POST_KEYS),
  });
}

export function useDeletePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (postId: string) => {
      const { data, error, count } = await supabase
        .from('classroom_posts').delete().eq('id', postId);
      if (error) throw error;
      assertRowsChanged(data, count, 'deleted');
    },
    onMutate: async (postId): Promise<Ctx> => {
      const keys = [...POST_KEYS, ['post-bookmarks']];
      const ctx = await beginOptimistic(queryClient, keys, `post-${postId}`);
      // First tap removes it everywhere it is listed. Waiting for
      // the refetch made the first delete look like a no-op.
      applyOptimistic<ClassroomPost>(queryClient, ['classroom-posts'], (list) =>
        removeById(list, postId),
      );
      applyOptimistic<ClassroomPost>(queryClient, ['scheduled-posts'], (list) =>
        removeById(list, postId),
      );
      applyOptimistic<PostBookmark>(queryClient, ['post-bookmarks'], (list) =>
        list.filter((bookmark) => bookmark.post_id !== postId),
      );
      return ctx;
    },
    onSuccess: () => { toast.success('Post deleted'); },
    onError: (error, _postId, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete post: ' + error.message);
    },
    onSettled: (_data, _error, postId) =>
      invalidateLists(queryClient, [
        ...POST_KEYS,
        ['post-bookmarks'],
        ['post-comments', postId],
        ['post-reactions', postId],
      ]),
  });
}

/**
 * `isPinned` is the DESIRED state, not the current one. Callers
 * used to disagree (PostCard passed current and relied on the
 * hook negating it, Admin passed the negation), so one of the two
 * pin buttons always did the opposite of its label. Desired-state
 * is also idempotent under a double tap.
 */
export function useTogglePinPost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ postId, isPinned }: { postId: string; isPinned: boolean }) =>
      enqueueSerial(`pin-${postId}`, async () => {
        const { data, error, count } = await supabase
          .from('classroom_posts').update({ is_pinned: isPinned }).eq('id', postId).select();
        if (error) throw error;
        assertRowsChanged(data, count, 'updated');
      }),
    onMutate: async ({ postId, isPinned }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, [['classroom-posts']], `pin-${postId}`);
      applyOptimistic<ClassroomPost>(queryClient, ['classroom-posts'], (list) =>
        sortPosts(patchById(list, postId, { is_pinned: isPinned })),
      );
      return ctx;
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update pin: ' + error.message);
    },
    onSettled: (_data, _error, _variables, ctx) =>
      settleToggle(queryClient, [['classroom-posts']], ctx),
  });
}

// Reactions
export function usePostReactions(postId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['post-reactions', postId],
    queryFn: async () => {
      const { data, error } = await supabase.from('post_reactions').select('*').eq('post_id', postId);
      if (error) throw error;
      return data as PostReaction[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannelTopic(`reactions-${postId}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_reactions', filter: `post_id=eq.${postId}` },
        () => { queryClient.invalidateQueries({ queryKey: ['post-reactions', postId] }); }
      ).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [postId, queryClient]);

  return query;
}

/**
 * One reaction per user per post. Tapping the same emoji removes
 * it; tapping a different emoji replaces it. The old code only
 * checked the tapped emoji, so switching emoji stacked a second
 * reaction and the highlighted state flickered between the two.
 * Server work is serialized per post so rapid taps apply in tap
 * order; the optimistic update is instant either way.
 */
export function useToggleReaction() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ postId, emoji }: { postId: string; emoji: string }) => {
      if (!user) throw new Error('Not authenticated');
      const desired = desiredReaction.has(postId) ? desiredReaction.get(postId)! : emoji;
      await enqueueDesired(`reaction-${postId}`, desired, async (value) => {
        const { data: existing, error: readError } = await supabase
          .from('post_reactions').select('id, emoji')
          .eq('post_id', postId).eq('user_id', user.id);
        if (readError) throw readError;
        const mine = (existing ?? []) as { id: string; emoji: string }[];
        for (const reaction of mine) {
          if (reaction.emoji === value) continue;
          const { error } = await supabase
            .from('post_reactions').delete().eq('id', reaction.id);
          if (error) throw error;
        }
        if (value && !mine.some((r) => r.emoji === value)) {
          const { error } = await supabase
            .from('post_reactions').insert({ post_id: postId, user_id: user.id, emoji: value });
          if (error) throw error;
        }
      });
      return { action: desired ? ('added' as const) : ('removed' as const) };
    },
    onMutate: async ({ postId, emoji }): Promise<Ctx> => {
      const key = ['post-reactions', postId];
      const ctx = await beginOptimistic(queryClient, [key], `reaction-${postId}`);
      if (user) {
        applyOptimistic<PostReaction>(queryClient, key, (list) => {
          const same = list.some(
            (reaction) => reaction.user_id === user.id && reaction.emoji === emoji,
          );
          const others = list.filter((reaction) => reaction.user_id !== user.id);
          desiredReaction.set(postId, same ? null : emoji);
          return same
            ? others
            : [...others, {
                id: tempId('reaction'),
                post_id: postId,
                user_id: user.id,
                emoji,
                created_at: new Date().toISOString(),
              }];
        });
      }
      return ctx;
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update reaction: ' + error.message);
    },
    onSettled: (_data, _error, { postId }, ctx) =>
      settleToggle(queryClient, [['post-reactions', postId]], ctx),
  });
}

// Comments
export function usePostComments(postId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['post-comments', postId],
    queryFn: async () => {
      const { data: comments, error } = await supabase.from('post_comments').select('*')
        .eq('post_id', postId).order('created_at', { ascending: true });
      if (error) throw error;

      const userIds = [...new Set((comments || []).map(c => c.user_id))];
      const { data: profiles } = userIds.length
        ? await supabase.rpc('get_public_profiles', { _user_ids: userIds })
        : { data: [] };

      const profileMap = new Map(
        (profiles || []).map((p: any) => [p.user_id, { name: p.name, avatar_url: p.avatar_url, headline: p.headline, username: p.username }])
      );

      return (comments || []).map(comment => ({
        ...comment,
        author: profileMap.get(comment.user_id) || { name: 'Unknown', avatar_url: null },
      })) as PostComment[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannelTopic(`comments-${postId}`))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments', filter: `post_id=eq.${postId}` },
        () => { queryClient.invalidateQueries({ queryKey: ['post-comments', postId] }); }
      ).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [postId, queryClient]);

  return query;
}

export function useCreateComment() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async ({ postId, content, parentId }: { postId: string; content: string; parentId?: string }) => {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) throw new Error('Not authenticated');
      const { data, error } = await supabase.from('post_comments')
        .insert({ post_id: postId, user_id: authUser.id, content, parent_id: parentId || null })
        .select().single();
      if (error) throw error;
      return data;
    },
    onMutate: async ({ postId, content, parentId }): Promise<Ctx> => {
      const key = ['post-comments', postId];
      const ctx = await beginOptimistic(queryClient, [key]);
      if (!user) return ctx;
      const id = tempId('comment');
      const now = new Date().toISOString();
      applyOptimistic<PostComment>(queryClient, key, (list) => [
        ...list,
        {
          id,
          post_id: postId,
          user_id: user.id,
          content,
          parent_id: parentId ?? null,
          created_at: now,
          updated_at: now,
          author: { name: user.user_metadata?.name || 'You', avatar_url: null },
        },
      ]);
      return { ...ctx, tempId: id };
    },
    onSuccess: (data, { postId }, ctx) => {
      if (ctx?.tempId && data) {
        applyOptimistic<PostComment>(queryClient, ['post-comments', postId], (list) =>
          replaceTempById(list, ctx.tempId!, data as PostComment),
        );
      }
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to add comment: ' + error.message);
    },
    onSettled: (_data, _error, { postId }) =>
      invalidateLists(queryClient, [['post-comments', postId]]),
  });
}

export function useDeleteComment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ commentId, postId }: { commentId: string; postId: string }) => {
      const { data, error, count } = await supabase
        .from('post_comments').delete().eq('id', commentId);
      if (error) throw error;
      assertRowsChanged(data, count, 'deleted');
      return postId;
    },
    onMutate: async ({ commentId, postId }): Promise<Ctx> => {
      const key = ['post-comments', postId];
      const ctx = await beginOptimistic(queryClient, [key], `comment-${commentId}`);
      applyOptimistic<PostComment>(queryClient, key, (list) => removeById(list, commentId));
      return ctx;
    },
    onError: (error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete comment: ' + error.message);
    },
    onSettled: (_data, _error, { postId }) =>
      invalidateLists(queryClient, [['post-comments', postId]]),
  });
}

// Bookmarks
export function useBookmarks() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['post-bookmarks', user?.id],
    queryFn: async () => {
      if (!user) return [];
      const { data, error } = await supabase
        .from('post_bookmarks')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as PostBookmark[];
    },
    enabled: !!user,
  });
}

/**
 * Rapid bookmark taps used to race: every tap read the same
 * existing row in parallel, so add/add and remove/remove pairs
 * landed inconsistently and each settle refetch flickered over
 * the next tap. Taps now update the cache instantly and run on
 * the server in tap order; only the last tap refetches/toasts.
 */
export function useToggleBookmark() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: async (postId: string) => {
      if (!user) throw new Error('Not authenticated');
      const desired = desiredBookmark.has(postId) ? desiredBookmark.get(postId)! : true;
      await enqueueDesired(`bookmark-${postId}`, desired, async (value) => {
        const { data: existing, error: readError } = await supabase
          .from('post_bookmarks').select('id')
          .eq('post_id', postId).eq('user_id', user.id).maybeSingle();
        if (readError) throw readError;
        if (value && !existing) {
          const { error } = await supabase.from('post_bookmarks').insert({ post_id: postId, user_id: user.id });
          if (error) throw error;
        } else if (!value && existing) {
          const { error } = await supabase.from('post_bookmarks').delete().eq('id', existing.id);
          if (error) throw error;
        }
      });
      return { action: desired ? ('added' as const) : ('removed' as const) };
    },
    onMutate: async (postId): Promise<Ctx> => {
      const ctx = await beginOptimistic(
        queryClient, [['post-bookmarks']], `bookmark-${postId}`,
      );
      if (user) {
        applyOptimistic<PostBookmark>(queryClient, ['post-bookmarks'], (list) => {
          desiredBookmark.set(postId, !list.some((bookmark) => bookmark.post_id === postId));
          return list.some((bookmark) => bookmark.post_id === postId)
            ? list.filter((bookmark) => bookmark.post_id !== postId)
            : [{
                id: tempId('bookmark'),
                user_id: user.id,
                post_id: postId,
                created_at: new Date().toISOString(),
              }, ...list];
        });
      }
      return ctx;
    },
    onSuccess: (result, _postId, ctx) => {
      // Only the final tap of a rapid sequence toasts, with the
      // state that actually settled.
      if (!isLatestSeq(ctx?.seqKey, ctx?.seq)) return;
      toast.success(result.action === 'added' ? 'Bookmarked!' : 'Bookmark removed');
    },
    onError: (error, _postId, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update bookmark: ' + error.message);
    },
    onSettled: (_data, _error, _postId, ctx) =>
      settleToggle(queryClient, [['post-bookmarks']], ctx),
  });
}
