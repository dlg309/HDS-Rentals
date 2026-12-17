import { createContext, useContext, type ReactNode } from 'react';
import { useApi } from './api';

export interface Member {
  id: string;
  display_name: string;
  active: boolean;
  version: number;
}

interface AppData {
  me: Member;
  members: Member[];
  meta: Record<string, any>;
  mode: 'local' | 'supabase';
  memberName: (id: string | null | undefined) => string;
}

const Ctx = createContext<AppData | null>(null);

export function AppDataProvider({ me, mode, children }: { me: Member; mode: 'local' | 'supabase'; children: ReactNode }) {
  const members = useApi<Member[]>('/api/t/members');
  const meta = useApi<{ key: string; value: any }[]>('/api/t/app_meta');
  const list = members.data ?? [me];
  const value: AppData = {
    me,
    members: list,
    mode,
    meta: Object.fromEntries((meta.data ?? []).map((m) => [m.key, m.value])),
    memberName: (id) => (id ? list.find((m) => m.id === id)?.display_name ?? 'Former admin' : 'Unassigned'),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

// Option lists used across forms
export const STAGES = ['Inquiry', 'Quoted', 'Interested', 'Confirmed', 'Completed', 'Lost', 'Canceled'] as const;
export const TASK_STATUS = ['Not started', 'In progress', 'Blocked', 'Done'];
export const PACKAGE_LABEL: Record<string, string> = { Magazine: 'Magazine Photo Booth', Audio: 'Audio Guestbook', Duo: 'Duo (both rentals together)' };
export const DUO_HELP = 'Duo means both rentals together — the magazine booth and the audio guestbook at one event, delivered by the same team.';
