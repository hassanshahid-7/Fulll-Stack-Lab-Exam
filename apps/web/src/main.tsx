import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, notify, signedIn, signedOut, store, useAct, useApp } from './store';
import { Stage } from './stage';
import { Editor, Journal, Lab, Policy, Studio } from './pages';
import { Tower } from './tower';
import { ThemeSwitch } from './theme';
import './styles.css';

function Login() {
  const act = useAct();
  const expired = useApp((s) => s.auth.expired);
  const [username, setU] = useState('director');
  const [password, setP] = useState('');
  // the login screen plays a small loop of the tower
  const loop = [
    [0, 4, 17],
    [1, 13, 17],
    [10, 13, 14],
    [1, 4, 14],
  ];
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setFrame((f) => (f + 1) % loop.length), 1800);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="login">
      <ThemeSwitch />
      <Tower pose={loop[frame]} blocked={[]} />
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await act(api({ path: '/login', body: { username, password }, done: `Signed in as ${username}.` }));
          if (api.fulfilled.match(r)) act(signedIn(r.payload));
        }}
      >
        <h1>Parallax</h1>
        <p>Three audiences, three stories, one performance.</p>
        {expired && (
          <p className="bad" role="alert">
            Your session expired. Sign in again.
          </p>
        )}
        <label>
          Desk
          <select value={username} onChange={(e) => setU(e.target.value)}>
            <option>director</option>
            <option>operator</option>
            <option>critic</option>
          </select>
        </label>
        <label>
          Password
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setP(e.target.value)} required />
        </label>
        <button className="primary">Sign in</button>
      </form>
    </div>
  );
}
function Open() {
  const nav = useNavigate();
  const [name, setName] = useState('orbit');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        nav(`/stage/${name}`);
      }}
    >
      <input aria-label="show name" value={name} pattern="[a-z0-9_\-]{1,40}" onChange={(e) => setName(e.target.value)} />
      <button>Open stage</button>
    </form>
  );
}
function App() {
  const act = useAct();
  const { token, role } = useApp((s) => s.auth);
  const ui = useApp((s) => s.ui);
  const performed = useApp((s) => s.show.view?.state.score as string | undefined);
  useEffect(() => {
    if (ui.status !== 'accepted') return;
    const t = setTimeout(() => act(notify({ status: 'idle', message: '' })), 3500);
    return () => clearTimeout(t);
  }, [act, ui]);
  const { pathname } = useLocation();
  const current = /^\/(?:stage|journal)\/([\w-]+)/.exec(pathname)?.[1] ?? 'orbit';
  const policy = /^\/policy\/([\w-]+)/.exec(pathname)?.[1] ?? performed ?? 'orbit';
  const banner = ui.status !== 'idle' && (
    <div role="status" className={`banner ${ui.status}`}>
      <b>{ui.status}.</b> {ui.message}
    </div>
  );
  if (!token)
    return (
      <>
        {banner}
        <Login />
      </>
    );
  return (
    <>
      <nav>
        <span className="brand">Parallax</span>
        <NavLink to={`/stage/${current}`}>Stage</NavLink>
        <NavLink to="/editor">Scores</NavLink>
        <NavLink to={`/policy/${policy}`}>Policy</NavLink>
        <NavLink to={`/journal/${current}`}>Journal</NavLink>
        <NavLink to="/studio">Studio</NavLink>
        <NavLink to="/lab">Lab</NavLink>
        <Open />
        <span className="who">
          <ThemeSwitch />
          <span className={`who-${role}`}>{role}</span>
          <button
            onClick={async () => {
              await act(api({ path: '/logout', body: {} }));
              act(signedOut(false));
            }}
          >
            Sign out
          </button>
        </span>
      </nav>
      {banner}
      <main>
        <Routes>
          <Route path="/stage/:show" element={<Stage />} />
          <Route path="/editor" element={<Editor />} />
          <Route path="/policy/:score" element={<Policy />} />
          <Route path="/journal/:show" element={<Journal />} />
          <Route path="/studio" element={<Studio />} />
          <Route path="/lab" element={<Lab />} />
          <Route path="*" element={<Navigate to="/stage/orbit" replace />} />
        </Routes>
      </main>
    </>
  );
}
createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </Provider>,
);
