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
  async submitPaymentReceipt(params: {
    userId: string;
    referenceId?: string; // booking_id or application_id
    paymentType: 'scholarship_package' | 'tutor_booking' | 'tutor_listing';
    method: 'telebirr' | 'cbe';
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
      const fileExt = params.fileName.split('.').pop() || 'png';
      filePath = `${params.userId}/${Date.now()}.${fileExt}`;
      
      const base64 = await FileSystem.readAsStringAsync(params.fileUri, { encoding: 'base64' });
      receiptHash = await computeImageHash(base64);

      const { error: uploadError } = await supabase.storage
        .from('receipts')
        .upload(filePath, decode(base64), {
          contentType: `image/${fileExt === 'png' ? 'png' : 'jpeg'}`,
          upsert: true
        });

      if (uploadError) throw new Error('Failed to upload receipt image. ' + uploadError.message);

      const { data: signedData, error: signedError } = await supabase.storage
        .from('receipts')
        .createSignedUrl(filePath, SIGNED_URL_TTL_SECONDS);

      if (signedError) throw new Error('Failed to secure receipt preview. ' + signedError.message);
      signedUrl = signedData.signedUrl;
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
        verification_status: 'pending_verification'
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
      if (error.message.includes('unique_provider_reference') || error.code === '23505') {
        throw new Error('This transaction reference ID has already been redeemed on Eagle Pathway.');
      }
      throw new Error(`Failed to submit payment record. ${error.message}`);
    }

    // 3. Invoke Server-Side Supabase Edge Function to Verify against Bank Source of Truth
    try {
      const { data: verificationResult, error: funcError } = await supabase.functions.invoke('verify-payment', {
        body: {
          payment_id: paymentRecord.id,
          user_id: params.userId,
          payment_type: params.paymentType,
          method: params.method,
          transaction_id: params.transactionId,
          amount: params.amount,
          receipt_url: signedUrl,
          receipt_hash: receiptHash,
        }
      });

      if (!funcError && verificationResult) {
        return {
          payment: paymentRecord,
          verification: verificationResult as {
            status: 'verified' | 'manual_review' | 'rejected';
            reason: string;
            bankRecord?: any;
          }
        };
      }
    } catch (e) {
      console.warn('Edge function verification call fallback:', e);
    }
    
    return {
      payment: paymentRecord,
      verification: {
        status: 'manual_review' as const,
        reason: 'Receipt submitted successfully. Queued for fast admin verification.'
      }
    };
  }
};
