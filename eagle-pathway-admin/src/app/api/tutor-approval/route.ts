import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';
import { sendTutorApprovalEmail, sendTutorRejectionEmail } from '@/lib/resend';

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAdminRequest(request);
    if (!authResult.authorized) {
      return authResult.errorResponse!;
    }

    const { userId, isVerified, userUpdates, reason, category } = await request.json();

    if (!userId) {
      return NextResponse.json({ error: 'Missing userId parameter' }, { status: 400 });
    }

    const adminSupabase = getStrictAdminClient();

    const { data: existingUser } = await adminSupabase
      .from('users')
      .select('role')
      .eq('id', userId)
      .maybeSingle();

    if (existingUser?.role === 'company' || existingUser?.role === 'parent') {
      return NextResponse.json(
        { error: 'Company and Parent accounts cannot be converted into Tutor accounts.' },
        { status: 400 }
      );
    }

    // Preserve custom pricing and enforce 999 ETB payment gate before allowing verification
    const { data: existingTutor } = await adminSupabase
      .from('tutors')
      .select('id, hourly_rate, is_verified, listing_payment_status')
      .eq('user_id', userId)
      .maybeSingle();

    if (isVerified && existingTutor?.listing_payment_status !== 'paid') {
      return NextResponse.json(
        {
          error:
            'Tutor has not paid the 999 ETB listing fee yet. Verify payment via Activate (999) or Finance before approving.',
        },
        { status: 400 }
      );
    }

    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    const wasAlreadyVerified = Boolean(existingTutor?.is_verified);

    if (isVerified && wasAlreadyVerified) {
      const { data: existingApp } = await adminSupabase
        .from('tutor_applications')
        .select('id, status')
        .eq('tutor_id', userId)
        .maybeSingle();

      if (!existingApp || existingApp.status === 'approved') {
        return NextResponse.json({ success: true, isVerified, unchanged: true });
      }
    }

    if (!isVerified && !wasAlreadyVerified) {
      const { data: existingApp } = await adminSupabase
        .from('tutor_applications')
        .select('id, status, rejection_reason')
        .eq('tutor_id', userId)
        .maybeSingle();

      if (
        existingApp?.status === 'rejected' &&
        (!cleanReason || existingApp?.rejection_reason === cleanReason)
      ) {
        return NextResponse.json({ success: true, isVerified, unchanged: true });
      }
    }

    let upsertErr = null;
    if (!existingTutor) {
      const res = await adminSupabase
        .from('tutors')
        .insert({
          user_id: userId,
          is_verified: isVerified,
        });
      upsertErr = res.error;
    } else if (existingTutor.is_verified !== isVerified) {
      const res = await adminSupabase
        .from('tutors')
        .update({ is_verified: isVerified })
        .eq('user_id', userId);
      upsertErr = res.error;
    }

    if (upsertErr) {
      console.error('Tutor approval API upsert error:', upsertErr);
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    const updatePayload: Record<string, any> = {
      status: isVerified ? 'approved' : 'rejected',
      reviewed_by: authResult.userId,
      reviewed_at: new Date().toISOString(),
    };
    if (isVerified) {
      updatePayload.rejection_reason = null;
      updatePayload.rejection_reason_category = null;
    } else {
      if (cleanReason) updatePayload.rejection_reason = cleanReason;
      if (typeof category === 'string' && category.trim()) {
        updatePayload.rejection_reason_category = category.trim();
      }
    }

    await adminSupabase
      .from('tutor_applications')
      .update(updatePayload)
      .eq('tutor_id', userId);

    const finalUserUpdates: Record<string, any> = {
      ...(userUpdates || {}),
      is_verified: isVerified,
    };
    if (isVerified && existingUser?.role === 'student') {
      finalUserUpdates.role = 'tutor';
      finalUserUpdates.active_role = 'tutor';
      finalUserUpdates.roles = ['tutor'];
    }

    await adminSupabase
      .from('users')
      .update(finalUserUpdates)
      .eq('id', userId);

    if (!(isVerified && wasAlreadyVerified)) {
      const notif = isVerified
        ? {
            user_id: userId,
            title: "Verification Approved! 🎉",
            body: 'Your tutor profile is now verified and live on Eagle Pathway. You can now apply for open tutoring jobs!',
            type: 'tutor_listing_activated',
            data: { url: '/tutor-jobs' },
            is_read: false,
          }
        : {
            user_id: userId,
            title: wasAlreadyVerified ? 'Verification Status Revoked ⚠️' : 'Tutor Application Not Approved ⚠️',
            body: cleanReason
              ? `Your tutor application was not approved. Reason: ${cleanReason}`
              : 'Your tutor verification status was not approved by an administrator. Contact @eagle_tutorials_services for review.',
            type: 'tutor_application_update',
            data: { url: '/tutor-activation' },
            is_read: false,
          };

      try {
        await adminSupabase.from('notifications').insert(notif);
      } catch {
        // Non-critical notification error
      }

      // Dispatch Resend Email Notification
      try {
        const { data: userProfile } = await adminSupabase
          .from('users')
          .select('email, full_name')
          .eq('id', userId)
          .single();

        if (userProfile?.email) {
          if (isVerified) {
            await sendTutorApprovalEmail({
              to: userProfile.email,
              fullName: userProfile.full_name || 'Tutor',
            });
          } else {
            await sendTutorRejectionEmail({
              to: userProfile.email,
              fullName: userProfile.full_name || 'Applicant',
              reason,
            });
          }
        }
      } catch (emailErr) {
        console.error('[TutorApproval] Non-fatal email dispatch error:', emailErr);
      }
    }

    return NextResponse.json({ success: true, isVerified });
  } catch (err: any) {
    console.error('Tutor approval API exception:', err);
    return NextResponse.json({ error: err.message || 'Internal Server Error' }, { status: 500 });
  }
}
