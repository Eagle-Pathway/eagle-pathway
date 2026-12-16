// @ts-nocheck
// Supabase Edge Function: notify-open-job
// Shared server-side notification dispatcher for newly published & legitimately re-opened open jobs/vacancies.
// Enforces publication-epoch idempotency via public.tutor_job_publication_events(job_post_id, publication_epoch).

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.7.1';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const EXPO_PUSH_API = 'https://exp.host/--/api/v2/push/send';

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: 'Missing Supabase server configuration' }),
        { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization token' }),
        { status: 401, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const isServiceCaller = token === serviceRoleKey;
    let callerUserId: string | null = null;
    let callerIsAdmin = isServiceCaller;

    if (!isServiceCaller) {
      const userClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: userData, error: authErr } = await userClient.auth.getUser(token);
      if (authErr || !userData?.user) {
        return new Response(
          JSON.stringify({ error: 'Invalid session token' }),
          { status: 401, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
        );
      }
      callerUserId = userData.user.id;

      const { data: callerUser } = await adminClient
        .from('users')
        .select('role, active_role')
        .eq('id', callerUserId)
        .maybeSingle();
      callerIsAdmin = callerUser?.role === 'admin' || callerUser?.active_role === 'admin';
    }

    const body = await req.json().catch(() => ({}));
    const jobPostId = (body.job_post_id || body.jobId || '').trim();
    if (!jobPostId) {
      return new Response(
        JSON.stringify({ error: 'job_post_id is required' }),
        { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    const { data: job, error: jobErr } = await adminClient
      .from('tutor_job_posts')
      .select('id, place, grade, subjects, status, posted_by, poster_type, vacancy_title, company_id, publication_epoch')
      .eq('id', jobPostId)
      .single();

    if (jobErr || !job) {
      return new Response(
        JSON.stringify({ error: 'Job post not found' }),
        { status: 404, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    if (job.status !== 'open') {
      return new Response(
        JSON.stringify({ skipped: true, reason: 'Job is not open' }),
        { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
      );
    }

    if (!callerIsAdmin) {
      // Allow active direct-publishing company owner on initial publish / reopen
      const isOwningCompany =
        job.poster_type === 'company' &&
        job.posted_by === callerUserId &&
        callerUserId !== null;

      if (!isOwningCompany) {
        return new Response(
          JSON.stringify({ error: 'Forbidden' }),
          { status: 403, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
        );
      }

      const { data: isCompanyOk } = await adminClient.rpc('is_company_active', { p_user_id: callerUserId });
      if (!isCompanyOk) {
        return new Response(
          JSON.stringify({ error: 'Company account is not verified and active' }),
          { status: 403, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
        );
      }
    }

    const epoch = Math.max(Number(job.publication_epoch || 1), 1);

    // Atomic idempotency claim for (job_post_id, publication_epoch)
    const { error: claimErr } = await adminClient
      .from('tutor_job_publication_events')
      .insert({
        job_post_id: job.id,
        publication_epoch: epoch,
        dispatched_by: callerUserId,
        tutor_count: 0,
      });

    if (claimErr) {
      if (claimErr.code === '23505') {
        return new Response(
          JSON.stringify({ skipped: true, reason: 'Already notified for this publication epoch', epoch }),
          { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
        );
      }
      throw claimErr;
    }

    // Load active, verified, 999 ETB-paid tutors
    const { data: paidTutors } = await adminClient
      .from('tutors')
      .select('user_id, user:users!inner(is_suspended, is_archived)')
      .eq('is_verified', true)
      .eq('listing_payment_status', 'paid');

    const approvedUserIds = Array.from(
      new Set(
        (paidTutors || [])
          .filter((t: any) => !t.user?.is_suspended && !t.user?.is_archived)
          .map((t: any) => t.user_id)
          .filter(Boolean)
      )
    );

    const subjectText = Array.isArray(job.subjects) && job.subjects.length > 0 ? job.subjects.join(', ') : 'Tutoring';
    const headline = job.poster_type === 'company' && job.vacancy_title
      ? `${job.vacancy_title} (${job.place})`
      : `${job.grade} in ${job.place}`;

    if (approvedUserIds.length > 0) {
      const inAppNotifs = approvedUserIds.map((userId) => ({
        user_id: userId,
        type: 'tutor_job_posted',
        title: job.poster_type === 'company' ? 'New Company Vacancy! 🏫' : 'New Tutor Job Posted! 💼',
        body: `${headline} (${subjectText}). Tap to view details and apply!`,
        data: { url: `/tutor-jobs?jobId=${job.id}`, job_post_id: job.id },
        is_read: false,
        created_at: new Date().toISOString(),
      }));

      for (let i = 0; i < inAppNotifs.length; i += 200) {
        await adminClient.from('notifications').insert(inAppNotifs.slice(i, i + 200));
      }

      await adminClient
        .from('tutor_job_publication_events')
        .update({ tutor_count: approvedUserIds.length })
        .eq('job_post_id', job.id)
        .eq('publication_epoch', epoch);
    }

    // Expo Push Broadcast
    const { data: tokens } = await adminClient.rpc('get_approved_tutor_push_tokens');
    const pushTokens = (tokens as { token: string; user_id: string }[] | null) || [];
    const expoMessages = pushTokens
      .filter((t) => t.token.startsWith('ExponentPushToken') || t.token.startsWith('ExpoPushToken'))
      .map((t) => ({
        to: t.token,
        sound: 'default',
        title: job.poster_type === 'company' ? 'New Company Tutor Vacancy' : 'New Tutor Job Available',
        body: `${headline} — ${subjectText}. Tap to view & apply.`,
        data: { type: 'tutor_job_posted', url: '/tutor-jobs', job_post_id: job.id },
      }));

    for (let i = 0; i < expoMessages.length; i += 100) {
      const chunk = expoMessages.slice(i, i + 100);
      await fetch(EXPO_PUSH_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(chunk),
      }).catch((err) => console.error('Expo push error:', err));
    }

    await adminClient
      .from('tutor_job_posts')
      .update({ notification_sent: true })
      .eq('id', job.id);

    return new Response(
      JSON.stringify({
        success: true,
        epoch,
        inAppNotified: approvedUserIds.length,
        pushNotified: expoMessages.length,
      }),
      { status: 200, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Internal server error' }),
      { status: 500, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }
    );
  }
});
