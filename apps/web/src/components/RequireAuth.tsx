import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from '../lib/apiClient';
import { useAuthStore } from '../lib/auth-store';

type RequireAuthProps = {
  children: ReactNode;
  loginPath?: string;
};

const ACTIVE_WINDOW_MS = 10 * 60 * 1000;
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const CHECK_INTERVAL_MS = 60 * 1000;

export function RequireAuth({ children, loginPath = '/login' }: RequireAuthProps) {
  const token = useAuthStore((state) => state.token);
  const hasToken = token !== null;
  const location = useLocation();
  const lastActivityRef = useRef(Date.now());
  const lastRefreshRef = useRef(0);

  useEffect(() => {
    if (!hasToken) return;
    const markActivity = () => {
      lastActivityRef.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'focusin'] as const;
    for (const eventName of events) {
      window.addEventListener(eventName, markActivity, { passive: true });
    }
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (now - lastActivityRef.current > ACTIVE_WINDOW_MS) return;
      if (now - lastRefreshRef.current < REFRESH_INTERVAL_MS) return;
      lastRefreshRef.current = now;
      void api
        .me()
        .then(() => undefined)
        .catch(() => undefined);
    }, CHECK_INTERVAL_MS);
    return () => {
      for (const eventName of events) {
        window.removeEventListener(eventName, markActivity);
      }
      window.clearInterval(timer);
    };
  }, [hasToken]);

  if (!token) {
    return <Navigate to={loginPath} replace state={{ from: location.pathname }} />;
  }

  return <>{children}</>;
}
