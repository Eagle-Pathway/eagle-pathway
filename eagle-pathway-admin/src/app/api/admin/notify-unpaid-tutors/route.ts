import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';
import { sendTutorActivationFeeEmail } from '@/lib/resend';
import { TUTOR_LISTING_FEE_ETB, EAGLE_OFFICIAL_PAYMENT_CHANNELS } from '@eagle-pathway/shared';

const EXPO_PUSH_API = 'https://exp.host/--/api/v2/push/send';

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const supabase = getStrictAdminClient();

    const [{ data: users, error: usersErr }, { data: tutors, error: tutorsErr }] = await Promise.all([
      supabase
        .from('users')
        .select('id, full_name, email, role, active_role, roles')
        .or('role.eq.tutor,active_role.eq.tutor,roles.cs.{tutor}')
        .neq('role', 'archived')
        .limit(2000),
      supabase
        .from('tutors')
        .select('user_id, listing_payment_status, is_verified')
        .limit(2000),
    ]);

    if (usersErr) return NextResponse.json({ error: usersErr.message }, { status: 500 });
    if (tutorsErr) return NextResponse.json({ error: tutorsErr.message }, { status: 500 });

    const tutorStatusByUserId = new Map(
      (tutors || []).map((t: any) => [t.user_id, t])
    );

    const unpaidTutors = (users || []).filter((u: any) => {
      const isTutorUser =
        u.role === 'tutor' ||
        u.active_role === 'tutor' ||
        (Array.isArray(u.roles) && u.roles.includes('tutor'));
      if (!isTutorUser) return false;

      const t = tutorStatusByUserId.get(u.id);
      if (!t) return true;
      return t.listing_payment_status !== 'paid' && t.listing_payment_status !== 'pending';
    });

    if (unpaidTutors.length === 0) {
      return NextResponse.json({
        success: true,
        unpaidCount: 0,
        notifiedCount: 0,
        pushCount: 0,
        emailedCount: 0,
        message: 'No unpaid tutors found to notify.',
      });
    }

    const title = `Activate Your Tutor Listing (${TUTOR_LISTING_FEE_ETB} ETB)`;
    const body = `Pay the one-time ${TUTOR_LISTING_FEE_ETB} ETB registration fee via Telebirr (${EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber}) and send your screenshot to ${EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle} on Telegram to unlock student tutoring jobs.`;
    const deepLinkUrl = '/tutor-activation';

    // 1. Insert in-app notifications in chunks
    let notifiedCount = 0;
    const inAppNotifs = unpaidTutors.map((u: any) => ({
      user_id: u.id,
      title,
      body,
      type: 'application_update',
      is_read: false,
      data: { url: deepLinkUrl, type: 'application_update' },
    }));

    for (let i = 0; i < inAppNotifs.length; i += 500) {
      const chunk = inAppNotifs.slice(i, i + 500);
      const { error: insErr } = await supabase.from('notifications').insert(chunk);
      if (!insErr) notifiedCount += chunk.length;
    }

    // 2. Dispatch Expo mobile push notifications (chunked by 200 IDs)
    const unpaidIds = unpaidTutors.map((u: any) => u.id);
    const pushRows: Array<{ token: string | null }> = [];
    for (let i = 0; i < unpaidIds.length; i += 200) {
      const { data: rows } = await supabase
        .from('push_tokens')
        .select('token')
        .in('user_id', unpaidIds.slice(i, i + 200));
      if (rows) pushRows.push(...rows);
    }

    const tokens: string[] = Array.from(
      new Set(
        (pushRows || [])
          .map((r: any) => r.token?.trim())
          .filter((t: any): t is string => Boolean(t) && (t.startsWith('ExponentPushToken') || t.startsWith('ExpoPushToken')))
      )
    );

    let pushCount = 0;
    for (let i = 0; i < tokens.length; i += 100) {
      const chunk = tokens.slice(i, i + 100).map((token) => ({
        to: token,
        sound: 'default',
        title,
        body,
        data: { url: deepLinkUrl },
      }));
      try {
        const pushRes = await fetch(EXPO_PUSH_API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(chunk),
        });
        if (pushRes.ok) pushCount += chunk.length;
      } catch {
        // Best-effort push batch
      }
    }

    // 3. Send Resend reminder emails in controlled batches
    const emailTargets = unpaidTutors.filter(
      (u: any) => typeof u.email === 'string' && u.email.includes('@')
    );
    let emailedCount = 0;
    for (let i = 0; i < emailTargets.length; i += 10) {
      const batch = emailTargets.slice(i, i + 10);
      const results = await Promise.allSettled(
        batch.map((u: any) =>
          sendTutorActivationFeeEmail({
            to: u.email,
            fullName: u.full_name || 'Tutor',
          })
        )
      );
      emailedCount += results.filter(
        (r) => r.status === 'fulfilled' && r.value?.success
      ).length;
    }

    return NextResponse.json({
      success: true,
      unpaidCount: unpaidTutors.length,
      notifiedCount,
      pushCount,
      emailedCount,
    });
  } catch (err: any) {
    console.error('POST /api/admin/notify-unpaid-tutors error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to notify unpaid tutors.' },
      { status: 500 }
    );
  }
}
