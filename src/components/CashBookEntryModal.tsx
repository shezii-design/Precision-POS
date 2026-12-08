import React, { useState, useEffect, useMemo } from 'react';
import {
  CashBookEntry,
  CashBookEntryType,
  CashChannel,
  Expense,
  ExpenseCategory,
  LoanAccountSummary,
  RoznamchaClassification,
} from '../types';
import {
  X,
  Banknote,
  Building2,
  User,
  Users,
  ArrowLeftRight,
  Wallet,
  Plus,
  ArrowDownRight,
  ArrowUpRight,
  Info,
  CheckCircle2,
} from 'lucide-react';

export interface CashBookEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveCashBookEntry: (
    entryData: Omit<CashBookEntry, 'id' | 'entryNumber' | 'createdAt' | 'updatedAt'> & {
      id?: string;
      entryNumber?: string;
    }
  ) => void;
  onSaveExpense?: (expense: Partial<Expense>) => void;
  openLoans?: LoanAccountSummary[];
  initialTab?: 'manual' | 'owner' | 'qarz' | 'transfer' | 'opex';
  initialDirection?: 'in' | 'out';
  editingEntry?: CashBookEntry | null;
  currentDrawerBalance?: number;
  currentBankBalance?: number;
}

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Shop Rent',
  'Electricity & Utilities',
  'Staff Wages & Salaries',
  'Cargo & Freight Outward',
  'Packaging & Tape',
  'Tea, Refreshments & Mess',
  'Shop Maintenance & Repairs',
  'Printing & Office Supplies',
  'Vehicle / Delivery Fuel',
  'Marketing & Advertising',
  'Taxes, Duties & Legal',
  'Bank & Raast Charges',
  'Miscellaneous',
];

const PERSONAL_CATEGORY_PRESETS = [
  'Household / Rashan',
  'Home Electricity / Gas / Water',
  'Family Medical / School',
  'Personal Gift / Charity',
  'Personal Cash Added to Shop',
  'Other Personal',
];

const BUSINESS_MANUAL_CATEGORIES = [
  'Opening Cash Float Added',
  'Misc Cash Adjustment In',
  'Misc Cash Adjustment Out',
  'Security Deposit',
  'Other Business Cash',
];

