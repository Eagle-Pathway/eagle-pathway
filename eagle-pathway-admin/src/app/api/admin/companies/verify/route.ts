import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

type CompanyVerifyAction =
  | 'approve'
  | 'reject'
  | 'suspend'
  | 'reinstate'
  | 'toggle_direct_publish';

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const body = await req.json();
    const {
      companyId,
      action,
      reason,
      canDirectPublish,
    } = body as {
      companyId?: string;
      action?: CompanyVerifyAction;
      reason?: string;
      canDirectPublish?: boolean;
    };

    if (!companyId || !action) {
      return NextResponse.json({ error: 'Missing companyId or action.' }, { status: 400 });
    }

    const adminSupabase = getStrictAdminClient();
    const { data: company, error: fetchErr } = await adminSupabase
      .from('companies')
      .select('*')
      .eq('id', companyId)
      .maybeSingle();

    if (fetchErr || !company) {
      return NextResponse.json({ error: 'Company profile not found.' }, { status: 404 });
    }

    const cleanReason = reason?.trim() || null;
    const nowIso = new Date().toISOString();

    if (action === 'toggle_direct_publish') {
      const nextFlag = typeof canDirectPublish === 'boolean' ? canDirectPublish : !company.can_direct_publish;
      const { error: updErr } = await adminSupabase
        .from('companies')
        .update({ can_direct_publish: nextFlag, updated_at: nowIso })
        .eq('id', companyId);
      if (updErr) throw updErr;

      await adminSupabase.from('company_audit_logs').insert({
        company_id: companyId,
        actor_user_id: auth.userId,
        action: nextFlag ? 'direct_publish_enabled' : 'direct_publish_disabled',
        reason: cleanReason || (nextFlag ? 'Trusted organization granted direct vacancy publishing.' : 'Direct vacancy publishing disabled by administrator.'),
        metadata: { previous: company.can_direct_publish, next: nextFlag },
      });

      return NextResponse.json({ success: true, can_direct_publish: nextFlag });
    }

    if ((action === 'reject' || action === 'suspend') && !cleanReason) {
      return NextResponse.json(
        { error: 'Please provide a clear reason for rejecting or suspending this company.' },
        { status: 400 }
      );
    }

    if (action === 'approve' || action === 'reinstate') {
      // STRICT DECOUPLING: Admin approves ONLY profile verification; NEVER modifies listing_payment_status.
      const { error: updErr } = await adminSupabase
        .from('companies')
        .update({
          verification_status: 'approved',
          is_verified: true,
          verified_by: auth.userId,
          verified_at: nowIso,
          admin_notes: cleanReason,
          updated_at: nowIso,
        })
        .eq('id', companyId);

      if (updErr) throw updErr;

      const auditAction =
        company.verification_status === 'suspended' || action === 'reinstate'
          ? 'profile_reinstated'
          : 'profile_approved';

      await adminSupabase.from('company_audit_logs').insert({
        company_id: companyId,
        actor_user_id: auth.userId,
        action: auditAction,
        reason: cleanReason || 'Organization profile manually verified by administrator.',
        metadata: { listing_payment_status: company.listing_payment_status },
      });

      // Atomic check: triggers single 'company_listing_activated' only if payment is ALSO 'paid'
      const { data: activatedNow } = await adminSupabase.rpc('maybe_notify_company_activated', {
        p_company_user_id: company.user_id,
      });

      if (!activatedNow) {
        await adminSupabase.from('notifications').insert({
          user_id: company.user_id,
          type: 'company_listing_update',
          title:
            company.listing_payment_status === 'paid'
              ? 'Company Profile Re-Verified ✅'
              : 'Company Profile Approved! Next Step: 999 ETB Fee',
          body:
            company.listing_payment_status === 'paid'
              ? 'Your updated company profile is approved and active again.'
              : 'Your organization profile is approved! Complete your one-time 999 ETB registration fee on Company Activation to unlock vacancy publishing.',
          data: {
            url: company.listing_payment_status === 'paid' ? '/company-vacancies' : '/company-activation',
            company_id: companyId,
          },
          is_read: false,
        });
      }

      return NextResponse.json({
        success: true,
        verification_status: 'approved',
        listing_payment_status: company.listing_payment_status,
        activatedNow: Boolean(activatedNow),
      });
    }

    if (action === 'reject' || action === 'suspend') {
      const nextStatus = action === 'reject' ? 'rejected' : 'suspended';
      const { error: updErr } = await adminSupabase
        .from('companies')
        .update({
          verification_status: nextStatus,
          is_verified: false,
          admin_notes: cleanReason,
          updated_at: nowIso,
        })
        .eq('id', companyId);

      if (updErr) throw updErr;

      await adminSupabase.from('company_audit_logs').insert({
        company_id: companyId,
        actor_user_id: auth.userId,
        action: action === 'reject' ? 'profile_rejected' : 'profile_suspended',
        reason: cleanReason,
        metadata: { previous_status: company.verification_status, listing_payment_status: company.listing_payment_status },
      });

      await adminSupabase.from('notifications').insert({
        user_id: company.user_id,
        type: 'company_listing_update',
        title: action === 'reject' ? 'Company Profile Needs Attention ⚠️' : 'Company Account Suspended ⚠️',
        body:
          action === 'reject'
            ? `Your company verification could not be approved: ${cleanReason}. Update your profile and contact @eagle_tutorials_services.`
            : `Your company access has been suspended: ${cleanReason}. Active vacancies are hidden until resolved.`,
        data: { url: '/company-profile', company_id: companyId },
        is_read: false,
      });

      return NextResponse.json({ success: true, verification_status: nextStatus });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err: any) {
    console.error('POST /api/admin/companies/verify error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to update company verification.' },
      { status: 500 }
    );
  }
}
