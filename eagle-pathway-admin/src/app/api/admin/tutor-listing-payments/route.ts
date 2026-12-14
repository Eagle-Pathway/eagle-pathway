import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';
import { sendTutorApprovalEmail } from '@/lib/resend';

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const body = await req.json();
    const {
      tutorUserId,
      action = 'activate',
      method = 'telebirr',
      transactionId,
      notes,
    } = body as {
      tutorUserId?: string;
      action?: 'activate' | 'refund';
      method?: 'telebirr' | 'cbe';
      transactionId?: string;
      notes?: string;
    };

    if (!tutorUserId) {
      return NextResponse.json({ error: 'Missing tutorUserId.' }, { status: 400 });
    }

    const cleanMethod = method === 'cbe' ? 'cbe' : 'telebirr';
    const adminSupabase = getStrictAdminClient();

    const { data: rpcResult, error: rpcErr } = await adminSupabase.rpc('admin_process_fee_payment', {
      p_action: action === 'refund' ? 'refund' : 'approve',
      p_payment_type: 'tutor_listing',
      p_target_id: tutorUserId,
      p_method: cleanMethod,
      p_transaction_id: transactionId?.trim() || null,
      p_notes: notes?.trim() || null,
      p_admin_id: auth.userId,
    });

    if (rpcErr) {
      const statusCode = rpcErr.code === 'P0002' ? 404 : rpcErr.code === '22023' ? 400 : 500;
      return NextResponse.json({ error: rpcErr.message }, { status: statusCode });
    }

    const outcome = rpcResult?.outcome as string;

    if (action === 'refund') {
      return NextResponse.json({
        success: true,
        status: 'refunded',
        alreadyRefunded: outcome === 'already_refunded',
      });
    }

    if (outcome === 'already_active' || outcome === 'already_approved') {
      return NextResponse.json({
        success: true,
        alreadyPaid: true,
        message: 'Tutor listing is already paid and active.',
      });
    }

    // Best-effort approval email via Resend (only emitted once on transition to active)
    if (outcome === 'activated') {
      try {
        const { data: userProfile } = await adminSupabase
          .from('users')
          .select('email, full_name')
          .eq('id', tutorUserId)
          .single();
        if (userProfile?.email) {
          await sendTutorApprovalEmail({
            to: userProfile.email,
            fullName: userProfile.full_name || 'Tutor',
          });
        }
      } catch (emailErr) {
        console.error('[TutorListingFastActivate] Email dispatch error:', emailErr);
      }
    }

    return NextResponse.json({ success: true, status: 'paid' });
  } catch (err: any) {
    console.error('POST /api/admin/tutor-listing-payments error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to update tutor listing payment.' },
      { status: 500 }
    );
  }
}