export const CashBookEntryModal: React.FC<CashBookEntryModalProps> = ({
  isOpen,
  onClose,
  onSaveCashBookEntry,
  onSaveExpense,
  openLoans = [],
  initialTab = 'manual',
  initialDirection = 'out',
  editingEntry = null,
  currentDrawerBalance = 0,
  currentBankBalance = 0,
}) => {
  const todayStr = new Date().toISOString().split('T')[0];

  const [tab, setTab] = useState<'manual' | 'owner' | 'qarz' | 'transfer' | 'opex'>(initialTab);
  const [direction, setDirection] = useState<'in' | 'out'>(initialDirection);
  const [classification, setClassification] = useState<'personal' | 'business'>('personal');
  const [ownerSubType, setOwnerSubType] = useState<'owner_withdrawal' | 'owner_capital'>('owner_withdrawal');
  const [qarzSubType, setQarzSubType] = useState<
    'loan_given' | 'loan_given_repayment' | 'loan_taken' | 'loan_taken_repayment'
  >('loan_given');
  const [transferSubType, setTransferSubType] = useState<'transfer_drawer_to_bank' | 'transfer_bank_to_drawer'>(
    'transfer_drawer_to_bank'
  );

  const [channel, setChannel] = useState<CashChannel>('cash_drawer');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Bank Transfer' | 'Online / Raast' | 'Cheque' | 'Other'>('Cash');
  const [amount, setAmount] = useState<string>('');
  const [date, setDate] = useState<string>(todayStr);
  const [category, setCategory] = useState<string>('Household / Rashan');
  const [opexCategory, setOpexCategory] = useState<ExpenseCategory>('Shop Rent');
  const [title, setTitle] = useState<string>('');
  const [partyName, setPartyName] = useState<string>('');
  const [partyPhone, setPartyPhone] = useState<string>('');
  const [referenceNumber, setReferenceNumber] = useState<string>('');
  const [linkedLoanId, setLinkedLoanId] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    if (editingEntry) {
      setDate((editingEntry.date || todayStr).slice(0, 10));
      setAmount(String(editingEntry.amount || ''));
      setTitle(editingEntry.title || '');
      setPartyName(editingEntry.partyName || '');
      setPartyPhone(editingEntry.partyPhone || '');
      setReferenceNumber(editingEntry.referenceNumber || '');
      setNotes(editingEntry.notes || '');
      setChannel(editingEntry.channel || 'cash_drawer');
      setPaymentMethod((editingEntry.paymentMethod as any) || (editingEntry.channel === 'bank' ? 'Bank Transfer' : 'Cash'));
      setLinkedLoanId(editingEntry.linkedLoanId || '');

      if (editingEntry.entryType === 'owner_withdrawal' || editingEntry.entryType === 'owner_capital') {
        setTab('owner');
        setOwnerSubType(editingEntry.entryType);
      } else if (
        editingEntry.entryType === 'loan_given' ||
        editingEntry.entryType === 'loan_given_repayment' ||
        editingEntry.entryType === 'loan_taken' ||
        editingEntry.entryType === 'loan_taken_repayment'
      ) {
        setTab('qarz');
        setQarzSubType(editingEntry.entryType);
      } else if (
        editingEntry.entryType === 'contra_transfer' ||
        editingEntry.entryType === 'transfer_drawer_to_bank' ||
        editingEntry.entryType === 'transfer_bank_to_drawer'
      ) {
        setTab('transfer');
        const isD2B =
          editingEntry.entryType === 'transfer_drawer_to_bank' ||
          editingEntry.fromChannel === 'cash_drawer';
        setTransferSubType(isD2B ? 'transfer_drawer_to_bank' : 'transfer_bank_to_drawer');
      } else {
        setTab('manual');
        setDirection(editingEntry.direction === 'in' ? 'in' : 'out');
        setClassification(editingEntry.classification === 'business' ? 'business' : 'personal');
        setCategory(editingEntry.category || 'Household / Rashan');
      }
      return;
    }

    setTab(initialTab);
    setDirection(initialDirection);
    setClassification('personal');
    setOwnerSubType('owner_withdrawal');
    setQarzSubType('loan_given');
    setTransferSubType('transfer_drawer_to_bank');
    setChannel('cash_drawer');
    setPaymentMethod('Cash');
    setAmount('');
    setDate(todayStr);
    setCategory('Household / Rashan');
    setOpexCategory('Shop Rent');
    setTitle('');
    setPartyName('');
    setPartyPhone('');
    setReferenceNumber('');
    setLinkedLoanId('');
    setNotes('');
  }, [isOpen, editingEntry, initialTab, initialDirection, todayStr]);

  const matchingRepaymentLoans = useMemo(() => {
    if (qarzSubType === 'loan_given_repayment') {
      return openLoans.filter((l) => (l.loanKind === 'loan_given' || l.loanType === 'loan_given') && l.outstandingAmount > 0);
    }
    if (qarzSubType === 'loan_taken_repayment') {
      return openLoans.filter((l) => (l.loanKind === 'loan_taken' || l.loanType === 'loan_taken') && l.outstandingAmount > 0);
    }
    return [];
  }, [qarzSubType, openLoans]);

  const handleSelectLinkedLoan = (loanId: string) => {
    setLinkedLoanId(loanId);
    const found = openLoans.find((l) => l.loanId === loanId);
    if (found) {
      setPartyName(found.partyName);
      if (found.partyPhone) setPartyPhone(found.partyPhone);
      if (!amount) setAmount(String(Math.round(found.outstandingAmount)));
      if (!title) {
        setTitle(
          found.loanKind === 'loan_given'
            ? `Qarz Recovered from ${found.partyName}`
            : `Qarz Repaid to ${found.partyName}`
        );
      }
    }
  };

  if (!isOpen) return null;

  const numAmount = Math.max(0, Number(amount) || 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (numAmount <= 0) return;

    if (tab === 'opex' && onSaveExpense) {
      onSaveExpense({
        title: title.trim() || opexCategory,
        category: opexCategory,
        amount: numAmount,
        date,
        paymentMethod,
        paidTo: partyName.trim() || undefined,
        receiptNumber: referenceNumber.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      onClose();
      return;
    }

    let entryType: CashBookEntryType = 'manual_outflow';
    let finalClassification: RoznamchaClassification = 'personal';
    let finalDirection: 'in' | 'out' | 'transfer' = direction;
    let finalTitle = title.trim();
    let finalChannel: CashChannel = channel;
    let fromChannel: CashChannel | undefined;
    let toChannel: CashChannel | undefined;

    if (tab === 'manual') {
      entryType = direction === 'in' ? 'manual_inflow' : 'manual_outflow';
      finalClassification = classification;
      finalDirection = direction;
      if (!finalTitle) {
        finalTitle = category || (direction === 'in' ? 'Manual Cash In' : 'Manual Cash Out');
      }
    } else if (tab === 'owner') {
      entryType = ownerSubType;
      finalClassification = 'owner';
      finalDirection = ownerSubType === 'owner_capital' ? 'in' : 'out';
      if (!finalTitle) {
        finalTitle = ownerSubType === 'owner_capital' ? 'Owner Capital Added' : 'Owner Drawings / Withdrawal';
      }
    } else if (tab === 'qarz') {
      entryType = qarzSubType;
      finalClassification = 'loan';
      finalDirection =
        qarzSubType === 'loan_taken' || qarzSubType === 'loan_given_repayment' ? 'in' : 'out';
      if (!finalTitle) {
        const prefix =
          qarzSubType === 'loan_given'
            ? 'Qarz Diya to'
            : qarzSubType === 'loan_given_repayment'
              ? 'Qarz Wapis Mila from'
              : qarzSubType === 'loan_taken'
                ? 'Qarz Liya from'
                : 'Qarz Wapis Kiya to';
        finalTitle = `${prefix} ${partyName.trim() || 'Counterparty'}`;
      }
    } else if (tab === 'transfer') {
      entryType = transferSubType;
      finalClassification = 'transfer';
      finalDirection = 'transfer';
      fromChannel = transferSubType === 'transfer_drawer_to_bank' ? 'cash_drawer' : 'bank';
      toChannel = transferSubType === 'transfer_drawer_to_bank' ? 'bank' : 'cash_drawer';
      finalChannel = fromChannel;
      if (!finalTitle) {
        finalTitle =
          transferSubType === 'transfer_drawer_to_bank'
            ? 'Cash Deposited to Bank (Drawer → Bank)'
            : 'Cash Withdrawn from Bank (Bank → Drawer)';
      }
    }

    const finalMethod =
      tab === 'transfer'
        ? 'Bank Transfer'
        : finalChannel === 'bank' && paymentMethod === 'Cash'
          ? 'Bank Transfer'
          : paymentMethod;

    onSaveCashBookEntry({
      ...(editingEntry?.id ? { id: editingEntry.id, entryNumber: editingEntry.entryNumber } : {}),
      date: `${date}T${new Date().toTimeString().slice(0, 8)}`,
      entryType,
      classification: finalClassification,
      affectsProfit: false,
      direction: finalDirection,
      amount: numAmount,
      channel: finalChannel,
      fromChannel,
      toChannel,
      paymentMethod: finalMethod,
      category: tab === 'manual' ? category : tab === 'qarz' ? qarzSubType : tab,
      partyName: partyName.trim() || undefined,
      partyPhone: partyPhone.trim() || undefined,
      referenceNumber: referenceNumber.trim() || undefined,
      linkedLoanId: tab === 'qarz' && linkedLoanId ? linkedLoanId : undefined,
      title: finalTitle,
      notes: notes.trim() || undefined,
    });

    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-4 bg-slate-950/65 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold leading-tight">
                {editingEntry ? `Edit Roznamcha Entry #${editingEntry.entryNumber}` : 'New Roznamcha Cash Book Entry'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                Drawer: ₨ {Math.round(currentDrawerBalance).toLocaleString()} • Bank: ₨ {Math.round(currentBankBalance).toLocaleString()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        {!editingEntry && (
          <div className="px-5 pt-3 bg-slate-50 border-b border-slate-200 flex items-center gap-1 overflow-x-auto text-xs font-bold">
            <button
              type="button"
              onClick={() => setTab('manual')}
              className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                tab === 'manual'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Personal / Business Cash</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('owner')}
              className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                tab === 'owner'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Owner Drawings / Capital</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('qarz')}
              className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                tab === 'qarz'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Qarz Diya / Liya</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('transfer')}
              className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                tab === 'transfer'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Drawer ↔ Bank</span>
            </button>
            {onSaveExpense && (
              <button
                type="button"
                onClick={() => setTab('opex')}
                className={`px-3 py-2.5 border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                  tab === 'opex'
                    ? 'border-emerald-700 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>P&amp;L Expense</span>
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {/* TAB 1: MANUAL PERSONAL / BUSINESS CASH */}
          {tab === 'manual' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">Cash Movement Direction</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setDirection('in');
                        if (classification === 'personal') setCategory('Personal Cash Added to Shop');
                        else setCategory('Opening Cash Float Added');
                      }}
                      className={`py-2 px-2.5 rounded-xl font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                        direction === 'in'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <ArrowDownRight className="w-3.5 h-3.5" />
                      <span>Cash In (+)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDirection('out');
                        if (classification === 'personal') setCategory('Household / Rashan');
                        else setCategory('Misc Cash Adjustment Out');
                      }}
                      className={`py-2 px-2.5 rounded-xl font-bold border flex items-center justify-center gap-1 cursor-pointer ${
                        direction === 'out'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      <span>Cash Out (-)</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">Classification</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setClassification('personal');
                        setCategory(direction === 'in' ? 'Personal Cash Added to Shop' : 'Household / Rashan');
                      }}
                      className={`py-2 px-2 rounded-xl font-bold border cursor-pointer ${
                        classification === 'personal'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Personal / Home
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setClassification('business');
                        setCategory(direction === 'in' ? 'Opening Cash Float Added' : 'Misc Cash Adjustment Out');
                      }}
                      className={`py-2 px-2 rounded-xl font-bold border cursor-pointer ${
                        classification === 'business'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Business Float
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-start gap-2 text-[11px] text-slate-600">
                <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <span>
                  {classification === 'personal'
                    ? 'Personal / Household entries update your Cash Drawer or Bank balance cleanly without changing Business P&L Profit.'
                    : 'Business Float adjustments affect Cash Drawer / Bank balance without double-counting P&L revenue or OPEX. For shop rent, wages or bills that reduce P&L profit, use the "P&L Expense" tab.'}
                </span>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-semibold text-slate-800 focus:outline-none focus:border-slate-900"
                >
                  {(classification === 'personal' ? PERSONAL_CATEGORY_PRESETS : BUSINESS_MANUAL_CATEGORIES).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* TAB 2: OWNER EQUITY */}
          {tab === 'owner' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setOwnerSubType('owner_withdrawal')}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    ownerSubType === 'owner_withdrawal'
                      ? 'bg-amber-50 border-amber-500 ring-1 ring-amber-500'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="font-bold text-slate-900 flex items-center justify-between">
                    <span>Owner Withdrawal (Drawings)</span>
                    <ArrowUpRight className="w-4 h-4 text-rose-600" />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Cash or bank taken out by owner for personal/profit draw. Reduces Cash, leaves P&amp;L unchanged.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setOwnerSubType('owner_capital')}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    ownerSubType === 'owner_capital'
                      ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="font-bold text-slate-900 flex items-center justify-between">
                    <span>Owner Capital Added</span>
                    <ArrowDownRight className="w-4 h-4 text-emerald-600" />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Fresh investment or till float put into business by owner. Increases Cash, leaves P&amp;L unchanged.
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: QARZ (LOANS) */}
          {tab === 'qarz' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'loan_given', label: 'Qarz Diya', sub: 'Loan Given (-)' },
                  { id: 'loan_given_repayment', label: 'Qarz Wapis Mila', sub: 'Recovered (+)' },
                  { id: 'loan_taken', label: 'Qarz Liya', sub: 'Loan Taken (+)' },
                  { id: 'loan_taken_repayment', label: 'Qarz Wapis Kiya', sub: 'Repaid (-)' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setQarzSubType(opt.id as any);
                      setLinkedLoanId('');
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      qarzSubType === opt.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="font-bold text-xs">{opt.label}</div>
                    <div className={`text-[10px] mt-0.5 ${qarzSubType === opt.id ? 'text-slate-300' : 'text-slate-500'}`}>
                      {opt.sub}
                    </div>
                  </button>
                ))}
              </div>

              {(qarzSubType === 'loan_given_repayment' || qarzSubType === 'loan_taken_repayment') && (
                <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3">
                  <label className="block font-bold text-blue-950 mb-1">
                    Link to Open {qarzSubType === 'loan_given_repayment' ? 'Qarz Diya' : 'Qarz Liya'} Account
                  </label>
                  <select
                    value={linkedLoanId}
                    onChange={(e) => handleSelectLinkedLoan(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl font-semibold text-slate-900 focus:outline-none"
                  >
                    <option value="">-- Optional: Select Open Loan Record --</option>
                    {matchingRepaymentLoans.map((l) => (
                      <option key={l.loanId} value={l.loanId}>
                        {l.entryNumber} • {l.partyName} (Remaining: ₨ {Math.round(l.outstandingAmount).toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: CONTRA TRANSFER (CASH DRAWER <-> BANK) */}
          {tab === 'transfer' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTransferSubType('transfer_drawer_to_bank')}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    transferSubType === 'transfer_drawer_to_bank'
                      ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="font-bold text-slate-900">Cash Drawer → Bank Deposit</div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Moves cash notes from shop till into Bank / Raast. Total Cash in Hand remains identical.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setTransferSubType('transfer_bank_to_drawer')}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    transferSubType === 'transfer_bank_to_drawer'
                      ? 'bg-emerald-50 border-emerald-600 ring-1 ring-emerald-600'
                      : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <div className="font-bold text-slate-900">Bank → Cash Drawer Withdrawal</div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Withdraws cash from Bank / ATM into shop drawer for counter change or payments.
                  </p>
                </button>
              </div>
              <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-[11px] text-slate-700 font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Contra Transfer updates Drawer and Bank individually while keeping Total Cash in Hand &amp; P&amp;L Profit untouched.
                </span>
              </div>
            </div>
          )}

          {/* TAB 5: P&L OPERATING EXPENSE DIRECT ROUTE */}
          {tab === 'opex' && (
            <div className="space-y-3">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-[11px] text-emerald-900 font-medium">
                Saved directly as an Operating Expense (OPEX) so it reduces Business Net Profit and automatically appears in Roznamcha once.
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">OPEX Expense Category *</label>
                <select
                  value={opexCategory}
                  onChange={(e) => setOpexCategory(e.target.value as ExpenseCategory)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-bold text-slate-800 focus:outline-none"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* COMMON FINANCIAL INPUTS */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Amount (PKR) *</label>
              <input
                type="number"
                required
                min="1"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 5000"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono font-bold text-slate-900 text-sm tabular-nums focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Entry Date *</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-semibold text-slate-800 focus:outline-none focus:border-slate-900"
              />
            </div>

            {tab !== 'transfer' ? (
              <div>
                <label className="block font-bold text-slate-700 mb-1">Cash / Bank Channel *</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setChannel('cash_drawer');
                      setPaymentMethod('Cash');
                    }}
                    className={`py-2 px-2 rounded-xl font-bold border text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
                      channel === 'cash_drawer'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Banknote className="w-3.5 h-3.5" />
                    <span>Drawer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChannel('bank');
                      if (paymentMethod === 'Cash') setPaymentMethod('Bank Transfer');
                    }}
                    className={`py-2 px-2 rounded-xl font-bold border text-[11px] flex items-center justify-center gap-1 cursor-pointer ${
                      channel === 'bank'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Bank</span>
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <label className="block font-bold text-slate-700 mb-1">Slip / Ref #</label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Deposit slip / Trx ID"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Bank Method Sub-Selector when channel is bank */}
          {channel === 'bank' && tab !== 'transfer' && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">Bank / Digital Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as any)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-semibold text-slate-800 focus:outline-none"
              >
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Online / Raast">Online / Raast / JazzCash / Easypaisa</option>
                <option value="Cheque">Cheque</option>
              </select>
            </div>
          )}

          {/* Description / Party / Phone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tab === 'qarz' ? 'Description / Purpose' : 'Title / Purpose'}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  tab === 'manual' && classification === 'personal'
                    ? 'e.g. Home grocery, Personal expense'
                    : tab === 'qarz'
                      ? 'e.g. Emergency short-term loan'
                      : tab === 'transfer'
                        ? 'e.g. Meezan Bank daily cash deposit'
                        : 'e.g. Entry title'
                }
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-semibold text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {tab === 'qarz'
                  ? 'Borrower / Lender Name *'
                  : tab === 'transfer'
                    ? 'Bank Name / Account'
                    : 'Party / Payee Name'}
              </label>
              <input
                type="text"
                required={tab === 'qarz'}
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                placeholder={
                  tab === 'qarz'
                    ? 'e.g. Haji Rashid, Ali Brother'
                    : tab === 'transfer'
                      ? 'e.g. Meezan Bank, HBL Current'
                      : 'Optional payee / person'
                }
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-semibold text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>
          </div>

          {tab === 'qarz' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Contact Phone (Optional)</label>
                <input
                  type="text"
                  value={partyPhone}
                  onChange={(e) => setPartyPhone(e.target.value)}
                  placeholder="03XX-XXXXXXX"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Receipt / Slip # (Optional)</label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Optional voucher ref"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1">Notes / Remarks</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional detailed note..."
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl font-medium text-slate-800 focus:outline-none focus:border-slate-900"
            />
          </div>

          {/* Footer */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={numAmount <= 0}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white shadow-sm transition-colors cursor-pointer"
            >
              {editingEntry
                ? 'Update Entry'
                : tab === 'opex'
                  ? 'Save P&L Expense'
                  : 'Save to Roznamcha'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
