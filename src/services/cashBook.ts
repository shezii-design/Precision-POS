import {
  CashBookEntry,
  CashChannel,
  CustomerLedgerEntry,
  CustomerReturn,
  Expense,
  GlobalPricingSettings,
  LoanAccountSummary,
  Purchase,
  RoznamchaClassification,
  RoznamchaSummary,
  Sale,
  SupplierTargetAndCapMetrics,
  UnifiedRoznamchaRow,
  Vendor,
  VendorLedgerEntry,
  VendorReturn,
} from '../types';
import { addFinancial, roundCurrency, safeFinancialNumber, subtractFinancial } from './financialMath';
import { isMatchingSaleId, isUnpaidCreditSaleForReturn } from './storage';

/**
 * Resolves whether a payment method affects the Physical Cash Drawer or Bank Account.
 */
export function resolveCashChannel(method?: string, explicitChannel?: CashChannel): CashChannel {
  if (explicitChannel === 'cash_drawer' || explicitChannel === 'bank') {
    return explicitChannel;
  }
  const m = (method || '').toLowerCase();
  if (
    m.includes('bank') ||
    m.includes('raast') ||
    m.includes('online') ||
    m.includes('cheque') ||
    m.includes('transfer') ||
    m.includes('jazzcash') ||
    m.includes('easypaisa') ||
    m.includes('card')
  ) {
    return 'bank';
  }
  return 'cash_drawer';
}

export function parseJournalTimestamp(dateStr?: string): number {
  if (!dateStr) return 0;
  const trimmed = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T12:00:00`).getTime();
  }
  const ms = new Date(trimmed).getTime();
  return isNaN(ms) ? 0 : ms;
}

export function extractJournalCalendarDate(dateStr?: string): string {
  if (!dateStr) return new Date().toISOString().split('T')[0];
  const m = String(dateStr).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return new Date().toISOString().split('T')[0];
  const y = d.getFullYear();
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${mon}-${day}`;
}

export interface BuildRoznamchaInput {
  sales: Sale[];
  customerReturns: CustomerReturn[];
  vendorReturns: VendorReturn[];
  expenses: Expense[];
  purchases: Purchase[];
  customerLedger: CustomerLedgerEntry[];
  vendorLedger: VendorLedgerEntry[];
  cashBookEntries: CashBookEntry[];
}

/**
 * SINGLE SOURCE OF TRUTH FOR MONEY MOVEMENT
 * Compiles every rupee flowing in, out, or moving between Cash Drawer & Bank across the entire ERP
 * without double-counting and without letting personal/loan/transfer money pollute P&L profit.
 */
