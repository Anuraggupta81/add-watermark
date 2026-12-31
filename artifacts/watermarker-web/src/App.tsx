import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClient, QueryClientProvider, dehydrate, hydrate, useQueryClient } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Textarea } from '@/components/ui/textarea';
import NotFound from '@/pages/not-found';
import { Link, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import {
  useApproveAccessRequest, useCreateBatch, useDenyAccessRequest, useExchangeOAuthLoginCode,
  useGetAdminRequests, useGetAdminUsers, useGetAuthConfig, useGetBatches, useGetMe, useGetSettings,
  useRefreshSession, useRemoveUserAccess, useUpdateSettings, useUpdateUserRole,
  getGetAdminRequestsQueryKey, getGetAdminUsersQueryKey, getGetBatchesQueryKey, getGetMeQueryKey, getGetSettingsQueryKey,
} from '@workspace/api-client-react';
import type { AdminUser, AuthSession, BatchInput, WatermarkSettings, WatermarkSettingsInput } from '@workspace/api-client-react';
import { setAuthFailureHandler, setAuthTokenGetter, setServerContactHandler } from '@workspace/api-client-react';
import { Award, Activity, AlertTriangle, ArrowDownToLine, ArrowRight, Check, CheckCircle2, ChevronDown, Clock3, FileImage, Folder, History, ImagePlus, LockKeyhole, LogOut, Moon, RefreshCw, Settings2, ShieldCheck, Share2, Sun, Upload, Users, X } from 'lucide-react';
import coralIcon from './assets/icon-coral-reef.png';
import CertificatesPage, { CertificateGenerationPage } from '@/pages/Certificates';
import samplePhoto from './assets/sample-photo-coral-reef.jpg';
import { createBatchZip, downloadBlob } from './lib/downloads';
import { getUniqueOutputName, logoHasTransparentPixels, monthFolderName, picturesFolderPath, renderWatermarkedPhoto } from './lib/watermark';

const SESSION_KEY = 'watermarker-web-session';
const QUERY_CACHE_KEY = 'watermarker-web-query-cache';
const LAST_SERVER_CONTACT_KEY = 'watermarker-web-last-server-contact';
const BATCH_QUEUE_KEY = 'watermarker-web-pending-batches';
const BATCH_QUEUE_EVENT = 'watermarker-web-batch-queue-changed';
const OFFLINE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
let syncingOfflineBatches = false;
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: OFFLINE_WINDOW_MS,
      retry: 1,
    },
  },
});
type StoredSession = AuthSession;
type QueuedBatch = {
  id: string;
  ownerEmail: string;
  queuedAt: string;
  payload: BatchInput;
};

function readQueuedBatches(): QueuedBatch[] {
  try {
    const value = localStorage.getItem(BATCH_QUEUE_KEY);
    return value ? (JSON.parse(value) as QueuedBatch[]) : [];
  } catch {
    return [];
  }
}
function writeQueuedBatches(batches: QueuedBatch[]): boolean {
  let saved = true;
  try {
    if (batches.length) localStorage.setItem(BATCH_QUEUE_KEY, JSON.stringify(batches));
    else localStorage.removeItem(BATCH_QUEUE_KEY);
  } catch {
    // Local batch pixels remain available even if metadata cannot be queued.
    saved = false;
  }
  window.dispatchEvent(new Event(BATCH_QUEUE_EVENT));
  return saved;
}
function queueBatch(payload: BatchInput, ownerEmail: string): boolean {
  return writeQueuedBatches([
    ...readQueuedBatches(),
    {
      id: crypto.randomUUID(),
      ownerEmail: ownerEmail.toLowerCase(),
      queuedAt: new Date().toISOString(),
      payload,
    },
  ]);
}
function usePendingBatchCount(ownerEmail: string) {
  const normalizedEmail = ownerEmail.toLowerCase();
  const [count, setCount] = useState(() =>
    readQueuedBatches().filter((batch) => batch.ownerEmail === normalizedEmail).length,
  );
  useEffect(() => {
    const update = () =>
      setCount(
        readQueuedBatches().filter((batch) => batch.ownerEmail === normalizedEmail).length,
      );
    window.addEventListener(BATCH_QUEUE_EVENT, update);
    window.addEventListener('storage', update);
    return () => {
      window.removeEventListener(BATCH_QUEUE_EVENT, update);
      window.removeEventListener('storage', update);
    };
  }, [normalizedEmail]);
  return count;
}
function useOnlineStatus() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}
function currentSessionSubject(): string | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as StoredSession;
    const payload = session.token.split('.')[0];
    if (!payload) return null;
    const base64 = payload.replaceAll('-', '+').replaceAll('_', '/');
    const claims = JSON.parse(atob(base64)) as { sub?: number };
    return typeof claims.sub === 'number' ? String(claims.sub) : null;
  } catch {
    return null;
  }
}
function removeCachedAccountData() {
  try {
    localStorage.removeItem(QUERY_CACHE_KEY);
    localStorage.removeItem(LAST_SERVER_CONTACT_KEY);
  } catch {
    // The in-memory cache is cleared even if this browser blocks local storage.
  }
}
function markServerContact() {
  try {
    localStorage.setItem(LAST_SERVER_CONTACT_KEY, String(Date.now()));
  } catch {
    // Offline data will not be available after a reload if storage is blocked.
  }
}
function mayWorkOffline(forceOffline = false) {
  if (navigator.onLine && !forceOffline) return true;
  try {
    const lastContact = Number(localStorage.getItem(LAST_SERVER_CONTACT_KEY));
    return Number.isFinite(lastContact) && lastContact > 0 && Date.now() - lastContact <= OFFLINE_WINDOW_MS;
  } catch {
    return false;
  }
}
function restoreCachedQueries() {
  try {
    if (!sessionStorage.getItem(SESSION_KEY)) return;
    const subject = currentSessionSubject();
    const lastContact = Number(localStorage.getItem(LAST_SERVER_CONTACT_KEY));
    const raw = localStorage.getItem(QUERY_CACHE_KEY);
    if (!raw || !Number.isFinite(lastContact) || Date.now() - lastContact > OFFLINE_WINDOW_MS) {
      removeCachedAccountData();
      return;
    }
    const snapshot = JSON.parse(raw) as { subject?: string; state?: unknown };
    if (!subject || snapshot.subject !== subject) {
      removeCachedAccountData();
      return;
    }
    if (snapshot.state) hydrate(queryClient, snapshot.state);
  } catch {
    removeCachedAccountData();
  }
}
restoreCachedQueries();
queryClient.getQueryCache().subscribe(() => {
  try {
    const subject = currentSessionSubject();
    if (!subject) return;
    const state = dehydrate(queryClient, {
      shouldDehydrateQuery: (query) => query.state.status === 'success',
    });
    localStorage.setItem(QUERY_CACHE_KEY, JSON.stringify({ subject, state }));
  } catch {
    // A large logo or unavailable storage must not break normal online use.
  }
});

function readSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as StoredSession;
    if (Date.parse(session.expiresAt) <= Date.now()) {
      try {
        sessionStorage.removeItem(SESSION_KEY);
      } catch {
        // The token is expired even when session storage is unavailable.
      }
      queryClient.clear();
      removeCachedAccountData();
      return null;
    }
    return session;
  } catch { return null; }
}
function clearSessionAndNavigate() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Clear in-memory API data even if this browser blocks storage access.
  }
  queryClient.clear();
  removeCachedAccountData();
  window.location.replace('/');
}
function endSession() {
  if (!window.confirm('Sign out of Photo Watermarker?')) return;
  clearSessionAndNavigate();
}

setAuthTokenGetter(() => readSession()?.token ?? null);
setServerContactHandler(() => {
  if (readSession()) markServerContact();
});
setAuthFailureHandler(() => {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // The page still returns to the sign-in screen if storage is unavailable.
  }
  queryClient.clear();
  removeCachedAccountData();
  if (window.location.pathname !== '/') window.location.replace('/');
});

function useSessionRenewal(session: StoredSession | null) {
  const { mutate } = useRefreshSession();
  useEffect(() => {
    if (!session || session.scope !== 'full') return;
    const renew = () => {
      if (!navigator.onLine) return;
      mutate(undefined, {
        onSuccess: (updated) => {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(updated));
        },
      });
    };
    renew();
    window.addEventListener('online', renew);
    return () => window.removeEventListener('online', renew);
  }, [mutate, session?.scope, session?.token]);
}

function ThemeManager() {
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      let stored: string | null = null;
      try {
        stored = localStorage.getItem('coral-theme');
      } catch {
        // Follow the system theme when this browser blocks local storage.
      }
      document.documentElement.classList.toggle(
        'dark',
        stored ? stored === 'dark' : media.matches,
      );
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);
  return null;
}
function getInitialDarkTheme() {
  try {
    const stored = localStorage.getItem('coral-theme');
    if (stored) return stored === 'dark';
  } catch {
    // Use the operating system setting when local storage is unavailable.
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}
function ThemeToggle() {
  const [dark, setDark] = useState(getInitialDarkTheme);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => {
      try {
        if (localStorage.getItem('coral-theme')) return;
      } catch {
        // Keep following the system when storage is blocked.
      }
      setDark(media.matches);
    };
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const toggle = () => {
    const next = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('coral-theme', next ? 'dark' : 'light');
    } catch {
      // Keep the selected theme for this page view.
    }
    setDark(next);
  };
  return <button type="button" className="quiet-btn" aria-label={`Switch to ${dark ? 'light' : 'dark'} appearance`} onClick={toggle} data-testid="button-theme-toggle">{dark ? <Sun size={17}/> : <Moon size={17}/>}</button>;
}

