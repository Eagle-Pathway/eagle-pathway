import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest, getStrictAdminClient } from '@/lib/adminAuthGuard';

export async function POST(req: NextRequest) {
  const auth = await verifyAdminRequest(req);
  if (!auth.authorized) {
    return auth.errorResponse!;
  }

  try {
    const body = await req.json();
    const { companyUserId, action, method, transactionId, notes } = body as {
      companyUserId?: string;
      action?: 'approve' | 'refund';
      method?: 'telebirr' | 'cbe';
      transactionId?: string;
      notes?: string;
    };

    if (!companyUserId) {
      return NextResponse.json({ error: 'Missing companyUserId.' }, { status: 400 });
    }

    const adminSupabase = getStrictAdminClient();

    const { data: rpcResult, error: rpcErr } = await adminSupabase.rpc('admin_process_fee_payment', {
      p_action: action === 'refund' ? 'refund' : 'approve',
      p_payment_type: 'company_listing',
      p_target_id: companyUserId,
      p_method: method === 'cbe' ? 'cbe' : 'telebirr',
      p_transaction_id: transactionId?.trim() || null,
      p_notes: notes?.trim() || null,
      p_admin_id: auth.userId,
    });

    if (rpcErr) {
      const statusCode = rpcErr.code === 'P0002' ? 404 : rpcErr.code === '22023' ? 400 : 500;
      return NextResponse.json({ error: rpcErr.message }, { status: statusCode });
    }

    return NextResponse.json({
      success: true,
      result: rpcResult,
    });
  } catch (err: any) {
    console.error('POST /api/admin/companies/fee error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to process company listing fee.' },
      { status: 500 }
    );
  }
}