export function buildRoznamchaJournal(input: BuildRoznamchaInput): UnifiedRoznamchaRow[] {
  const {
    sales = [],
    customerReturns = [],
    vendorReturns = [],
    expenses = [],
    purchases = [],
    customerLedger = [],
    vendorLedger = [],
    cashBookEntries = [],
  } = input;

  // Track which voided source documents actually have an explicit void_reversal entry in cashBookEntries
  const reversedSourceKeys = new Set<string>();
  for (const cb of cashBookEntries) {
    if (cb.entryType === 'void_reversal' && !cb.isVoided) {
      if (cb.reversesId) reversedSourceKeys.add(cb.reversesId);
      if (cb.sourceEntityId) reversedSourceKeys.add(cb.sourceEntityId);
    }
  }

  const shouldIncludeVoidedSource = (id: string, isVoided?: boolean, isReversal?: boolean): boolean => {
    if (isReversal) return true;
    if (!isVoided) return true;
    // Only keep historical cash impact for voided doc if a matching void_reversal offsets it,
    // preserving historical daily closing accuracy while netting active balance to 0.
    return reversedSourceKeys.has(id);
  };

  interface RawRow {
    id: string;
    date: string;
    calendarDate: string;
    timestamp: string;
    sortTime: number;
    entryNumber: string;
    sourceModule: UnifiedRoznamchaRow['sourceModule'];
    sourceId: string;
    entryType: string;
    entryTypeLabel: string;
    classification: RoznamchaClassification;
    affectsProfit: boolean;
    isVoided: boolean;
    isReversal: boolean;
    reversesId?: string;
    voidReason?: string;
    party: string;
    partyName: string;
    method: string;
    paymentMethod: string;
    channel: CashChannel | 'split';
    title: string;
    description: string;
    details: string;
    notes?: string;
    refNumber: string;
    cashIn: number;
    cashOut: number;
    inflow: number;
    outflow: number;
    drawerDelta: number;
    bankDelta: number;
    totalDelta: number;
    rawObject?: any;
  }

  const rows: RawRow[] = [];

  const pushCashRow = (
    base: Omit<
      RawRow,
      | 'totalDelta'
      | 'drawerDelta'
      | 'bankDelta'
      | 'sortTime'
      | 'calendarDate'
      | 'timestamp'
      | 'entryType'
      | 'partyName'
      | 'paymentMethod'
      | 'description'
      | 'inflow'
      | 'outflow'
    > & {
      drawerDelta?: number;
      bankDelta?: number;
      entryType?: string;
      notes?: string;
    }
  ) => {
    const channel = base.channel === 'split' ? 'cash_drawer' : resolveCashChannel(base.method, base.channel);
    let drawerDelta = base.drawerDelta;
    let bankDelta = base.bankDelta;

    if (drawerDelta === undefined && bankDelta === undefined) {
      const net = subtractFinancial(base.cashIn, base.cashOut);
      if (channel === 'bank') {
        drawerDelta = 0;
        bankDelta = net;
      } else {
        drawerDelta = net;
        bankDelta = 0;
      }
    } else {
      drawerDelta = roundCurrency(drawerDelta || 0);
      bankDelta = roundCurrency(bankDelta || 0);
    }

    const totalDelta = roundCurrency(addFinancial(drawerDelta, bankDelta));
    const calendarDate = extractJournalCalendarDate(base.date);
    rows.push({
      ...base,
      calendarDate,
      timestamp: base.date,
      sortTime: parseJournalTimestamp(base.date),
      entryType: base.entryType || base.entryTypeLabel,
      partyName: base.party,
      paymentMethod: base.method,
      description: base.title + (base.details ? ` — ${base.details}` : ''),
      inflow: base.cashIn,
      outflow: base.cashOut,
      drawerDelta,
      bankDelta,
      totalDelta,
    });
  };

  // 1. Sales (Direct Checkout Counter Cash Receipts)
  for (const s of sales) {
    if (s.isReversal) continue;
    if (!shouldIncludeVoidedSource(s.id, s.isVoided, s.isReversal)) continue;

    const netReceived = Math.max(0, subtractFinancial(safeFinancialNumber(s.amountReceived, 0), safeFinancialNumber(s.changeGiven, 0)));
    if (netReceived <= 0) continue;

    // Subtract direct customer ledger payments linked to this sale (counted individually below)
    const directPaidCust = customerLedger
      .filter(
        ce =>
          !ce.isVoided &&
          !ce.isReversal &&
          (ce.referenceId === s.id || ce.billNumber === s.id) &&
          (ce.type === 'payment_received' || (ce.type as string) === 'credit') &&
          !ce.id?.startsWith('cleg-pay-') &&
          !ce.id?.startsWith('CLE-CR-') &&
          !ce.id?.startsWith('CLE-VR-')
      )
      .reduce((acc, ce) => addFinancial(acc, safeFinancialNumber(ce.amount ?? ce.credit, 0)), 0);

    const directPaidVend = vendorLedger
      .filter(
        ve =>
          !ve.isVoided &&
          !ve.isReversal &&
          (ve.referenceId === s.id || ve.billNumber === s.id) &&
          (ve.type === 'cash_received' || (ve.type as string) === 'credit') &&
          !ve.id?.startsWith('VLE-CR-') &&
          !ve.id?.startsWith('VLE-VR-')
      )
      .reduce((acc, ve) => addFinancial(acc, safeFinancialNumber(ve.amount ?? ve.credit, 0)), 0);

    const checkoutCash = Math.max(0, roundCurrency(subtractFinancial(netReceived, addFinancial(directPaidCust, directPaidVend))));
    if (checkoutCash > 0) {
      const method = s.paymentMethod && s.paymentMethod.toLowerCase() !== 'credit' ? s.paymentMethod : 'Cash';
      const channel = resolveCashChannel(method);
      pushCashRow({
        id: `cash-sale-${s.id}`,
        date: s.date || s.createdAt || '',
        entryNumber: s.id,
        sourceModule: 'sale',
        sourceId: s.id,
        entryType: 'sale_receipt',
        entryTypeLabel: 'Sale Receipt',
        classification: 'business',
        affectsProfit: true,
        isVoided: Boolean(s.isVoided),
        isReversal: false,
        voidReason: s.voidReason,
        party: s.customerName || 'Walk-in Customer',
        method,
        channel,
        title: `Sale Invoice #${s.id}`,
        details: `${s.items?.length || 0} item(s) • ${s.paymentType === 'partial' ? 'Partial Counter Cash' : 'Full Counter Cash'}`,
        notes: s.notes,
        refNumber: s.id,
        cashIn: checkoutCash,
        cashOut: 0,
        rawObject: s,
      });
    }
  }

  // 2. Customer Ledger Recoveries (credit recovery / advance received / refund payouts)
  for (const ce of customerLedger) {
    if (ce.id?.startsWith('CLE-OPEN-') || ce.type === 'opening_balance') continue;
    if (ce.id?.startsWith('CLE-CR-') && !ce.id?.includes('PAY')) continue;
    if (ce.id?.startsWith('CLE-VR-')) continue;
    if (ce.isReversal) continue;
    if (!shouldIncludeVoidedSource(ce.id, ce.isVoided, ce.isReversal)) continue;

    if (ce.id?.startsWith('cleg-pay-') && ce.referenceId) {
      const matchedSale = sales.find(s => isMatchingSaleId(s, ce.referenceId));
      if (matchedSale) {
        const netSaleRec = Math.max(0, subtractFinancial(matchedSale.amountReceived || 0, matchedSale.changeGiven || 0));
        if (netSaleRec > 0) continue; // already accounted for by sale counter cash
      }
    }

    const eType = (ce.type as string) === 'credit' ? 'payment_received' : ce.type;
    const method = ce.paymentMethod || 'Cash';
    const channel = resolveCashChannel(method);

    if (eType === 'payment_received') {
      const amt = safeFinancialNumber(ce.amount ?? ce.credit, 0);
      if (amt > 0) {
        pushCashRow({
          id: `cash-cle-${ce.id}`,
          date: ce.date || ce.createdAt || '',
          entryNumber: ce.receiptNumber || ce.id,
          sourceModule: 'customer_ledger',
          sourceId: ce.id,
          entryType: 'customer_recovery',
          entryTypeLabel: 'Customer Recovery',
          classification: 'business',
          affectsProfit: true,
          isVoided: Boolean(ce.isVoided),
          isReversal: false,
          voidReason: ce.voidReason,
          party: ce.customerName || 'Customer Account',
          method,
          channel,
          title: `Payment Received (${ce.entryCode || 'Khata'})`,
          details: ce.description || (ce.billNumber ? `Against ${ce.billNumber}` : 'Customer account payment'),
          notes: ce.notes,
          refNumber: ce.billNumber || ce.receiptNumber || ce.id,
          cashIn: amt,
          cashOut: 0,
          rawObject: ce,
        });
      }
    } else if (eType === 'cash_refund') {
      if (ce.id?.startsWith('CLE-CR-PAY-')) continue;
      const amt = safeFinancialNumber(ce.amount ?? ce.debit, 0);
      if (amt > 0) {
        pushCashRow({
          id: `cash-cle-ref-${ce.id}`,
          date: ce.date || ce.createdAt || '',
          entryNumber: ce.id,
          sourceModule: 'customer_ledger',
          sourceId: ce.id,
          entryType: 'customer_refund',
          entryTypeLabel: 'Customer Refund',
          classification: 'business',
          affectsProfit: true,
          isVoided: Boolean(ce.isVoided),
          isReversal: false,
          voidReason: ce.voidReason,
          party: ce.customerName || 'Customer',
          method,
          channel,
          title: `Cash Refund Paid (${ce.entryCode || 'Refund'})`,
          details: ce.description || 'Refund disbursement',
          notes: ce.notes,
          refNumber: ce.billNumber || ce.id,
          cashIn: 0,
          cashOut: amt,
          rawObject: ce,
        });
      }
    }
  }

  // 3. Customer Sales Returns (Actual Cash / Bank Refunds Paid Back)
  for (const cr of customerReturns) {
    if (cr.isReversal) continue;
    if (!shouldIncludeVoidedSource(cr.id, cr.isVoided, cr.isReversal)) continue;

    const isCashSettled =
      cr.refundMethod === 'cash_refund' ||
      cr.refundMethod === 'bank_refund' ||
      (cr as any).refundMethod === 'cash';

    if (isCashSettled && !isUnpaidCreditSaleForReturn(cr, sales, customerLedger, vendorLedger)) {
      const amt = safeFinancialNumber(cr.totalRefundAmount ?? cr.subtotal, 0);
      if (amt > 0) {
        const method = cr.refundMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash';
        const channel = resolveCashChannel(method);
        pushCashRow({
          id: `cash-cr-${cr.id}`,
          date: cr.date || cr.createdAt || '',
          entryNumber: cr.returnNumber || cr.id,
          sourceModule: 'customer_return',
          sourceId: cr.id,
          entryType: 'sales_return_refund',
          entryTypeLabel: 'Sales Return Refund',
          classification: 'business',
          affectsProfit: true,
          isVoided: Boolean(cr.isVoided),
          isReversal: false,
          voidReason: cr.voidReason,
          party: cr.customerName || 'Customer',
          method,
          channel,
          title: `Return Refund #${cr.returnNumber}`,
          details: `${cr.items?.length || 0} item(s) returned${cr.saleId ? ` • Invoice ${cr.saleId}` : ''}`,
          notes: cr.notes,
          refNumber: cr.returnNumber || cr.id,
          cashIn: 0,
          cashOut: amt,
          rawObject: cr,
        });
      }
    }
  }

  // 4. Vendor Purchase Returns (Cash/Bank Refunds Received from Suppliers)
  for (const vr of vendorReturns) {
    if (vr.isReversal) continue;
    if (!shouldIncludeVoidedSource(vr.id, vr.isVoided, vr.isReversal)) continue;

    const isCashSettled =
      vr.settlementMethod === 'cash_refund' ||
      vr.settlementMethod === 'bank_refund' ||
      (vr as any).settlementMethod === 'cash';

    if (isCashSettled) {
      const amt = safeFinancialNumber(vr.totalAmount, 0);
      if (amt > 0) {
        const method = vr.settlementMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash';
        const channel = resolveCashChannel(method);
        pushCashRow({
          id: `cash-vr-${vr.id}`,
          date: vr.date || vr.createdAt || '',
          entryNumber: vr.returnNumber || vr.id,
          sourceModule: 'vendor_return',
          sourceId: vr.id,
          entryType: 'vendor_return_refund',
          entryTypeLabel: 'Supplier Return Refund',
          classification: 'business',
          affectsProfit: true,
          isVoided: Boolean(vr.isVoided),
          isReversal: false,
          voidReason: vr.voidReason,
          party: vr.vendorName || 'Supplier',
          method,
          channel,
          title: `Vendor Return Refund #${vr.returnNumber}`,
          details: `${vr.items?.length || 0} item(s)${vr.purchaseId ? ` • Bill ${vr.purchaseId}` : ''}`,
          notes: vr.notes,
          refNumber: vr.returnNumber || vr.id,
          cashIn: amt,
          cashOut: 0,
          rawObject: vr,
        });
      }
    }
  }

  // 5. Operating Expenses (Business OPEX)
  for (const e of expenses) {
    if (e.isReversal) continue;
    if (!shouldIncludeVoidedSource(e.id, e.isVoided, e.isReversal)) continue;
    const amt = safeFinancialNumber(e.amount, 0);
    if (amt > 0) {
      const method = e.paymentMethod || 'Cash';
      const channel = resolveCashChannel(method);
      pushCashRow({
        id: `cash-exp-${e.id}`,
        date: e.date || e.createdAt || '',
        entryNumber: e.expenseNumber || e.id,
        sourceModule: 'expense',
        sourceId: e.id,
        entryType: 'operating_expense',
        entryTypeLabel: 'Operating Expense',
        classification: 'business',
        affectsProfit: true,
        isVoided: Boolean(e.isVoided),
        isReversal: false,
        voidReason: e.voidReason,
        party: e.paidTo || e.category,
        method,
        channel,
        title: `${e.title} (${e.category})`,
        details: e.notes || `Shop Operating Expense #${e.expenseNumber}`,
        notes: e.notes,
        refNumber: e.expenseNumber || e.id,
        cashIn: 0,
        cashOut: amt,
        rawObject: e,
      });
    }
  }

  // 6. Purchases (Upfront Cash/Bank Payments not duplicated in Vendor Ledger)
  for (const p of purchases) {
    if (p.isReversal) continue;
    if (!shouldIncludeVoidedSource(p.id, p.isVoided, p.isReversal)) continue;
    const rawPaid = safeFinancialNumber(p.amountPaid, 0);
    if (rawPaid <= 0) continue;

    const directVendPaid = vendorLedger
      .filter(
        ve =>
          !ve.isVoided &&
          !ve.isReversal &&
          (ve.referenceId === p.id ||
            ve.id === `CSH-PUR-${p.id}` ||
            (p.billNumber && ve.billNumber === p.billNumber)) &&
          (ve.type === 'cash_sent' || (ve.type as string) === 'debit')
      )
      .reduce((acc, ve) => addFinancial(acc, safeFinancialNumber(ve.amount ?? ve.debit, 0)), 0);

    const checkoutPaid = Math.max(0, roundCurrency(subtractFinancial(rawPaid, directVendPaid)));
    if (checkoutPaid > 0) {
      const method = p.paymentMethod || 'Cash';
      const channel = resolveCashChannel(method);
      pushCashRow({
        id: `cash-pur-${p.id}`,
        date: p.date || p.createdAt || '',
        entryNumber: p.billNumber || p.id,
        sourceModule: 'purchase',
        sourceId: p.id,
        entryType: 'purchase_payment',
        entryTypeLabel: 'Purchase Payment',
        classification: 'business',
        affectsProfit: false,
        isVoided: Boolean(p.isVoided),
        isReversal: false,
        voidReason: p.voidReason,
        party: p.vendorName || 'Supplier',
        method,
        channel,
        title: `Stock Purchase Bill #${p.billNumber || p.id}`,
        details: `${p.items?.length || 0} item(s) • Cash/Bank Paid on Bill`,
        notes: p.notes,
        refNumber: p.billNumber || p.id,
        cashIn: 0,
        cashOut: checkoutPaid,
        rawObject: p,
      });
    }
  }

  // 7. Vendor Ledger (Supplier Paybacks & Cash Received from Suppliers)
  for (const ve of vendorLedger) {
    if (ve.type === 'opening_balance' || ve.type === 'purchase' || ve.type === 'adjustment') continue;
    if (ve.id?.startsWith('VLE-CR-PAY-') || ve.id?.startsWith('VLE-VR-')) continue;
    if (ve.isReversal) continue;
    if (!shouldIncludeVoidedSource(ve.id, ve.isVoided, ve.isReversal)) continue;

    const eType = (ve.type as string) === 'debit' ? 'cash_sent' : (ve.type as string) === 'credit' ? 'cash_received' : ve.type;
    const method = ve.paymentMethod || 'Cash';
    const channel = resolveCashChannel(method);

    if (eType === 'cash_sent') {
      const amt = safeFinancialNumber(ve.amount ?? ve.debit, 0);
      if (amt > 0) {
        pushCashRow({
          id: `cash-vle-out-${ve.id}`,
          date: ve.date || ve.createdAt || '',
          entryNumber: ve.receiptNumber || ve.billNumber || ve.id,
          sourceModule: 'vendor_ledger',
          sourceId: ve.id,
          entryType: 'supplier_payback',
          entryTypeLabel: 'Supplier Payback',
          classification: 'business',
          affectsProfit: false,
          isVoided: Boolean(ve.isVoided),
          isReversal: false,
          voidReason: ve.voidReason,
          party: ve.vendorName || 'Supplier',
          method,
          channel,
          title: `Paid to Supplier (${ve.entryCode || 'Payback'})`,
          details: ve.description || 'Supplier Khata payment',
          notes: ve.notes,
          refNumber: ve.billNumber || ve.receiptNumber || ve.id,
          cashIn: 0,
          cashOut: amt,
          rawObject: ve,
        });
      }
    } else if (eType === 'cash_received') {
      const amt = safeFinancialNumber(ve.amount ?? ve.credit, 0);
      if (amt > 0) {
        pushCashRow({
          id: `cash-vle-in-${ve.id}`,
          date: ve.date || ve.createdAt || '',
          entryNumber: ve.receiptNumber || ve.billNumber || ve.id,
          sourceModule: 'vendor_ledger',
          sourceId: ve.id,
          entryType: 'vendor_receipt',
          entryTypeLabel: 'Vendor Receipt',
          classification: 'business',
          affectsProfit: false,
          isVoided: Boolean(ve.isVoided),
          isReversal: false,
          voidReason: ve.voidReason,
          party: ve.vendorName || 'Vendor',
          method,
          channel,
          title: `Cash Received from Vendor (${ve.entryCode || 'Cash Recv'})`,
          details: ve.description || 'Vendor refund or sale recovery',
          notes: ve.notes,
          refNumber: ve.billNumber || ve.receiptNumber || ve.id,
          cashIn: amt,
          cashOut: 0,
          rawObject: ve,
        });
      }
    }
  }

  // 8. Roznamcha Direct Cash Book Entries (Manual Business/Personal, Drawings, Qarz, Contra Transfers, Closing Variance, Void Reversals)
  for (const cb of cashBookEntries) {
    if (!shouldIncludeVoidedSource(cb.id, cb.isVoided, cb.isReversal)) continue;
    const amt = Math.abs(safeFinancialNumber(cb.amount, 0));
    if (amt <= 0) continue;

    const isContra =
      cb.entryType === 'contra_transfer' ||
      cb.entryType === 'transfer_drawer_to_bank' ||
      cb.entryType === 'transfer_bank_to_drawer';

    if (isContra) {
      const fromCh: CashChannel =
        cb.fromChannel ||
        (cb.entryType === 'transfer_bank_to_drawer' ? 'bank' : 'cash_drawer');
      const toCh: CashChannel =
        cb.toChannel || (fromCh === 'cash_drawer' ? 'bank' : 'cash_drawer');
      const drawerDelta = fromCh === 'cash_drawer' ? -amt : toCh === 'cash_drawer' ? amt : 0;
      const bankDelta = fromCh === 'bank' ? -amt : toCh === 'bank' ? amt : 0;

      pushCashRow({
        id: `cash-cb-${cb.id}`,
        date: cb.date || cb.createdAt || '',
        entryNumber: cb.entryNumber || cb.id,
        sourceModule: 'cash_book',
        sourceId: cb.id,
        entryType: cb.entryType,
        entryTypeLabel: fromCh === 'cash_drawer' ? 'Drawer → Bank Transfer' : 'Bank → Drawer Withdrawal',
        classification: cb.isReversal ? 'void_reversal' : 'transfer',
        affectsProfit: false,
        isVoided: Boolean(cb.isVoided),
        isReversal: Boolean(cb.isReversal),
        reversesId: cb.reversesId,
        voidReason: cb.voidReason,
        party: cb.partyName || (fromCh === 'cash_drawer' ? 'Bank Deposit' : 'Bank Withdrawal'),
        method: cb.paymentMethod || 'Internal Transfer',
        channel: 'split',
        title: cb.title || (fromCh === 'cash_drawer' ? 'Cash Deposited to Bank' : 'Cash Withdrawn from Bank'),
        details: cb.notes || `${fromCh === 'cash_drawer' ? 'Cash Drawer → Bank' : 'Bank → Cash Drawer'} (Total Cash Neutral)`,
        notes: cb.notes,
        refNumber: cb.referenceNumber || cb.entryNumber || cb.id,
        cashIn: 0,
        cashOut: 0,
        drawerDelta,
        bankDelta,
        rawObject: cb,
      });
      continue;
    }

    const isIn = cb.direction === 'in';
    const cashIn = isIn ? amt : 0;
    const cashOut = isIn ? 0 : amt;
    const channel = resolveCashChannel(cb.paymentMethod, cb.channel);
    const labelMap: Record<CashBookEntry['entryType'], string> = {
      manual_inflow: cb.classification === 'personal' ? 'Personal Inflow' : 'Business Cash In',
      manual_outflow: cb.classification === 'personal' ? 'Personal / Household' : 'Business Cash Out',
      owner_withdrawal: 'Owner Withdrawal',
      owner_capital: 'Owner Capital Added',
      loan_given: 'Qarz Diya (Loan Given)',
      loan_given_repayment: 'Qarz Recovered',
      loan_taken: 'Qarz Liya (Loan Taken)',
      loan_taken_repayment: 'Qarz Repaid',
      contra_transfer: 'Contra Transfer',
      transfer_drawer_to_bank: 'Drawer → Bank Transfer',
      transfer_bank_to_drawer: 'Bank → Drawer Withdrawal',
      cash_adjustment: 'Daily Closing Adjustment',
      closing_variance_adjustment: 'Daily Closing Adjustment',
      void_reversal: 'Void & Cash Reversal',
    };

    pushCashRow({
      id: `cash-cb-${cb.id}`,
      date: cb.date || cb.createdAt || '',
      entryNumber: cb.entryNumber || cb.id,
      sourceModule: 'cash_book',
      sourceId: cb.id,
      entryType: cb.entryType,
      entryTypeLabel: labelMap[cb.entryType] || 'Roznamcha Entry',
      classification: cb.classification,
      affectsProfit: false,
      isVoided: Boolean(cb.isVoided),
      isReversal: Boolean(cb.isReversal),
      reversesId: cb.reversesId,
      voidReason: cb.voidReason,
      party: cb.partyName || cb.category || 'Owner / Cash Book',
      method: cb.paymentMethod || (channel === 'bank' ? 'Bank Transfer' : 'Cash'),
      channel,
      title: cb.title,
      details: cb.notes || cb.category || labelMap[cb.entryType],
      notes: cb.notes,
      refNumber: cb.referenceNumber || cb.entryNumber || cb.sourceEntityId || cb.id,
      cashIn,
      cashOut,
      rawObject: cb,
    });
  }

  // Deduplicate by unique transaction ID (preserving legitimate distinct entries)
  const deduped: RawRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    deduped.push(r);
  }

  // Sort strictly chronologically ascending so cumulative running balances step cleanly forward
  deduped.sort((a, b) => {
    if (a.sortTime !== b.sortTime) return a.sortTime - b.sortTime;
    return a.id.localeCompare(b.id);
  });

  let runDrawer = 0;
  let runBank = 0;
  let runTotal = 0;

  return deduped.map(r => {
    runDrawer = roundCurrency(addFinancial(runDrawer, r.drawerDelta));
    runBank = roundCurrency(addFinancial(runBank, r.bankDelta));
    runTotal = roundCurrency(addFinancial(runTotal, r.totalDelta));
    return {
      ...r,
      runningDrawerBalance: runDrawer,
      runningBankBalance: runBank,
      runningTotalBalance: runTotal,
    };
  });
}