function Brand() {
  return <div className="brand"><img src={coralIcon} alt="" /><span>Photo Watermarker</span></div>;
}
const links = [
  { href: '/', label: 'Overview', icon: Activity },
  { href: '/process', label: 'Watermark photos', icon: ImagePlus },
  { href: '/history', label: 'History', icon: History },
  { href: '/settings', label: 'Shared settings', icon: Settings2 },
];
function useOfflineBatchSync(ownerEmail: string) {
  const mutation = useCreateBatch();
  const client = useQueryClient();
  useEffect(() => {
    let active = true;
    const sync = async () => {
      if (!active || syncingOfflineBatches || !navigator.onLine || !mayWorkOffline()) return;
      syncingOfflineBatches = true;
      try {
        const queued = readQueuedBatches().filter(
          (batch) => batch.ownerEmail === ownerEmail.toLowerCase(),
        );
        for (const item of queued) {
          if (!active) break;
          try {
            const batch = await mutation.mutateAsync({ data: item.payload });
            writeQueuedBatches(
              readQueuedBatches().filter((candidate) => candidate.id !== item.id),
            );
            client.setQueryData(
              getGetBatchesQueryKey(),
              (current: import('@workspace/api-client-react').Batch[] | undefined) => [
                batch,
                ...(current ?? []),
              ],
            );
          } catch {
            break;
          }
        }
      } finally {
        syncingOfflineBatches = false;
      }
    };
    void sync();
    window.addEventListener('online', sync);
    window.addEventListener(BATCH_QUEUE_EVENT, sync);
    return () => {
      active = false;
      window.removeEventListener('online', sync);
      window.removeEventListener(BATCH_QUEUE_EVENT, sync);
    };
  }, [client, mutation.mutateAsync, ownerEmail]);
}
function Shell({ children, me }: { children: React.ReactNode; me: { name: string; role: string; email: string } }) {
  const [location] = useLocation();
  useOfflineBatchSync(me.email);
  const nav = (mobile = false) => <nav className={mobile ? 'mobile-nav' : 'nav-group'} aria-label={mobile ? 'Mobile navigation' : 'Main navigation'}>
    {links.map(item => { const Icon = item.icon; return <Link key={item.href} href={item.href} className="nav-link" aria-current={location === item.href ? 'page' : undefined} data-testid={`link-nav-${item.label.toLowerCase().replaceAll(' ','-')}`}><Icon size={17}/><span>{item.label}</span></Link>; })}
    {me.role === 'admin' && !mobile && <Link href="/admin" className="nav-link" aria-current={location === '/admin' ? 'page' : undefined} data-testid="link-nav-administration"><Users size={17}/><span>Administration</span></Link>}
    {me.role === 'admin' && <Link href="/certificates" className="nav-link" aria-current={location === '/certificates' ? 'page' : undefined} data-testid="link-nav-certificates"><Award size={17}/><span>Certificates</span></Link>}
    {me.role === 'admin' && <Link href="/certificate-generation" className="nav-link" aria-current={location === '/certificate-generation' ? 'page' : undefined} data-testid="link-nav-certificate-generation"><ArrowDownToLine size={17}/><span>Certificate generation</span></Link>}
  </nav>;
  return <div className="app-shell">
    <aside className="side-rail"><Brand/><div><div className="nav-label">Workspace</div>{nav()}</div>
      <div style={{marginTop:'auto'}} className="panel" aria-label="Privacy note"><div className="inline-meta"><LockKeyhole size={15}/><strong>Private by design</strong></div><p style={{marginTop:8}}>Photos stay in this browser. Only watermark results and batch details are saved.</p></div>
    </aside>
    <div className="main-area"><header className="topbar"><div className="inline-meta"><span className="status-dot" style={{color:'hsl(var(--success))'}}/><span>Workspace ready</span></div>
      <div style={{display:'flex',alignItems:'center',gap:10}}><ThemeToggle/><span className="inline-meta"><span aria-hidden="true" style={{width:29,height:29,borderRadius:99,display:'grid',placeItems:'center',background:'hsl(var(--secondary))',color:'hsl(var(--foreground))',fontWeight:700}}>{me.name.slice(0,1).toUpperCase()}</span><span>{me.name}</span></span><button className="quiet-btn" type="button" onClick={endSession} aria-label="Sign out" data-testid="button-sign-out"><LogOut size={17}/></button></div>
    </header>{children}{nav(true)}</div>
  </div>;
}
function Page({ eyebrow, title, subtitle, action, children }: { eyebrow: string; title: string; subtitle: string; action?: React.ReactNode; children: React.ReactNode }) {
  const headingRef=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{headingRef.current?.focus({preventScroll:true});},[]);
  return <main className="content enter"><div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1 ref={headingRef} tabIndex={-1}>{title}</h1><p>{subtitle}</p></div>{action && <div className="heading-action">{action}</div>}</div>{children}</main>;
}
function LoadingPage({ title = 'Loading your workspace' }: { title?: string }) {
  return <main className="content" aria-busy="true" aria-label={title}><div className="skeleton" style={{height:14,width:130,marginBottom:16}}/><div className="skeleton" style={{height:42,width:'min(420px,90%)',marginBottom:12}}/><div className="skeleton" style={{height:14,width:'min(500px,100%)',marginBottom:28}}/><div className="skeleton" style={{height:220,width:'100%'}}/></main>;
}
function QueryError({ onRetry, text = 'We couldn’t load this right now.' }: { onRetry: () => void; text?: string }) {
  return <div className="panel"><div className="error-surface" role="alert"><AlertTriangle size={18} aria-hidden="true"/><p><strong>Something needs another try.</strong> {text}</p></div><button className="secondary-btn" onClick={onRetry} type="button" style={{marginTop:18}} data-testid="button-retry"><Activity size={15}/>Try again</button></div>;
}
function SignIn() {
  const { data: config, isLoading, isError, refetch } = useGetAuthConfig();
  const [problem, setProblem] = useState('');
  const start = async () => {
    setProblem('');
    try {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const verifier = btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
      sessionStorage.setItem('watermarker-pkce-verifier', verifier);
      window.location.assign(`/auth/google?challenge=${encodeURIComponent(challenge)}&client=web`);
    } catch { setProblem('Secure sign-in could not start in this browser. Please try a supported browser.'); }
  };
  return <main className="content" style={{maxWidth:1040,paddingTop:'clamp(36px,8vh,92px)'}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:55}}><Brand/><ThemeToggle/></div>
    <div className="signin-layout">
      <section className="enter"><div className="eyebrow">Your team’s photo desk</div><h1 tabIndex={-1} className="auth-heading" style={{fontSize:'clamp(38px,6vw,64px)',maxWidth:600,marginTop:15}}>A clear mark.<br/>A little less busywork.</h1>
        <p style={{maxWidth:470,color:'hsl(var(--muted-foreground))',fontSize:16,lineHeight:1.7}}>Apply your shared company watermark to photos in a few steady steps. Your original images never leave this browser.</p>
        <div className="inline-meta" style={{marginTop:24}}><ShieldCheck size={17}/><span>Private processing · up to 10 photos at a time</span></div>
      </section>
      <section className="panel enter" aria-labelledby="signin-title"><div style={{display:'flex',alignItems:'center',gap:12,marginBottom:20}}><div style={{width:42,height:42,borderRadius:14,display:'grid',placeItems:'center',background:'hsl(var(--secondary))',color:'hsl(var(--primary))'}}><LockKeyhole size={20}/></div><div><h2 id="signin-title">Sign in to continue</h2><p>Use your approved work account.</p></div></div>
        {isLoading ? <div className="skeleton" style={{height:46}} aria-label="Checking sign-in availability"/> : isError ? <QueryError onRetry={() => void refetch()} text="Sign-in availability couldn’t be checked."/> : !config?.configured ? <div className="panel" role="status" style={{padding:16}}><p>{config?.message || 'Google sign-in is not configured yet. Ask your workspace owner to finish setup.'}</p></div> : <button type="button" className="primary-btn" style={{width:'100%'}} onClick={start} data-testid="button-google-sign-in"><span aria-hidden="true" style={{fontWeight:800,fontSize:16}}>G</span>Continue with Google<ArrowRight size={16}/></button>}
        {problem && <div className="error-surface" role="alert" style={{marginTop:14}}><AlertTriangle size={16} aria-hidden="true"/><p>{problem}</p></div>}
        <p style={{fontSize:11,marginTop:18}}>Access is managed by your company administrator. If this is your first visit, approval may be required.</p>
      </section>
    </div>
    <div className="panel" style={{marginTop:56,display:'flex',alignItems:'center',gap:15}}><div className="inline-meta"><LockKeyhole size={16}/></div><div><strong style={{fontSize:13}}>Your photos stay yours.</strong><p style={{marginTop:4}}>Only batch summaries are sent to the workspace. Photo pixels are processed in your browser.</p></div></div>
  </main>;
}

