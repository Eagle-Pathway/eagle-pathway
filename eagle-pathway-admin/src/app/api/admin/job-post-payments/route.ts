import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';
import { JOB_POST_APPROVAL_FEE_ETB } from '@eagle-pathway/shared';

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const body = await req.json();
    const {
      jobPostId,
      method = 'telebirr',
      transactionId,
      notes,
      approveAndPublish = true,
    } = body as {
      jobPostId?: string;
      method?: 'telebirr' | 'cbe';
      transactionId?: string;
      notes?: string;
      approveAndPublish?: boolean;
    };

    if (!jobPostId) {
      return NextResponse.json({ error: 'Missing jobPostId.' }, { status: 400 });
    }

    const cleanMethod = method === 'cbe' ? 'cbe' : 'telebirr';
    const adminSupabase = getStrictAdminClient();
    const nowIso = new Date().toISOString();

    const { data: jobRow, error: jobErr } = await adminSupabase
      .from('tutor_job_posts')
      .select('id, posted_by, grade, place, status, payment_status')
      .eq('id', jobPostId)
      .maybeSingle();

    if (jobErr || !jobRow) {
      return NextResponse.json({ error: 'Tutor job request not found.' }, { status: 404 });
    }

    const adminNote =
      notes?.trim() ||
      'Verified via Telegram (@eagle_tutorials_services) / Admin fast-approval.';

    let resolvedPaymentId: string | null = null;

    if (jobRow.payment_status !== 'paid') {
      const { data: pendingPay } = await adminSupabase
        .from('payments')
        .select('id')
        .eq('reference_id', jobPostId)
        .eq('payment_type', 'job_post_fee')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (pendingPay?.id) {
        const { error: updErr } = await adminSupabase
          .from('payments')
          .update({
            status: 'approved',
            verification_status: 'verified',
            method: cleanMethod,
            ...(transactionId?.trim() ? { transaction_id: transactionId.trim() } : {}),
            admin_notes: adminNote,
            reviewed_by: auth.userId,
            reviewed_at: nowIso,
            verified_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', pendingPay.id);

        if (updErr) {
          return NextResponse.json({ error: updErr.message }, { status: 500 });
        }
        resolvedPaymentId = pendingPay.id;
      } else {
        const payerUserId = jobRow.posted_by || auth.userId;
        const txnRef =
          transactionId?.trim() ||
          `TG_JOB_${cleanMethod.toUpperCase()}_${Date.now()}_${jobPostId.slice(0, 6)}`;

        const { data: insertedPay, error: insErr } = await adminSupabase
          .from('payments')
          .insert({
            user_id: payerUserId,
            reference_id: jobPostId,
            payment_type: 'job_post_fee',
            method: cleanMethod,
            amount: JOB_POST_APPROVAL_FEE_ETB,
            transaction_id: txnRef,
            status: 'approved',
            verification_status: 'verified',
            admin_notes: adminNote,
            reviewed_by: auth.userId,
            reviewed_at: nowIso,
            verified_at: nowIso,
            updated_at: nowIso,
          })
          .select('id')
          .single();

        if (insErr) {
          return NextResponse.json({ error: insErr.message }, { status: 500 });
        }
        resolvedPaymentId = insertedPay?.id || null;
      }
    }

    const jobUpdates: Record<string, any> = {
      payment_status: 'paid',
      paid_at: nowIso,
      ...(resolvedPaymentId ? { payment_id: resolvedPaymentId } : {}),
    };

    if (approveAndPublish) {
      jobUpdates.status = 'open';
      jobUpdates.verified_at = nowIso;
    }

    const { error: updJobErr } = await adminSupabase
      .from('tutor_job_posts')
      .update(jobUpdates)
      .eq('id', jobPostId);

    if (updJobErr) {
      return NextResponse.json({ error: updJobErr.message }, { status: 500 });
    }

    if (approveAndPublish && jobRow.posted_by) {
      await adminSupabase.from('notifications').insert({
        user_id: jobRow.posted_by,
        type: 'application_update',
        title: 'Tutor Request Approved & Published! 🎉',
        body: `Your ${JOB_POST_APPROVAL_FEE_ETB} ETB job request for Grade ${jobRow.grade} (${jobRow.place}) is now live for verified tutors.`,
        is_read: false,
      });
    }

    return NextResponse.json({
      success: true,
      status: approveAndPublish ? 'open' : 'paid',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal error' }, { status: 500 });
  }
}