/**
 * Computes comprehensive Roznamcha & Cash Channel metrics for a selected period [startMs, endMs]
 * from the unified journal rows. Guarantees Opening + Net Movement = Closing.
 */
export function calculateRoznamchaSummary(
  allChronologicalRows: UnifiedRoznamchaRow[],
  cashBookEntries: CashBookEntry[],
  startMs?: number | null,
  endMs?: number | null
): RoznamchaSummary {
  let openingDrawerBalance = 0;
  let openingBankBalance = 0;
  let openingCashBalance = 0;

  let closingDrawerBalance = 0;
  let closingBankBalance = 0;
  let closingCashBalance = 0;

  let currentDrawerBalance = 0;
  let currentBankBalance = 0;
  let totalCashInHand = 0;

  let totalCashInflows = 0;
  let totalCashOutflows = 0;
  let businessCashInflows = 0;
  let businessCashOutflows = 0;

  let personalInflows = 0;
  let personalOutflows = 0;
  let ownerCapitalAdded = 0;
  let ownerWithdrawals = 0;
  let loansGivenTotal = 0;
  let loansGivenRepaid = 0;
  let loansTakenTotal = 0;
  let loansTakenRepaid = 0;
  let contraDrawerToBank = 0;
  let contraBankToDrawer = 0;
  let closingAdjustmentsNet = 0;

  for (const r of allChronologicalRows) {
    currentDrawerBalance = addFinancial(currentDrawerBalance, r.drawerDelta);
    currentBankBalance = addFinancial(currentBankBalance, r.bankDelta);
    totalCashInHand = addFinancial(totalCashInHand, r.totalDelta);

    const t = r.sortTime;
    const isBeforeStart = startMs !== null && startMs !== undefined && t < startMs;
    const isAfterEnd = endMs !== null && endMs !== undefined && t > endMs;

    if (isBeforeStart) {
      openingDrawerBalance = addFinancial(openingDrawerBalance, r.drawerDelta);
      openingBankBalance = addFinancial(openingBankBalance, r.bankDelta);
      openingCashBalance = addFinancial(openingCashBalance, r.totalDelta);
    }

    if (!isAfterEnd) {
      closingDrawerBalance = addFinancial(closingDrawerBalance, r.drawerDelta);
      closingBankBalance = addFinancial(closingBankBalance, r.bankDelta);
      closingCashBalance = addFinancial(closingCashBalance, r.totalDelta);
    }

    if (isBeforeStart || isAfterEnd) continue;

    const cb = r.sourceModule === 'cash_book' ? (r.rawObject as CashBookEntry) : undefined;
    const cbType = cb?.entryType;

    if (r.classification === 'transfer') {
      if (r.drawerDelta < 0 && r.bankDelta > 0) {
        contraDrawerToBank = addFinancial(contraDrawerToBank, Math.abs(r.drawerDelta));
      } else if (r.bankDelta < 0 && r.drawerDelta > 0) {
        contraBankToDrawer = addFinancial(contraBankToDrawer, Math.abs(r.bankDelta));
      }
      continue;
    }

    if (r.totalDelta >= 0) {
      totalCashInflows = addFinancial(totalCashInflows, r.totalDelta);
    } else {
      totalCashOutflows = addFinancial(totalCashOutflows, Math.abs(r.totalDelta));
    }

    if (r.classification === 'business') {
      if (r.cashIn > 0) businessCashInflows = addFinancial(businessCashInflows, r.cashIn);
      if (r.cashOut > 0) businessCashOutflows = addFinancial(businessCashOutflows, r.cashOut);
    } else if (r.classification === 'personal') {
      if (r.cashIn > 0) personalInflows = addFinancial(personalInflows, r.cashIn);
      if (r.cashOut > 0) personalOutflows = addFinancial(personalOutflows, r.cashOut);
    } else if (r.classification === 'owner' || r.classification === 'owner_equity') {
      if (cbType === 'owner_capital') ownerCapitalAdded = addFinancial(ownerCapitalAdded, r.cashIn);
      if (cbType === 'owner_withdrawal') ownerWithdrawals = addFinancial(ownerWithdrawals, r.cashOut);
    } else if (r.classification === 'loan') {
      if (cbType === 'loan_given') loansGivenTotal = addFinancial(loansGivenTotal, r.cashOut);
      if (cbType === 'loan_given_repayment') loansGivenRepaid = addFinancial(loansGivenRepaid, r.cashIn);
      if (cbType === 'loan_taken') loansTakenTotal = addFinancial(loansTakenTotal, r.cashIn);
      if (cbType === 'loan_taken_repayment') loansTakenRepaid = addFinancial(loansTakenRepaid, r.cashOut);
    } else if (r.classification === 'closing_adjustment') {
      closingAdjustmentsNet = addFinancial(closingAdjustmentsNet, r.totalDelta);
    } else if (r.classification === 'void_reversal' && cb) {
      const srcType = cb.sourceEntityType;
      if (srcType === 'cash_book') {
        const orig = cashBookEntries.find(x => x.id === cb.reversesId);
        if (orig?.classification === 'personal') {
          if (r.totalDelta < 0) personalInflows = subtractFinancial(personalInflows, Math.abs(r.totalDelta));
          else personalOutflows = subtractFinancial(personalOutflows, r.totalDelta);
        } else if (orig?.entryType === 'owner_capital') {
          ownerCapitalAdded = subtractFinancial(ownerCapitalAdded, Math.abs(r.totalDelta));
        } else if (orig?.entryType === 'owner_withdrawal') {
          ownerWithdrawals = subtractFinancial(ownerWithdrawals, Math.abs(r.totalDelta));
        } else if (orig?.entryType === 'loan_given') {
          loansGivenTotal = subtractFinancial(loansGivenTotal, Math.abs(r.totalDelta));
        } else if (orig?.entryType === 'loan_given_repayment') {
          loansGivenRepaid = subtractFinancial(loansGivenRepaid, Math.abs(r.totalDelta));
        } else if (orig?.entryType === 'loan_taken') {
          loansTakenTotal = subtractFinancial(loansTakenTotal, Math.abs(r.totalDelta));
        } else if (orig?.entryType === 'loan_taken_repayment') {
          loansTakenRepaid = subtractFinancial(loansTakenRepaid, Math.abs(r.totalDelta));
        }
      } else {
        if (r.totalDelta < 0) {
          businessCashInflows = subtractFinancial(businessCashInflows, Math.abs(r.totalDelta));
        } else {
          businessCashOutflows = subtractFinancial(businessCashOutflows, r.totalDelta);
        }
      }
    }
  }

  const loanBook = computeLoanBook(cashBookEntries);
  const openQarzDiyaReceivable = loanBook
    .filter(l => l.loanKind === 'loan_given')
    .reduce((acc, l) => addFinancial(acc, l.outstandingAmount), 0);
  const openQarzLiyaPayable = loanBook
    .filter(l => l.loanKind === 'loan_taken')
    .reduce((acc, l) => addFinancial(acc, l.outstandingAmount), 0);

  const bIn = roundCurrency(Math.max(0, businessCashInflows));
  const bOut = roundCurrency(Math.max(0, businessCashOutflows));
  const pIn = roundCurrency(Math.max(0, personalInflows));
  const pOut = roundCurrency(Math.max(0, personalOutflows));
  const capAdd = roundCurrency(Math.max(0, ownerCapitalAdded));
  const drawOut = roundCurrency(Math.max(0, ownerWithdrawals));
  const lGiven = roundCurrency(Math.max(0, loansGivenTotal));
  const lGivenRep = roundCurrency(Math.max(0, loansGivenRepaid));
  const lTaken = roundCurrency(Math.max(0, loansTakenTotal));
  const lTakenRep = roundCurrency(Math.max(0, loansTakenRepaid));

  return {
    openingCashBalance: roundCurrency(openingCashBalance),
    openingDrawerBalance: roundCurrency(openingDrawerBalance),
    openingBankBalance: roundCurrency(openingBankBalance),
    closingCashBalance: roundCurrency(closingCashBalance),
    closingDrawerBalance: roundCurrency(closingDrawerBalance),
    closingBankBalance: roundCurrency(closingBankBalance),
    currentDrawerBalance: roundCurrency(currentDrawerBalance),
    currentBankBalance: roundCurrency(currentBankBalance),
    totalCashInHand: roundCurrency(totalCashInHand),
    totalCashInflows: roundCurrency(totalCashInflows),
    totalCashOutflows: roundCurrency(totalCashOutflows),
    netCashFlow: roundCurrency(subtractFinancial(totalCashInflows, totalCashOutflows)),
    businessCashInflows: bIn,
    businessCashOutflows: bOut,
    periodBusinessIn: bIn,
    periodBusinessOut: bOut,
    netBusinessCashFlow: roundCurrency(subtractFinancial(bIn, bOut)),
    personalInflows: pIn,
    personalOutflows: pOut,
    periodPersonalIn: pIn,
    periodPersonalOut: pOut,
    netPersonalFlow: roundCurrency(subtractFinancial(pIn, pOut)),
    ownerCapitalAdded: capAdd,
    ownerWithdrawals: drawOut,
    periodOwnerCapitalAdded: capAdd,
    periodOwnerWithdrawals: drawOut,
    loansGivenTotal: lGiven,
    loansGivenRepaid: lGivenRep,
    loansTakenTotal: lTaken,
    loansTakenRepaid: lTakenRep,
    periodLoanGiven: lGiven,
    periodLoanGivenRepaid: lGivenRep,
    periodLoanTaken: lTaken,
    periodLoanTakenRepaid: lTakenRep,
    contraDrawerToBank: roundCurrency(contraDrawerToBank),
    contraBankToDrawer: roundCurrency(contraBankToDrawer),
    closingAdjustmentsNet: roundCurrency(closingAdjustmentsNet),
    openQarzDiyaReceivable: roundCurrency(openQarzDiyaReceivable),
    openQarzLiyaPayable: roundCurrency(openQarzLiyaPayable),
  };
}