function AuthGate() {
  const session = readSession();
  useSessionRenewal(session);
  const meQuery = useGetMe({ query: { queryKey: getGetMeQueryKey(), enabled: !!session } });
  useEffect(() => {
    if (meQuery.data?.status === 'removed') clearSessionAndNavigate();
  }, [meQuery.data?.status]);
  if (!session) return <SignIn/>;
  if (meQuery.isLoading) return <LoadingPage/>;
  if (meQuery.isError&&!meQuery.data) return <main className="content"><QueryError onRetry={() => void meQuery.refetch()} text="Your account status couldn’t be checked. Reconnect and try again."/></main>;
  const me = meQuery.data;
  if (!me) return <LoadingPage/>;
  if (me.status === 'removed') return <LoadingPage title="Returning to sign in"/>;
  if (me.status === 'pending') return <AccessState kind="pending" reason={me.reason ?? null}/>;
  if (me.status === 'denied') return <AccessState kind="denied" reason={me.reason ?? null}/>;
  return <Shell me={me}><Dashboard me={me}/></Shell>;
}
function AccessState({ kind, reason }: { kind: 'pending'|'denied'|'removed'; reason: string | null }) {
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState('');
  const [checkFailed, setCheckFailed] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { data, refetch } = useGetMe({ query:{queryKey:getGetMeQueryKey(),enabled:kind==='pending'} });
  const check = async () => {
    setChecking(true);
    setCheckMessage('');
    setCheckFailed(false);
    const result = await refetch();
    setChecking(false);
    if (result.data?.status === 'approved') {
      clearSessionAndNavigate();
    } else if (result.data?.status === 'denied') {
      setCheckMessage("Your request wasn't approved. Contact your admin.");
    } else if (result.data?.status === 'removed') {
      clearSessionAndNavigate();
    } else if (result.isError) {
      setCheckFailed(true);
      setCheckMessage('Your approval status could not be checked. Reconnect and try again.');
    } else {
      setCheckMessage('Your request is still waiting for approval.');
    }
  };
  const displayKind = data?.status === 'denied' ? 'denied' : data?.status === 'removed' ? 'removed' : kind;
  const displayReason = data?.reason ?? reason;
  const title = displayKind === 'pending' ? 'Your request is in review' : displayKind === 'denied' ? 'Access wasn’t approved' : 'Workspace access has changed';
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [displayKind]);
  return <main className="content" style={{maxWidth:640,paddingTop:'12vh'}}><Brand/><section className="panel" style={{marginTop:40,textAlign:'center',padding:'42px 30px'}}><div style={{margin:'0 auto 18px',width:54,height:54,borderRadius:18,background:'hsl(var(--secondary))',color:'hsl(var(--accent))',display:'grid',placeItems:'center'}}>{displayKind==='pending'?<Clock3 size={25}/>:<ShieldCheck size={25}/>}</div>
    <div className="eyebrow">Account access</div><h1 ref={headingRef} tabIndex={-1} className="auth-heading" style={{fontSize:30}}>{title}</h1><p style={{maxWidth:420,margin:'0 auto',color:'hsl(var(--muted-foreground))'}}>{displayKind==='pending'?"Request sent. You'll get access once an admin approves it.":displayKind==='denied'?"Your request wasn't approved. Contact your admin.":"Please contact your workspace administrator if you think this is a mistake."}</p>
    {displayReason && <div className="panel" style={{marginTop:22,textAlign:'left'}}><span className="eyebrow">Note from your administrator</span><p style={{marginTop:7}}>{displayReason}</p></div>}
    <div style={{display:'flex',justifyContent:'center',gap:10,marginTop:25}}>{displayKind==='pending'&&<button className="primary-btn" onClick={() => void check()} disabled={checking} type="button" data-testid="button-check-access">{checking?'Checking…':'Check again'}</button>}<button className="secondary-btn" onClick={endSession} type="button" data-testid="button-access-signout"><LogOut size={16}/>Sign out</button></div>
    {checkMessage&&(checkFailed?<div className="error-surface" role="alert" style={{marginTop:16}}><AlertTriangle size={16} aria-hidden="true"/><p>{checkMessage}</p></div>:<p role="status" aria-live="polite" style={{marginTop:16}}>{checkMessage}</p>)}
    <span className="sr-only" aria-live="polite">{data?.status==='approved'?'Access approved. Opening your workspace.':''}</span>
  </section></main>;
}

function Dashboard({ me }: { me: { name: string; role: 'admin' | 'staff' } }) {
  const [, setLocation] = useLocation();
  const batchesQuery = useGetBatches({query:{queryKey:getGetBatchesQueryKey(),enabled:true}});
  const settingsQuery = useGetSettings({query:{queryKey:getGetSettingsQueryKey(),enabled:true}});
  const requestsQuery = useGetAdminRequests({query:{queryKey:getGetAdminRequestsQueryKey(),enabled:me.role==='admin'}});
  const batches = batchesQuery.data ?? [];
  const recent = [...batches].sort((a,b)=>Date.parse(b.startedAt)-Date.parse(a.startedAt))[0];
  const hasLogo=!!settingsQuery.data?.logoBase64;
  const previewSettings=useMemo(()=>settingsQuery.data?toSettingsInput(settingsQuery.data):null,[settingsQuery.data]);
  return <Page eyebrow="Today in your workspace" title={`Good to see you, ${me.name.split(' ')[0]}.`} subtitle="Your shared watermark is ready when your photos are. Start a batch, then download the month folder." action={<button className="primary-btn" onClick={()=>setLocation(hasLogo?'/process':'/settings')} type="button" disabled={settingsQuery.isLoading} data-testid="button-start-watermark">{hasLogo?<><ImagePlus size={17}/>Watermark photos<ArrowRight size={16}/></>:<><Settings2 size={17}/>Set your logo</>}</button>}>
    {batchesQuery.isError&&!batchesQuery.data ? <QueryError onRetry={()=>void batchesQuery.refetch()} text="Batch history could not be loaded."/> : settingsQuery.isError&&!settingsQuery.data ? <QueryError onRetry={()=>void settingsQuery.refetch()} text="Shared watermark settings could not be loaded."/> : <>{(settingsQuery.isError||batchesQuery.isError)&&<div className="warning-surface" role="status" aria-live="polite" style={{marginBottom:16}}><AlertTriangle size={16} aria-hidden="true"/><p>Connection unavailable. Showing the workspace information cached on this device.</p></div>}<div className="dashboard-layout">
      <section className="panel" style={{padding:0,overflow:'hidden'}}><div style={{padding:23}}><div className="inline-meta"><span className="status-pill success"><span className="status-dot"/>Shared watermark</span><span>Version {settingsQuery.data?.version ?? '—'}</span></div><h2 style={{marginTop:18,fontSize:22}}>Same mark, across every photo.</h2><p>Choose up to 10 images. The watermark is applied locally using your team’s current settings.</p><button type="button" className="secondary-btn" style={{marginTop:20}} onClick={()=>setLocation('/settings')} data-testid="button-view-settings"><Settings2 size={15}/>Review watermark settings</button>{!hasLogo&&<div className="empty-state" style={{marginTop:18}}><h3>Set your logo to start</h3><p>Upload the company logo in Logo and settings. It will be used for every local batch.</p></div>}</div><div className="photo-preview preview-frame" style={{height:230,borderRadius:0}}><TiledPreview settings={previewSettings} alt={hasLogo?'Sample photo with the current tiled watermark applied.':'Sample photo. Set a logo to preview the watermark.'}/></div></section>
      <div style={{display:'grid',gap:18,alignContent:'start'}}><section className="panel"><div className="inline-meta"><Folder size={16}/><span>Current destination</span></div><h2 style={{marginTop:14}}>Pictures / {new Intl.DateTimeFormat('en-US',{month:'long'}).format(new Date())} {new Date().getFullYear()}</h2><p>Organized automatically by month when you download.</p></section>
      <section className="panel"><div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><div><div className="eyebrow">Recent batch</div><h2 style={{marginTop:8}}>{batchesQuery.isLoading?'Loading…':recent?`${recent.successCount} of ${recent.photoCount} photos saved`:'No batches yet'}</h2></div><History size={19} color="hsl(var(--muted-foreground))"/></div>{recent&&<p style={{marginTop:7}}>{new Date(recent.startedAt).toLocaleDateString()} · {recent.folder}</p>}<button className="quiet-btn" style={{paddingLeft:0,marginTop:12}} onClick={()=>setLocation('/history')} type="button" data-testid="button-open-history">View history<ArrowRight size={15}/></button></section>
      {me.role==='admin'&&<Link href="/admin" className="panel admin-home-link" data-testid="link-home-admin"><Users size={18}/><span>Admin</span><span className="status-pill warning">{requestsQuery.data?.length??0} access requests</span><ArrowRight size={16}/></Link>}
      </div>
    </div></>}
  </Page>;
}

