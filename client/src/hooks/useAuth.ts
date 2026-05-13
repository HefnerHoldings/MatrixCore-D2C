import { useAdminMe } from "./useAdminMe";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

export function useAuth() {
  const { user, isLoading, isUnauthorized } = useAdminMe();
  return {
    user: user as AuthUser | null,
    isAuthenticated: !!user && !isUnauthorized,
    isLoading,
  };
}
