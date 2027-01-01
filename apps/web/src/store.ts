import { configureStore, createAsyncThunk, createSlice, PayloadAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';

export type Role = 'director' | 'operator' | 'critic';
const saved = (): { token: string | null; role: Role | null } => {
  try {
    return JSON.parse(sessionStorage.getItem('auth') ?? '');
  } catch {
    return { token: null, role: null };
  }
};

export async function request(path: string, token: string | null, body?: unknown): Promise<any> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw { status: 0, message: 'offline: the server cannot be reached' };
  }
  const text = await res.text();
  const data = text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text;
  if (!res.ok) throw { status: res.status, message: Array.isArray(data?.message) ? data.message.join('; ') : (data?.message ?? res.statusText) };
  return data;
}

const auth = createSlice({
  name: 'auth',
  initialState: { ...saved(), expired: false },
  reducers: {
    signedIn: (_s, a: PayloadAction<{ token: string; role: Role }>) => {
      sessionStorage.setItem('auth', JSON.stringify(a.payload));
      return { ...a.payload, expired: false };
    },
    signedOut: (_s, a: PayloadAction<boolean>) => {
      sessionStorage.removeItem('auth');
      return { token: null, role: null, expired: a.payload };
    },
  },
});
export interface Notice {
  status: 'idle' | 'pending' | 'accepted' | 'refused' | 'offline';
  message: string;
  /** raised by background polling, so the next good poll may clear it */
  background?: boolean;
}
const ui = createSlice({
  name: 'ui',
  initialState: { status: 'idle', message: '' } as Notice,
  reducers: { set: (_s, a: PayloadAction<Notice>) => a.payload },
});
export const { signedIn, signedOut } = auth.actions;
export const notify = ui.actions.set;

/** Any API call: handles expiry, offline and refusal in one place. */
export const api = createAsyncThunk<any, { path: string; body?: unknown; quiet?: boolean; done?: string }, { state: any; rejectValue: string }>(
  'api',
  async ({ path, body, quiet, done }, t) => {
    if (!quiet) t.dispatch(notify({ status: 'pending', message: 'Working…' }));
    try {
      const data = await request(path, t.getState().auth.token, body);
      if (!quiet) t.dispatch(notify({ status: 'accepted', message: done ?? 'Done' }));
      else if (t.getState().ui.status === 'offline' || t.getState().ui.background) t.dispatch(notify({ status: 'idle', message: '' }));
      return data;
    } catch (e: any) {
      if (e.status === 401 && t.getState().auth.token) t.dispatch(signedOut(true));
      t.dispatch(notify({ status: e.status === 0 ? 'offline' : 'refused', message: e.message, background: quiet }));
      return t.rejectWithValue(e.message);
    }
  },
);

const key = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
/** One decision = one key. If the reply is lost, the same command is sent again and the server returns the original result. */
export const command = createAsyncThunk<any, { show: string; version: number; body: object; done: string }, { state: any }>(
  'command',
  async ({ show, version, body, done }, t) => {
    const payload = { key: key(), version, ...body };
    for (let attempt = 1; ; attempt++) {
      t.dispatch(
        notify({ status: 'pending', message: attempt === 1 ? 'Sending the decision…' : `No reply. Sending the same command again (${attempt} of 4)…` }),
      );
      try {
        const data = await request(`/shows/${show}/events`, t.getState().auth.token, payload);
        t.dispatch(notify({ status: 'accepted', message: `${done} Stored as version ${data.version}.` }));
        return data;
      } catch (e: any) {
        if ((e.status === 0 || e.status >= 500) && attempt < 4) {
          await new Promise((r) => setTimeout(r, 700 * attempt));
          continue;
        }
        if (e.status === 401) t.dispatch(signedOut(true));
        t.dispatch(notify({ status: e.status === 0 ? 'offline' : 'refused', message: e.message }));
        throw e;
      }
    }
  },
);

/** What the person is preparing at the desk. Private until it is sent. */
const desk = createSlice({
  name: 'desk',
  initialState: { target: [] as number[], outcome: -1, cube: 0, preview: null as any },
  reducers: {
    prepare: (s, a: PayloadAction<number[]>) => ({ ...s, target: a.payload, outcome: -1, preview: null }),
    aim: (s, a: PayloadAction<{ cube: number; cell: number }>) => {
      s.target[a.payload.cube] = a.payload.cell;
      s.outcome = -1;
      s.preview = null;
    },
    pick: (s, a: PayloadAction<number>) => void (s.cube = a.payload),
    chooseOutcome: (s, a: PayloadAction<number>) => void (s.outcome = a.payload),
    previewed: (s, a: PayloadAction<any>) => void (s.preview = a.payload),
  },
});
export const { prepare, aim, pick, chooseOutcome, previewed } = desk.actions;
const draft = createSlice({
  name: 'draft',
  initialState: { name: 'matinee', text: '' },
  reducers: { edit: (s, a: PayloadAction<Partial<{ name: string; text: string }>>) => ({ ...s, ...a.payload }) },
});
export const { edit } = draft.actions;

const show = createSlice({
  name: 'show',
  initialState: { view: null as any, journal: [] as any[] },
  reducers: {
    clear: (s) => {
      s.view = null;
      s.journal = [];
    },
    loaded: (s, a: PayloadAction<any>) => {
      // never let a late response move the live view backwards
      if (s.view && s.view.show === a.payload.show && a.payload.requestedLatest && a.payload.version < s.view.version && !s.view.pinned) return;
      s.view = a.payload;
    },
    journalLoaded: (s, a: PayloadAction<any[]>) => {
      s.journal = a.payload;
    },
  },
});
export const { clear, loaded, journalLoaded } = show.actions;
export const store = configureStore({ reducer: { auth: auth.reducer, ui: ui.reducer, show: show.reducer, desk: desk.reducer, draft: draft.reducer } });
export const useApp = <T>(f: (s: ReturnType<typeof store.getState>) => T) => useSelector(f);
export const useAct = () => useDispatch<typeof store.dispatch>();