function SettingsPage() {
  const meQuery = useGetMe({query:{queryKey:getGetMeQueryKey(),enabled:true}});
  const query = useGetSettings({query:{queryKey:getGetSettingsQueryKey(),enabled:true}});
  const mutation = useUpdateSettings();
  const client = useQueryClient();
  const admin = meQuery.data?.role === 'admin';
  const online = useOnlineStatus();
  const canEdit = admin && online && !query.isError;
  const [form, setForm] = useState<WatermarkSettingsInput | null>(null);
  const [notice, setNotice] = useState('');
  const [noticeIsError, setNoticeIsError] = useState(false);
  useEffect(()=>{ if(query.data && !form) setForm(toSettingsInput(query.data)); },[query.data,form]);
  const set = (key: keyof WatermarkSettingsInput, value: string | number | boolean) => setForm(current=>current?{...current,[key]:value}:current);
  const uploadLogo = async (file?: File) => {
    if(!file || !form) return;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)){setNoticeIsError(true);setNotice('Please choose a PNG, JPEG or WebP logo.');return;}
    try {
      const dataUrl = await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file);});
      const image = new Image(); image.src=dataUrl;
      await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject();});
      const transparent = await logoHasTransparentPixels(file);
      setForm(current=>current?{...current,logoBase64:dataUrl.split(',')[1],logoMime:file.type as WatermarkSettingsInput['logoMime'],logoWidth:image.naturalWidth,logoHeight:image.naturalHeight,logoHasTransparency:transparent}:current);
      setNoticeIsError(false);
      setNotice('Logo loaded. Review the preview, then save the shared settings.');
    } catch {
      setNoticeIsError(true);
      setNotice('The logo could not be inspected. Choose a smaller PNG or WebP file and try again.');
    }
  };
  const onPreviewError = useCallback(() => {
    setNoticeIsError(true);
    setNotice('The tiled preview could not be rendered in this browser.');
  }, []);
  const save = () => {
    if(!form) return;
    mutation.mutate({data:form},{onSuccess:(saved)=>{client.setQueryData(getGetSettingsQueryKey(),saved);setNoticeIsError(false);setNotice('Shared settings saved.');},onError:()=>{setNoticeIsError(true);setNotice('Settings could not be saved. Try again.')}});
  };
  return <Page eyebrow="Workspace settings" title="A subtle, consistent signature." subtitle={admin?'Tune the shared watermark once. It will be used by everyone on their next batch.':'These shared settings are managed by your workspace administrator.'} action={canEdit?<button type="button" className="primary-btn" onClick={save} disabled={!form||mutation.isPending} data-testid="button-save-settings"><Check size={16}/>{mutation.isPending?'Saving…':'Save settings'}</button>:<span className="status-pill"><LockKeyhole size={13}/>{!online?'Offline · read only':query.isError?'Connection unavailable':'Read only'}</span>}>
    {query.isLoading&&!query.data||meQuery.isLoading?<LoadingPage title="Loading watermark settings"/>:query.isError&&!query.data?<QueryError onRetry={()=>void query.refetch()} text="Shared settings couldn’t be loaded. Reconnect and try again."/>:form&&<div className="settings-layout">
        {(!online||query.isError)&&<div className="warning-surface" role="status" aria-live="polite" style={{gridColumn:'1 / -1'}}><AlertTriangle size={16} aria-hidden="true"/><p>{online?'The server could not be reached. Showing cached settings in read-only mode.':'Offline: showing cached settings in read-only mode. Reconnect to save changes.'}</p></div>}
      <section className="panel"><h2>Watermark controls</h2><p>Preview updates as you adjust the settings.</p>
        <div className="field-stack" style={{marginTop:22}}><label className="field-label" htmlFor="logo-upload">Company logo</label><input id="logo-upload" type="file" accept="image/png,image/jpeg,image/webp" className="input-field" disabled={!canEdit} onChange={e=>void uploadLogo(e.currentTarget.files?.[0])} data-testid="input-logo-upload"/><span className="inline-meta">PNG, JPEG or WebP · transparent PNG recommended</span></div>
        <SliderControl label="Opacity" min={5} max={80} step={1} value={form.opacity} suffix="%" disabled={!canEdit} onChange={v=>set('opacity',v)}/>
        <SliderControl label="Logo size" min={5} max={50} step={1} value={form.sizePct} suffix="%" disabled={!canEdit} onChange={v=>set('sizePct',v)}/>
        <SliderControl label="Tile spacing" min={0.25} max={3} step={0.05} value={form.spacing} suffix="×" disabled={!canEdit} onChange={v=>set('spacing',v)}/>
        <SliderControl label="Angle" min={-90} max={90} step={1} value={form.angleDeg} suffix="°" disabled={!canEdit} onChange={v=>set('angleDeg',v)}/>
        {form.logoBase64&&!form.logoHasTransparency&&<div className="warning-surface" role="status" aria-live="polite" style={{marginTop:16}}><AlertTriangle size={17} aria-hidden="true"/><p>This logo has no transparent background, so it will tile as solid boxes. You can still save it.</p></div>}
        {notice&&noticeIsError?<div className="error-surface" role="alert" style={{marginTop:16}}><AlertTriangle size={17} aria-hidden="true"/><p>{notice}</p></div>:notice&&<p role="status" aria-live="polite" style={{marginTop:16}}>{notice}</p>}
      </section>
      <section className="panel"><div className="inline-meta"><FileImage size={15}/>Live preview</div><div className="photo-preview preview-frame" style={{height:315,marginTop:16}}><TiledPreview settings={form} onError={onPreviewError} alt={form.logoBase64?`Tiled watermark preview at ${form.opacity}% opacity, ${form.sizePct}% logo size, ${form.spacing} times spacing, and ${form.angleDeg} degrees.`:'Sample photo. Set a logo to preview the tiled watermark.'} /></div><p style={{marginTop:14}}>Preview and batch processing use the same full-resolution renderer. Browser downloads are grouped in a ZIP with a Pictures/Month Year folder.</p><div className="inline-meta" style={{marginTop:14}}><span className="status-pill">Version {query.data?.version ?? '—'}</span>{query.data?.updatedAt&&<span>Updated {new Date(query.data.updatedAt).toLocaleDateString()}</span>}</div></section>
    </div>}
  </Page>;
}
function toSettingsInput(s: WatermarkSettings): WatermarkSettingsInput {
  return {logoBase64:s.logoBase64??'',logoMime:(s.logoMime==='image/webp'||s.logoMime==='image/jpeg'?s.logoMime:'image/png') as WatermarkSettingsInput['logoMime'],logoWidth:s.logoWidth??1,logoHeight:s.logoHeight??1,logoHasTransparency:s.logoHasTransparency??false,opacity:s.opacity,sizePct:s.sizePct,spacing:s.spacing,angleDeg:s.angleDeg};
}
function base64ToBlob(value:string,mime:string):Blob {
  const binary=atob(value);
  const bytes=new Uint8Array(binary.length);
  for(let index=0;index<binary.length;index+=1)bytes[index]=binary.charCodeAt(index);
  return new Blob([bytes],{type:mime});
}
function TiledPreview({
  settings,
  alt,
  onError,
}: {
  settings: WatermarkSettingsInput | null;
  alt: string;
  onError?: () => void;
}) {
  const [previewUrl, setPreviewUrl] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    setPreviewUrl('');
    if (!settings?.logoBase64) return () => { active = false; };
    void (async () => {
      const response = await fetch(samplePhoto);
      if (!response.ok) throw new Error('Sample image could not be loaded.');
      const photo = await response.blob();
      const logo = base64ToBlob(settings.logoBase64, settings.logoMime);
      const rendered = await renderWatermarkedPhoto(photo, logo, settings);
      objectUrl = URL.createObjectURL(rendered.blob);
      if (active) setPreviewUrl(objectUrl);
      else URL.revokeObjectURL(objectUrl);
    })().catch(() => {
      if (active) onError?.();
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [settings, onError]);
  return <img className="photo" src={previewUrl || samplePhoto} alt={alt} />;
}
function SliderControl({label,min,max,step,value,suffix,disabled,onChange}:{label:string;min:number;max:number;step:number;value:number;suffix:string;disabled:boolean;onChange:(n:number)=>void}) {
  const id=`slider-${label.toLowerCase().replaceAll(' ','-')}`;
  return <div style={{marginTop:21}}><div style={{display:'flex',justifyContent:'space-between',marginBottom:9}}><label className="field-label" htmlFor={id}>{label}</label><output htmlFor={id} className="inline-meta" data-testid={`value-${id}`}>{value}{suffix}</output></div><input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label} aria-valuetext={`${value}${suffix}`} onChange={e=>onChange(Number(e.target.value))} style={{width:'100%',accentColor:'hsl(var(--primary))'}} data-testid={id}/></div>;
}

