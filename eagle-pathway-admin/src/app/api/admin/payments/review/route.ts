import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';
import { sendTutorApprovalEmail } from '@/lib/resend';
import { TUTOR_LISTING_FEE_ETB } from '@eagle-pathway/shared';

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const body = await req.json();
    const { paymentId, action, notes } = body as {
      paymentId?: string;
      action?: 'approve' | 'reject' | 'refund';
      notes?: string;
    };

    if (!paymentId || !action || !['approve', 'reject', 'refund'].includes(action)) {
      return NextResponse.json(
        { error: 'Missing valid paymentId and action (approve, reject, or refund).' },
        { status: 400 }
      );
    }

    const adminSupabase = getStrictAdminClient();

    const { data: rpcResult, error: rpcErr } = await adminSupabase.rpc('admin_process_fee_payment', {
      p_action: action,
      p_payment_id: paymentId,
      p_notes: notes?.trim() || null,
      p_admin_id: auth.userId,
    });

    if (rpcErr) {
      const statusCode = rpcErr.code === 'P0002' ? 404 : rpcErr.code === '22023' ? 400 : 500;
      return NextResponse.json({ error: rpcErr.message }, { status: statusCode });
    }

    const outcome = rpcResult?.outcome as string;
    const paymentType = rpcResult?.paymentType as string | undefined;
    const targetUserId = rpcResult?.userId as string | undefined;

    if (outcome === 'already_active') {
      return NextResponse.json(
        {
          success: false,
          alreadyActive: true,
          error: 'Another approved payment has already activated this account or request.',
          ...rpcResult,
        },
        { status: 409 }
      );
    }

    // Dispatch downstream notifications / email strictly once on actual state transitions
    if (outcome === 'activated' && targetUserId) {
      if (paymentType === 'tutor_listing') {
        try {
          await adminSupabase
            .from('tutor_applications')
            .update({
              status: 'approved',
              rejection_reason: null,
              rejection_reason_category: null,
              reviewed_by: auth.userId,
              reviewed_at: new Date().toISOString(),
            })
            .eq('tutor_id', targetUserId)
            .neq('status', 'approved');

          const { data: userProfile } = await adminSupabase
            .from('users')
            .select('email, full_name')
            .eq('id', targetUserId)
            .single();
          if (userProfile?.email) {
            await sendTutorApprovalEmail({
              to: userProfile.email,
              fullName: userProfile.full_name || 'Tutor',
            });
          }
        } catch (emailErr) {
          console.error('[PaymentsReview] Approval email dispatch error:', emailErr);
        }
      } else if (paymentType !== 'job_post_fee' && paymentType !== 'company_listing') {
        await adminSupabase.from('notifications').insert({
          user_id: targetUserId,
          type: 'application_update',
          title: 'Payment Verified 100% ✅',
          body: 'Your payment receipt has been verified by the admin team. Your package is now active!',
          is_read: false,
        });
      }
    } else if (outcome === 'rejected' && targetUserId) {
      await adminSupabase.from('notifications').insert({
        user_id: targetUserId,
        type: paymentType === 'company_listing' ? 'company_listing_update' : 'application_update',
        title: 'Payment Verification Issue ⚠️',
        body:
          paymentType === 'tutor_listing'
            ? `Your ${TUTOR_LISTING_FEE_ETB} ETB tutor listing receipt could not be verified. Please check your details and retry on Tutor Activation.`
            : paymentType === 'company_listing'
            ? `Your ${TUTOR_LISTING_FEE_ETB} ETB company registration receipt could not be verified. Please review the reason and submit a clear receipt on Company Activation.`
            : paymentType === 'job_post_fee'
            ? `Your ${TUTOR_LISTING_FEE_ETB} ETB job request receipt could not be verified. Please check your details or send your screenshot on Telegram (@eagle_tutorials_services).`
            : 'Your payment receipt could not be verified. Please check your transaction details and re-submit.',
        data: paymentType === 'company_listing' ? { url: '/company-activation' } : {},
        is_read: false,
      });
    }

    return NextResponse.json({ success: true, ...rpcResult });
  } catch (err: any) {
    console.error('POST /api/admin/payments/review error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to review payment.' },
      { status: 500 }
    );
  }
}
