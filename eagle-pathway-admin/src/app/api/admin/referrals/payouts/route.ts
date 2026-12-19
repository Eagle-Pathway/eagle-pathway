import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

const ALLOWED_ACTIONS = ['approve', 'reject', 'mark_paid'] as const;
type PayoutAction = (typeof ALLOWED_ACTIONS)[number];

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

  const payoutId = typeof body?.payoutId === 'string' ? body.payoutId.trim() : '';
  const action = typeof body?.action === 'string' ? (body.action.trim() as PayoutAction) : '';
  const rawReference = body?.payoutReference;
  const rawNotes = body?.notes;

  if (!payoutId) {
    return NextResponse.json({ error: 'Payout request ID is required.' }, { status: 400 });
  }

  if (!ALLOWED_ACTIONS.includes(action as PayoutAction)) {
    return NextResponse.json(
      { error: 'Invalid action. Expected approve, reject, or mark_paid.' },
      { status: 400 }
    );
  }

  if (rawReference !== undefined && rawReference !== null && typeof rawReference !== 'string') {
    return NextResponse.json(
      { error: 'Telebirr payout reference must be a text value.' },
      { status: 400 }
    );
  }

  if (rawNotes !== undefined && rawNotes !== null && typeof rawNotes !== 'string') {
    return NextResponse.json({ error: 'Notes must be a text value.' }, { status: 400 });
  }

  const cleanReference = typeof rawReference === 'string' ? rawReference.trim() : '';
  const cleanNotes = typeof rawNotes === 'string' ? rawNotes.trim() : '';

  if (action === 'reject' && !cleanNotes) {
    return NextResponse.json(
      { error: 'Please provide a clear reason before rejecting this payout request.' },
      { status: 400 }
    );
  }

  try {
    const adminSupabase = getStrictAdminClient();

    const { data: rpcResult, error: rpcErr } = await adminSupabase.rpc(
      'admin_process_referral_payout',
      {
        p_payout_id: payoutId,
        p_action: action,
        p_payout_reference: cleanReference || null,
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
        { error: rpcErr.message || 'Unable to process referral payout request.' },
        { status: statusCode }
      );
    }

    return NextResponse.json({
      success: true,
      ...(rpcResult && typeof rpcResult === 'object' ? rpcResult : {}),
    });
  } catch (err: any) {
    console.error('POST /api/admin/referrals/payouts error:', err);
    return NextResponse.json(
      { error: 'Unable to process referral payout request right now.' },
      { status: 500 }
    );
  }
}
