import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { toast } from 'sonner';
import {
  applyOptimistic, applyOptimisticToQueries, beginOptimistic,
  invalidateLists, patchById, removeById, replaceTempById,
  rollbackOptimistic, tempId, upsertById, type OptimisticContext,
} from '@/lib/optimistic';

export interface MarketplaceListing {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  price: number;
  category: string;
  condition: string;
  image_urls: string[];
  status: string;
  created_at: string;
  updated_at: string;
  seller_name?: string;
  seller_username?: string;
  seller_faculty?: string;
  seller_semester?: number;
}

type Ctx = OptimisticContext & { tempId?: string };
const MARKETPLACE_KEYS = [['marketplace']];

/** ['marketplace', category|'mine'|undefined] */
function listingBelongs(key: readonly unknown[], listing: MarketplaceListing): boolean {
  const filter = key[1];
  if (filter === 'mine') return true;
  if (listing.status !== 'active') return false;
  return !filter || filter === 'all' || filter === listing.category;
}

function assertChanged(data: unknown, count: number | undefined): void {
  const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
  if (rows === 0 && (count === undefined || count === 0)) {
    throw new Error('Listing was not changed. It may already be gone.');
  }
}

export function useMarketplaceListings(category?: string) {
  return useQuery({
    queryKey: ['marketplace', category],
    queryFn: async () => {
      let query = supabase
        .from('marketplace_listings')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: false });

      if (category && category !== 'all') {
        query = query.eq('category', category);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data as MarketplaceListing[];
    },
  });
}

export function useMyListings() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['marketplace', 'mine'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('marketplace_listings')
        .select('*')
        .eq('user_id', user!.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as MarketplaceListing[];
    },
    enabled: !!user,
  });
}

export function useCreateListing() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (listing: { title: string; description?: string; price: number; category: string; condition: string }) => {
      const { data: profile } = await supabase
        .from('profiles')
        .select('name, username, faculty, semester')
        .eq('user_id', user!.id)
        .single();

      const { data, error } = await supabase.from('marketplace_listings').insert({
        ...listing,
        user_id: user!.id,
        seller_name: profile?.name || 'Unknown',
        seller_username: profile?.username || null,
        seller_faculty: profile?.faculty || null,
        seller_semester: profile?.semester || null,
      }).select().single();
      if (error) throw error;
      return data as MarketplaceListing;
    },
    onMutate: async (listing): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, MARKETPLACE_KEYS);
      if (!user) return ctx;
      const id = tempId('listing');
      const now = new Date().toISOString();
      const temp: MarketplaceListing = {
        id,
        user_id: user.id,
        title: listing.title,
        description: listing.description ?? null,
        price: listing.price,
        category: listing.category,
        condition: listing.condition,
        image_urls: [],
        status: 'active',
        created_at: now,
        updated_at: now,
        seller_name: user.user_metadata?.name || 'You',
      };
      applyOptimisticToQueries<MarketplaceListing>(
        queryClient, ['marketplace'],
        (key, list) => (listingBelongs(key, temp) ? upsertById(list, temp) : list),
      );
      return { ...ctx, tempId: id };
    },
    onSuccess: (created, _listing, ctx) => {
      applyOptimisticToQueries<MarketplaceListing>(
        queryClient, ['marketplace'],
        (key, list) => {
          if (ctx?.tempId && list.some((row) => row.id === ctx.tempId)) {
            return replaceTempById(list, ctx.tempId, created);
          }
          return listingBelongs(key, created) ? upsertById(list, created) : list;
        },
      );
      toast.success('Listing created!');
    },
    onError: (_error, _listing, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to create listing');
    },
    onSettled: () => invalidateLists(queryClient, MARKETPLACE_KEYS),
  });
}

export function useUpdateListing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...listing }: { id: string; title: string; description?: string; price: number; category: string; condition: string }) => {
      const { data, error } = await supabase.from('marketplace_listings').update(listing).eq('id', id).select();
      if (error) throw error;
      if (!data?.length) throw new Error('Listing not updated');
      return data[0] as MarketplaceListing;
    },
    onMutate: async ({ id, ...listing }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, MARKETPLACE_KEYS, `listing-${id}`);
      applyOptimisticToQueries<MarketplaceListing>(
        queryClient, ['marketplace'],
        (key, list) => {
          const patched = patchById(list, id, listing as Partial<MarketplaceListing>);
          const row = patched.find((entry) => entry.id === id);
          // Category changed: leave lists it no longer belongs to.
          return row && !listingBelongs(key, row) ? removeById(patched, id) : patched;
        },
      );
      return ctx;
    },
    onSuccess: (updated) => {
      applyOptimisticToQueries<MarketplaceListing>(
        queryClient, ['marketplace'],
        (key, list) => (listingBelongs(key, updated)
          ? upsertById(list, updated)
          : removeById(list, updated.id)),
      );
      toast.success('Listing updated!');
    },
    onError: (_error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update listing');
    },
    onSettled: () => invalidateLists(queryClient, MARKETPLACE_KEYS),
  });
}

export function useDeleteListing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error, count } = await supabase
        .from('marketplace_listings').delete().eq('id', id);
      if (error) throw error;
      assertChanged(data, count);
    },
    onMutate: async (id): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, MARKETPLACE_KEYS, `listing-${id}`);
      applyOptimistic<MarketplaceListing>(queryClient, ['marketplace'], (list) =>
        removeById(list, id),
      );
      return ctx;
    },
    onSuccess: () => { toast.success('Listing deleted'); },
    onError: (_error, _id, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to delete listing');
    },
    onSettled: () => invalidateLists(queryClient, MARKETPLACE_KEYS),
  });
}

export function useUpdateListingStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { data, error, count } = await supabase
        .from('marketplace_listings').update({ status }).eq('id', id).select();
      if (error) throw error;
      assertChanged(data, count);
    },
    onMutate: async ({ id, status }): Promise<Ctx> => {
      const ctx = await beginOptimistic(queryClient, MARKETPLACE_KEYS, `listing-${id}`);
      applyOptimisticToQueries<MarketplaceListing>(
        queryClient, ['marketplace'],
        (key, list) => {
          const patched = patchById(list, id, { status });
          const row = patched.find((entry) => entry.id === id);
          // Sold/inactive listings leave the public lists at once;
          // they stay in "mine" with the new status.
          return row && !listingBelongs(key, row) ? removeById(patched, id) : patched;
        },
      );
      return ctx;
    },
    onSuccess: () => { toast.success('Listing updated'); },
    onError: (_error, _variables, ctx) => {
      rollbackOptimistic(queryClient, ctx);
      toast.error('Failed to update listing');
    },
    onSettled: () => invalidateLists(queryClient, MARKETPLACE_KEYS),
  });
}