type LocalPhoto = {
  id: string;
  file: File;
  preview: string;
  state: 'ready' | 'working' | 'saved' | 'failed';
  outputPreview?: string;
  outputBlob?: Blob;
  outputName?: string;
  error?: string;
};
export type LocalWatermarkItemResult = BatchInput['items'][number];
function ProcessPage() {
  const settings = useGetSettings({
    query: { queryKey: getGetSettingsQueryKey(), enabled: true },
  });
  const me = useGetMe({
    query: { queryKey: getGetMeQueryKey(), enabled: true },
  });
  const createBatch = useCreateBatch();
  const client = useQueryClient();
  const [photos, setPhotos] = useState<LocalPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentName, setCurrentName] = useState('');
  const [folderPath, setFolderPath] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [feedbackNotice, setFeedbackNotice] = useState<{
    kind: 'warning' | 'error';
    text: string;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRequested = useRef(false);
  const objectUrls = useRef(new Set<string>());
  const announce = (message: string) => {
    setAnnouncement(message);
    setFeedbackNotice(null);
  };
  const showWarning = (message: string) => {
    setAnnouncement('');
    setFeedbackNotice({ kind: 'warning', text: message });
  };
  const showError = (message: string) => {
    setAnnouncement('');
    setFeedbackNotice({ kind: 'error', text: message });
  };

  useEffect(
    () => () => {
      objectUrls.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrls.current.clear();
    },
    [],
  );

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const allowed = Array.from(files).filter((file) =>
      file.type.startsWith('image/'),
    );
    const remaining = Math.max(0, 10 - photos.length);
    const accepted = allowed.slice(0, remaining).map((file) => {
      const preview = URL.createObjectURL(file);
      objectUrls.current.add(preview);
      return { id: crypto.randomUUID(), file, preview, state: 'ready' as const };
    });
    setPhotos((current) => [...current, ...accepted]);
    if (allowed.length > remaining) {
      showWarning(
        'Only 10 photos can be added to one batch. The extra files were not selected.',
      );
    } else if (!allowed.length) {
      announce('Choose image files to continue.');
    } else {
      announce(
        `${accepted.length} photo${accepted.length === 1 ? '' : 's'} added. Photos stay in this browser.`,
      );
    }
  };
  const remove = (id: string) => {
    const photo = photos.find((item) => item.id === id);
    if (photo) {
      objectUrls.current.delete(photo.preview);
      URL.revokeObjectURL(photo.preview);
      if (photo.outputPreview) {
        objectUrls.current.delete(photo.outputPreview);
        URL.revokeObjectURL(photo.outputPreview);
      }
    }
    setPhotos((current) => current.filter((photo) => photo.id !== id));
  };
  const reset = () => {
    photos.forEach((photo) => {
      objectUrls.current.delete(photo.preview);
      URL.revokeObjectURL(photo.preview);
      if (photo.outputPreview) {
        objectUrls.current.delete(photo.outputPreview);
        URL.revokeObjectURL(photo.outputPreview);
      }
    });
    setPhotos([]);
    setComplete(false);
    setProgress(0);
    setCurrentName('');
    setFolderPath('');
    setAnnouncement('');
    setFeedbackNotice(null);
    if (inputRef.current) inputRef.current.value = '';
  };
  const recordCompletedBatch = (
    items: LocalWatermarkItemResult[],
    startedAt: Date,
    settingsVersion: number,
  ): string | null => {
    if (!items.length) return null;
    const finishedAt = new Date();
    const payload: BatchInput = {
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      photoCount: items.length,
      successCount: items.filter((item) => item.status === 'saved').length,
      failedCount: items.filter((item) => item.status === 'failed').length,
      folder: picturesFolderPath(startedAt),
      settingsVersion,
      items,
    };
    if (!navigator.onLine || settings.isError) {
      if (!me.data?.email) {
        return 'The history record could not be queued. Download the results before leaving this page.';
      }
      const queued = queueBatch(payload, me.data.email);
      return queued
        ? 'The batch record is saved on this device and will sync when you reconnect.'
        : 'The history record could not be saved. Download the results before leaving this page.';
    }
    createBatch.mutate(
      { data: payload },
      {
        onSuccess: (batch) => {
          client.setQueryData(
            getGetBatchesQueryKey(),
            (old: import('@workspace/api-client-react').Batch[] | undefined) => [
              batch,
              ...(old ?? []),
            ],
          );
          announce(
            `Batch recorded: ${batch.successCount} photos saved and ${batch.failedCount} failed.`,
          );
        },
        onError: () =>
          showError(
            'Photos are ready, but the history record could not sync. Download them now and reconnect before your next batch.',
          ),
      },
    );
    return null;
  };
  const process = async () => {
    const shared = settings.data;
    if (!photos.length || busy || !shared) return;
    if (!shared.logoBase64 || !shared.logoWidth || !shared.logoHeight) {
      showError(
        'Set a company logo in Logo and settings before processing photos.',
      );
      return;
    }
    if (!mayWorkOffline(!navigator.onLine || settings.isError)) {
      showError(
        'Connect to the internet to refresh your workspace. Offline watermarking is available for 7 days after the last server contact.',
      );
      return;
    }
    const startedAt = new Date();
    setFolderPath(picturesFolderPath(startedAt));
    setComplete(false);
    setBusy(true);
    setProgress(0);
    cancelRequested.current = false;
    announce(
      `Starting ${photos.length} photos. Processing stays in this browser.`,
    );
    const logo = base64ToBlob(
      shared.logoBase64,
      shared.logoMime ?? 'image/png',
    );
    const usedNames = new Set<string>();
    const items: LocalWatermarkItemResult[] = [];

    for (let index = 0; index < photos.length; index += 1) {
      if (cancelRequested.current) break;
      const photo = photos[index];
      const outputName = getUniqueOutputName(photo.file.name, usedNames);
      usedNames.add(outputName.toLowerCase());
      setCurrentName(photo.file.name);
      announce(`Processing ${index + 1} of ${photos.length}: ${photo.file.name}`);
      setPhotos((current) =>
        current.map((item) =>
          item.id === photo.id ? { ...item, state: 'working' } : item,
        ),
      );

      try {
        const output = await renderWatermarkedPhoto(photo.file, logo, {
          opacity: shared.opacity,
          sizePct: shared.sizePct,
          spacing: shared.spacing,
          angleDeg: shared.angleDeg,
          logoWidth: shared.logoWidth,
          logoHeight: shared.logoHeight,
        });
        const outputPreview = URL.createObjectURL(output.blob);
        objectUrls.current.add(outputPreview);
        setPhotos((current) =>
          current.map((item) =>
            item.id === photo.id
              ? { ...item, state: 'saved', outputBlob: output.blob, outputPreview, outputName }
              : item,
          ),
        );
        items.push({
          originalName: photo.file.name,
          outputName,
          status: 'saved',
          errorMessage: null,
        });
      } catch (error) {
        const reason =
          error instanceof Error
            ? error.message
            : 'This photo could not be processed.';
        setPhotos((current) =>
          current.map((item) =>
            item.id === photo.id
              ? { ...item, state: 'failed', outputName, error: reason }
              : item,
          ),
        );
        items.push({
          originalName: photo.file.name,
          outputName,
          status: 'failed',
          errorMessage: reason.slice(0, 500),
        });
      }
      setProgress(index + 1);
    }

    setBusy(false);
    setComplete(true);
    setCurrentName('');
    const recordMessage = recordCompletedBatch(items, startedAt, shared.version);
    const saved = items.filter((item) => item.status === 'saved').length;
    if (cancelRequested.current) {
      const summary = `Stopped after ${items.length} of ${photos.length} photos. ${saved} finished copies are ready.${recordMessage && !recordMessage.includes('could not') ? ` ${recordMessage}` : ''}`;
      if (recordMessage?.includes('could not')) {
        announce(`Stopped after ${items.length} of ${photos.length} photos. ${saved} finished copies are ready.`);
        showError(recordMessage);
      } else {
        announce(summary);
      }
    } else {
      const summary = `${saved} of ${photos.length} photos saved. Review the results below.${recordMessage && !recordMessage.includes('could not') ? ` ${recordMessage}` : ''}`;
      announce(summary);
      if (recordMessage?.includes('could not')) showError(recordMessage);
    }
  };
  const savedPhotos = photos.filter(
    (photo) => photo.state === 'saved' && photo.outputBlob && photo.outputName,
  );
  const downloadAll = async () => {
    if (!folderPath || !savedPhotos.length) return;
    try {
      const archive = await createBatchZip(
        savedPhotos.map((photo) => ({
          name: photo.outputName!,
          blob: photo.outputBlob!,
        })),
        folderPath,
      );
      downloadBlob(archive, `watermarked-${folderPath.split('/').at(-1) ?? monthFolderName(new Date())}.zip`);
      announce(`Downloaded ${savedPhotos.length} photos in ${folderPath}.`);
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : 'The ZIP could not be created. Download each photo separately.',
      );
    }
  };
  const sharePhotos = async () => {
    if (!navigator.share) {
      showWarning('File sharing is not available in this browser. Download the ZIP instead.');
      return;
    }
    const files = savedPhotos.map(
      (photo) =>
        new File([photo.outputBlob!], photo.outputName!, {
          type: 'image/jpeg',
        }),
    );
    if (!navigator.canShare?.({ files })) {
      showWarning('This browser cannot share these files. Download the ZIP instead.');
      return;
    }
    try {
      await navigator.share({
        files,
        title: 'Watermarked photos',
        text: folderPath,
      });
      announce(`Shared ${files.length} watermarked photos.`);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      showError('The browser could not share these photos. Download the ZIP instead.');
    }
  };
  const cancel = () => {
    cancelRequested.current = true;
    announce(
      'Stopping after the current photo. Finished copies will remain available.',
    );
  };
  const logoReady = !!settings.data?.logoBase64;
  const action = complete ? (
    <button className="primary-btn" type="button" onClick={reset} data-testid="button-another-batch-heading">Do another batch</button>
  ) : photos.length > 0 && !busy ? (
    <button
      className="primary-btn"
      onClick={() => void process()}
      disabled={!settings.data || !logoReady}
      type="button"
      data-testid="button-process-photos"
    >
      <ImagePlus size={16} />
      Apply watermark
      <ArrowRight size={16} />
    </button>
  ) : null;
  return <Page eyebrow="Local photo processing" title="Make every photo yours." subtitle="Choose up to 10 images. They stay on this device while the shared watermark is applied." action={action}>
    <div className="process-layout">
      <section className="panel"><div className="inline-meta" style={{justifyContent:'space-between'}}><span><strong>Selected photos</strong></span><span>{photos.length} / 10</span></div>
        {!photos.length?<button type="button" className="upload-zone" style={{width:'100%',marginTop:17,color:'inherit',cursor:'pointer'}} onClick={()=>inputRef.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();addFiles(e.dataTransfer.files);}} data-testid="button-select-photos"><Upload size={24} style={{color:'hsl(var(--primary))',margin:'0 auto 12px'}}/><strong style={{display:'block'}}>Choose photos to watermark</strong><span className="inline-meta" style={{display:'block',marginTop:7}}>Browse images or drag them here · up to 10</span><span className="secondary-btn" style={{marginTop:18}}>Choose photos</span></button>:<div style={{display:'grid',gap:10,marginTop:17}}>{photos.map(photo=><div key={photo.id} className="panel" style={{padding:10,display:'flex',gap:12,alignItems:'center'}}><img src={photo.outputPreview??photo.preview} alt={photo.outputPreview?`Watermarked output preview of ${photo.file.name}`:`Original preview of ${photo.file.name}`} style={{width:68,height:58,objectFit:'cover',borderRadius:9}}/><div style={{minWidth:0,flex:1}}><strong style={{fontSize:13,display:'block',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{photo.file.name}</strong><span className="inline-meta">{(photo.file.size/1024/1024).toFixed(1)} MB · {photo.state==='ready'?'Ready':photo.state}</span>{photo.error&&<span className="error-surface" role="alert" style={{marginTop:8}}><AlertTriangle size={15} aria-hidden="true"/><span>{photo.error}</span></span>}</div>{photo.outputBlob&&photo.outputName&&<button type="button" className="secondary-btn" aria-label={`Download ${photo.outputName}`} onClick={()=>downloadBlob(photo.outputBlob!,photo.outputName!)} data-testid={`button-download-photo-${photo.id}`}><ArrowDownToLine size={15}/>Download</button>}{!busy&&photo.state==='ready'&&!complete&&<button type="button" className="quiet-btn" aria-label={`Remove ${photo.file.name}`} onClick={()=>remove(photo.id)} data-testid={`button-remove-photo-${photo.id}`}><X size={17}/></button>}</div>)}
          {photos.length<10&&!busy&&!complete&&<button className="secondary-btn" style={{justifySelf:'start'}} type="button" onClick={()=>inputRef.current?.click()} data-testid="button-add-photos"><ImagePlus size={15}/>Add more</button>}</div>}
        <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={e=>addFiles(e.currentTarget.files)} data-testid="input-select-photos"/>
        {busy&&<div style={{marginTop:18}}><div className="inline-meta" aria-live="polite"><span>Processing {progress+1} of {photos.length}</span>{currentName&&<span>{currentName}</span>}</div><div role="progressbar" aria-label="Photo processing progress" aria-valuemin={0} aria-valuemax={photos.length} aria-valuenow={progress} aria-valuetext={`${progress} of ${photos.length} photos processed`} className="progress-track" style={{marginTop:9}}><span style={{width:`${(progress/photos.length)*100}%`}}/></div><button className="secondary-btn" type="button" onClick={cancel} style={{marginTop:12}} data-testid="button-cancel-batch"><X size={15}/>Cancel batch</button></div>}
        {feedbackNotice&&<div className={feedbackNotice.kind==='error'?'error-surface':'warning-surface'} role={feedbackNotice.kind==='error'?'alert':'status'} aria-live="polite" style={{marginTop:16}}><AlertTriangle size={16} aria-hidden="true"/><p>{feedbackNotice.text}</p></div>}
        {announcement&&<p role="status" aria-live="polite" style={{marginTop:16}}>{announcement}</p>}
        {complete&&<section className="panel" aria-labelledby="batch-results-title" style={{marginTop:18}}><div className="inline-meta"><CheckCircle2 size={17}/><strong id="batch-results-title">{savedPhotos.length} of {photos.length} photos saved</strong></div><p style={{marginTop:7}}>Download destination: {folderPath}. The ZIP contains this folder path; browsers cannot write directly to Pictures.</p><div style={{display:'flex',gap:10,flexWrap:'wrap',marginTop:16}}>{savedPhotos.length>0&&<button className="secondary-btn" type="button" onClick={()=>void downloadAll()} data-testid="button-download-batch"><ArrowDownToLine size={16}/>Download all as ZIP</button>}{savedPhotos.length>0&&typeof navigator.share==='function'&&<button className="secondary-btn" type="button" onClick={()=>void sharePhotos()} data-testid="button-share-batch"><Share2 size={16}/>Share</button>}</div></section>}
        {settings.isError&&!settings.data&&<QueryError onRetry={()=>void settings.refetch()} text="Shared watermark settings could not be loaded."/>}
        {settings.isError&&settings.data&&<div className="warning-surface" role="status" style={{marginTop:16}}><AlertTriangle size={16} aria-hidden="true"/><p>Connection unavailable. Using the cached watermark settings.</p></div>}
      </section>
      <section style={{display:'grid',gap:16}}><div className="panel"><div className="inline-meta"><LockKeyhole size={15}/>Browser-only processing</div><h2 style={{marginTop:12}}>Original pixels stay here.</h2><p>Photos are read and processed on your device. The server receives only the batch summary and output filenames.</p></div>
        <div className="panel"><div className="inline-meta"><Folder size={15}/>Download destination</div><h2 style={{marginTop:12}}>{folderPath||picturesFolderPath(new Date())}</h2><p>Download a ZIP containing the month folder, or download finished photos one at a time. Your browser chooses where to save them.</p><div className="inline-meta" style={{marginTop:15}}><span className="status-pill">{settings.data?`Settings v${settings.data.version}`:'Loading shared settings'}</span></div>{!logoReady&&<div className="empty-state" style={{marginTop:16}}><p>Set your logo before processing.</p><Link className="secondary-btn" href="/settings" style={{marginTop:12}} data-testid="link-process-settings">Logo and settings</Link></div>}</div>
      </section>
    </div>
  </Page>;
}

