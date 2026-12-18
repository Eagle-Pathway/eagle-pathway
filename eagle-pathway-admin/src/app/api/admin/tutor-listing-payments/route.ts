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
      userUpdates,
    } = body as {
      tutorUserId?: string;
      action?: 'activate' | 'refund';
      method?: 'telebirr' | 'cbe';
      transactionId?: string;
      notes?: string;
      userUpdates?: Record<string, any>;
    };

    if (!tutorUserId) {
      return NextResponse.json({ error: 'Missing tutorUserId.' }, { status: 400 });
    }

    const cleanMethod = method === 'cbe' ? 'cbe' : 'telebirr';
    const adminSupabase = getStrictAdminClient();

    const { data: targetUserRow } = await adminSupabase
      .from('users')
      .select('role')
      .eq('id', tutorUserId)
      .maybeSingle();

    if (targetUserRow?.role === 'company' || targetUserRow?.role === 'parent') {
      return NextResponse.json(
        { error: 'Company and Parent accounts cannot be activated as Tutor listings.' },
        { status: 400 }
      );
    }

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

    // Sync role promotion ('student' -> 'tutor') & approved profile fields, plus send Resend email once
    if (outcome === 'activated') {
      try {
        const [{ data: userProfile }, { data: latestApp }] = await Promise.all([
          adminSupabase
            .from('users')
            .select('email, full_name, role, active_role, living_address, university_name, phone, telegram_username, cgpa')
            .eq('id', tutorUserId)
            .single(),
          adminSupabase
            .from('tutor_applications')
            .select('living_address, university_name, phone_number, telegram_username, cgpa')
            .eq('tutor_id', tutorUserId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

        if (userProfile) {
          const patch: Record<string, any> = {
            ...(userUpdates || {}),
            is_verified: true,
          };
          if (userProfile.role === 'student') {
            patch.role = 'tutor';
            patch.active_role = 'tutor';
            patch.roles = ['tutor'];
          }
          if (!patch.living_address && !userProfile.living_address && latestApp?.living_address) {
            patch.living_address = latestApp.living_address;
          }
          if (!patch.university_name && !userProfile.university_name && latestApp?.university_name) {
            patch.university_name = latestApp.university_name;
          }
          if (!patch.phone && !userProfile.phone && latestApp?.phone_number) {
            patch.phone = latestApp.phone_number;
          }
          if (!patch.telegram_username && !userProfile.telegram_username && latestApp?.telegram_username) {
            patch.telegram_username = String(latestApp.telegram_username).replace('@', '');
          }
          if (!patch.cgpa && !userProfile.cgpa && latestApp?.cgpa) {
            patch.cgpa = latestApp.cgpa;
          }

          await adminSupabase.from('users').update(patch).eq('id', tutorUserId);

          await adminSupabase
            .from('tutor_applications')
            .update({
              status: 'approved',
              rejection_reason: null,
              rejection_reason_category: null,
              reviewed_by: auth.userId,
              reviewed_at: new Date().toISOString(),
            })
            .eq('tutor_id', tutorUserId)
            .neq('status', 'approved');

          if (userProfile.email) {
            await sendTutorApprovalEmail({
              to: userProfile.email,
              fullName: userProfile.full_name || 'Tutor',
            });
          }
        }
      } catch (postActErr) {
        console.error('[TutorListingFastActivate] Post-activation sync/email error:', postActErr);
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
