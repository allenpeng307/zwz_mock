import type { Role } from '@satmock/contracts';
import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../lib/auth-store';

type RequireRoleProps = {
  roles: Role[];
  fallbackPath: string;
  children: ReactNode;
};

export function RequireRole({ roles, fallbackPath, children }: RequireRoleProps) {
  const user = useAuthStore((state) => state.user);

  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!roles.includes(user.role)) {
    return <Navigate to={fallbackPath} replace />;
  }

  return <>{children}</>;
}
