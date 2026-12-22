import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

const EXPO_PUSH_API = 'https://exp.host/--/api/v2/push/send';

export async function POST(req: NextRequest) {
  try {
    const authResult = await verifyAdminRequest(req);
    if (!authResult.authorized) {
      return authResult.errorResponse!;
    }

    const bodyJson = await req.json();
    const targetJobId = bodyJson.job_post_id || bodyJson.jobId;
    if (!targetJobId) {
      return NextResponse.json({ error: 'job_post_id is required' }, { status: 400 });
    }

    const supabase = getStrictAdminClient();

    // 1. Get the job post & claim idempotent publication epoch if available
    const { data: job, error: jobError } = await supabase
      .from('tutor_job_posts')
      .select('id, place, grade, subjects, posted_by, poster_type, vacancy_title, publication_epoch')
      .eq('id', targetJobId)
      .single();
    if (jobError || !job) {
      return NextResponse.json({ error: 'Job post not found' }, { status: 404 });
    }

    const epoch = Math.max(Number((job as any).publication_epoch || 1), 1);
    const { error: claimErr } = await supabase
      .from('tutor_job_publication_events')
      .insert({
        job_post_id: job.id,
        publication_epoch: epoch,
        dispatched_by: authResult.userId || null,
        tutor_count: 0,
      });

    if (claimErr?.code === '23505') {
      return NextResponse.json({ success: true, skipped: true, reason: 'Already notified for this publication epoch' });
    }

    // 2. Get all currently active (verified AND 999 ETB-paid AND non-suspended) tutor user IDs
    const { data: paidTutors, error: tutorsErr } = await supabase
      .from('tutors')
      .select('user_id, user:users!inner(is_suspended, is_archived)')
      .eq('is_verified', true)
      .eq('listing_payment_status', 'paid');

    if (tutorsErr) {
      console.error('Failed to query verified paid tutors:', tutorsErr);
    }

    const approvedUserIds = Array.from(
      new Set(
        (paidTutors || [])
          .filter((t: any) => !t.user?.is_suspended && !t.user?.is_archived)
          .map((t: any) => t.user_id)
          .filter(Boolean)
      )
    );

    // 3. Insert in-app notifications ONLY for verified + paid tutors with explicit deep link
    if (approvedUserIds.length > 0) {
      const subjectText = job.subjects && job.subjects.length > 0 ? job.subjects.join(', ') : 'Tutoring';
      const inAppNotifs = approvedUserIds.map(userId => ({
        user_id: userId,
        type: 'tutor_job_posted',
        title: 'New Tutor Job Posted!',
        body: `New job posted in ${job.place} for ${job.grade} (${subjectText}). Tap to view & apply!`,
        data: { url: '/tutor-jobs', job_post_id: job.id },
        is_read: false,
        created_at: new Date().toISOString(),
      }));

      for (let i = 0; i < inAppNotifs.length; i += 500) {
        const { error: notifError } = await supabase
          .from('notifications')
          .insert(inAppNotifs.slice(i, i + 500));
        if (notifError) console.error('Failed to insert in-app notifications:', notifError);
      }
    }

    if ((job as any).poster_type === 'company' && job.posted_by) {
      await supabase.from('notifications').insert({
        user_id: job.posted_by,
        type: 'company_vacancy_approved',
        title: 'Vacancy Approved & Published',
        body: `Your vacancy "${(job as any).vacancy_title || `${job.grade} — ${job.subjects?.[0] || 'Tutoring'}`}" is now live to verified tutors.`,
        data: { url: '/company-vacancies', job_post_id: job.id },
        is_read: false,
      });
    }

    // 4. Get push tokens strictly for verified, paid, active tutors
    const { data: tokens } = await supabase.rpc('get_approved_tutor_push_tokens');
    const pushTokens = (tokens as { token: string; user_id: string }[] | null) || [];

    // 5. Send Expo push notifications in batches of 100
    const expoMessages = pushTokens
      .filter(t => t.token.startsWith('ExponentPushToken') || t.token.startsWith('ExpoPushToken'))
      .map(t => ({
        to: t.token,
        sound: 'default',
        title: 'New Tutor Job Available',
        body: `A new job for ${job.grade} — ${job.subjects?.[0] || 'tutoring'} just posted. Tap to view.`,
        data: { type: 'tutor_job_posted', url: '/tutor-jobs', job_post_id: job.id },
      }));

    const EXPO_CHUNK_SIZE = 100;
    for (let i = 0; i < expoMessages.length; i += EXPO_CHUNK_SIZE) {
      const chunk = expoMessages.slice(i, i + EXPO_CHUNK_SIZE);
      try {
        const pushResponse = await fetch(EXPO_PUSH_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(chunk),
        });
        const pushResult = await pushResponse.json();
        if (!pushResponse.ok) {
          console.error('Expo push API error:', pushResult);
        }
      } catch (pushError) {
        console.error('Failed to send Expo push:', pushError);
      }
    }

    // 5. Mark notifications sent
    await supabase
      .from('tutor_job_posts')
      .update({ notification_sent: true })
      .eq('id', targetJobId);

    return NextResponse.json({
      success: true,
      notified_count: pushTokens.length,
    });
  } catch (e: any) {
    console.error('Notify new job error:', e);
    return NextResponse.json(
      { error: e.message || 'Internal server error' },
      { status: e.message?.includes('Authentication') ? 401 : 500 },
    );
  }
}
