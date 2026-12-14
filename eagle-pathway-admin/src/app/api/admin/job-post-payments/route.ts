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
      action = 'activate',
      method = 'telebirr',
      transactionId,
      notes,
      approveAndPublish = true,
    } = body as {
      jobPostId?: string;
      action?: 'activate' | 'refund';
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

    const { data: rpcResult, error: rpcErr } = await adminSupabase.rpc('admin_process_fee_payment', {
      p_action: action === 'refund' ? 'refund' : 'approve',
      p_payment_type: 'job_post_fee',
      p_target_id: jobPostId,
      p_method: cleanMethod,
      p_transaction_id: transactionId?.trim() || null,
      p_notes: notes?.trim() || null,
      p_admin_id: auth.userId,
    });

    if (rpcErr) {
      const statusCode = rpcErr.code === 'P0002' ? 404 : rpcErr.code === '22023' ? 400 : 500;
      return NextResponse.json({ error: rpcErr.message }, { status: statusCode });
    }

    if (action === 'refund') {
      return NextResponse.json({
        success: true,
        status: 'refunded',
        alreadyRefunded: rpcResult?.outcome === 'already_refunded',
      });
    }

    const wasAlreadyOpen = jobRow.status === 'open';
    if (approveAndPublish && !wasAlreadyOpen) {
      const { error: updJobErr } = await adminSupabase
        .from('tutor_job_posts')
        .update({
          status: 'open',
          verified_at: nowIso,
        })
        .eq('id', jobPostId);

      if (updJobErr) {
        return NextResponse.json({ error: updJobErr.message }, { status: 500 });
      }

      if (jobRow.posted_by) {
        await adminSupabase.from('notifications').insert({
          user_id: jobRow.posted_by,
          type: 'application_update',
          title: 'Tutor Request Approved & Published! 🎉',
          body: `Your ${JOB_POST_APPROVAL_FEE_ETB} ETB job request for Grade ${jobRow.grade} (${jobRow.place}) is now live for verified tutors.`,
          is_read: false,
        });
      }
    }

    return NextResponse.json({
      success: true,
      alreadyPaid: rpcResult?.outcome === 'already_active' || rpcResult?.outcome === 'already_approved',
      status: approveAndPublish ? 'open' : 'paid',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal error' }, { status: 500 });
  }
}