function HistoryPage() {
  const query=useGetBatches({query:{queryKey:getGetBatchesQueryKey(),enabled:true}});
  const me=useGetMe({query:{queryKey:getGetMeQueryKey(),enabled:true}});
  const pendingCount=usePendingBatchCount(me.data?.email??'');
  const batches=useMemo(()=>[...(query.data??[])].sort((a,b)=>Date.parse(b.startedAt)-Date.parse(a.startedAt)),[query.data]);
  return <Page eyebrow="Batch records" title="A tidy record of every run." subtitle="Review saved and failed photo counts, output folder, and each item from your recent batches.">
    {pendingCount>0&&<div className="warning-surface" role="status" aria-live="polite" style={{marginBottom:16}}><Clock3 size={16} aria-hidden="true"/><p>{pendingCount} {pendingCount===1?'batch is':'batches are'} waiting to sync when you reconnect.</p></div>}
    {query.isLoading&&!query.data?<LoadingPage title="Loading batch history"/>:query.isError&&!query.data?<QueryError onRetry={()=>void query.refetch()}/>:batches.length===0?<div className="empty-state"><History size={25} style={{margin:'0 auto 12px',color:'hsl(var(--accent))'}}/><h2>No batches here yet</h2><p style={{marginTop:7}}>Your completed watermark sessions will appear here.</p><Link href="/process" className="secondary-btn" style={{marginTop:18}} data-testid="link-history-process">Start a batch<ArrowRight size={15}/></Link></div>:<div style={{display:'grid',gap:14}}>{batches.map(batch=><BatchCard key={batch.id} batch={batch}/>)}</div>}
  </Page>;
}
function BatchCard({batch}:{batch:import('@workspace/api-client-react').Batch}) {
  const [expanded,setExpanded]=useState(false);
  return <section className="panel" style={{padding:0,overflow:'hidden'}}><button type="button" onClick={()=>setExpanded(!expanded)} aria-expanded={expanded} className="quiet-btn" style={{width:'100%',justifyContent:'space-between',padding:20,textAlign:'left'}} data-testid={`button-expand-batch-${batch.id}`}><span style={{display:'grid',gap:8}}><span className="inline-meta"><strong style={{color:'hsl(var(--foreground))'}}>{new Date(batch.startedAt).toLocaleString()}</strong><span className="status-pill">Settings v{batch.settingsVersion}</span></span><span className="inline-meta"><Folder size={14}/>{batch.folder}</span></span><span style={{display:'flex',alignItems:'center',gap:15}}><span className="inline-meta">{batch.successCount} saved · {batch.failedCount} failed</span><ChevronDown size={17}/></span></button>
    <div style={{display:'flex',gap:18,padding:'0 20px 18px',color:'hsl(var(--muted-foreground))',fontSize:12}}><span>{batch.photoCount} photos</span><span>Finished {new Date(batch.finishedAt).toLocaleTimeString()}</span></div>
    {expanded&&<div style={{borderTop:'1px solid hsl(var(--border))',padding:12,display:'grid',gap:7}}>{batch.items.map(item=><div key={item.id} className="inline-meta" style={{justifyContent:'space-between',padding:8}}><span>{item.originalName}<span style={{margin:'0 8px'}}>→</span>{item.outputName}</span>{item.status==='saved'?<span className="status-pill success"><CheckCircle2 size={13} aria-hidden="true"/>saved</span>:<span className="error-surface" role="alert"><AlertTriangle size={13} aria-hidden="true"/><span>{item.errorMessage||'This photo failed to process.'}</span></span>}</div>)}</div>}
  </section>;
}

