import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { useAuth } from '../lib/auth';

export function Layout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { user } = useAuth();
  return (
    <>
      <header className={`topbar${wide ? ' wide' : ''}`}>
        <div className="topbar-inner">
          <Link to="/" className="wordmark">
            <img className="mark" src="/icon.svg" alt="" />
            فحص اللوتو
          </Link>
          {user && (
            <nav className="topnav" aria-label="القائمة">
              <NavLink to="/" end>
                الرئيسية
              </NavLink>
              <NavLink to="/history">أوراقي</NavLink>
              <NavLink to="/settings">حسابي</NavLink>
              {user.role === 'admin' && <NavLink to="/admin">الإدارة</NavLink>}
            </nav>
          )}
        </div>
      </header>
      <main className={`page${wide ? ' wide' : ''}`}>{children}</main>
    </>
  );
}
