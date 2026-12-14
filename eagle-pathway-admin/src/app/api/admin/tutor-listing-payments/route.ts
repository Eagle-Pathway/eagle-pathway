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
    const nowIso = new Date().toISOString();

    if (action === 'refund') {
      const { error: refundErr } = await adminSupabase
        .from('payments')
        .update({
          status: 'rejected',
          verification_status: 'rejected',
          admin_notes: `[REFUNDED] ${notes?.trim() || 'Tutor listing fee refunded by administrator.'}`,
          reviewed_by: auth.userId,
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('user_id', tutorUserId)
        .eq('payment_type', 'tutor_listing')
        .eq('status', 'approved');

      if (refundErr) {
        return NextResponse.json({ error: refundErr.message }, { status: 500 });
      }

      return NextResponse.json({ success: true, status: 'refunded' });
    }

    // Check if tutor is already paid
    const { data: tutorRow } = await adminSupabase
      .from('tutors')
      .select('id, listing_payment_status, is_verified')
      .eq('user_id', tutorUserId)
      .maybeSingle();

    if (tutorRow?.listing_payment_status === 'paid' && tutorRow?.is_verified) {
      return NextResponse.json({
        success: true,
        alreadyPaid: true,
        message: 'Tutor listing is already paid and active.',
      });
    }

    // Reuse pending tutor_listing payment if one exists; otherwise insert an auditable verified record
    const { data: pendingPay } = await adminSupabase
      .from('payments')
      .select('id')
      .eq('user_id', tutorUserId)
      .eq('payment_type', 'tutor_listing')
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const adminNote =
      notes?.trim() ||
      'Verified via Telegram (@eagle_tutorials_services) / Admin fast-activation.';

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
    } else {
      const txnRef =
        transactionId?.trim() ||
        `TG_FAST_${cleanMethod.toUpperCase()}_${Date.now()}_${tutorUserId.slice(0, 6)}`;

      const { error: insErr } = await adminSupabase.from('payments').insert({
        user_id: tutorUserId,
        payment_type: 'tutor_listing',
        method: cleanMethod,
        amount: TUTOR_LISTING_FEE_ETB,
        transaction_id: txnRef,
        status: 'approved',
        verification_status: 'verified',
        admin_notes: adminNote,
        reviewed_by: auth.userId,
        reviewed_at: nowIso,
        verified_at: nowIso,
      });

      if (insErr) {
        return NextResponse.json({ error: insErr.message }, { status: 500 });
      }
    }

    // Best-effort approval email via Resend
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

    return NextResponse.json({ success: true, status: 'paid' });
  } catch (err: any) {
    console.error('POST /api/admin/tutor-listing-payments error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to update tutor listing payment.' },
      { status: 500 }
    );
  }
}
