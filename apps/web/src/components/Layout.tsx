import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { DownloadProgressContext, ScanStatusContext, useServerEvents } from '../api/events.ts';
import { useUpdate } from '../api/queries.ts';
import { PlayerBar } from '../player/PlayerBar.tsx';
import { PlayerProvider } from '../player/PlayerContext.tsx';
import { AddToPlaylistHost } from './AddToPlaylistHost.tsx';
import { EditTracksHost } from './EditTracksHost.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { Toast } from './Toast.tsx';

const SECTIONS: { to: string; label: string; prefix: string; icon: IconName }[] = [
  { to: '/biblioteca/albumes', label: 'Biblioteca', prefix: '/biblioteca', icon: 'biblioteca' },
  { to: '/listas', label: 'Listas', prefix: '/listas', icon: 'listas' },
  { to: '/descargar', label: 'Descargar', prefix: '/descargar', icon: 'descargar' },
  { to: '/ajustes', label: 'Ajustes', prefix: '/ajustes', icon: 'ajustes' },
  { to: '/dispositivos', label: 'Dispositivos', prefix: '/dispositivos', icon: 'dispositivos' },
];

export function Layout() {
  const { scan: status, downloads } = useServerEvents();
  const { pathname } = useLocation();
  const update = useUpdate().data;

  return (
    <ScanStatusContext.Provider value={status}>
      <DownloadProgressContext.Provider value={downloads}>
        <PlayerProvider>
          <div className="app">
            <aside className="sidebar">
              <Link to="/" className="brand">
                <span className="brand-mark">
                  <Icon name="logo" />
                </span>
                DontStopMeNow
              </Link>
              <nav className="nav" aria-label="Secciones">
                {SECTIONS.map((s) => (
                  <NavLink
                    key={s.to}
                    to={s.to}
                    className={pathname.startsWith(s.prefix) ? 'active' : undefined}
                  >
                    <Icon name={s.icon} />
                    {s.label}
                  </NavLink>
                ))}
              </nav>
              <div className="server-status" role="status">
                <strong>
                  <span className="dot" />
                  Servidor activo
                </strong>
                <span className="muted">
                  {status.running ? `Escaneando… ${status.processed}/${status.total}` : 'Biblioteca al día'}
                </span>
                {update?.supported && update.available && update.latest && (
                  <Link to="/ajustes" className="update-link">
                    Versión {update.latest.version} disponible
                  </Link>
                )}
              </div>
            </aside>
            <main className="content">
              <Outlet />
            </main>
            <PlayerBar />
            <Toast />
            <AddToPlaylistHost />
            <EditTracksHost />
          </div>
        </PlayerProvider>
      </DownloadProgressContext.Provider>
    </ScanStatusContext.Provider>
  );
}
