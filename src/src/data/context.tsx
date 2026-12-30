import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { newRequestId, UncertainError, UnavailableError, type Invoke, type Payload } from "./client";
import type { Op } from "./contracts";
import { canAccess, type Grants, type Role, type RouteId } from "../config/access";

export type Workspace = { id: string; name: string; industry: string; plan?: string };
export type Session = {
  preview: boolean;
  user: { id: string; name: string; email: string };
  role: Role;
  workspace: Workspace;
  workspaces: Workspace[];
  grants: Grants;
};

export type NavState = { route: RouteId; params: Payload };

type Ctx = Session & {
  invoke: Invoke;
  can: (key: string) => boolean;
  nav: NavState;
  go: (route: RouteId, params?: Payload) => void;
  signOut: () => void;
  switchWorkspace: (id: string) => Promise<void> | void;
  refreshSession: () => Promise<void>;
  updateUserName?: (name: string) => void;
  setRole?: (r: Role) => void;
  toast: (message: string, tone?: "ok" | "bad" | "info") => void;
};

export const AppContext = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppContext)!;
export const makeCan = (role: Role, grants: Grants) => (key: string) => canAccess(role, grants, key);

/** Public pages have no session, so they receive an invoke function directly. */
export function useLoad<T = any>(invoke: Invoke, op: Op, payload: Payload = {}, enabled = true) {
  const [state, set] = useState<{ data?: T; error?: Error; loading: boolean }>({ loading: enabled });
  const key = op + JSON.stringify(payload);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    if (!enabled) return;
    const mine = ++seq.current;
    set((s) => ({ ...s, loading: true, error: undefined }));
    try {
      const data = await invoke(op, JSON.parse(key.slice(op.length)));
      if (mine === seq.current) set({ data, loading: false });
    } catch (error) {
      if (mine === seq.current) set({ error: error as Error, loading: false });
    }
  }, [invoke, key, op, enabled]);
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current !== key) { lastKey.current = key; set({ loading: enabled }); }
    void reload();
  }, [reload, key, enabled]);
  return { ...state, reload };
}

export function useQuery<T = any>(op: Op, payload: Payload = {}, enabled = true) {
  return useLoad<T>(useApp().invoke, op, payload, enabled);
}

/**
 * Writes. A request id survives retries of the same intent so the server can de-duplicate.
 * After an uncertain outcome further writes are blocked until the caller reads back.
 */
export function useActionWith(invoke: Invoke, notify?: (m: string, t?: "ok" | "bad" | "info") => void) {
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string>();
  const ids = useRef(new Map<string, string>());
  const inflight = useRef(false);

  const run = useCallback(async (op: Op, payload: Payload = {}, success?: string): Promise<any> => {
    if (inflight.current || uncertain) return undefined;
    inflight.current = true;
    setBusy(true);
    setError(undefined);
    const intent = op + JSON.stringify(payload);
    if (!ids.current.has(intent)) ids.current.set(intent, newRequestId());
    try {
      const result = await invoke(op, { request_id: ids.current.get(intent), ...payload });
      ids.current.delete(intent);
      if (success) notify?.(success, "ok");
      return result ?? {};
    } catch (e) {
      const err = e as Error;
      if (err instanceof UncertainError) setUncertain(true);
      setError(err.message);
      notify?.(err instanceof UnavailableError ? `Unavailable: ${err.message}` : err.message, "bad");
      return undefined;
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }, [invoke, notify, uncertain]);

  return { run, busy, uncertain, error, clearUncertain: () => setUncertain(false) };
}

export function useAction() {
  const { invoke, toast } = useApp();
  return useActionWith(invoke, toast);
}
