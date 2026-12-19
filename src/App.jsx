import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, ArrowDownToLine, ArrowRight, BookOpen, CalendarDays,
  Check, CheckCircle2, CircleHelp, Download, GraduationCap,
  LayoutDashboard, LogOut, MapPin, Menu, QrCode, Search, Settings, ShieldCheck,
  Users, X, XCircle,
} from 'lucide-react'
import { supabase, isSupabaseConfigured } from './lib/supabase'
const Scanner = lazy(() => import('./components/Scanner'))

const navItems = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'sessions', label: 'Attendance sessions', icon: QrCode, admin: true },
  { id: 'students', label: 'Students', icon: Users, admin: true },
  { id: 'scan', label: 'Scan QR', icon: QrCode, student: true },
  { id: 'history', label: 'Attendance history', icon: CalendarDays },
  { id: 'reports', label: 'Reports & analytics', icon: Activity, admin: true },
  { id: 'profile', label: 'Profile & settings', icon: Settings },
]

const appLoadedAt = new Date()
const today = () => new Date().toISOString().slice(0, 10)
const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
const readableError = (error) => error?.message || 'Something went wrong. Please try again.'
const dateLabel = (value, options = { dateStyle: 'medium', timeStyle: 'short' }) =>
  value ? new Intl.DateTimeFormat(undefined, options).format(new Date(value)) : '—'
const escapeCsv = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`

function downloadCsv(filename, rows) {
  const contents = rows.map((row) => row.map(escapeCsv).join(',')).join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8;' }))
  link.download = filename
  link.click()
  URL.revokeObjectURL(link.href)
}

function App() {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured)
  const [authError, setAuthError] = useState('')
  const [page, setPage] = useState('dashboard')
  const [mobileNav, setMobileNav] = useState(false)

  const loadProfile = useCallback(async (nextUser) => {
    if (!nextUser) {
      setProfile(null)
      return
    }
    const { data, error } = await supabase.from('profiles')
      .select('id, full_name, role, email')
      .eq('id', nextUser.id)
      .single()
    if (error) {
      setAuthError(`Your account profile could not be loaded: ${error.message}`)
      setProfile(null)
      return
    }
    setProfile(data)
    setAuthError('')
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined
    let active = true
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!active) return
      setUser(session?.user ?? null)
      await loadProfile(session?.user ?? null)
      if (active) setAuthLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      if (!session?.user) setProfile(null)
      else queueMicrotask(() => loadProfile(session.user))
    })
    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [loadProfile])

  async function signOut() {
    const { error } = await supabase.auth.signOut()
    if (error) setAuthError(error.message)
    else {
      setUser(null)
      setProfile(null)
      setPage('dashboard')
    }
  }

  if (authLoading) return <LoadingScreen />
  if (!user || !profile) {
    return <LoginScreen
      error={authError}
      configured={isSupabaseConfigured}
      onSignedIn={async (nextUser) => {
        setUser(nextUser)
        await loadProfile(nextUser)
      }}
    />
  }

  const items = navItems.filter((item) => (!item.admin || profile.role === 'admin') && (!item.student || profile.role === 'student'))
  return (
    <div className="app-shell">
      {mobileNav && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup">
          <div className="brand-mark"><QrCode size={22} strokeWidth={2.2} /></div>
          <div><div className="brand-name">HAZRII</div><div className="brand-tagline">Smart Attendance</div></div>
          <button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={19} /></button>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {items.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-link ${page === id ? 'nav-link-active' : ''}`} onClick={() => { setPage(id); setMobileNav(false) }}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              {id === 'sessions' && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="secure-note"><ShieldCheck size={17} /><span>Protected by Supabase security</span></div>
          <div className="sidebar-user">
            <div className="avatar avatar-sidebar">{initials(profile.full_name)}</div>
            <div className="sidebar-user-meta"><strong>{profile.full_name}</strong><span>{profile.role}</span></div>
            <button className="icon-button logout-button" onClick={signOut} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>
      <main className="main-panel">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={21} /></button>
          <div className="breadcrumbs"><span>HAZRII</span><ArrowRight size={14} /><strong>{navItems.find((item) => item.id === page)?.label}</strong></div>
          <div className="topbar-right"><span className="today-label"><CalendarDays size={15} />{new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(appLoadedAt)}</span><div className="avatar avatar-top">{initials(profile.full_name)}</div></div>
        </header>
        <div className="page-content">
          {page === 'dashboard' && <Dashboard profile={profile} onNavigate={setPage} />}
          {page === 'sessions' && profile.role === 'admin' && <SessionsPage profile={profile} />}
          {page === 'students' && profile.role === 'admin' && <StudentsPage />}
          {page === 'scan' && profile.role === 'student' && <Suspense fallback={<LoadingInline />}><ScannerPage /></Suspense>}
          {page === 'history' && <HistoryPage profile={profile} />}
          {page === 'reports' && profile.role === 'admin' && <ReportsPage />}
          {page === 'profile' && <ProfilePage profile={profile} onProfileUpdated={setProfile} />}
        </div>
      </main>
    </div>
  )
}

function LoadingScreen() {
  return <div className="loading-screen"><div className="brand-mark"><QrCode size={22} /></div><div className="spinner" /><span>Loading your workspace…</span></div>
}

