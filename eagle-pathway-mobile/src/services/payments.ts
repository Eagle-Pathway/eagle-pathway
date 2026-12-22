import { supabase } from './supabase';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';

const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7;

/**
 * Computes a SHA-256 fingerprint hash of string/image content to prevent duplicate receipt re-uploading
 */
async function computeImageHash(str: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoder = new TextEncoder();
      const data = encoder.encode(str);
      const hashBuffer = await crypto.subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (e) {
    console.warn('crypto.subtle fallback:', e);
  }
  
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return `sha256_${Math.abs(hash)}_${str.length}`;
}

export const paymentsService = {
  async uploadReceiptProof(params: {
    userId: string;
    fileUri: string;
    fileName: string;
    pathPrefix?: string;
  }): Promise<{ filePath: string; signedUrl: string; receiptHash: string }> {
    const fileExt = params.fileName.split('.').pop() || 'png';
    const prefix = params.pathPrefix ? `${params.pathPrefix}_` : '';
    const filePath = `${params.userId}/${prefix}${Date.now()}.${fileExt}`;

    const base64 = await FileSystem.readAsStringAsync(params.fileUri, { encoding: 'base64' });
    const receiptHash = await computeImageHash(base64);

    const { error: uploadError } = await supabase.storage
      .from('receipts')
      .upload(filePath, decode(base64), {
        contentType: `image/${fileExt === 'png' ? 'png' : 'jpeg'}`,
        upsert: true,
      });

    if (uploadError) throw new Error('Failed to upload receipt image. ' + uploadError.message);

    const { data: signedData, error: signedError } = await supabase.storage
      .from('receipts')
      .createSignedUrl(filePath, SIGNED_URL_TTL_SECONDS);

    if (signedError) throw new Error('Failed to secure receipt preview. ' + signedError.message);

    return {
      filePath,
      signedUrl: signedData.signedUrl,
      receiptHash,
    };
  },

  async submitPaymentReceipt(params: {
    userId: string;
    referenceId?: string; // booking_id or application_id
    paymentType: 'scholarship_package' | 'tutor_booking' | 'tutor_listing' | 'job_post_fee';
    method: 'telebirr';
    amount: number;
    transactionId: string;
    fileUri?: string;
    fileName?: string;
  }) {
    let filePath: string | null = null;
    let signedUrl: string | null = null;
    let receiptHash: string | null = null;

    // 1. Upload screenshot if user attached an image asset & compute image fingerprint
    if (params.fileUri && params.fileName) {
      const uploaded = await this.uploadReceiptProof({
        userId: params.userId,
        fileUri: params.fileUri,
        fileName: params.fileName,
      });
      filePath = uploaded.filePath;
      signedUrl = uploaded.signedUrl;
      receiptHash = uploaded.receiptHash;
    }

    // 2. Insert the payment record into Supabase PostgreSQL (Enforcing Reference & Image Hash Uniqueness)
    const { data: paymentRecord, error } = await supabase
      .from('payments')
      .insert({
        user_id: params.userId,
        reference_id: params.referenceId,
        payment_type: params.paymentType,
        method: params.method,
        amount: params.amount,
        transaction_id: params.transactionId,
        receipt_path: filePath,
        receipt_url: signedUrl,
        receipt_hash: receiptHash,
        status: 'pending',
        verification_status: 'pending_verification',
      })
      .select()
      .single();

    if (error) {
      if (error.message.includes('idx_payments_receipt_hash')) {
        throw new Error('This exact receipt screenshot has already been submitted on Eagle Pathway. Please do not submit duplicate receipts.');
      }
      if (error.message.includes('idx_payments_one_active_tutor_listing')) {
        throw new Error('A tutor listing payment is already pending or completed for your account.');
      }
      if (error.message.includes('idx_payments_one_active_job_post')) {
        throw new Error('A job approval payment is already pending or completed for this request.');
      }
      if (error.message.includes('unique_provider_reference') || error.code === '23505') {
        throw new Error('This transaction reference ID has already been redeemed on Eagle Pathway.');
      }
      throw new Error(`Failed to submit payment record. ${error.message}`);
    }

    // All payments are manually verified by our team via Telegram (@eagle_tutorials_services) and Admin review.
    return {
      payment: paymentRecord,
      verification: {
        status: 'manual_review' as const,
        reason: 'Receipt saved! Please send your screenshot on Telegram (@eagle_tutorials_services) for manual verification and activation.',
      },
    };
  }
};
