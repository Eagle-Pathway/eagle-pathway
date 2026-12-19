import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

const BOOLEAN_FIELDS = [
  'qualify_tutor_listing',
  'qualify_company_listing',
  'qualify_parent_job_post',
  'require_profile_approval_for_tutor',
  'require_profile_approval_for_company',
  'require_admin_reward_approval',
  'is_active',
] as const;

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const defaultRewardEtb = Number(body?.default_reward_etb);
  const minWithdrawalEtb = Number(body?.min_withdrawal_etb);
  const minQualifyingPaymentEtb = Number(body?.min_qualifying_payment_etb);

  if (
    body?.default_reward_etb === undefined ||
    body?.default_reward_etb === null ||
    body?.default_reward_etb === '' ||
    !Number.isFinite(defaultRewardEtb) ||
    defaultRewardEtb < 0
  ) {
    return NextResponse.json(
      { error: 'Default reward must be 0 ETB or greater.' },
      { status: 400 }
    );
  }

  if (
    body?.min_withdrawal_etb === undefined ||
    body?.min_withdrawal_etb === null ||
    body?.min_withdrawal_etb === '' ||
    !Number.isFinite(minWithdrawalEtb) ||
    minWithdrawalEtb < 1
  ) {
    return NextResponse.json(
      { error: 'Minimum withdrawal threshold must be at least 1 ETB.' },
      { status: 400 }
    );
  }

  if (
    body?.min_qualifying_payment_etb === undefined ||
    body?.min_qualifying_payment_etb === null ||
    body?.min_qualifying_payment_etb === '' ||
    !Number.isFinite(minQualifyingPaymentEtb) ||
    minQualifyingPaymentEtb < 1
  ) {
    return NextResponse.json(
      { error: 'Minimum qualifying payment must be at least 1 ETB.' },
      { status: 400 }
    );
  }

  for (const field of BOOLEAN_FIELDS) {
    if (typeof body?.[field] !== 'boolean') {
      return NextResponse.json(
        { error: `Invalid or missing boolean flag: ${field}.` },
        { status: 400 }
      );
    }
  }

  try {
    const adminSupabase = getStrictAdminClient();

    const { data: rpcResult, error: rpcErr } = await adminSupabase.rpc(
      'admin_update_referral_settings',
      {
        p_default_reward_etb: defaultRewardEtb,
        p_min_withdrawal_etb: minWithdrawalEtb,
        p_min_qualifying_payment_etb: minQualifyingPaymentEtb,
        p_qualify_tutor_listing: body.qualify_tutor_listing as boolean,
        p_qualify_company_listing: body.qualify_company_listing as boolean,
        p_qualify_parent_job_post: body.qualify_parent_job_post as boolean,
        p_require_profile_approval_for_tutor: body.require_profile_approval_for_tutor as boolean,
        p_require_profile_approval_for_company: body.require_profile_approval_for_company as boolean,
        p_require_admin_reward_approval: body.require_admin_reward_approval as boolean,
        p_is_active: body.is_active as boolean,
        p_admin_id: auth.userId,
      }
    );

    if (rpcErr) {
      const statusCode =
        rpcErr.code === '22023' ? 400 : rpcErr.code === '42501' ? 403 : 500;
      return NextResponse.json(
        { error: rpcErr.message || 'Unable to update referral program settings.' },
        { status: statusCode }
      );
    }

    return NextResponse.json({
      success: true,
      settings: rpcResult,
    });
  } catch (err: any) {
    console.error('POST /api/admin/referrals/settings error:', err);
    return NextResponse.json(
      { error: 'Unable to update referral program settings right now.' },
      { status: 500 }
    );
  }
}
