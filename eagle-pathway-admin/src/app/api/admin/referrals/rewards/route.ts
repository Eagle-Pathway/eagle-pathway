import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

const ALLOWED_ACTIONS = ['approve', 'reject', 'reverse'] as const;
type RewardReviewAction = (typeof ALLOWED_ACTIONS)[number];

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

  const rewardId = typeof body?.rewardId === 'string' ? body.rewardId.trim() : '';
  const action = typeof body?.action === 'string' ? (body.action.trim() as RewardReviewAction) : '';
  const rawNotes = body?.notes;

  if (!rewardId) {
    return NextResponse.json({ error: 'Reward ID is required.' }, { status: 400 });
  }

  if (!ALLOWED_ACTIONS.includes(action as RewardReviewAction)) {
    return NextResponse.json(
      { error: 'Invalid action. Expected approve, reject, or reverse.' },
      { status: 400 }
    );
  }

  if (rawNotes !== undefined && rawNotes !== null && typeof rawNotes !== 'string') {
    return NextResponse.json({ error: 'Notes must be a text value.' }, { status: 400 });
  }

  const cleanNotes = typeof rawNotes === 'string' ? rawNotes.trim() : '';

  if ((action === 'reject' || action === 'reverse') && !cleanNotes) {
    return NextResponse.json(
      {
        error:
          action === 'reject'
            ? 'Please provide a clear reason before rejecting this reward.'
            : 'Please provide a clear reason before reversing this reward.',
      },
      { status: 400 }
    );
  }

  try {
    const adminSupabase = getStrictAdminClient();

    const { data: rpcResult, error: rpcErr } = await adminSupabase.rpc(
      'admin_review_referral_reward',
      {
        p_reward_id: rewardId,
        p_action: action,
        p_notes: cleanNotes || null,
        p_admin_id: auth.userId,
      }
    );

    if (rpcErr) {
      const statusCode =
        rpcErr.code === 'P0002'
          ? 404
          : rpcErr.code === '22023'
          ? 400
          : rpcErr.code === '42501'
          ? 403
          : 500;
      return NextResponse.json(
        { error: rpcErr.message || 'Unable to process referral reward action.' },
        { status: statusCode }
      );
    }

    return NextResponse.json({
      success: true,
      ...(rpcResult && typeof rpcResult === 'object' ? rpcResult : {}),
    });
  } catch (err: any) {
    console.error('POST /api/admin/referrals/rewards error:', err);
    return NextResponse.json(
      { error: 'Unable to process referral reward action right now.' },
      { status: 500 }
    );
  }
}