function LoginScreen({ error, configured, onSignedIn }) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const fieldRef = useRef(null)

  async function submit(event) {
    event.preventDefault()
    setFormError('')
    if (!configured) return setFormError('Add your Supabase URL and publishable anon key to .env.local, then restart the app.')
    if (!identifier.trim() || !password) return setFormError('Enter your email or student ID and password.')
    setBusy(true)
    let result
    if (identifier.includes('@')) {
      result = await supabase.auth.signInWithPassword({ email: identifier.trim(), password })
    } else {
      result = await supabase.functions.invoke('student-login', { body: { student_id: identifier.trim(), password } })
      if (!result.error && result.data?.access_token && result.data?.refresh_token) {
        result = await supabase.auth.setSession({ access_token: result.data.access_token, refresh_token: result.data.refresh_token })
      } else if (!result.error) {
        result = { error: new Error(result.data?.error || 'Invalid email/student ID or password.') }
      }
    }
    if (result.error) setFormError(result.error.message)
    else if (result.data?.user) await onSignedIn(result.data.user)
    setBusy(false)
  }

  return (
    <div className="login-page">
      <div className="login-decoration login-decoration-one" /><div className="login-decoration login-decoration-two" />
      <div className="login-brand"><div className="brand-mark brand-mark-large"><QrCode size={25} /></div><span>HAZRII</span></div>
      <div className="login-layout">
        <section className="login-intro">
          <div className="eyebrow"><span className="eyebrow-dot" /> CAMPUS ATTENDANCE, REIMAGINED</div>
          <h1>Every class.<br /><span>Every moment.</span><br />Accounted for.</h1>
          <p>One secure place for smarter attendance — built for the rhythm of campus life.</p>
          <div className="login-features">
            <div><span className="feature-icon"><QrCode size={18} /></span><span><strong>Scan &amp; go</strong><small>Fast, secure QR check-in</small></span></div>
            <div><span className="feature-icon"><Activity size={18} /></span><span><strong>See the whole picture</strong><small>Clear insights, in real time</small></span></div>
            <div><span className="feature-icon"><ShieldCheck size={18} /></span><span><strong>Privacy by design</strong><small>Your data stays protected</small></span></div>
          </div>
          <div className="login-footer-copy">HAZRII <span>·</span> Smart Attendance. Simple &amp; Secure.</div>
        </section>
        <section className="login-card">
          <div className="login-card-heading"><div className="login-greeting">Welcome back</div><h2>Sign in to HAZRII</h2><p>Use your registered email or student ID.</p></div>
          {(formError || error) && <div className="alert alert-error"><XCircle size={17} /><span>{formError || error}</span></div>}
          {!configured && <div className="alert alert-warning"><CircleHelp size={17} /><span>Supabase is not configured yet. Follow the setup steps in <code>README.md</code>.</span></div>}
          <form onSubmit={submit} className="login-form">
            <label htmlFor="login-id">Email or student ID</label>
            <div className="input-wrap"><Users size={17} /><input id="login-id" ref={fieldRef} value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="you@college.edu or STU-1042" autoComplete="username" /></div>
            <div className="password-label"><label htmlFor="login-password">Password</label><button type="button" className="text-button" onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide' : 'Show'}</button></div>
            <div className="input-wrap"><ShieldCheck size={17} /><input id="login-password" type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" autoComplete="current-password" /></div>
            <button className="button button-primary login-submit" disabled={busy}>{busy ? <><span className="button-spinner" />Signing in…</> : <>Sign in <ArrowRight size={17} /></>}</button>
          </form>
          <div className="login-security"><ShieldCheck size={15} />Secure sign-in powered by Supabase</div>
        </section>
      </div>
      <div className="login-bottom">© {appLoadedAt.getFullYear()} HAZRII <span>·</span> Built for better campus days</div>
    </div>
  )
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow page-eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>
}

function useProfileData() {
  const [student, setStudent] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data, error: queryError } = await supabase.from('students').select('id, student_id, class_id, classes(name)').eq('user_id', user.id).maybeSingle()
      if (!cancelled) {
        if (queryError) setError(queryError.message)
        else setStudent(data)
      }
    }
    load()
    return () => { cancelled = true }
  }, [])
  return { student, error }
}

