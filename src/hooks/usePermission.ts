import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { Shield, BadgeCheck, User, Crown } from 'lucide-react';

export type AppRole = 'student' | 'cr' | 'admin' | 'super_admin';

const ROLE_ORDER: AppRole[] = ['super_admin', 'admin', 'cr', 'student'];
const ROLE_HIERARCHY: Record<AppRole, number> = {
  student: 1,
  cr: 2,
  admin: 3,
  super_admin: 4,
};

/**
 * Highest known role from a profile response, or null when the account
 * has no role (role_pending / not signed in). Never falls back to
 * 'student': a role-less account must not gain student permissions.
 */
export function resolveRole(roles: readonly string[] | null | undefined): AppRole | null {
  if (!roles?.length) return null;
  return ROLE_ORDER.find((r) => roles.includes(r)) ?? null;
}

/** Pure permission check; null/undefined role has no permission. */
export function roleHasPermission(
  role: AppRole | null | undefined,
  requiredRole: AppRole | AppRole[],
): boolean {
  if (!role) return false;
  if (Array.isArray(requiredRole)) return requiredRole.includes(role);
  return ROLE_HIERARCHY[role] >= ROLE_HIERARCHY[requiredRole];
}

export function useUserRole() {
  const { user } = useAuth();
  
  return useQuery({
    queryKey: ['user-role', user?.id],
    queryFn: async (): Promise<AppRole | null> => {
      if (!user) return null;

      // Role from the Neon API (profile response); highest wins.
      // Errors throw (e.g. 403 role_pending, surfaced via `error`)
      // instead of silently assuming student / hanging skeleton.
      // A successful response with no known role is null, not student.
      const data = await apiFetch<{ roles?: string[] }>('/api/profile');
      return resolveRole(data.roles);
    },
    enabled: !!user,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
}

export function usePermission(requiredRole: AppRole | AppRole[]) {
  const { data: userRole, isLoading, error } = useUserRole();
  // No user / query disabled / no role yet -> null, never 'student'.
  const role: AppRole | null = userRole ?? null;

  return {
    hasPermission: roleHasPermission(role, requiredRole),
    isLoading,
    // Surfaced so callers can show role_pending instead of treating
    // the account as a student with no permissions.
    error,
    role,
    isCR: role === 'cr' || role === 'admin' || role === 'super_admin',
    isAdmin: role === 'admin' || role === 'super_admin',
    isSuperAdmin: role === 'super_admin',
    isStudent: role === 'student',
  };
}

// Role badge configuration with proper icons
export interface RoleBadgeConfig {
  label: string;
  color: string;
  bgColor: string;
  icon: typeof Shield;
}

export function getRoleBadge(role: AppRole): RoleBadgeConfig | null {
  switch (role) {
    case 'super_admin':
      return { 
        label: 'Super Admin', 
        color: 'text-amber-500', 
        bgColor: 'bg-amber-500/10',
        icon: Crown 
      };
    case 'admin':
      return { 
        label: 'Admin', 
        color: 'text-red-500', 
        bgColor: 'bg-red-500/10',
        icon: Shield 
      };
    case 'cr':
      return { 
        label: 'CR', 
        color: 'text-primary', 
        bgColor: 'bg-primary/10',
        icon: BadgeCheck 
      };
    default:
      return null;
  }
}

// Get user-friendly role display name
export function getRoleDisplayName(role: AppRole): string {
  switch (role) {
    case 'super_admin':
      return 'Super Administrator';
    case 'admin':
      return 'Administrator';
    case 'cr':
      return 'Class Representative';
    default:
      return 'Student';
  }
}