/**
 * Computes exact Cash Drawer & Bank figures for a specific calendar day (YYYY-MM-DD) for Daily Closing.
 */
export function computeDailyDrawerStats(
  allChronologicalRows: UnifiedRoznamchaRow[],
  targetDate: string
): {
  openingDrawerCash: number;
  dayDrawerInflows: number;
  dayDrawerOutflows: number;
  expectedDrawerCash: number;
  expectedBankBalance: number;
  dayTransactionsCount: number;
} {
  let openingDrawerCash = 0;
  let dayDrawerInflows = 0;
  let dayDrawerOutflows = 0;
  let expectedBankBalance = 0;
  let dayTransactionsCount = 0;

  for (const r of allChronologicalRows) {
    const cal = extractJournalCalendarDate(r.date);
    if (cal < targetDate) {
      openingDrawerCash = addFinancial(openingDrawerCash, r.drawerDelta);
      expectedBankBalance = addFinancial(expectedBankBalance, r.bankDelta);
    } else if (cal === targetDate) {
      dayTransactionsCount++;
      if (r.drawerDelta > 0) dayDrawerInflows = addFinancial(dayDrawerInflows, r.drawerDelta);
      else if (r.drawerDelta < 0) dayDrawerOutflows = addFinancial(dayDrawerOutflows, Math.abs(r.drawerDelta));
      expectedBankBalance = addFinancial(expectedBankBalance, r.bankDelta);
    }
  }

  const expectedDrawerCash = roundCurrency(
    subtractFinancial(addFinancial(openingDrawerCash, dayDrawerInflows), dayDrawerOutflows)
  );

  return {
    openingDrawerCash: roundCurrency(openingDrawerCash),
    dayDrawerInflows: roundCurrency(dayDrawerInflows),
    dayDrawerOutflows: roundCurrency(dayDrawerOutflows),
    expectedDrawerCash,
    expectedBankBalance: roundCurrency(expectedBankBalance),
    dayTransactionsCount,
  };
}

