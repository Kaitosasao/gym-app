// Runs on Supabase (Deno). What it does is in handler.ts; this connects it.
// @ts-nocheck: the app's own type check doesn't know Deno.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handle } from './handler.ts';

const need = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} isn't set`);
  return value;
};
// The server's own key. Supabase sets it; it never leaves the function.
const admin = createClient(need('SUPABASE_URL'), need('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

Deno.serve(async (request) => {
  try {
    return await handle(request, {
      clientId: need('FITBIT_CLIENT_ID'),
      clientSecret: need('FITBIT_CLIENT_SECRET'),
      origins: need('APP_ORIGIN').split(',').map((o) => o.trim()),
      whoIs: async (authorization) => (await admin.auth.getUser(authorization.replace(/^Bearer /i, ''))).data.user?.id ?? null,
      readKey: async (user) => must(await admin.from('google_tokens').select('refresh_token').eq('user_id', user).maybeSingle())?.refresh_token ?? null,
      saveKey: async (user, key) => void must(await admin.from('google_tokens').upsert({ user_id: user, refresh_token: key })),
      deleteKey: async (user) => void must(await admin.from('google_tokens').delete().eq('user_id', user)),
      fetch,
    });
  } catch (error) {
    // Never the details: they could hold a key.
    console.error('fitbit function failed', error instanceof Error ? error.name : 'unknown');
    return new Response(JSON.stringify({ error: 'server' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
});