function Dashboard({ profile, onNavigate }) {
  const [stats, setStats] = useState(null)
  const [recent, setRecent] = useState([])
  const [sessions, setSessions] = useState([])
  const [subjectStats, setSubjectStats] = useState([])
  const [error, setError] = useState('')
  const { student } = useProfileData()
  const admin = profile.role === 'admin' || profile.role === 'teacher'

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        if (admin) {
          const statsFunction = profile.role === 'admin' ? 'get_admin_dashboard_stats' : 'get_teacher_dashboard_stats'
          const [statsRes, recordsRes, sessionsRes] = await Promise.all([
            supabase.rpc(statsFunction).single(),
            supabase.from('attendance_records').select('id, marked_at, students(student_id, profiles(full_name)), attendance_sessions(subjects(name), class_id)').gte('marked_at', `${today()}T00:00:00.000Z`).order('marked_at', { ascending: false }).limit(6),
            supabase.from('attendance_sessions').select('id, status, starts_at, ends_at, classes(name), subjects(name)').order('created_at', { ascending: false }).limit(4),
          ])
          const failure = statsRes.error || recordsRes.error || sessionsRes.error
          if (failure) throw failure
          if (!cancelled) {
            setStats({ students: statsRes.data.total_students, activeSessions: statsRes.data.active_sessions, present: statsRes.data.present_today, absent: statsRes.data.absent_today })
            setRecent(recordsRes.data ?? [])
            setSessions(sessionsRes.data ?? [])
          }
        } else if (student) {
          const [recordsRes, sessionsRes, completedRes] = await Promise.all([
            supabase.from('attendance_records').select('id, marked_at, attendance_sessions(id, subjects(name))').eq('student_id', student.id).order('marked_at', { ascending: false }),
            supabase.from('attendance_sessions').select('id, status, starts_at, ends_at, subjects(name), classes(name)').eq('class_id', student.class_id).eq('status', 'active').order('starts_at'),
            supabase.from('attendance_sessions').select('id, subject_id, subjects(name)').eq('class_id', student.class_id).in('status', ['active', 'closed']).lt('ends_at', new Date().toISOString()),
          ])
          if (recordsRes.error || sessionsRes.error || completedRes.error) throw recordsRes.error || sessionsRes.error || completedRes.error
          const records = recordsRes.data ?? []
          const completed = completedRes.data ?? []
          const completedIds = new Set(completed.map((session) => session.id))
          const attended = new Set(records.filter((record) => completedIds.has(record.attendance_sessions?.id)).map((record) => record.attendance_sessions?.id))
          const grouped = completed.reduce((result, session) => {
            const subjectName = session.subjects?.name || 'Other'
            result[subjectName] ??= { name: subjectName, attended: 0, total: 0 }
            result[subjectName].total += 1
            if (attended.has(session.id)) result[subjectName].attended += 1
            return result
          }, {})
          if (!cancelled) {
            setRecent(records.slice(0, 6))
            setSessions(sessionsRes.data ?? [])
            setSubjectStats(Object.values(grouped))
            setStats({ present: attended.size, total: completed.length, percentage: completed.length ? Math.round(attended.size / completed.length * 100) : 0 })
          }
        }
      } catch (loadError) {
        if (!cancelled) setError(readableError(loadError))
      }
    }
    load()
    const channel = supabase.channel(`dashboard-${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_records' }, load)
      .subscribe()
    const refresh = window.setInterval(load, 15000)
    return () => {
      cancelled = true
      window.clearInterval(refresh)
      supabase.removeChannel(channel)
    }
  }, [admin, profile.id, profile.role, student])

  const greeting = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(appLoadedAt)
  return (
    <>
      <PageHeading eyebrow={greeting} title={`Good ${appLoadedAt.getHours() < 12 ? 'morning' : appLoadedAt.getHours() < 18 ? 'afternoon' : 'evening'}, ${profile.full_name.split(' ')[0]}`} description={admin ? 'Here’s what’s happening across your campus today.' : 'Your attendance at a glance. Keep showing up, keep moving forward.'} action={!admin && <button className="button button-primary" onClick={() => onNavigate('history')}><QrCode size={17} />View my history</button>} />
      {error && <ErrorBanner message={error} />}
      {admin ? (
        <>
          <div className="stat-grid">
            <StatCard label="Registered students" value={stats?.students} icon={Users} tone="blue" detail="Across all classes" />
            <StatCard label="Present today" value={stats?.present} icon={CheckCircle2} tone="green" detail="Attendance marked today" />
            <StatCard label="Absent today" value={stats?.absent} icon={XCircle} tone="orange" detail="Across today's started sessions" />
            <StatCard label="Active sessions" value={stats?.activeSessions} icon={QrCode} tone="purple" detail="Currently accepting check-ins" />
          </div>
          <div className="dashboard-grid">
            <section className="panel recent-panel"><PanelHeading title="Recent check-ins" subtitle="Live attendance records from today" action={<button className="text-button" onClick={() => onNavigate('history')}>View all <ArrowRight size={14} /></button>} />
              {recent.length ? <div className="table-scroll"><table><thead><tr><th>STUDENT</th><th>CLASS / SUBJECT</th><th>TIME</th><th>STATUS</th></tr></thead><tbody>{recent.map((row) => <tr key={row.id}><td><div className="person-cell"><div className="avatar avatar-small">{initials(row.students?.profiles?.full_name)}</div><span><strong>{row.students?.profiles?.full_name || 'Student'}</strong><small>{row.students?.student_id}</small></span></div></td><td>{row.attendance_sessions?.subjects?.name || '—'}</td><td>{dateLabel(row.marked_at)}</td><td><StatusPill value="present" /></td></tr>)}</tbody></table></div> : <EmptyState icon={CalendarDays} title="No check-ins yet today" detail="Marked attendance will show up here as students check in." />}</section>
            <section className="panel sessions-panel"><PanelHeading title="Session activity" subtitle="Your latest attendance sessions" action={<button className="icon-button" onClick={() => onNavigate('sessions')} aria-label="All sessions"><ArrowRight size={17} /></button>} />
              {sessions.length ? <div className="session-list">{sessions.map((session) => <div className="session-list-item" key={session.id}><div className="session-icon"><BookOpen size={17} /></div><div className="session-list-info"><strong>{session.subjects?.name || 'Untitled subject'}</strong><span>{session.classes?.name || 'Class'} · {dateLabel(session.starts_at, { timeStyle: 'short' })}</span></div><StatusPill value={session.status} /></div>)}</div> : <EmptyState icon={QrCode} title="No sessions created" detail="Create a session to begin tracking attendance." action={<button className="button button-secondary button-small" onClick={() => onNavigate('sessions')}>Manage sessions</button>} />}</section>
          </div>
          <div className="dashboard-banner"><div className="banner-icon"><ShieldCheck size={20} /></div><div><strong>Attendance you can trust</strong><span>Every check-in is validated securely by your HAZRII attendance service.</span></div><span className="banner-rate">TODAY'S RATE <strong>{stats && stats.present + stats.absent ? Math.round(stats.present / (stats.present + stats.absent) * 100) : 0}%</strong></span><span className="banner-status"><i />SYSTEM OPERATIONAL</span></div>
        </>
      ) : (
        <>
          {student ? <div className="student-summary"><span><GraduationCap size={17} />{student.student_id}</span><span><BookOpen size={17} />{student.classes?.name || 'Class not assigned'}</span><span><CheckCircle2 size={17} />{stats?.present ?? 0} classes attended</span></div> : <div className="alert alert-warning">Your student record has not been linked to your account yet.</div>}
          <div className="student-hero"><div><span className="hero-kicker">YOUR ATTENDANCE</span><h2>Consistency looks<br />good on you.</h2><p>Your attendance record is ready whenever you are.</p><button className="button button-white" onClick={() => onNavigate('scan')}><QrCode size={16} />Scan attendance QR</button></div><div className="hero-ring"><strong>{stats?.percentage ?? 0}<small>%</small></strong><span>attendance</span></div><div className="hero-spark"><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /><span /></div></div>
          <div className="dashboard-grid student-dashboard-grid">
            <section className="panel"><PanelHeading title="My recent classes" subtitle="Your latest attendance activity" action={<button className="text-button" onClick={() => onNavigate('history')}>View history <ArrowRight size={14} /></button>} />
              {recent.length ? <div className="student-record-list">{recent.map((record) => <div className="student-record" key={record.id}><div className="record-status"><Check size={15} /></div><div><strong>{record.attendance_sessions?.subjects?.name || 'Class session'}</strong><span>{dateLabel(record.marked_at)}</span></div><StatusPill value="present" /></div>)}</div> : <EmptyState icon={CalendarDays} title="Nothing to show yet" detail="Your attendance will appear here after your first check-in." />}</section>
            <section className="panel"><PanelHeading title="Active class sessions" subtitle="Sessions open for your class" />
              {sessions.length ? <div className="session-list">{sessions.map((session) => <div className="session-list-item" key={session.id}><div className="session-icon session-icon-green"><QrCode size={17} /></div><div className="session-list-info"><strong>{session.subjects?.name || 'Class session'}</strong><span>{session.classes?.name} · Ends {dateLabel(session.ends_at, { timeStyle: 'short' })}</span></div><span className="live-dot">LIVE</span></div>)}</div> : <EmptyState icon={QrCode} title="No open sessions" detail="When a session for your class opens, it will appear here. Use the Scan QR option to check in." />}</section>
          </div>
          <section className="panel subject-attendance-panel"><PanelHeading title="Subject attendance" subtitle="Your attendance across completed class sessions" />
            {subjectStats.length ? <div className="subject-attendance-list">{subjectStats.map((subject) => {
              const rate = Math.round(subject.attended / subject.total * 100)
              return <div className="subject-attendance-row" key={subject.name}><div><strong>{subject.name}</strong><span>{subject.attended} of {subject.total} classes</span></div><div className="subject-progress"><i className={rate < 75 ? 'progress-warning' : ''} style={{ width: `${rate}%` }} /></div><b>{rate}%</b></div>
            })}</div> : <EmptyState icon={BookOpen} title="No completed classes yet" detail="Subject-wise attendance percentages will appear here as sessions are completed." />}
          </section>
        </>
      )}
    </>
  )
}

function StatCard({ label, value, icon: Icon, tone, detail }) {
  return <div className="stat-card"><div className={`stat-icon stat-${tone}`}><Icon size={19} /></div><div className="stat-label">{label}</div><div className="stat-value">{value == null ? <span className="skeleton-value" /> : value.toLocaleString()}</div><div className="stat-detail">{detail}</div><div className={`stat-watermark watermark-${tone}`}><Icon size={75} /></div></div>
}

function PanelHeading({ title, subtitle, action }) {
  return <div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>
}

function StatusPill({ value }) {
  const status = (value || 'unknown').toLowerCase()
  return <span className={`status-pill status-${status}`}>{status === 'active' && <i />}{status}</span>
}

function EmptyState({ icon: Icon, title, detail, action }) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={22} /></div><strong>{title}</strong><span>{detail}</span>{action}</div>
}

function ErrorBanner({ message }) {
  return <div className="alert alert-error"><XCircle size={17} /><span>{message}</span></div>
}

function useCatalog() {
  const [catalog, setCatalog] = useState({ classes: [], subjects: [], teachers: [], students: [] })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const reload = useCallback(async () => {
    const [classes, subjects, teachers, students] = await Promise.all([
      supabase.from('classes').select('id, name').order('name'),
      supabase.from('subjects').select('id, name').order('name'),
      supabase.from('teachers').select('id, user_id, profiles(full_name)').order('created_at'),
      supabase.from('students').select('id, student_id, user_id, class_id, profiles(full_name), classes(name)').order('created_at', { ascending: false }),
    ])
    const queryError = classes.error || subjects.error || teachers.error || students.error
    if (queryError) setError(queryError.message)
    else {
      setError('')
      setCatalog({ classes: classes.data ?? [], subjects: subjects.data ?? [], teachers: teachers.data ?? [], students: students.data ?? [] })
    }
    setLoading(false)
  }, [])
  useEffect(() => { reload() }, [reload])
  return { catalog, error, loading, reload }
}

function SessionsPage({ profile }) {
  const { catalog, error: catalogError } = useCatalog()
  const [sessions, setSessions] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [qrSession, setQrSession] = useState(null)
  const [qrImage, setQrImage] = useState('')
  const [search, setSearch] = useState('')

  const loadSessions = useCallback(async () => {
    const { data, error: queryError } = await supabase.from('attendance_sessions')
      .select('id, class_id, subject_id, teacher_id, created_by, starts_at, ends_at, status, gps_enabled, created_at, classes(name), subjects(name), teachers(profiles(full_name))')
      .order('created_at', { ascending: false })
    if (queryError) setError(queryError.message)
    else { setSessions(data ?? []); setError('') }
    setLoading(false)
  }, [])
  useEffect(() => { loadSessions() }, [loadSessions])
  useEffect(() => {
    let active = true
    if (qrSession?.status === 'active') {
      import('qrcode').then(({ default: QRCode }) => QRCode.toDataURL(qrSession.session_code, { width: 280, margin: 2, color: { dark: '#12264a', light: '#ffffff' } }))
        .then((image) => { if (active) setQrImage(image) })
        .catch((qrError) => { if (active) setError(`Could not generate QR code: ${qrError.message}`) })
    }
    return () => { active = false }
  }, [qrSession])

  async function changeStatus(session, status) {
    const { error: updateError } = await supabase.from('attendance_sessions').update({ status }).eq('id', session.id)
    if (updateError) setError(updateError.message)
    else {
      if (qrSession?.id === session.id && status === 'closed') setQrSession(null)
      await loadSessions()
    }
  }

  async function showQr(session) {
    setError('')
    const { data, error: codeError } = await supabase.rpc('get_admin_session_code', { p_session_id: session.id })
    if (codeError) setError(codeError.message)
    else { setQrImage(''); setQrSession({ ...session, session_code: data }) }
  }

  const filtered = sessions.filter((session) => `${session.subjects?.name} ${session.classes?.name} ${session.teachers?.profiles?.full_name}`.toLowerCase().includes(search.toLowerCase()))
  return (
    <>
      <PageHeading eyebrow="SESSION MANAGEMENT" title="Attendance sessions" description="Create class sessions, share secure QR codes, and follow check-ins as they happen." action={<button className="button button-primary" onClick={() => setShowForm(true)}><QrCode size={17} />Create session</button>} />
      {(error || catalogError) && <ErrorBanner message={error || catalogError} />}
      <div className="toolbar"><div className="search-field"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search sessions…" /></div><button className="button button-secondary" onClick={loadSessions}><ArrowDownToLine size={16} />Refresh</button></div>
      <section className="panel table-panel">
        {loading ? <LoadingInline /> : filtered.length ? <div className="table-scroll"><table><thead><tr><th>SUBJECT / CLASS</th><th>TEACHER</th><th>DATE &amp; TIME</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{filtered.map((session) => <tr key={session.id}><td><div className="table-primary">{session.subjects?.name || '—'}</div><div className="table-secondary">{session.classes?.name || '—'}</div></td><td>{session.teachers?.profiles?.full_name || '—'}</td><td><div className="table-primary">{dateLabel(session.starts_at)}</div><div className="table-secondary">Until {dateLabel(session.ends_at)}</div></td><td><StatusPill value={session.status} /></td><td><div className="table-actions">{session.status === 'scheduled' && <button className="button button-small button-secondary" onClick={() => changeStatus(session, 'active')}>Start</button>}{session.status === 'active' && <><button className="button button-small button-secondary" onClick={() => showQr(session)}><QrCode size={14} />Show QR</button><button className="button button-small button-danger" onClick={() => changeStatus(session, 'closed')}>Close</button></>}{session.status === 'closed' && <span className="muted-text">QR invalidated</span>}</div></td></tr>)}</tbody></table></div> : <EmptyState icon={QrCode} title="No sessions found" detail={search ? 'Try a different search term.' : 'Create your first session to start tracking attendance.'} action={!search && <button className="button button-primary button-small" onClick={() => setShowForm(true)}>Create a session</button>} />}
      </section>
      {showForm && <SessionForm catalog={catalog} userId={profile.id} onClose={() => setShowForm(false)} onCreated={async () => { setShowForm(false); await loadSessions() }} />}
      {qrSession && <QrModal session={qrSession} image={qrImage} onClose={() => { setQrSession(null); setQrImage('') }} onCloseSession={() => changeStatus(qrSession, 'closed')} />}
    </>
  )
}

function SessionForm({ catalog, userId, onClose, onCreated }) {
  const [form, setForm] = useState({ class_id: '', subject_id: '', teacher_id: '', starts_at: '', ends_at: '', gps_enabled: false, latitude: '', longitude: '', radius_meters: '100' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function set(key, value) { setForm((current) => ({ ...current, [key]: value })) }
  async function submit(event) {
    event.preventDefault()
    setError('')
    if (!form.class_id || !form.subject_id || !form.teacher_id || !form.starts_at || !form.ends_at) return setError('Complete all required fields.')
    if (new Date(form.ends_at) <= new Date(form.starts_at)) return setError('End time must be after start time.')
    if (form.gps_enabled && (!Number.isFinite(Number(form.latitude)) || !Number.isFinite(Number(form.longitude)) || !Number.isFinite(Number(form.radius_meters)) || Number(form.radius_meters) < 1)) return setError('Enter valid coordinates and a radius greater than zero.')
    setBusy(true)
    const { error: insertError } = await supabase.from('attendance_sessions').insert({
      class_id: form.class_id, subject_id: form.subject_id, teacher_id: form.teacher_id, created_by: userId,
      starts_at: new Date(form.starts_at).toISOString(), ends_at: new Date(form.ends_at).toISOString(),
      status: 'scheduled', gps_enabled: form.gps_enabled,
      classroom_latitude: form.gps_enabled ? Number(form.latitude) : null,
      classroom_longitude: form.gps_enabled ? Number(form.longitude) : null,
      allowed_radius_meters: form.gps_enabled ? Number(form.radius_meters) : null,
    })
    if (insertError) { setError(insertError.message); setBusy(false) }
    else await onCreated()
  }
  return <Modal title="Create attendance session" subtitle="Set the class, schedule and check-in requirements." onClose={onClose}>
    {error && <ErrorBanner message={error} />}
    <form className="modal-form" onSubmit={submit}>
      <div className="form-grid">
        <label>Class <select value={form.class_id} onChange={(event) => set('class_id', event.target.value)} required><option value="">Select a class</option>{catalog.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Subject <select value={form.subject_id} onChange={(event) => set('subject_id', event.target.value)} required><option value="">Select a subject</option>{catalog.subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="form-full">Teacher <select value={form.teacher_id} onChange={(event) => set('teacher_id', event.target.value)} required><option value="">Select a teacher</option>{catalog.teachers.map((item) => <option key={item.id} value={item.id}>{item.profiles?.full_name}</option>)}</select></label>
        <label>Starts at <input type="datetime-local" value={form.starts_at} onChange={(event) => set('starts_at', event.target.value)} required /></label>
        <label>Ends at <input type="datetime-local" value={form.ends_at} onChange={(event) => set('ends_at', event.target.value)} required /></label>
      </div>
      <div className="gps-toggle"><div><strong><MapPin size={16} /> GPS verification</strong><span>Require students to be near the classroom for check-in.</span></div><button type="button" className={`toggle ${form.gps_enabled ? 'toggle-on' : ''}`} onClick={() => set('gps_enabled', !form.gps_enabled)} aria-pressed={form.gps_enabled}><i /></button></div>
      {form.gps_enabled && <div className="form-grid gps-fields"><label>Classroom latitude<input type="number" step="any" min="-90" max="90" value={form.latitude} onChange={(event) => set('latitude', event.target.value)} required /></label><label>Classroom longitude<input type="number" step="any" min="-180" max="180" value={form.longitude} onChange={(event) => set('longitude', event.target.value)} required /></label><label>Allowed radius (metres)<input type="number" min="1" value={form.radius_meters} onChange={(event) => set('radius_meters', event.target.value)} required /></label></div>}
      {!catalog.classes.length && <div className="alert alert-warning">Add classes, subjects, and teacher accounts in Supabase before creating a session.</div>}
      <div className="modal-actions"><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={busy}>{busy ? 'Creating…' : 'Create session'}</button></div>
    </form>
  </Modal>
}

function QrModal({ session, image, onClose, onCloseSession }) {
  const [closing, setClosing] = useState(false)
  async function closeSession() { setClosing(true); await onCloseSession(); onClose() }
  return <Modal title="Session QR code" subtitle={`${session.subjects?.name} · ${session.classes?.name}`} onClose={onClose}>
    <div className="qr-display">
      <div className="qr-holder">{image ? <img src={image} alt="Attendance session QR code" /> : <div className="qr-loading"><div className="spinner" />Generating secure code…</div>}</div>
      <div className="qr-session-meta"><span className="live-dot">ACTIVE SESSION</span><strong>{session.subjects?.name} · {session.classes?.name}</strong><span>Closes {dateLabel(session.ends_at)}</span><code>{session.session_code}</code></div>
      <div className="alert alert-info"><ShieldCheck size={17} /><span>Students must be signed in. Attendance is verified and recorded on the secure server.</span></div>
      <div className="modal-actions"><button className="button button-secondary" onClick={onClose}>Done</button><button className="button button-danger" onClick={closeSession} disabled={closing}>{closing ? 'Closing…' : 'Close session'}</button></div>
    </div>
  </Modal>
}

function Modal({ title, subtitle, onClose, children }) {
  useEffect(() => {
    function onKey(event) { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-heading"><div><h2 id="modal-title">{title}</h2><p>{subtitle}</p></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div>{children}</section></div>
}

function StudentsPage() {
  const { catalog, error, loading, reload } = useCatalog()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState(null)
  const [classId, setClassId] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const filtered = catalog.students.filter((student) => `${student.profiles?.full_name} ${student.student_id} ${student.classes?.name}`.toLowerCase().includes(search.toLowerCase()))
  function startEdit(student) { setEditing(student); setClassId(student.class_id || ''); setActionError('') }
  async function saveClass(event) {
    event.preventDefault()
    setBusy(true)
    const { error: updateError } = await supabase.from('students').update({ class_id: classId || null }).eq('id', editing.id)
    if (updateError) setActionError(updateError.message)
    else { setEditing(null); await reload() }
    setBusy(false)
  }
  return <>
    <PageHeading eyebrow="CAMPUS DIRECTORY" title="Students" description="Find students, view class assignments and manage enrollment details." />
    {(error || actionError) && <ErrorBanner message={actionError || error} />}
    <div className="toolbar"><div className="search-field"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, student ID or class…" /></div><span className="result-count">{filtered.length} students</span></div>
    <section className="panel table-panel">{loading ? <LoadingInline /> : filtered.length ? <div className="table-scroll"><table><thead><tr><th>STUDENT</th><th>STUDENT ID</th><th>CLASS</th><th>ACCOUNT</th><th /></tr></thead><tbody>{filtered.map((student) => <tr key={student.id}><td><div className="person-cell"><div className="avatar avatar-small">{initials(student.profiles?.full_name)}</div><span><strong>{student.profiles?.full_name || '—'}</strong><small>{student.profiles?.email || 'Student account'}</small></span></div></td><td>{student.student_id}</td><td>{student.classes?.name || 'Not assigned'}</td><td><span className="account-status"><i />Linked</span></td><td><button className="text-button" onClick={() => startEdit(student)}>Edit class</button></td></tr>)}</tbody></table></div> : <EmptyState icon={Users} title="No students found" detail={search ? 'Try searching by a different name or ID.' : 'Student records will appear here once they are added in Supabase.'} />}</section>
    {editing && <Modal title="Update class assignment" subtitle={`${editing.profiles?.full_name} · ${editing.student_id}`} onClose={() => setEditing(null)}><form className="modal-form" onSubmit={saveClass}><label>Class <select value={classId} onChange={(event) => setClassId(event.target.value)}><option value="">Unassigned</option>{catalog.classes.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>{actionError && <ErrorBanner message={actionError} />}<div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setEditing(null)}>Cancel</button><button className="button button-primary" disabled={busy}>{busy ? 'Saving…' : 'Save assignment'}</button></div></form></Modal>}
  </>
}

function HistoryPage({ profile }) {
  const [records, setRecords] = useState([])
  const [sessions, setSessions] = useState([])
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const { student } = useProfileData()
  const admin = profile.role === 'admin' || profile.role === 'teacher'
  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!admin && !student) return
      setLoading(true)
      let recordQuery = supabase.from('attendance_records').select('id, marked_at, students(id, student_id, profiles(full_name)), attendance_sessions(id, subject_id, class_id, starts_at, subjects(name), classes(name))').order('marked_at', { ascending: false })
      let sessionQuery = supabase.from('attendance_sessions').select('id, class_id, starts_at, subjects(name), classes(name)').order('starts_at', { ascending: false })
      if (!admin && student) {
        recordQuery = recordQuery.eq('student_id', student.id)
        sessionQuery = sessionQuery.eq('class_id', student.class_id).in('status', ['active', 'closed']).lt('ends_at', new Date().toISOString())
      }
      const [recordRes, sessionRes] = await Promise.all([recordQuery, sessionQuery])
      if (!cancelled) {
        if (recordRes.error || sessionRes.error) setError(readableError(recordRes.error || sessionRes.error))
        else { setRecords(recordRes.data ?? []); setSessions(sessionRes.data ?? []); setError('') }
        setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [admin, student])
  const attendedKeys = useMemo(() => new Set(records.map((record) => `${record.students?.id}:${record.attendance_sessions?.id}`)), [records])
  const rows = admin ? records.map((record) => ({
    id: record.id, student: record.students?.profiles?.full_name || '—', studentId: record.students?.student_id || '—',
    subject: record.attendance_sessions?.subjects?.name || '—', className: record.attendance_sessions?.classes?.name || '—',
    markedAt: record.marked_at, status: 'present',
  })) : sessions.map((session) => {
    const present = student && attendedKeys.has(`${student.id}:${session.id}`)
    return { id: session.id, student: profile.full_name, studentId: student?.student_id || '—', subject: session.subjects?.name || '—', className: session.classes?.name || '—', markedAt: session.starts_at, status: present ? 'present' : 'absent' }
  })
  const filtered = rows.filter((row) => (filter === 'all' || row.status === filter) && `${row.student} ${row.studentId} ${row.subject} ${row.className}`.toLowerCase().includes(search.toLowerCase()))
  function exportRows() {
    downloadCsv('hazrii-attendance-history.csv', [['Student', 'Student ID', 'Class', 'Subject', 'Date', 'Status'], ...filtered.map((row) => [row.student, row.studentId, row.className, row.subject, row.markedAt, row.status])])
  }
  return <>
    <PageHeading eyebrow="ATTENDANCE RECORDS" title="Attendance history" description={admin ? 'Review attendance records across all sessions.' : 'A clear record of every class attended and missed.'} action={<button className="button button-secondary" onClick={exportRows} disabled={!filtered.length}><Download size={16} />Export CSV</button>} />
    {error && <ErrorBanner message={error} />}
    <div className="toolbar"><div className="search-field"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name, ID, subject or class…" /></div><select className="filter-select" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">All records</option><option value="present">Present</option><option value="absent">Absent</option></select></div>
    <section className="panel table-panel">{loading ? <LoadingInline /> : filtered.length ? <div className="table-scroll"><table><thead><tr>{admin && <th>STUDENT</th>}<th>CLASS / SUBJECT</th><th>DATE &amp; TIME</th><th>STATUS</th></tr></thead><tbody>{filtered.map((row) => <tr key={row.id}>{admin && <td><div className="person-cell"><div className="avatar avatar-small">{initials(row.student)}</div><span><strong>{row.student}</strong><small>{row.studentId}</small></span></div></td>}<td><div className="table-primary">{row.subject}</div><div className="table-secondary">{row.className}</div></td><td>{dateLabel(row.markedAt)}</td><td><StatusPill value={row.status} /></td></tr>)}</tbody></table></div> : <EmptyState icon={CalendarDays} title="No matching attendance" detail="Completed sessions and attendance records will appear here." />}</section>
  </>
}

function ScannerPage() {
  const [sessionCode, setSessionCode] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)

  function captureCode(rawCode) {
    let value = rawCode.trim()
    try {
      const parsed = JSON.parse(value)
      value = parsed.session_code || parsed.sessionCode || parsed.code || value
    } catch {
      try {
        const url = new URL(value)
        value = url.searchParams.get('session_code') || url.searchParams.get('code') || value
      } catch {
        // The QR payload may be the session code itself.
      }
    }
    setSessionCode(value)
    setSuccess('')
    setError('')
  }

  function requestLocation() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('Location is not supported by this browser. Ask your teacher if GPS verification is enabled.'))
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
        (locationError) => {
          if (locationError.code === 1) reject(new Error('Location permission was denied. Allow location access in your browser settings to check in to this GPS-verified session.'))
          else if (locationError.code === 2) reject(new Error('Your location could not be determined. Move near a window or try again.'))
          else reject(new Error('Location lookup timed out. Try again when your device has a clearer GPS signal.'))
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
      )
    })
  }

  async function submitAttendance(event) {
    event.preventDefault()
    if (!sessionCode.trim()) return setError('Scan a QR code or enter the session code first.')
    setBusy(true); setError(''); setSuccess('')
    try {
      const body = { session_code: sessionCode.trim() }
      let result = await supabase.functions.invoke('mark-attendance', { body })
      if (result.error) {
        let detail
        try { detail = await result.error.context?.clone?.().json() } catch { /* The response may not contain JSON. */ }
        if (!detail) throw new Error(result.error.message)
        result = { data: detail }
      }
      if (result.data?.error === 'GPS_REQUIRED') {
        const location = await requestLocation()
        result = await supabase.functions.invoke('mark-attendance', { body: { ...body, location } })
        if (result.error) {
          let detail
          try { detail = await result.error.context?.clone?.().json() } catch { /* The response may not contain JSON. */ }
          if (!detail) throw new Error(result.error.message)
          result = { data: detail }
        }
      }
      if (result.data?.error) throw new Error(result.data.message || result.data.error)
      setSuccess(result.data?.message || 'Attendance marked successfully.')
      setSessionCode('')
    } catch (submitError) {
      setError(readableError(submitError))
    } finally {
      setBusy(false)
    }
  }

  return <>
    <PageHeading eyebrow="STUDENT CHECK-IN" title="Scan attendance QR" description="Scan your teacher’s active session QR code or enter the session code manually." />
    <div className="scanner-page-grid">
      <Scanner onScanned={captureCode} />
      <section className="panel manual-code-panel">
        <div className="manual-code-icon"><QrCode size={21} /></div><h2>Enter session code</h2><p>No camera? You can type or paste the code displayed by your teacher. The server verifies the session before saving attendance.</p>
        <form className="manual-code-form" onSubmit={submitAttendance}><label htmlFor="manual-session-code">Session code</label><input id="manual-session-code" value={sessionCode} onChange={(event) => { setSessionCode(event.target.value); setError(''); setSuccess('') }} placeholder="Paste your session code" autoComplete="off" /><button className="button button-primary" disabled={busy || !sessionCode.trim()}>{busy ? <><span className="button-spinner" />Verifying…</> : <>Verify &amp; mark attendance <ArrowRight size={16} /></>}</button></form>
        {success && <div className="alert alert-success"><CheckCircle2 size={17} />{success}</div>}
        {error && <ErrorBanner message={error} />}
        <div className="secure-note light-secure-note"><ShieldCheck size={16} /><span>Duplicate check-ins are blocked. Your identity is taken from your signed-in account.</span></div>
      </section>
    </div>
  </>
}

function ReportsPage() {
  const [dashboardStats, setDashboardStats] = useState(null)
  const [subjectStats, setSubjectStats] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let cancelled = false
    async function load() {
      const [dashboardRes, reportRes] = await Promise.all([
        supabase.rpc('get_admin_dashboard_stats').single(),
        supabase.rpc('get_admin_report_stats'),
      ])
      if (cancelled) return
      if (dashboardRes.error || reportRes.error) setError(readableError(dashboardRes.error || reportRes.error))
      else { setDashboardStats(dashboardRes.data); setSubjectStats(reportRes.data ?? []) }
      setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [])
  const presentToday = dashboardStats?.present_today ?? 0
  const totalExpected = subjectStats.reduce((sum, subject) => sum + subject.expected_checkins, 0)
  const presentCount = subjectStats.reduce((sum, subject) => sum + subject.attendance_count, 0)
  const percentage = totalExpected ? Math.min(100, Math.round((presentCount / totalExpected) * 100)) : 0
  const maxCount = Math.max(1, ...subjectStats.map((item) => item.check_ins_today))
  const exportReport = () => downloadCsv('hazrii-attendance-report.csv', [['Subject', 'Completed sessions', 'Expected check-ins', 'Attendance records', 'Check-ins today'], ...subjectStats.map((item) => [item.subject_name, item.completed_sessions, item.expected_checkins, item.attendance_count, item.check_ins_today])])
  return <>
    <PageHeading eyebrow="CAMPUS INSIGHTS" title="Reports & analytics" description="A data-backed overview of attendance across your campus." action={<button className="button button-secondary" onClick={exportReport} disabled={loading}><Download size={16} />Export report</button>} />
    {error && <ErrorBanner message={error} />}
    <div className="stat-grid report-stat-grid"><StatCard label="Check-ins today" value={loading ? null : presentToday} icon={CheckCircle2} tone="green" detail="Students present across today's sessions" /><StatCard label="Attendance rate" value={loading ? null : `${percentage}%`} icon={Activity} tone="blue" detail="Across completed sessions" /><StatCard label="Students tracked" value={loading ? null : dashboardStats?.total_students ?? 0} icon={Users} tone="purple" detail="Active student records" /><StatCard label="Sessions held" value={loading ? null : subjectStats.reduce((sum, item) => sum + item.completed_sessions, 0)} icon={BookOpen} tone="orange" detail="Completed class sessions" /></div>
    <div className="dashboard-grid report-grid"><section className="panel chart-panel"><PanelHeading title="Today's check-ins" subtitle="Attendance records by subject" />{loading ? <LoadingInline /> : subjectStats.length ? <div className="bar-chart">{subjectStats.map((item) => <div className="bar-row" key={item.subject_name}><span>{item.subject_name}</span><div className="bar-track"><i style={{ width: `${Math.max(4, item.check_ins_today / maxCount * 100)}%` }} /></div><strong>{item.check_ins_today}</strong></div>)}</div> : <EmptyState icon={Activity} title="No data to chart" detail="Check-ins will be charted once attendance is recorded." />}</section>
      <section className="panel report-summary"><PanelHeading title="Report summary" subtitle="How to read these numbers" /><div className="summary-insight"><div className="insight-icon insight-green"><CheckCircle2 size={18} /></div><div><strong>Today's check-ins</strong><span>Count of attendance records recorded today from live sessions.</span></div></div><div className="summary-insight"><div className="insight-icon insight-blue"><Activity size={18} /></div><div><strong>Attendance rate</strong><span>Present records divided by expected students across completed sessions.</span></div></div><p className="report-footnote"><ShieldCheck size={15} />All figures are queried from your Supabase database.</p></section></div>
  </>
}

function ProfilePage({ profile, onProfileUpdated }) {
  const [fullName, setFullName] = useState(profile.full_name)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  async function save(event) {
    event.preventDefault()
    if (fullName.trim().length < 2) return setError('Name must be at least two characters.')
    setSaving(true); setError(''); setMessage('')
    const { data, error: updateError } = await supabase.from('profiles').update({ full_name: fullName.trim() }).eq('id', profile.id).select('id, full_name, role, email').single()
    if (updateError) setError(updateError.message)
    else { onProfileUpdated(data); setMessage('Your profile was updated.') }
    setSaving(false)
  }
  return <>
    <PageHeading eyebrow="YOUR ACCOUNT" title="Profile & settings" description="Manage your personal information and account security." />
    <div className="profile-layout"><section className="panel profile-card"><div className="profile-identity"><div className="avatar avatar-profile">{initials(profile.full_name)}</div><div><h2>{profile.full_name}</h2><span className="role-chip">{profile.role}</span></div></div><form className="profile-form" onSubmit={save}><label>Full name<input value={fullName} onChange={(event) => setFullName(event.target.value)} minLength="2" required /></label><label>Account email<input value={profile.email || ''} disabled /><small>Managed securely by Supabase Authentication.</small></label>{error && <ErrorBanner message={error} />}{message && <div className="alert alert-success"><CheckCircle2 size={17} />{message}</div>}<button className="button button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button></form></section><section className="panel security-card"><div className="security-card-icon"><ShieldCheck size={22} /></div><h2>Secure by design</h2><p>HAZRII uses Supabase Authentication and database-level row security to protect your account and attendance records.</p><div className="security-line"><CheckCircle2 size={16} /><span>Role-based access</span></div><div className="security-line"><CheckCircle2 size={16} /><span>Encrypted sign-in</span></div><div className="security-line"><CheckCircle2 size={16} /><span>Server-verified attendance</span></div></section></div>
  </>
}

function LoadingInline() {
  return <div className="loading-inline"><div className="spinner" />Loading records…</div>
}

export default App
