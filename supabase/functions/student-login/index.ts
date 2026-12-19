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
  if (request.method !== 'POST') return response(405, { error: 'Use POST to sign in.' }, origin)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return response(500, { error: 'Student ID sign-in is not configured.' }, origin)

  let payload: { student_id?: unknown; password?: unknown }
  try {
    payload = await request.json()
  } catch {
    return response(400, { error: 'Enter your student ID and password.' }, origin)
  }
  if (typeof payload.student_id !== 'string' || typeof payload.password !== 'string'
    || payload.student_id.length > 80 || payload.password.length < 1 || payload.password.length > 256) {
    return response(400, { error: 'Enter your student ID and password.' }, origin)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: student, error: lookupError } = await admin.from('students')
    .select('profiles(email)')
    .eq('student_id', payload.student_id.trim())
    .maybeSingle()
  if (lookupError) {
    console.error('Student ID lookup failed:', lookupError.message)
    return response(500, { error: 'Student ID sign-in could not be completed. Try again later.' }, origin)
  }
  const email = student?.profiles?.email
  if (!email) return response(401, { error: 'Invalid student ID or password.' }, origin)

  let authResponse: Response
  try {
    authResponse = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: payload.password }),
    })
  } catch {
    return response(502, { error: 'Authentication could not be reached. Try again later.' }, origin)
  }
  if (authResponse.status >= 500) return response(502, { error: 'Authentication could not be reached. Try again later.' }, origin)
  if (!authResponse.ok) return response(401, { error: 'Invalid student ID or password.' }, origin)
  const tokens = await authResponse.json()
  return response(200, { access_token: tokens.access_token, refresh_token: tokens.refresh_token }, origin)
})