function AdminPage() {
  const [tab, setTab] = useState<'requests' | 'users'>('requests');
  const [denialTarget, setDenialTarget] = useState<AdminUser | null>(null);
  const [removeTarget, setRemoveTarget] = useState<AdminUser | null>(null);
  const [denyReason, setDenyReason] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [actionError, setActionError] = useState('');
  const client = useQueryClient();
  const me = useGetMe({
    query: { queryKey: getGetMeQueryKey(), enabled: true },
  });
  const isAdmin = me.data?.role === 'admin' && me.data.status === 'approved';
  const req = useGetAdminRequests({
    query: { queryKey: getGetAdminRequestsQueryKey(), enabled: isAdmin },
  });
  const users = useGetAdminUsers({
    query: { queryKey: getGetAdminUsersQueryKey(), enabled: isAdmin },
  });
  const online = useOnlineStatus();
  const approve = useApproveAccessRequest();
  const deny = useDenyAccessRequest();
  const remove = useRemoveUserAccess();
  const role = useUpdateUserRole();
  const adminCount = users.data?.filter((user) => user.role === 'admin').length ?? 0;

  const refresh = () => {
    void client.invalidateQueries({ queryKey: getGetAdminRequestsQueryKey() });
    void client.invalidateQueries({ queryKey: getGetAdminUsersQueryKey() });
  };
  const announceError = (error: unknown, fallback: string) => {
    const apiError = error as {
      status?: number;
      data?: { error?: string };
    };
    setActionError(
      apiError.data?.error ??
        (apiError.status === 409
          ? 'This change conflicts with the current access state. Refresh and try again.'
          : fallback),
    );
    setAnnouncement('');
  };
  const announceSuccess = (message: string) => {
    setActionError('');
    setAnnouncement(message);
  };
  const approveUser = (id: number) => {
    const previousRequests = client.getQueryData<AdminUser[]>(
      getGetAdminRequestsQueryKey(),
    );
    const previousUsers = client.getQueryData<AdminUser[]>(
      getGetAdminUsersQueryKey(),
    );
    const target = previousRequests?.find((user) => user.id === id);
    client.setQueryData(
      getGetAdminRequestsQueryKey(),
      (current: AdminUser[] | undefined) =>
        current?.filter((user) => user.id !== id),
    );
    if (target) {
      client.setQueryData(
        getGetAdminUsersQueryKey(),
        (current: AdminUser[] | undefined) => [
          ...(current ?? []),
          { ...target, status: 'approved', decidedAt: new Date().toISOString() },
        ],
      );
    }
    approve.mutate(
      { id },
      {
        onSuccess: (updated) => {
          announceSuccess(`Approved ${updated.name}.`);
          refresh();
        },
        onError: (error) => {
          client.setQueryData(getGetAdminRequestsQueryKey(), previousRequests);
          client.setQueryData(getGetAdminUsersQueryKey(), previousUsers);
          announceError(error, 'The request could not be approved. Try again.');
        },
      },
    );
  };
  const denyUser = () => {
    if (!denialTarget) return;
    const target = denialTarget;
    const previousRequests = client.getQueryData<AdminUser[]>(
      getGetAdminRequestsQueryKey(),
    );
    client.setQueryData(
      getGetAdminRequestsQueryKey(),
      (current: AdminUser[] | undefined) =>
        current?.filter((user) => user.id !== target.id),
    );
    deny.mutate(
      { id: target.id, data: { reason: denyReason.trim() || null } },
      {
        onSuccess: (updated) => {
          setDenialTarget(null);
          setDenyReason('');
          announceSuccess(`Denied ${updated.name}.`);
          refresh();
        },
        onError: (error) => {
          client.setQueryData(getGetAdminRequestsQueryKey(), previousRequests);
          setDenialTarget(null);
          setDenyReason('');
          announceError(error, 'The request could not be denied. Try again.');
          refresh();
        },
      },
    );
  };
  const removeUser = () => {
    if (!removeTarget) return;
    const target = removeTarget;
    const previousUsers = client.getQueryData<AdminUser[]>(
      getGetAdminUsersQueryKey(),
    );
    client.setQueryData(
      getGetAdminUsersQueryKey(),
      (current: AdminUser[] | undefined) =>
        current?.filter((user) => user.id !== target.id),
    );
    remove.mutate(
      { id: target.id },
      {
        onSuccess: (updated) => {
          setRemoveTarget(null);
          announceSuccess(`Removed access for ${updated.name}.`);
          refresh();
        },
        onError: (error) => {
          client.setQueryData(getGetAdminUsersQueryKey(), previousUsers);
          setRemoveTarget(null);
          announceError(
            error,
            'Access could not be removed. The last admin cannot be removed.',
          );
          refresh();
        },
      },
    );
  };
  const updateRole = (id: number, nextRole: 'staff' | 'admin') => {
    const previousUsers = client.getQueryData<AdminUser[]>(
      getGetAdminUsersQueryKey(),
    );
    const target = previousUsers?.find((user) => user.id === id);
    if (target?.role === 'admin' && nextRole === 'staff' && adminCount <= 1) {
      setActionError('The last admin cannot be demoted. Make another user an admin first.');
      return;
    }
    client.setQueryData(
      getGetAdminUsersQueryKey(),
      (current: AdminUser[] | undefined) =>
        current?.map((user) =>
          user.id === id ? { ...user, role: nextRole } : user,
        ),
    );
    role.mutate(
      { id, data: { role: nextRole } },
      {
        onSuccess: (updated) => {
          announceSuccess(
            `${updated.name} is now ${updated.role === 'admin' ? 'an admin' : 'staff'}.`,
          );
          refresh();
        },
        onError: (error) => {
          client.setQueryData(getGetAdminUsersQueryKey(), previousUsers);
          announceError(
            error,
            'The role could not be changed. The last admin cannot be demoted.',
          );
          refresh();
        },
      },
    );
  };
  const mutationPending =
    approve.isPending || deny.isPending || remove.isPending || role.isPending;
  const actionsDisabled =
    !online ||
    mutationPending ||
    (tab === 'requests' && req.isError) ||
    (tab === 'users' && users.isError);

  if (me.isLoading) return <LoadingPage title="Checking administrator access" />;
  if (!isAdmin) {
    return (
      <Page
        eyebrow="Workspace administration"
        title="Administrator access required"
        subtitle="Only approved admins can manage access requests and team roles."
      >
        <div className="error-surface" role="alert">
          <AlertTriangle size={17} aria-hidden="true" />
          <p>Return to the workspace or contact an administrator.</p>
        </div>
      </Page>
    );
  }

  return (
    <>
      <Page
        eyebrow="Workspace administration"
        title="Good access, clearly managed."
        subtitle="Review pending requests, maintain approved access, and set the right role for each teammate."
        action={
          <button
            type="button"
            className="secondary-btn"
            onClick={refresh}
            aria-label="Refresh access requests and users"
            disabled={!online||mutationPending}
            data-testid="button-refresh-admin"
          >
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </button>
        }
      >
        {actionError && (
          <div className="error-surface" role="alert" style={{ marginBottom: 16 }}>
            <AlertTriangle size={17} aria-hidden="true" />
            <p>{actionError}</p>
          </div>
        )}
        {(!online||req.isError||users.isError)&&(
          <div className="warning-surface" role="status" aria-live="polite" style={{marginBottom:16}}>
            <AlertTriangle size={16} aria-hidden="true"/>
            <p>{online?'The server could not be reached. Showing cached access data; changes are disabled.':'Offline: showing cached access data in read-only mode.'}</p>
          </div>
        )}
        {announcement && (
          <p className="status-pill success" role="status" aria-live="polite" style={{ marginBottom: 16 }}>
            {announcement}
          </p>
        )}
        <div role="tablist" aria-label="Administration views" className="admin-tabs">
          <button
            id="admin-tab-requests"
            role="tab"
            aria-selected={tab === 'requests'}
            aria-controls="admin-panel-requests"
            className="admin-tab"
            onClick={() => setTab('requests')}
            type="button"
            data-testid="tab-admin-requests"
          >
            <Clock3 size={15} aria-hidden="true" />
            Requests
            {!!req.data?.length && <span className="status-pill warning">{req.data.length}</span>}
          </button>
          <button
            id="admin-tab-users"
            role="tab"
            aria-selected={tab === 'users'}
            aria-controls="admin-panel-users"
            className="admin-tab"
            onClick={() => setTab('users')}
            type="button"
            data-testid="tab-admin-users"
          >
            <Users size={15} aria-hidden="true" />
            Users
          </button>
        </div>
        {tab === 'requests' ? (
          <section id="admin-panel-requests" role="tabpanel" aria-labelledby="admin-tab-requests">
            {req.isLoading ? (
              <LoadingPage title="Loading access requests" />
            ) : req.isError&&!req.data ? (
              <QueryError onRetry={() => void req.refetch()} />
            ) : (
              <AdminTable
                entries={req.data ?? []}
                requests
                adminCount={adminCount}
                pending={actionsDisabled}
                onApprove={approveUser}
                onDeny={(user) => {
                  setActionError('');
                  setDenyReason('');
                  setDenialTarget(user);
                }}
                onRemove={() => undefined}
                onRole={() => undefined}
              />
            )}
          </section>
        ) : (
          <section id="admin-panel-users" role="tabpanel" aria-labelledby="admin-tab-users">
            {users.isLoading ? (
              <LoadingPage title="Loading workspace users" />
            ) : users.isError&&!users.data ? (
              <QueryError onRetry={() => void users.refetch()} />
            ) : (
              <AdminTable
                entries={users.data ?? []}
                requests={false}
                adminCount={adminCount}
                pending={actionsDisabled}
                onApprove={() => undefined}
                onDeny={() => undefined}
                onRemove={setRemoveTarget}
                onRole={updateRole}
              />
            )}
          </section>
        )}
      </Page>
      <AlertDialog
        open={!!denialTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDenialTarget(null);
            setDenyReason('');
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deny access request?</AlertDialogTitle>
            <AlertDialogDescription>
              {denialTarget
                ? `Deny ${denialTarget.name} access to the workspace? You can add an optional reason.`
                : 'Confirm this access decision.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="field-label" htmlFor="deny-reason">
            Optional reason
          </label>
          <Textarea
            id="deny-reason"
            aria-label="Optional reason for denying access"
            value={denyReason}
            onChange={(event) => setDenyReason(event.currentTarget.value)}
            maxLength={500}
            placeholder="Add a brief reason"
            data-testid="input-deny-reason"
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deny.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                denyUser();
              }}
              disabled={deny.isPending}
              className="danger-btn"
              data-testid="button-confirm-deny"
            >
              {deny.isPending ? 'Denying…' : 'Deny request'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!!removeTarget}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove workspace access?</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget
                ? `Remove ${removeTarget.name}'s access? Their next server request will require a new approval.`
                : 'Confirm this access change.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                removeUser();
              }}
              disabled={remove.isPending}
              className="danger-btn"
              data-testid="button-confirm-remove"
            >
              {remove.isPending ? 'Removing…' : 'Remove access'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function AdminTable({
  entries,
  requests,
  adminCount,
  pending,
  onApprove,
  onDeny,
  onRemove,
  onRole,
}: {
  entries: AdminUser[];
  requests: boolean;
  adminCount: number;
  pending: boolean;
  onApprove: (id: number) => void;
  onDeny: (user: AdminUser) => void;
  onRemove: (user: AdminUser) => void;
  onRole: (id: number, role: 'staff' | 'admin') => void;
}) {
  if (!entries.length) {
    return (
      <div className="empty-state">
        <Users size={24} aria-hidden="true" style={{ margin: '0 auto 12px', color: 'hsl(var(--accent))' }} />
        <h2>{requests ? 'No requests waiting' : 'No approved users yet'}</h2>
        <p style={{ marginTop: 6 }}>
          {requests
            ? 'New requests will appear here when someone signs in.'
            : 'Approved teammates will appear here.'}
        </p>
      </div>
    );
  }
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {entries.map((user) => {
        const lastAdmin = !requests && user.role === 'admin' && adminCount <= 1;
        return (
          <section
            key={user.id}
            className="panel admin-user-row"
            data-testid={`row-admin-user-${user.id}`}
          >
            <div className="admin-user-identity">
              <div className="admin-avatar" aria-hidden="true">
                {user.name.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <strong>{user.name}</strong>
                <div className="inline-meta" style={{ marginTop: 4 }}>
                  <span>{user.email}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {requests ? 'Requested' : 'Access requested'}{' '}
                    {new Date(user.requestedAt).toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
            <div className="admin-user-actions">
              <span className={`status-pill ${user.role === 'admin' ? 'warning' : ''}`}>
                {user.role}
              </span>
              {requests ? (
                <>
                  <button
                    className="secondary-btn"
                    disabled={pending}
                    onClick={() => onApprove(user.id)}
                    type="button"
                    data-testid={`button-approve-${user.id}`}
                  >
                    <Check size={14} aria-hidden="true" />
                    Approve
                  </button>
                  <button
                    className="danger-btn"
                    disabled={pending}
                    onClick={() => onDeny(user)}
                    type="button"
                    data-testid={`button-deny-${user.id}`}
                  >
                    Deny
                  </button>
                </>
              ) : (
                <>
                  <label className="sr-only" htmlFor={`role-${user.id}`}>
                    Role for {user.name}
                  </label>
                  <select
                    id={`role-${user.id}`}
                    className="input-field role-select"
                    aria-label={`Role for ${user.name}`}
                    value={user.role}
                    onChange={(event) =>
                      onRole(user.id, event.currentTarget.value as 'admin' | 'staff')
                    }
                    disabled={pending || lastAdmin}
                    data-testid={`select-user-role-${user.id}`}
                  >
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button
                    className="danger-btn"
                    disabled={pending || lastAdmin}
                    onClick={() => onRemove(user)}
                    type="button"
                    data-testid={`button-remove-user-${user.id}`}
                  >
                    <X size={14} aria-hidden="true" />
                    Remove access
                  </button>
                  {lastAdmin && (
                    <span className="warning-surface last-admin-note" role="note">
                      <AlertTriangle size={14} aria-hidden="true" />
                      The last admin cannot be removed or demoted.
                    </span>
                  )}
                </>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function OAuthCallback() {
  const [,setLocation]=useLocation();
  const initial=useRef<{code:string|null;error:string|null;state:string|null}|null>(null);
  const headingRef=useRef<HTMLHeadingElement>(null);
  if(!initial.current){const params=new URLSearchParams(window.location.search);initial.current={code:params.get('code'),error:params.get('error'),state:params.get('state')};}
  const exchange=useExchangeOAuthLoginCode();
  const [failure,setFailure]=useState('');
  const [started,setStarted]=useState(false);
  useEffect(()=>{headingRef.current?.focus({preventScroll:true});},[failure]);
  useEffect(()=>{
    const result=initial.current!;
    window.history.replaceState({},document.title,window.location.pathname);
    if(result.error){
      const messages:Record<string,string>={
        access_denied:'Google sign-in was cancelled. You can return and try again.',
        cancelled:'Google sign-in was cancelled. You can return and try again.',
        not_allowed:"This account isn't allowed. Use your company Google account.",
        access_removed:'Access to this account was removed. Contact your admin.',
        sign_in_expired:'This sign-in request expired. Return to sign in and try again.',
      };
      setFailure(messages[result.error]??'Sign-in could not be completed. Please try again.');
      return;
    }
    let verifier: string | null = null;
    try {
      verifier=sessionStorage.getItem('watermarker-pkce-verifier');
      sessionStorage.removeItem('watermarker-pkce-verifier');
    } catch {
      setFailure('This browser could not access the secure sign-in session. Please try again.');
      return;
    }
    if(!result.code){setFailure('The sign-in code is missing or has expired. Please start again.');return;}
    if(!verifier){setFailure('This sign-in session could not be verified. Please start again.');return;}
    setStarted(true);
    const finish=(loginCode:string)=>exchange.mutate({data:{code:loginCode,verifier}},{onSuccess:(session)=>{queryClient.clear();removeCachedAccountData();sessionStorage.setItem(SESSION_KEY,JSON.stringify(session));markServerContact();setLocation('/');},onError:()=>setFailure('That sign-in code may have expired. Please return to the sign-in page and try again.')});
    if(!result.state){finish(result.code);return;}
    // Google returned its own authorization code to this page. The API checks
    // it against the stored PKCE/nonce values and returns an app login code.
    fetch('/auth/google/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:result.code,state:result.state})})
      .then(async(response)=>{if(!response.ok)throw new Error('Google sign-in could not be completed.');return response.json() as Promise<{code:string}>;})
      .then((body)=>finish(body.code))
      .catch(()=>setFailure('Google sign-in could not be completed. Please return to sign in and try again.'));
  },[]);
  return <main className="content" style={{maxWidth:600,paddingTop:'14vh'}}><Brand/><section className="panel" style={{marginTop:40,textAlign:'center',padding:'40px 28px'}}>{failure?<><div style={{margin:'0 auto 15px',width:48,height:48,borderRadius:15,background:'hsl(var(--error-background))',display:'grid',placeItems:'center',color:'hsl(var(--destructive))'}}><AlertTriangle size={22} aria-hidden="true"/></div><h1 ref={headingRef} tabIndex={-1} className="auth-heading" style={{fontSize:27}}>Sign-in needs a fresh start</h1><div className="error-surface" role="alert" style={{marginTop:14,textAlign:'left'}}><AlertTriangle size={16} aria-hidden="true"/><p>{failure}</p></div><div style={{display:'flex',justifyContent:'center',gap:10,marginTop:20}}><Link className="primary-btn" href="/" data-testid="link-callback-retry">Return to sign in</Link><button className="secondary-btn" onClick={()=>setLocation('/')} type="button" data-testid="button-callback-cancel">Cancel</button></div></>:<><div className="skeleton" style={{width:46,height:46,borderRadius:16,margin:'0 auto 16px'}}/><h1 ref={headingRef} tabIndex={-1} className="auth-heading" style={{fontSize:27}}>Finishing secure sign-in</h1><p aria-live="polite">{started?'Verifying your one-time login code…':'Preparing your secure session…'}</p></>}</section></main>;
}
function Guarded({children}:{children:React.ReactNode}) {
  const session=readSession();
  useSessionRenewal(session);
  const me=useGetMe({query:{queryKey:getGetMeQueryKey(),enabled:!!session}});
  const [location,setLocation]=useLocation();
  useEffect(() => {
    if (me.data?.status === 'removed') clearSessionAndNavigate();
  }, [me.data?.status]);
  if(!session)return <SignIn/>;
  if(me.isLoading)return <LoadingPage/>;
  if(me.isError&&!me.data)return <main className="content"><QueryError onRetry={()=>void me.refetch()} text="Your account status couldn’t be checked. Reconnect and try again."/></main>;
  if(me.data?.status==='removed')return <LoadingPage title="Returning to sign in"/>;
  if(me.data?.status!=='approved')return <AccessState kind={me.data?.status==='denied'?'denied':'pending'} reason={me.data?.reason??null}/>;
  if(location==='/admin'&&me.data.role!=='admin')return <Page eyebrow="Workspace administration" title="Administrator access required" subtitle="Only approved admins can manage access requests and team roles."><div className="error-surface" role="alert"><AlertTriangle size={17} aria-hidden="true"/><p>Return to the workspace or contact an administrator.</p></div><button type="button" className="secondary-btn" onClick={()=>setLocation('/')} style={{marginTop:16}}>Return to overview</button></Page>;
  return <Shell me={me.data}>{children}</Shell>;
}
function FocusOnNavigation() {
  const [location] = useLocation();
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location]);
  return null;
}
function Router() {
  return <ErrorBoundary><FocusOnNavigation/><Switch>
    <Route path="/" component={AuthGate}/>
    <Route path="/callback" component={OAuthCallback}/>
    <Route path="/web-auth/callback" component={OAuthCallback}/>
    <Route path="/access/pending">{()=><AccessState kind="pending" reason={null}/>}</Route>
    <Route path="/access/denied">{()=><AccessState kind="denied" reason={null}/>}</Route>
    <Route path="/settings">{()=><Guarded><SettingsPage/></Guarded>}</Route>
    <Route path="/process">{()=><Guarded><ProcessPage/></Guarded>}</Route>
    <Route path="/history">{()=><Guarded><HistoryPage/></Guarded>}</Route>
    <Route path="/admin">{()=><Guarded><AdminPage/></Guarded>}</Route>
    <Route path="/certificates">{()=><Guarded><CertificatesPage/></Guarded>}</Route>
    <Route path="/certificate-generation">{()=><Guarded><CertificateGenerationPage/></Guarded>}</Route>
    <Route component={NotFound}/>
  </Switch></ErrorBoundary>;
}
function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><ThemeManager/><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/,'')}><Router/></WouterRouter><Toaster/></TooltipProvider></QueryClientProvider>;
}
export default App;
