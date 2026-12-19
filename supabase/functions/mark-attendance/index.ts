import { createClient } from 'npm:@supabase/supabase-js@2'

function corsHeaders(origin: string | null) {
  const allowedOrigins = (Deno.env.get('APP_ORIGINS') || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  return {
  ...(origin && allowedOrigins.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Vary': 'Origin',
  }
}

function response(status: number, body: Record<string, unknown>, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders(origin) })
}

Deno.serve(async (request) => {
  const origin = request.headers.get('Origin')
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) })
  if (request.method !== 'POST') return response(405, { error: 'METHOD_NOT_ALLOWED', message: 'Use POST to mark attendance.' }, origin)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return response(500, { error: 'SERVER_CONFIGURATION', message: 'Attendance verification is not configured.' }, origin)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return response(401, { error: 'UNAUTHENTICATED', message: 'Sign in before marking attendance.' }, origin)
  }
  const token = authorization.slice('Bearer '.length)
  const authClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } })
  const { data: { user }, error: authError } = await authClient.auth.getUser(token)
  if (authError || !user) return response(401, { error: 'UNAUTHENTICATED', message: 'Your session is invalid. Sign in again.' }, origin)

  let payload: { session_code?: unknown; location?: { latitude?: unknown; longitude?: unknown } }
  try {
    payload = await request.json()
  } catch {
    return response(400, { error: 'INVALID_REQUEST', message: 'Provide a valid session code.' }, origin)
  }
  if (typeof payload.session_code !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.session_code)) {
    return response(400, { error: 'INVALID_SESSION_CODE', message: 'Enter a valid attendance session code.' }, origin)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const location = payload.location
  if (location && (typeof location.latitude !== 'number' || typeof location.longitude !== 'number'
    || !Number.isFinite(location.latitude) || !Number.isFinite(location.longitude))) {
    return response(400, { error: 'INVALID_LOCATION', message: 'Your device returned an invalid location. Try again.' }, origin)
  }

  const { error: recordError } = await admin.rpc('mark_attendance_secure', {
    p_user_id: user.id,
    p_session_code: payload.session_code,
    p_latitude: location?.latitude ?? null,
    p_longitude: location?.longitude ?? null,
  })
  if (recordError?.code === '23505') {
    return response(409, { error: 'ALREADY_MARKED', message: 'Your attendance has already been marked for this session.' }, origin)
  }
  if (recordError) {
    const responses: Record<string, { status: number; message: string }> = {
      STUDENT_ACCOUNT_REQUIRED: { status: 403, message: 'Only a registered student can mark attendance.' },
      STUDENT_NOT_REGISTERED: { status: 403, message: 'Your student record is not registered. Ask your administrator for help.' },
      SESSION_NOT_FOUND: { status: 404, message: 'This session code is invalid. Check with your teacher.' },
      SESSION_INACTIVE: { status: 409, message: 'This attendance session is not active.' },
      SESSION_NOT_STARTED: { status: 409, message: 'This session has not started yet.' },
      SESSION_EXPIRED: { status: 409, message: 'This session has expired. Ask your teacher to open a new session.' },
      WRONG_CLASS: { status: 403, message: 'This session is not assigned to your registered class.' },
      GPS_REQUIRED: { status: 400, message: 'This session requires your location. Allow location access to continue.' },
      INVALID_LOCATION: { status: 400, message: 'Your device returned an invalid location. Try again.' },
      OUTSIDE_ALLOWED_RADIUS: { status: 403, message: 'You are outside the allowed attendance area.' },
    }
    const result = responses[recordError.message]
    if (result) return response(result.status, { error: recordError.message, message: result.message }, origin)
    return response(500, { error: 'RECORD_FAILED', message: 'Attendance could not be saved. Please try again.' }, origin)
  }
  return response(200, { ok: true, message: 'Attendance marked successfully.' }, origin)
})
