import { describe, it, expect } from 'vitest';
import { parseReceiptText, assertReceiptValidity } from './receiptParser';

describe('receiptParser - Ethiopian Receipt Parsing & Telebirr Validation', () => {

  it('rejects CBE Mobile Light Theme receipts since platform payments are Telebirr-only', () => {
    const rawText = `
      Thank you Success
      Transaction Summary
      ETB 300,000.00 has been debited from Mintesinot Tesfaye ETB-7271 for Abebe Kebede ETB-0001 on Jul 23, 2026 11:09 AM with transaction ID: FT26204HMHYF. Reason: MB Transfer
    `;

    const parsed = parseReceiptText(rawText);
    expect(parsed.provider).toBe('cbe');
    expect(parsed.transactionId).toBe('FT26204HMHYF');
    expect(parsed.recipientName).toBe('Abebe Kebede');
    expect(parsed.recipientAccount).toBe('0001');
    expect(parsed.amount).toBe(300000);

    const assertion = assertReceiptValidity(parsed, 'telebirr', 999);
    expect(assertion.isValid).toBe(false);
    expect(assertion.status).toBe('rejected');
  });

  it('rejects Telebirr Receipt with Wrong Recipient (Mohammed)', () => {
    const rawText = `
      Successful
      Payment Method
      -6.00 (ETB)
      Transaction Time: 2026/08/11 12:26:17
      Transaction Type: Transfer Money
      Transaction To: Mohammed
      Transaction Number: DHB2P3E7LW
    `;

    const parsed = parseReceiptText(rawText);
    expect(parsed.provider).toBe('telebirr');
    expect(parsed.transactionId).toBe('DHB2P3E7LW');
    expect(parsed.recipientName).toBe('Mohammed');
    expect(parsed.amount).toBe(6);

    const assertion = assertReceiptValidity(parsed, 'telebirr', 999);
    expect(assertion.isValid).toBe(false);
    expect(assertion.status).toBe('rejected');
    expect(assertion.reason).toContain('Receipt recipient is "Mohammed"');
  });

  it('parses CBE Birr App Receipt with fictional recipient and rejects for Telebirr-only validation', () => {
    const rawText = `
      Transaction Details
      Thank you! Success
      ETB 2,000 debited from Chernet Woyessa for Abebe Kebede on 25 Jun 2026 with Transaction ID: DFP11GRSWJN via CBE Birr mobile app's Send Money (bs).
    `;

    const parsed = parseReceiptText(rawText);
    expect(parsed.provider).toBe('cbe');
    expect(parsed.transactionId).toBe('DFP11GRSWJN');
    expect(parsed.recipientName).toBe('Abebe Kebede');
    expect(parsed.amount).toBe(2000);

    const assertion = assertReceiptValidity(parsed, 'telebirr', 999);
    expect(assertion.isValid).toBe(false);
    expect(assertion.status).toBe('rejected');
  });

  it('rejects Telebirr Receipt with Insufficient Amount', () => {
    const rawText = `
      Successful
      Payment Method
      -50.00 (ETB)
      Transaction Time: 2026/08/14 17:22:55
      Transaction Type: Transfer Money
      Transaction To: Genene
      Transaction Number: DHE0RRRPZ1
    `;

    const parsed = parseReceiptText(rawText);
    expect(parsed.provider).toBe('telebirr');
    expect(parsed.transactionId).toBe('DHE0RRRPZ1');
    expect(parsed.recipientName).toBe('Genene');
    expect(parsed.amount).toBe(50);

    const assertion = assertReceiptValidity(parsed, 'telebirr', 999);
    expect(assertion.isValid).toBe(false);
    expect(assertion.status).toBe('rejected');
    expect(assertion.reason).toContain('Paid amount on receipt is ETB 50');
  });

  it('rejects empty or non-receipt text', () => {
    const parsed = parseReceiptText('Hello world');
    expect(parsed.isValidReceiptLayout).toBe(false);

    const assertion = assertReceiptValidity(parsed, 'telebirr', 999);
    expect(assertion.isValid).toBe(false);
    expect(assertion.status).toBe('rejected');
  });

  it('accepts Telebirr Receipt with Correct Recipient (Genene) and valid amount', () => {
    const rawText = `
      Successful
      Payment Method
      -10,000.00 (ETB)
      Transaction Time: 2026/08/14 17:22:55
      Transaction Type: Transfer Money
      Transaction To: Genene
      Transaction Number: DHE0RRRPZO
    `;

    const parsed = parseReceiptText(rawText);
    expect(parsed.provider).toBe('telebirr');
    expect(parsed.transactionId).toBe('DHE0RRRPZO');
    expect(parsed.recipientName).toBe('Genene');
    expect(parsed.amount).toBe(10000);

    const assertion = assertReceiptValidity(parsed, 'telebirr', 10000);
    expect(assertion.isValid).toBe(true);
    expect(assertion.status).toBe('verified');
  });

});