/**
 * Computes Qarz Diya (Loans Given) & Qarz Liya (Loans Taken) ledger with live remaining balances.
 */
export function computeLoanBook(cashBookEntries: CashBookEntry[]): LoanAccountSummary[] {
  const active = (cashBookEntries || []).filter(e => !e.isVoided && !e.isReversal);
  const principals = active.filter(e => e.entryType === 'loan_given' || e.entryType === 'loan_taken');
  const repayments = active.filter(e => e.entryType === 'loan_given_repayment' || e.entryType === 'loan_taken_repayment');

  return principals
    .map(p => {
      const targetRepayType = p.entryType === 'loan_given' ? 'loan_given_repayment' : 'loan_taken_repayment';
      const linkedEntries = repayments.filter(
        r =>
          r.entryType === targetRepayType &&
          (r.linkedLoanId === p.id ||
            (!r.linkedLoanId &&
              p.partyName &&
              r.partyName &&
              r.partyName.trim().toLowerCase() === p.partyName.trim().toLowerCase()))
      );
      const linkedRepaid = linkedEntries.reduce((sum, r) => addFinancial(sum, safeFinancialNumber(r.amount, 0)), 0);

      const principal = roundCurrency(safeFinancialNumber(p.amount, 0));
      const settledAmount = roundCurrency(Math.min(principal, linkedRepaid));
      const outstandingAmount = roundCurrency(Math.max(0, subtractFinancial(principal, linkedRepaid)));
      const status: LoanAccountSummary['status'] =
        outstandingAmount <= 0 ? 'settled' : settledAmount > 0 ? 'partial' : 'open';

      const allEntries = [p, ...linkedEntries].sort(
        (a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      const lastDate = allEntries[0]?.date || p.date || p.createdAt;

      return {
        loanId: p.id,
        entryNumber: p.entryNumber,
        date: p.date || p.createdAt,
        lastDate: extractJournalCalendarDate(lastDate),
        loanKind: p.entryType as 'loan_given' | 'loan_taken',
        loanType: p.entryType as 'loan_given' | 'loan_taken',
        partyName: p.partyName || 'Counterparty',
        partyPhone: p.partyPhone,
        principal,
        principalAmount: principal,
        settledAmount,
        repaidAmount: settledAmount,
        outstandingAmount,
        status,
        channel: p.channel || 'cash_drawer',
        notes: p.notes,
        entries: allEntries,
      };
    })
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

/**
 * Computes Yearly Supplier Payback Target & Monthly Purchase Cap status (Shop-wide + Per-Vendor).
 */
export function computeSupplierTargetAndCapMetrics(params: {
  purchases: Purchase[];
  vendorLedger: VendorLedgerEntry[];
  vendors: Vendor[];
  pricingSettings?: GlobalPricingSettings;
  referenceDate?: Date;
}): SupplierTargetAndCapMetrics {
  const { purchases = [], vendorLedger = [], vendors = [], pricingSettings, referenceDate = new Date() } = params;
  const currentYear = referenceDate.getFullYear();
  const currentMonth = referenceDate.getMonth();
  const yearPrefix = String(currentYear);
  const monthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
  const monthLabel = referenceDate.toLocaleDateString('en-PK', { month: 'long', year: 'numeric' });

  const yearlyPaybackTarget = Math.max(0, safeFinancialNumber(pricingSettings?.yearlySupplierPaybackTarget, 0));
  const monthlyPurchaseCap = Math.max(0, safeFinancialNumber(pricingSettings?.monthlyPurchaseCap, 0));

  let ytdSupplierPayments = 0;
  let currentMonthPurchases = 0;

  const activePurchases = purchases.filter(p => !p.isVoided && !p.isReversal);
  const activeVendorLedger = vendorLedger.filter(ve => !ve.isVoided && !ve.isReversal);

  const vendorYtdPaidMap = new Map<string, number>();
  const vendorMtdPurMap = new Map<string, number>();
  const vendorBalMap = new Map<string, number>();

  for (const v of vendors.filter(x => !x.isVoided)) {
    vendorBalMap.set(v.id, safeFinancialNumber(v.openingBalance, 0));
  }

  for (const p of activePurchases) {
    const cal = extractJournalCalendarDate(p.date || p.createdAt);
    const totalAmt = safeFinancialNumber(p.totalAmount, 0);
    if (cal.startsWith(monthPrefix)) {
      currentMonthPurchases = addFinancial(currentMonthPurchases, totalAmt);
      if (p.vendorId) {
        vendorMtdPurMap.set(p.vendorId, addFinancial(vendorMtdPurMap.get(p.vendorId) || 0, totalAmt));
      }
    }
    if (cal.startsWith(yearPrefix)) {
      const rawPaid = safeFinancialNumber(p.amountPaid, 0);
      const directPaid = activeVendorLedger
        .filter(
          ve =>
            (ve.referenceId === p.id ||
              ve.id === `CSH-PUR-${p.id}` ||
              (p.billNumber && ve.billNumber === p.billNumber)) &&
            (ve.type === 'cash_sent' || (ve.type as string) === 'debit')
        )
        .reduce((acc, ve) => addFinancial(acc, safeFinancialNumber(ve.amount ?? ve.debit, 0)), 0);
      const checkoutPaid = Math.max(0, subtractFinancial(rawPaid, directPaid));
      ytdSupplierPayments = addFinancial(ytdSupplierPayments, checkoutPaid);
      if (p.vendorId && checkoutPaid > 0) {
        vendorYtdPaidMap.set(p.vendorId, addFinancial(vendorYtdPaidMap.get(p.vendorId) || 0, checkoutPaid));
      }
    }
    if (p.vendorId) {
      vendorBalMap.set(p.vendorId, addFinancial(vendorBalMap.get(p.vendorId) || 0, subtractFinancial(totalAmt, safeFinancialNumber(p.amountPaid, 0))));
    }
  }

  for (const ve of activeVendorLedger) {
    if (ve.id?.startsWith('VLE-CR-PAY-') || ve.id?.startsWith('VLE-VR-')) continue;
    const eType = (ve.type as string) === 'debit' ? 'cash_sent' : ve.type;
    if (eType !== 'cash_sent') continue;
    const cal = extractJournalCalendarDate(ve.date || ve.createdAt);
    const amt = safeFinancialNumber(ve.amount ?? ve.debit, 0);
    if (cal.startsWith(yearPrefix)) {
      ytdSupplierPayments = addFinancial(ytdSupplierPayments, amt);
      if (ve.vendorId) {
        vendorYtdPaidMap.set(ve.vendorId, addFinancial(vendorYtdPaidMap.get(ve.vendorId) || 0, amt));
      }
    }
  }

  const remainingPaybackTarget = roundCurrency(Math.max(0, subtractFinancial(yearlyPaybackTarget, ytdSupplierPayments)));
  const yearlyPaybackProgressPct =
    yearlyPaybackTarget > 0 ? Math.min(999, Math.round((ytdSupplierPayments / yearlyPaybackTarget) * 1000) / 10) : 0;
  const monthsRemainingInYear = Math.max(1, 12 - currentMonth);
  const requiredMonthlyPace =
    yearlyPaybackTarget > 0 ? roundCurrency(remainingPaybackTarget / monthsRemainingInYear) : 0;

  const remainingPurchaseHeadroom = roundCurrency(subtractFinancial(monthlyPurchaseCap, currentMonthPurchases));
  const monthlyCapUsagePct =
    monthlyPurchaseCap > 0 ? Math.min(999, Math.round((currentMonthPurchases / monthlyPurchaseCap) * 1000) / 10) : 0;
  const isPurchaseCapExceeded = monthlyPurchaseCap > 0 && currentMonthPurchases > monthlyPurchaseCap;
  const isApproachingPurchaseCap =
    monthlyPurchaseCap > 0 && !isPurchaseCapExceeded && monthlyCapUsagePct >= 80;

  const vendorBreakdown = vendors
    .filter(v => !v.isVoided)
    .map(v => {
      const yearlyPaid = roundCurrency(vendorYtdPaidMap.get(v.id) || 0);
      const monthlyPurchased = roundCurrency(vendorMtdPurMap.get(v.id) || 0);
      const vTarget = Math.max(0, safeFinancialNumber(v.yearlyPaybackTarget, 0));
      const vCap = Math.max(0, safeFinancialNumber(v.monthlyPurchaseCap, 0));
      return {
        vendorId: v.id,
        vendorName: v.businessName,
        currentBalance: roundCurrency(safeFinancialNumber(v.currentBalance, vendorBalMap.get(v.id) || 0)),
        yearlyPaybackTarget: vTarget,
        yearlyPaid,
        monthlyCap: vCap,
        monthlyPurchased,
        yearlyProgressPct: vTarget > 0 ? Math.min(999, Math.round((yearlyPaid / vTarget) * 1000) / 10) : 0,
        monthlyCapPct: vCap > 0 ? Math.min(999, Math.round((monthlyPurchased / vCap) * 1000) / 10) : 0,
        isMonthlyCapExceeded: vCap > 0 && monthlyPurchased > vCap,
      };
    })
    .filter(v => v.yearlyPaybackTarget > 0 || v.monthlyCap > 0 || v.yearlyPaid > 0 || v.monthlyPurchased > 0 || v.currentBalance > 0);

  return {
    year: currentYear,
    month: monthLabel,
    monthLabel,
    yearlyPaybackTarget: roundCurrency(yearlyPaybackTarget),
    ytdSupplierPayments: roundCurrency(ytdSupplierPayments),
    yearlyPaybackActual: roundCurrency(ytdSupplierPayments),
    remainingPaybackTarget,
    yearlyPaybackProgressPct,
    monthsRemainingInYear,
    requiredMonthlyPace,
    monthlyPurchaseCap: roundCurrency(monthlyPurchaseCap),
    currentMonthPurchases: roundCurrency(currentMonthPurchases),
    monthlyPurchaseActual: roundCurrency(currentMonthPurchases),
    remainingPurchaseHeadroom,
    monthlyPurchaseRemaining: roundCurrency(Math.max(0, remainingPurchaseHeadroom)),
    monthlyCapUsagePct,
    monthlyCapUsedPct: monthlyCapUsagePct,
    isPurchaseCapExceeded,
    isMonthlyCapExceeded: isPurchaseCapExceeded,
    isApproachingPurchaseCap,
    vendorBreakdown,
  };
}
