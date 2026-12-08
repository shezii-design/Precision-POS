import React, { useState, useMemo } from 'react';
import { 
  Product, 
  Sale, 
  Purchase, 
  CustomerReturn, 
  VendorReturn, 
  Expense, 
  ExpenseCategory, 
  IncomeStatementPeriod, 
  AppWorkspaceView,
  Vendor,
  VendorLedgerEntry,
  Customer,
  CustomerLedgerEntry
} from '../types';
import { 
  TrendingUp, 
  TrendingDown, 
  DollarSign, 
  Printer, 
  Download, 
  Plus, 
  Calendar, 
  Filter, 
  CheckCircle2, 
  AlertCircle, 
  Building2, 
  Receipt, 
  ShoppingBag, 
  RotateCcw, 
  FileSpreadsheet, 
  ChevronRight, 
  Trash2, 
  Edit3, 
  X, 
  Layers, 
  Scale, 
  HelpCircle,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  Wallet,
  Search,
  Banknote,
  Coins,
  BookOpen,
  Eye,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  Info,
  ChevronDown,
  ChevronUp,
  Package,
  ShieldCheck,
  AlertTriangle,
  Percent,
  ExternalLink,
  Sparkles
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { calculateSaleCogs } from '../services/sales';
import { addFinancial, subtractFinancial, roundCurrency, safeFinancialNumber } from '../services/financialMath';
import { calculateUnifiedMetrics, UNIFIED_EXPENSE_CATEGORIES, buildProductLookupMap } from '../services/unifiedFinancialMetrics';
import { calculateVendorBalance, getStoredCashBookEntries, saveStoredCashBookEntries, recordDailyClosingAndAdjust } from '../services/storage';
import { CashBookEntry } from '../types';
import { CashBookEntryModal } from './CashBookEntryModal';

export interface SupplierItemPerformance {
  productId: string;
  internalId: string;
  productName: string;
  brandName: string;
  typeName: string;
  quantitySold: number;
  avgSellingPrice: number;
  unitCost: number;
  revenueGenerated: number;
  cogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  cashInHand: number;
  receivables: number;
}

export interface SupplierFinancialIntelligence {
  id: string;
  name: string;
  phone?: string;
  contactPerson?: string;
  itemsSold: number;
  distinctProductsCount: number;
  revenueGenerated: number;
  cogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  cashInHand: number;
  receivables: number;
  currentPayable: number;
  recommendedPayback: number;
  paybackCoverageRatio: number;
  advisoryStatus: 'full_settlement' | 'partial_advised' | 'no_due' | 'advance' | 'cash_constrained';
  advisoryNote: string;
  itemsList: SupplierItemPerformance[];
}

interface IncomeStatementPageProps {
  sales: Sale[];
  purchases: Purchase[];
  customerReturns: CustomerReturn[];
  vendorReturns: VendorReturn[];
  products: Product[];
  expenses: Expense[];
  vendors?: Vendor[];
  vendorLedger?: VendorLedgerEntry[];
  customerLedger?: CustomerLedgerEntry[];
  customers?: Customer[];
  onSaveExpense: (expense: Partial<Expense>) => void;
  onDeleteExpense?: (expenseId: string) => void;
  onGoToView: (view: AppWorkspaceView) => void;
  onViewInvoice?: (sale: Sale) => void;
  onViewPurchase?: (purchase: Purchase) => void;
  onOpenCashModal?: (vendorId?: string, editingEntry?: VendorLedgerEntry | null, initialPurchaseId?: string, initialEntryType?: any) => void;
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

function formatPKR(amount: number): string {
  const rounded = Math.round(amount || 0);
  return `₨ ${rounded.toLocaleString('en-PK')}`;
}

function formatPKRShort(val: number): string {
  const num = val || 0;
  if (Math.abs(num) >= 10000000) return `₨ ${(num / 10000000).toFixed(2)} Cr`;
  if (Math.abs(num) >= 1000000) return `₨ ${(num / 1000000).toFixed(2)}M`;
  if (Math.abs(num) >= 1000) return `₨ ${(num / 1000).toFixed(1)}k`;
  return `₨ ${Math.round(num).toLocaleString('en-PK')}`;
}

/**
 * Safely parses any date string (ISO timestamp, YYYY-MM-DD, or Date instance)
 * into a local calendar timestamp for accurate boundary matching without timezone skews.
 */
function parseToCalendarTimestamp(dateVal?: string | Date | null): number {
  if (!dateVal) return 0;
  if (dateVal instanceof Date) return dateVal.getTime();
  const s = String(dateVal).trim();
  if (!s) return 0;
  // If date-only string "YYYY-MM-DD", treat as midday local time
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
  }
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? 0 : parsed.getTime();
}

/**
 * Accurately determines if a transaction date falls inclusively within the period boundaries.
 */
function isDateInRange(dateVal: string | Date | undefined | null, sDate: Date, eDate: Date): boolean {
  if (!dateVal) return false;
  const ts = parseToCalendarTimestamp(dateVal);
  if (ts <= 0) return false;
  return ts >= sDate.getTime() && ts <= eDate.getTime();
}

/**
 * Formats a Date object to YYYY-MM-DD using local calendar year, month, and day
 */
function formatDateToLocalYMD(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns true if a payment method corresponds to physical drawer cash (Cash, Split, Counter, etc.)
 * versus electronic/banking channels (Bank Transfer, Raast, Cheque, Online).
 */
function isPhysicalPaymentMethod(method?: string | null): boolean {
  if (!method) return true; // Default retail checkout is cash
  const m = method.trim().toLowerCase();
  if (
    m.includes('bank') ||
    m.includes('raast') ||
    m.includes('cheque') ||
    m.includes('check') ||
    m.includes('online') ||
    m.includes('transfer') ||
    m.includes('card')
  ) {
    return false;
  }
  return true;
}

/**
 * Safely normalizes and matches reference IDs across sales and customer ledgers
 */
function isMatchingSaleRef(ref?: string, saleId?: string, invoiceNum?: string): boolean {
  if (!ref) return false;
  const cleanRef = String(ref).trim().toLowerCase().replace(/^[#\s]+/, '');
  if (!cleanRef) return false;
  if (saleId && cleanRef === String(saleId).trim().toLowerCase().replace(/^[#\s]+/, '')) return true;
  if (invoiceNum && cleanRef === String(invoiceNum).trim().toLowerCase().replace(/^[#\s]+/, '')) return true;
  const refDigits = cleanRef.replace(/\D/g, '');
  const saleDigits = (saleId || invoiceNum || '').replace(/\D/g, '');
  if (refDigits && saleDigits && refDigits === saleDigits) return true;
  return false;
}

/**
 * Safely normalizes and matches reference IDs across purchases and vendor ledgers
 */
function isMatchingBillRef(ref?: string, purchaseId?: string, billNum?: string): boolean {
  if (!ref) return false;
  const cleanRef = String(ref).trim().toLowerCase().replace(/^[#\s]+/, '');
  if (!cleanRef) return false;
  if (purchaseId && cleanRef === String(purchaseId).trim().toLowerCase().replace(/^[#\s]+/, '')) return true;
  if (billNum && cleanRef === String(billNum).trim().toLowerCase().replace(/^[#\s]+/, '')) return true;
  const refDigits = cleanRef.replace(/\D/g, '');
  const billDigits = (billNum || purchaseId || '').replace(/\D/g, '');
  if (refDigits && billDigits && refDigits === billDigits) return true;
  return false;
}

/**
 * Formats a transaction date safely without timezone shift, returning both date and time display strings
 */
function formatTransactionDateTime(dateVal?: string | Date | null): { dateStr: string; timeStr: string } {
  if (!dateVal) return { dateStr: '—', timeStr: '' };
  const s = String(dateVal).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    const dObj = new Date(y, m - 1, d);
    return {
      dateStr: dObj.toLocaleDateString('en-PK', { month: 'short', day: 'numeric', year: 'numeric' }),
      timeStr: 'Counter Day Entry',
    };
  }
  const ts = parseToCalendarTimestamp(dateVal);
  if (ts <= 0) return { dateStr: String(dateVal), timeStr: '' };
  const dObj = new Date(ts);
  return {
    dateStr: dObj.toLocaleDateString('en-PK', { month: 'short', day: 'numeric', year: 'numeric' }),
    timeStr: dObj.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' }),
  };
}

export const IncomeStatementPage: React.FC<IncomeStatementPageProps> = ({
  sales,
  purchases,
  customerReturns,
  vendorReturns,
  products,
  expenses,
  vendors = [],
  vendorLedger = [],
  customerLedger = [],
  customers = [],
  onSaveExpense,
  onDeleteExpense,
  onGoToView,
  onViewInvoice,
  onViewPurchase,
  onOpenCashModal,
}) => {
  const [period, setPeriod] = useState<IncomeStatementPeriod>('this_month');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'statement' | 'expenses_manager'>('statement');
  const [compareWithPrevious, setCompareWithPrevious] = useState<boolean>(false);

  // Supplier Intelligence & Payback Advisory Interactive State
  const [paybackBufferPercent, setPaybackBufferPercent] = useState<number>(70);
  const [expandedSupplierIds, setExpandedSupplierIds] = useState<Set<string>>(new Set());
  const [supplierSearchQuery, setSupplierSearchQuery] = useState<string>('');
  const [supplierFilterType, setSupplierFilterType] = useState<'all' | 'with_payables' | 'with_sales' | 'settled'>('all');
  const [supplierSortBy, setSupplierSortBy] = useState<'payable' | 'revenue' | 'profit' | 'cashInHand' | 'recommended'>('payable');

  // Cash in Hand & Cash Flow Journal Modal State
  const [showCashJournalModal, setShowCashJournalModal] = useState<boolean>(false);
  const [cashJournalFilter, setCashJournalFilter] = useState<'all' | 'inflow' | 'outflow' | 'cash_only' | 'bank_only'>('all');
  const [cashJournalSearch, setCashJournalSearch] = useState<string>('');
  const [cashViewScope, setCashViewScope] = useState<'period' | 'all_time'>('period');
  const [showCashBookEntryModal, setShowCashBookEntryModal] = useState<boolean>(false);
  const [showDailyClosingModal, setShowDailyClosingModal] = useState<boolean>(false);
  const [physicalDrawerCount, setPhysicalDrawerCount] = useState<number | string>('');
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [postVarianceAdjustment, setPostVarianceAdjustment] = useState<boolean>(true);
  const [refreshKey, setRefreshKey] = useState<number>(0);

  const handleSaveCashBookEntry = (entryData: any) => {
    const list = getStoredCashBookEntries();
    const entryNumber = entryData.entryNumber || (list.length > 0 ? Math.max(...list.map(e => Number(e.entryNumber) || 0)) + 1 : 1);
    const newEntry: CashBookEntry = {
      ...entryData,
      id: entryData.id || `CBR-${Date.now()}`,
      entryNumber: typeof entryNumber === 'number' ? entryNumber : parseInt(entryNumber, 10) || 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const updated = [newEntry, ...list];
    saveStoredCashBookEntries(updated);
    setRefreshKey(k => k + 1);
    setShowCashBookEntryModal(false);
  };

  // Expense Modal State
  const [showExpenseModal, setShowExpenseModal] = useState<boolean>(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expenseForm, setExpenseForm] = useState<{
    title: string;
    category: ExpenseCategory;
    amount: number | string;
    date: string;
    paymentMethod: 'Cash' | 'Bank Transfer' | 'Cheque' | 'Online / Raast' | 'Other';
    paidTo: string;
    receiptNumber: string;
    notes: string;
  }>({
    title: '',
    category: 'Shop Rent',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    paymentMethod: 'Cash',
    paidTo: '',
    receiptNumber: '',
    notes: '',
  });

  // Expense List Search & Filter
  const [expenseSearch, setExpenseSearch] = useState<string>('');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<string>('all');

  // Drilldown Modal
  const [drilldownType, setDrilldownType] = useState<string | null>(null);

  // Calculate Reporting Periods
  const dateBoundaries = useMemo(() => {
    const now = new Date();
    let start = new Date(now);
    let end = new Date(now);
    let prevStart = new Date(now);
    let prevEnd = new Date(now);
    let label = 'This Month';
    let prevLabel = 'Previous Month';

    switch (period) {
      case 'today':
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
        prevStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 0, 0, 0, 0);
        prevEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 23, 59, 59, 999);
        label = `Today (${now.toLocaleDateString('en-PK', { month: 'short', day: 'numeric', year: 'numeric' })})`;
        prevLabel = 'Yesterday';
        break;
      case 'yesterday': {
        const yest = new Date(now);
        yest.setDate(yest.getDate() - 1);
        start = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 0, 0, 0, 0);
        end = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 23, 59, 59, 999);
        prevStart = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate() - 1, 0, 0, 0, 0);
        prevEnd = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate() - 1, 23, 59, 59, 999);
        label = `Yesterday (${start.toLocaleDateString('en-PK', { month: 'short', day: 'numeric', year: 'numeric' })})`;
        prevLabel = 'Day Before Yesterday';
        break;
      }
      case 'this_week': {
        const tempNow = new Date(now);
        const day = tempNow.getDay();
        const diff = tempNow.getDate() - day + (day === 0 ? -6 : 1);
        const startOfWeek = new Date(tempNow);
        startOfWeek.setDate(diff);
        startOfWeek.setHours(0, 0, 0, 0);
        start = startOfWeek;
        end = new Date(now);
        end.setHours(23, 59, 59, 999);
        prevStart = new Date(start);
        prevStart.setDate(prevStart.getDate() - 7);
        prevStart.setHours(0, 0, 0, 0);
        prevEnd = new Date(start);
        prevEnd.setDate(prevEnd.getDate() - 1);
        prevEnd.setHours(23, 59, 59, 999);
        label = 'This Week';
        prevLabel = 'Last Week';
        break;
      }
      case 'this_month':
        start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
        prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
        prevEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
        label = `${now.toLocaleString('default', { month: 'long' })} ${now.getFullYear()}`;
        prevLabel = `${prevStart.toLocaleString('default', { month: 'long' })} ${prevStart.getFullYear()}`;
        break;
      case 'last_month':
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
        prevStart = new Date(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0, 0);
        prevEnd = new Date(now.getFullYear(), now.getMonth() - 1, 0, 23, 59, 59, 999);
        label = `${start.toLocaleString('default', { month: 'long' })} ${start.getFullYear()}`;
        prevLabel = `${prevStart.toLocaleString('default', { month: 'long' })} ${prevStart.getFullYear()}`;
        break;
      case 'this_quarter': {
        const q = Math.floor(now.getMonth() / 3);
        start = new Date(now.getFullYear(), q * 3, 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), (q + 1) * 3, 0, 23, 59, 59, 999);
        prevStart = new Date(now.getFullYear(), (q - 1) * 3, 1, 0, 0, 0, 0);
        prevEnd = new Date(now.getFullYear(), q * 3, 0, 23, 59, 59, 999);
        label = `Q${q + 1} ${now.getFullYear()}`;
        prevLabel = `Q${q === 0 ? 4 : q} ${q === 0 ? now.getFullYear() - 1 : now.getFullYear()}`;
        break;
      }
      case 'this_year':
        start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
        prevStart = new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0);
        prevEnd = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
        label = `Fiscal Year ${now.getFullYear()}`;
        prevLabel = `Fiscal Year ${now.getFullYear() - 1}`;
        break;
      case 'last_year':
        start = new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0);
        end = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
        prevStart = new Date(now.getFullYear() - 2, 0, 1, 0, 0, 0, 0);
        prevEnd = new Date(now.getFullYear() - 2, 11, 31, 23, 59, 59, 999);
        label = `Fiscal Year ${now.getFullYear() - 1}`;
        prevLabel = `Fiscal Year ${now.getFullYear() - 2}`;
        break;
      case 'all_time':
        start = new Date(2020, 0, 1, 0, 0, 0, 0);
        end = new Date(2035, 11, 31, 23, 59, 59, 999);
        prevStart = new Date(2020, 0, 1, 0, 0, 0, 0);
        prevEnd = new Date(2035, 11, 31, 23, 59, 59, 999);
        label = 'All Time Records';
        prevLabel = 'N/A';
        break;
      case 'custom':
        if (customStartDate) {
          const [sy, sm, sd] = customStartDate.split('-').map(Number);
          start = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
        } else {
          start = new Date(2020, 0, 1, 0, 0, 0, 0);
        }
        if (customEndDate) {
          const [ey, em, ed] = customEndDate.split('-').map(Number);
          end = new Date(ey, em - 1, ed, 23, 59, 59, 999);
        } else {
          end = new Date();
          end.setHours(23, 59, 59, 999);
        }
        prevStart = new Date(start);
        prevEnd = new Date(end);
        label = `${customStartDate || 'Start'} to ${customEndDate || 'End'}`;
        prevLabel = 'Prior Custom Period';
        break;
    }

    return {
      start,
      end,
      startStr: formatDateToLocalYMD(start),
      endStr: formatDateToLocalYMD(end),
      prevStart,
      prevEnd,
      prevStartStr: formatDateToLocalYMD(prevStart),
      prevEndStr: formatDateToLocalYMD(prevEnd),
      label,
      prevLabel,
    };
  }, [period, customStartDate, customEndDate]);

  // Helper to compute income statement metrics for a specific date range
  const calculateStatementForDates = (sDate: Date, eDate: Date) => {
    const targetSales = sales.filter(s => isDateInRange(s.date || s.createdAt, sDate, eDate));
    const targetPurchases = purchases.filter(p => isDateInRange(p.date || p.createdAt, sDate, eDate));
    const targetCustomerReturns = customerReturns.filter(r => isDateInRange(r.date || (r as any).returnDate || r.createdAt, sDate, eDate));
    const targetVendorReturns = vendorReturns.filter(r => isDateInRange(r.date || (r as any).returnDate || r.createdAt, sDate, eDate));
    const targetExpenses = expenses.filter(e => isDateInRange(e.date || e.createdAt, sDate, eDate));

    // Execute standard calculation engine
    const metrics = calculateUnifiedMetrics({
      sales: targetSales,
      customerReturns: targetCustomerReturns,
      vendorReturns: targetVendorReturns,
      purchases: targetPurchases,
      expenses: targetExpenses,
      products,
    });

    return {
      grossSales: metrics.grossSalesBeforeDiscount,
      salesDiscounts: metrics.salesDiscounts,
      invoicedSales: metrics.grossRevenue,
      salesReturns: metrics.salesReturnsAmount,
      restockFeesCollected: metrics.restockFeesCollected,
      netSales: metrics.netRevenue,
      fifoCOGS: metrics.fifoCOGS,
      damagedLoss: metrics.damagedLoss,
      totalCOGS: metrics.totalCOGS,
      grossProfit: metrics.grossProfit,
      grossProfitMargin: metrics.grossMarginPercent,
      expensesByCategory: metrics.expensesByCategory,
      totalOperatingExpenses: metrics.totalOperatingExpenses,
      operatingIncome: metrics.operatingIncome,
      operatingMargin: metrics.operatingMarginPercent,
      otherIncomeTotal: metrics.otherIncome,
      netIncome: metrics.netIncome,
      netProfitMargin: metrics.netProfitMarginPercent,
      salesCount: metrics.salesCount,
      customerReturnsCount: targetCustomerReturns.length,
      expensesCount: metrics.expensesCount,
      purchasesCount: metrics.purchasesCount,
      purchasesTotal: metrics.purchasesSpend,
      totalCashReceived: metrics.totalCashReceived,
      totalCreditOutstanding: metrics.totalCreditOutstanding,
    };
  };

  // Main Period Statement
  const statement = useMemo(() => {
    return calculateStatementForDates(dateBoundaries.start, dateBoundaries.end);
  }, [dateBoundaries, sales, purchases, customerReturns, vendorReturns, expenses, products]);

  // Prior Period Statement (for Comparison Mode)
  const priorStatement = useMemo(() => {
    return calculateStatementForDates(dateBoundaries.prevStart, dateBoundaries.prevEnd);
  }, [dateBoundaries, sales, purchases, customerReturns, vendorReturns, expenses, products]);

  // Master Chronological Cash Movement Journal (All Inflows & Outflows)
  const allCashTransactions = useMemo(() => {
    interface CashJournalItem {
      id: string;
      date: string;
      type: 'inflow' | 'outflow';
      category: string;
      description: string;
      entityName?: string;
      referenceId?: string;
      paymentMethod: string;
      amount: number;
      isPhysicalCash: boolean;
    }

    const list: CashJournalItem[] = [];

    // 1. Direct Sales Counter Checkout Cash
    for (const s of sales) {
      const saleDate = s.date || s.createdAt || new Date().toISOString();

      // Strictly verify if this sale was made on credit (unpaid / charged to customer Khata)
      const isCreditSale = 
        s.paymentType === 'credit' || 
        s.paymentStatus === 'credit' || 
        (typeof s.paymentMethod === 'string' && s.paymentMethod.toLowerCase() === 'credit') ||
        (Number(s.balanceDue) >= Number(s.totalAmount) && Number(s.totalAmount) > 0 && (Number(s.amountReceived) || 0) <= 0) ||
        ((Number(s.amountReceived) || 0) <= 0 && Number(s.totalAmount) > 0 && s.paymentType !== 'cash');

      if (isCreditSale) {
        // Pure credit sales have ZERO cash collected at counter checkout!
        continue;
      }

      const totalAmt = Number(s.totalAmount) || 0;
      const balDue = Number(s.netBalanceDue !== undefined ? s.netBalanceDue : s.balanceDue) || 0;
      const rawRecv = Number(s.amountReceived) || 0;

      // Actual cash collected at counter checkout cannot exceed totalAmt - balDue (if partial/credit balance tracked)
      let maxPossibleCash = rawRecv;
      if (s.paymentType === 'partial' || s.paymentStatus === 'partial' || balDue > 0) {
        maxPossibleCash = Math.min(rawRecv, Math.max(0, totalAmt - balDue));
      }

      if (maxPossibleCash <= 0) continue;

      // Check if customer ledger has separate payment entries referencing this sale
      // Exclude credit notes from returns (CLE-CR-...) which are non-cash accounting adjustments!
      const linkedCustLedgerPayments = (customerLedger || [])
        .filter(e => 
          (isMatchingSaleRef(e.referenceId, s.id, (s as any).invoiceNumber) || 
           isMatchingSaleRef(e.billNumber, s.id, (s as any).invoiceNumber) ||
           e.id === `cleg-pay-${s.id}` ||
           e.id === `CLE-PAY-${s.id}` ||
           e.id.includes(s.id)) && 
          (e.type === 'payment_received' || (e.type as string) === 'credit') &&
          !e.id.startsWith('CLE-CR-') &&
          !(e.entryCode && e.entryCode.toLowerCase().includes('credit note')) &&
          !(e.description && e.description.toLowerCase().includes('credit note'))
        )
        .reduce((sum, e) => sum + (Number(e.amount ?? e.credit) || 0), 0);

      const checkoutReceived = Math.max(0, maxPossibleCash - linkedCustLedgerPayments);
      if (checkoutReceived > 0) {
        const payMethod = s.paymentMethod && s.paymentMethod.toLowerCase() !== 'credit' ? s.paymentMethod : 'Cash';
        list.push({
          id: `sale-cash-${s.id}`,
          date: saleDate,
          type: 'inflow',
          category: 'Counter POS Sale',
          description: `Cash received at counter for Invoice #${s.id}`,
          entityName: s.customerName || 'Walk-in Customer',
          referenceId: s.id,
          paymentMethod: payMethod,
          amount: checkoutReceived,
          isPhysicalCash: isPhysicalPaymentMethod(payMethod),
        });
      }
    }

    // 2. Customer Ledger Payments (Collections / Debt Recovery & Cash Refunds)
    for (const cle of (customerLedger || [])) {
      // Exclude non-cash credit notes and return adjustments!
      const isCreditNote = 
        cle.id.startsWith('CLE-CR-') || 
        (cle.entryCode && cle.entryCode.toLowerCase().includes('credit note')) ||
        (cle.description && cle.description.toLowerCase().includes('credit note')) ||
        (cle.description && cle.description.toLowerCase().includes('sales return'));

      if (isCreditNote) continue;

      // If this ledger entry is a synthetic checkout payment for an invoice that was on credit, ignore it!
      if (cle.id.startsWith('cleg-pay-') || cle.id.startsWith('CLE-PAY-')) {
        const saleRef = cle.referenceId || cle.billNumber || cle.id.replace(/^(cleg-pay-|CLE-PAY-)/, '');
        const matchedSale = sales.find(s => s.id === saleRef || (s as any).invoiceNumber === saleRef);
        if (matchedSale) {
          const isCredit = 
            matchedSale.paymentType === 'credit' || 
            matchedSale.paymentStatus === 'credit' || 
            (typeof matchedSale.paymentMethod === 'string' && matchedSale.paymentMethod.toLowerCase() === 'credit') ||
            (Number(matchedSale.balanceDue) >= Number(matchedSale.totalAmount) && Number(matchedSale.totalAmount) > 0 && (Number(matchedSale.amountReceived) || 0) <= 0);
          if (isCredit) {
            continue; // Must NEVER treat checkout payment row of a credit sale as cash inflow!
          }
        }
      }

      if (cle.type === 'payment_received') {
        const amt = Number(cle.amount ?? cle.credit) || 0;
        if (amt > 0) {
          const payMethod = cle.paymentMethod || 'Cash';
          list.push({
            id: cle.id,
            date: cle.date || cle.createdAt || new Date().toISOString(),
            type: 'inflow',
            category: 'Customer Debt Collection',
            description: cle.description || `Customer recovery payment (${cle.entryCode || 'Payment'})`,
            entityName: cle.customerName || 'Customer',
            referenceId: cle.billNumber || cle.referenceId || cle.id,
            paymentMethod: payMethod,
            amount: amt,
            isPhysicalCash: isPhysicalPaymentMethod(payMethod),
          });
        }
      } else if (cle.type === 'cash_refund') {
        // Prevent duplicate outflow if already explicitly recorded in customerReturns
        const isLinkedToCustomerReturn = customerReturns.some(cr =>
          (cr.id && (cle.referenceId === cr.id || cle.id.includes(cr.id))) ||
          (cr.returnNumber && (cle.billNumber === cr.returnNumber || cle.referenceId === cr.returnNumber))
        );

        if (!isLinkedToCustomerReturn) {
          const amt = Number(cle.amount ?? cle.debit) || 0;
          if (amt > 0) {
            const payMethod = cle.paymentMethod || 'Cash';
            list.push({
              id: cle.id,
              date: cle.date || cle.createdAt || new Date().toISOString(),
              type: 'outflow',
              category: 'Customer Cash Refund',
              description: cle.description || `Cash refund paid to customer (${cle.entryCode || 'Refund'})`,
              entityName: cle.customerName || 'Customer',
              referenceId: cle.billNumber || cle.referenceId || cle.id,
              paymentMethod: payMethod,
              amount: amt,
              isPhysicalCash: isPhysicalPaymentMethod(payMethod),
            });
          }
        }
      }
    }

    // 3. Customer Returns (Cash Refunds on returns and Restock Fees)
    for (const cr of customerReturns) {
      const isCashRefund = cr.refundMethod === 'cash_refund' || cr.refundMethod === ('cash' as any);
      const isBankRefund = cr.refundMethod === 'bank_refund';
      const refundAmt = Number(cr.totalRefundAmount ?? (cr as any).totalReturnAmount ?? 0);
      const feeAmt = Number(cr.deductionOrRestockFee ?? (cr as any).restockFee ?? 0);
      const crDate = cr.date || (cr as any).returnDate || cr.createdAt || new Date().toISOString();

      if ((isCashRefund || isBankRefund) && refundAmt > 0) {
        list.push({
          id: `cr-refund-${cr.id}`,
          date: crDate,
          type: 'outflow',
          category: 'Customer Return Refund',
          description: `${isCashRefund ? 'Cash' : 'Bank'} refund paid on Return Voucher #${cr.returnNumber || cr.id}`,
          entityName: cr.customerName || 'Customer',
          referenceId: cr.returnNumber || cr.id,
          paymentMethod: isCashRefund ? 'Cash' : 'Bank Transfer',
          amount: refundAmt,
          isPhysicalCash: isCashRefund,
        });
      }

      if (feeAmt > 0) {
        list.push({
          id: `cr-fee-${cr.id}`,
          date: crDate,
          type: 'inflow',
          category: 'Return Restock Fee',
          description: `Restock handling fee collected on Return #${cr.returnNumber || cr.id}`,
          entityName: cr.customerName || 'Customer',
          referenceId: cr.returnNumber || cr.id,
          paymentMethod: 'Cash',
          amount: feeAmt,
          isPhysicalCash: true,
        });
      }
    }

    // 4. Vendor Returns (Cash Refunds Received from Suppliers)
    for (const vr of vendorReturns) {
      const isCashRefund = vr.settlementMethod === 'cash_refund';
      const isBankRefund = vr.settlementMethod === 'bank_refund';
      const refundAmt = Number(vr.totalAmount ?? (vr as any).subtotal ?? 0);
      const vrDate = vr.date || (vr as any).returnDate || vr.createdAt || new Date().toISOString();

      if ((isCashRefund || isBankRefund) && refundAmt > 0) {
        // Prevent duplicate if already explicitly recorded in vendorLedger
        const alreadyInLedger = (vendorLedger || []).some(e => 
          (isMatchingBillRef(e.referenceId, vr.id, vr.returnNumber) || isMatchingBillRef(e.billNumber, vr.id, vr.returnNumber) || e.id === `VLE-VR-${vr.id}`) &&
          (e.type === 'cash_received' || (e.type as string) === 'credit')
        );

        if (!alreadyInLedger) {
          list.push({
            id: `vr-refund-${vr.id}`,
            date: vrDate,
            type: 'inflow',
            category: 'Vendor Cash Refund',
            description: `${isCashRefund ? 'Cash' : 'Bank'} refund received from supplier on Return #${vr.returnNumber || vr.id}`,
            entityName: vr.vendorName || 'Supplier',
            referenceId: vr.returnNumber || vr.id,
            paymentMethod: isCashRefund ? 'Cash' : 'Bank Transfer',
            amount: refundAmt,
            isPhysicalCash: isCashRefund,
          });
        }
      }
    }

    // 5. Operating Expenses
    for (const exp of expenses) {
      const amt = Number(exp.amount) || 0;
      if (amt > 0) {
        const payMethod = exp.paymentMethod || 'Cash';
        list.push({
          id: exp.id,
          date: exp.date || exp.createdAt || new Date().toISOString(),
          type: 'outflow',
          category: exp.category || 'Operating Expense',
          description: `${exp.title}${exp.paidTo ? ` • Paid to: ${exp.paidTo}` : ''}`,
          entityName: exp.paidTo || exp.category,
          referenceId: exp.expenseNumber || exp.receiptNumber || exp.id,
          paymentMethod: payMethod,
          amount: amt,
          isPhysicalCash: isPhysicalPaymentMethod(payMethod),
        });
      }
    }

    // 6. Purchases (Cash paid at purchase receiving)
    for (const pur of purchases) {
      const purDate = pur.date || pur.createdAt || new Date().toISOString();
      const rawPaid = Number(pur.amountPaid) || 0;
      if (rawPaid <= 0) continue;

      // Check if vendor ledger has separate cash_sent payment entries referencing this purchase
      // (Exclude debit notes VLE-VR-... and adjustment entries)
      const linkedVendorPayments = (vendorLedger || [])
        .filter(e => 
          (isMatchingBillRef(e.referenceId, pur.id, pur.billNumber) || 
           isMatchingBillRef(e.billNumber, pur.id, pur.billNumber) ||
           e.id === `CSH-PUR-${pur.id}` ||
           e.id === `vleg-pay-${pur.id}` ||
           e.id.includes(pur.id)) && 
          (e.type === 'cash_sent' || (e.type as string) === 'debit') &&
          !e.id.startsWith('VLE-VR-') &&
          !(e.entryCode && e.entryCode.toLowerCase().includes('debit note')) &&
          !(e.description && e.description.toLowerCase().includes('debit note'))
        )
        .reduce((sum, e) => sum + (Number(e.amount ?? e.debit) || 0), 0);

      const checkoutPaid = Math.max(0, rawPaid - linkedVendorPayments);
      if (checkoutPaid > 0) {
        const payMethod = pur.paymentMethod || 'Cash';
        list.push({
          id: `pur-pay-${pur.id}`,
          date: purDate,
          type: 'outflow',
          category: 'Purchase Bill Payment',
          description: `Payment made on purchase bill #${pur.billNumber || pur.id}`,
          entityName: pur.vendorName || 'Supplier',
          referenceId: pur.billNumber || pur.id,
          paymentMethod: payMethod,
          amount: checkoutPaid,
          isPhysicalCash: isPhysicalPaymentMethod(payMethod),
        });
      }
    }

    // 7. Vendor Ledger (Cash sent to suppliers or cash refunds received from suppliers)
    for (const vle of (vendorLedger || [])) {
      // Exclude non-cash Debit Notes and return adjustments!
      const isDebitNote = 
        vle.id.startsWith('VLE-VR-') || 
        (vle.entryCode && vle.entryCode.toLowerCase().includes('debit note')) ||
        (vle.description && vle.description.toLowerCase().includes('debit note')) ||
        (vle.description && vle.description.toLowerCase().includes('purchase return'));

      if (isDebitNote) continue;

      if (vle.type === 'cash_sent' || (vle.type as string) === 'debit') {
        // Exclude if this is a sale billed to a vendor (sourceType === 'sale' or entryCode starts with INV-)
        if (vle.entryCode && vle.entryCode.startsWith('INV-')) continue;
        if (vle.description && vle.description.startsWith('Sale / Invoice')) continue;

        const amt = Number(vle.amount ?? vle.debit) || 0;
        if (amt > 0) {
          const payMethod = vle.paymentMethod || 'Cash';
          list.push({
            id: vle.id,
            date: vle.date || vle.createdAt || new Date().toISOString(),
            type: 'outflow',
            category: 'Supplier Payment',
            description: vle.description || `Payment sent to supplier (${vle.entryCode || 'Cash Sent'})`,
            entityName: vle.vendorName || 'Supplier',
            referenceId: vle.billNumber || vle.referenceId || vle.id,
            paymentMethod: payMethod,
            amount: amt,
            isPhysicalCash: isPhysicalPaymentMethod(payMethod),
          });
        }
      } else if (vle.type === 'cash_received') {
        // Prevent duplicate inflow if already tracked under vendorReturns
        const isLinkedToVendorReturn = vendorReturns.some(vr => 
          vr.id === vle.referenceId || vr.returnNumber === vle.billNumber || vle.id.includes(vr.id)
        );

        if (!isLinkedToVendorReturn) {
          const amt = Number(vle.amount ?? vle.credit) || 0;
          if (amt > 0) {
            const payMethod = vle.paymentMethod || 'Cash';
            list.push({
              id: vle.id,
              date: vle.date || vle.createdAt || new Date().toISOString(),
              type: 'inflow',
              category: 'Vendor Cash Refund',
              description: vle.description || `Cash refund received from supplier (${vle.entryCode || 'Cash Recv'})`,
              entityName: vle.vendorName || 'Supplier',
              referenceId: vle.billNumber || vle.referenceId || vle.id,
              paymentMethod: payMethod,
              amount: amt,
              isPhysicalCash: isPhysicalPaymentMethod(payMethod),
            });
          }
        }
      }
    }

    // 9. Manual Roznamcha Cash Book Entries (Manual business/personal, owner, loan, contra transfers)
    const storedCbEntries = getStoredCashBookEntries();
    for (const cb of storedCbEntries) {
      if (cb.isVoided && !cb.isReversal) continue;
      const amt = Number(cb.amount) || 0;
      if (amt <= 0) continue;
      const isIn = cb.direction === 'in';
      list.push({
        id: cb.id,
        date: cb.date || cb.createdAt || new Date().toISOString(),
        type: isIn ? 'inflow' : 'outflow',
        category: cb.title || cb.entryType,
        description: cb.notes || cb.title,
        entityName: cb.partyName || 'Party',
        referenceId: cb.sourceEntityId || cb.entryNumber?.toString(),
        paymentMethod: cb.paymentMethod || 'Cash',
        amount: amt,
        isPhysicalCash: cb.channel === 'cash_drawer',
      });
    }

    // 8. Master deduplication pass: eliminate duplicate transactions across checkouts and ledgers
    const uniqueList: CashJournalItem[] = [];
    const seenTxIds = new Set<string>();
    const seenTxTuples = new Set<string>();

    for (const tx of list) {
      if (!tx || !tx.id) continue;
      if (seenTxIds.has(tx.id)) continue;

      const dateDay = (tx.date || '').slice(0, 10);
      const roundedAmt = Math.round(tx.amount);
      const cleanRef = (tx.referenceId || '').trim().toLowerCase().replace(/^[#\s]+/, '');

      let tupleKey = '';
      if (cleanRef && roundedAmt > 0) {
        tupleKey = `${tx.type}:${cleanRef}:${roundedAmt}:${dateDay}`;
      } else if (roundedAmt > 0 && tx.entityName) {
        const entClean = tx.entityName.trim().toLowerCase();
        tupleKey = `${tx.type}:${entClean}:${roundedAmt}:${dateDay}`;
      }

      if (tupleKey && seenTxTuples.has(tupleKey)) {
        continue;
      }

      seenTxIds.add(tx.id);
      if (tupleKey) seenTxTuples.add(tupleKey);
      uniqueList.push(tx);
    }

    return uniqueList.sort((a, b) => parseToCalendarTimestamp(a.date) - parseToCalendarTimestamp(b.date));
  }, [sales, customerLedger, customerReturns, vendorReturns, expenses, purchases, vendorLedger, refreshKey]);

  // Period Cash Flow & Cash in Hand Liquidity Metrics (Physical Drawer + Bank/Online Accounts)
  const cashMetrics = useMemo(() => {
    const priorTxs = allCashTransactions.filter(t => parseToCalendarTimestamp(t.date) < dateBoundaries.start.getTime());
    
    // Unified Opening Cash in Hand (Physical cash notes + Bank & Online accounts)
    const openingCashInHand = priorTxs.reduce(
      (acc, t) => t.type === 'inflow' ? acc + t.amount : acc - t.amount,
      0
    );
    const openingPhysicalCash = priorTxs.reduce(
      (acc, t) => t.isPhysicalCash ? (t.type === 'inflow' ? acc + t.amount : acc - t.amount) : acc,
      0
    );
    const openingBankCash = openingCashInHand - openingPhysicalCash;

    const periodTxs = allCashTransactions.filter(t => isDateInRange(t.date, dateBoundaries.start, dateBoundaries.end));

    // Inflow Breakdown
    let posCashInflows = 0;
    let customerRecoveryInflows = 0;
    let vendorRefundInflows = 0;
    let restockFeeInflows = 0;
    let otherCashInflows = 0;

    let totalPeriodCashInflows = 0;      // Physical drawer cash
    let totalPeriodBankInflows = 0;      // Non-cash / bank receipts
    let totalPeriodOperatingInflows = 0; // Total liquid inflows across all channels (Cash + Bank)

    // Outflow Breakdown
    let expenseCashOutflows = 0;
    let expenseBankOutflows = 0;
    let supplierCashOutflows = 0;
    let supplierBankOutflows = 0;
    let customerReturnRefundOutflows = 0;
    let otherCashOutflows = 0;

    let totalPeriodCashOutflows = 0;      // Physical drawer disbursements
    let totalPeriodBankOutflows = 0;      // Non-cash / bank disbursements
    let totalPeriodOperatingOutflows = 0; // Total liquid disbursements across all channels (Cash + Bank)

    for (const t of periodTxs) {
      if (t.type === 'inflow') {
        totalPeriodOperatingInflows += t.amount;
        if (t.isPhysicalCash) {
          totalPeriodCashInflows += t.amount;
          if (t.category === 'Counter POS Sale') posCashInflows += t.amount;
          else if (t.category === 'Customer Debt Collection') customerRecoveryInflows += t.amount;
          else if (t.category === 'Vendor Cash Refund') vendorRefundInflows += t.amount;
          else if (t.category === 'Return Restock Fee') restockFeeInflows += t.amount;
          else otherCashInflows += t.amount;
        } else {
          totalPeriodBankInflows += t.amount;
        }
      } else {
        totalPeriodOperatingOutflows += t.amount;
        if (t.isPhysicalCash) {
          totalPeriodCashOutflows += t.amount;
          if (t.category === 'Customer Return Refund' || t.category === 'Customer Cash Refund') {
            customerReturnRefundOutflows += t.amount;
          } else if (t.category === 'Purchase Bill Payment' || t.category === 'Supplier Payment') {
            supplierCashOutflows += t.amount;
          } else if (t.category === 'Operating Expense') {
            expenseCashOutflows += t.amount;
          } else {
            otherCashOutflows += t.amount;
          }
        } else {
          totalPeriodBankOutflows += t.amount;
          if (t.category === 'Purchase Bill Payment' || t.category === 'Supplier Payment') {
            supplierBankOutflows += t.amount;
          } else if (t.category === 'Operating Expense') {
            expenseBankOutflows += t.amount;
          }
        }
      }
    }

    const netPeriodCashFlow = totalPeriodOperatingInflows - totalPeriodOperatingOutflows; // Net total liquid flow
    const netPhysicalDrawerFlow = totalPeriodCashInflows - totalPeriodCashOutflows; // Net physical drawer change
    const closingCashInHand = openingCashInHand + netPeriodCashFlow; // Unified closing cash in hand
    const closingPhysicalCash = openingPhysicalCash + netPhysicalDrawerFlow;
    
    // All-time cumulative Cash in Hand (Physical drawer notes + Bank & Online accounts)
    const allTimeCashInHand = allCashTransactions.reduce(
      (acc, t) => t.type === 'inflow' ? acc + t.amount : acc - t.amount,
      0
    );
    const allTimeDrawerCash = allCashTransactions.reduce(
      (acc, t) => t.isPhysicalCash ? (t.type === 'inflow' ? acc + t.amount : acc - t.amount) : acc,
      0
    );
    const allTimeBankCash = allTimeCashInHand - allTimeDrawerCash;

    const netRev = statement.netSales || 1;
    const cashRealizationPercent = Math.min(100, Math.max(0, (totalPeriodOperatingInflows / netRev) * 100));

    // Profit in hand vs receivables
    const realizedRatio = Math.min(1, Math.max(0, totalPeriodOperatingInflows / netRev));
    const profitInHand = statement.netIncome * realizedRatio;
    const profitInReceivables = statement.netIncome - profitInHand;

    return {
      openingCashInHand,           // Unified opening cash in hand (Physical + Bank)
      openingPhysicalCash,         // Physical drawer opening notes
      openingBankCash,             // Bank & online opening balance
      posCashInflows,
      customerRecoveryInflows,
      vendorRefundInflows,
      restockFeeInflows,
      otherCashInflows,
      totalPeriodCashInflows,      // Physical drawer cash
      totalPeriodBankInflows,      // Digital / bank receipts
      totalPeriodOperatingInflows, // Total liquid operating inflows (Cash + Bank)
      expenseCashOutflows,
      expenseBankOutflows,
      supplierCashOutflows,
      supplierBankOutflows,
      customerReturnRefundOutflows,
      otherCashOutflows,
      totalPeriodCashOutflows,     // Physical drawer disbursements
      totalPeriodBankOutflows,     // Digital / bank disbursements
      totalPeriodOperatingOutflows,// Total liquid operating disbursements (Cash + Bank)
      netPeriodCashFlow,           // Net total liquid operating cash flow
      netPhysicalDrawerFlow,       // Net physical drawer cash change
      closingCashInHand,           // Unified closing cash in hand (Opening + Inflows - Outflows)
      closingPhysicalCash,         // Opening drawer + net physical drawer flow
      allTimeCashInHand,           // Unified all-time cash in hand across physical & bank accounts
      allTimeDrawerCash,           // Cumulative physical cash in drawer
      allTimeBankCash,             // Cumulative bank/online cash
      cashRealizationPercent,
      profitInHand,
      profitInReceivables,
      cashReceivables: statement.totalCreditOutstanding || 0,
      periodTransactionsCount: periodTxs.length,
      allTransactionsCount: allCashTransactions.length,
    };
  }, [allCashTransactions, dateBoundaries, statement]);

  // Advanced Supplier Financial Intelligence & Payback Advisory Engine
  const advancedBreakdown = useMemo(() => {
    const targetSales = sales.filter(s => isDateInRange(s.date || s.createdAt, dateBoundaries.start, dateBoundaries.end));
    const prodMap = buildProductLookupMap(products);

    // Build comprehensive product-to-vendor lookup map
    const productToVendorMap = new Map<string, string>();

    // 1. Direct product.vendorId
    for (const p of products) {
      if (p.vendorId) {
        productToVendorMap.set(p.id, p.vendorId);
        if (p.internalId) productToVendorMap.set(p.internalId, p.vendorId);
      }
    }

    // 2. Vendor linkedProductIds
    for (const v of vendors) {
      if (v.linkedProductIds && Array.isArray(v.linkedProductIds)) {
        for (const pid of v.linkedProductIds) {
          if (!productToVendorMap.has(pid)) {
            productToVendorMap.set(pid, v.id);
          }
        }
      }
    }

    // 3. Purchase items history (if product has historical purchase bills from a vendor)
    for (const pur of purchases) {
      if (pur.vendorId && pur.items && Array.isArray(pur.items)) {
        for (const pi of pur.items) {
          if (pi.productId && !productToVendorMap.has(pi.productId)) {
            productToVendorMap.set(pi.productId, pur.vendorId);
          }
          if (pi.internalId && !productToVendorMap.has(pi.internalId)) {
            productToVendorMap.set(pi.internalId, pur.vendorId);
          }
        }
      }
    }

    // Mutable supplier accumulator
    interface MutableSupplierData {
      id: string;
      name: string;
      phone?: string;
      contactPerson?: string;
      revenueGenerated: number;
      cogs: number;
      grossProfit: number;
      grossMarginPercent: number;
      cashInHand: number;
      receivables: number;
      itemsSold: number;
      currentPayable: number;
      recommendedPayback: number;
      paybackCoverageRatio: number;
      advisoryStatus: 'full_settlement' | 'partial_advised' | 'no_due' | 'advance' | 'cash_constrained';
      advisoryNote: string;
      itemsMap: Map<string, SupplierItemPerformance>;
    }

    const vendorMap = new Map<string, MutableSupplierData>();

    for (const v of vendors) {
      vendorMap.set(v.id, {
        id: v.id,
        name: v.businessName || 'Supplier',
        phone: v.phone || v.secondaryPhone,
        contactPerson: v.contactPerson,
        revenueGenerated: 0,
        cogs: 0,
        grossProfit: 0,
        grossMarginPercent: 0,
        cashInHand: 0,
        receivables: 0,
        itemsSold: 0,
        currentPayable: calculateVendorBalance(v.id, vendors, purchases, sales, vendorLedger, v.businessName),
        recommendedPayback: 0,
        paybackCoverageRatio: 0,
        advisoryStatus: 'no_due',
        advisoryNote: '',
        itemsMap: new Map<string, SupplierItemPerformance>(),
      });
    }

    const unassigned: MutableSupplierData = {
      id: 'unassigned',
      name: 'Direct / Unassigned Products',
      revenueGenerated: 0,
      cogs: 0,
      grossProfit: 0,
      grossMarginPercent: 0,
      cashInHand: 0,
      receivables: 0,
      itemsSold: 0,
      currentPayable: 0,
      recommendedPayback: 0,
      paybackCoverageRatio: 0,
      advisoryStatus: 'no_due',
      advisoryNote: 'Directly sourced inventory without vendor debt.',
      itemsMap: new Map<string, SupplierItemPerformance>(),
    };

    // Iterate through all period sales to attribute revenues, COGS, profit, and realized cash
    for (const s of targetSales) {
      if (!s.items || !Array.isArray(s.items)) continue;

      // Realization ratio for this specific sale
      const isCreditSale = 
        s.paymentType === 'credit' || 
        s.paymentStatus === 'credit' || 
        (typeof s.paymentMethod === 'string' && s.paymentMethod.toLowerCase() === 'credit') ||
        (Number(s.balanceDue) >= Number(s.totalAmount) && Number(s.totalAmount) > 0 && (Number(s.amountReceived) || 0) <= 0);

      const saleTotal = safeFinancialNumber(s.totalAmount, 0);
      let saleCashReceived = 0;
      if (isCreditSale) {
        saleCashReceived = 0;
      } else if (s.paymentType === 'cash') {
        saleCashReceived = saleTotal;
      } else {
        saleCashReceived = Math.min(saleTotal, Math.max(0, safeFinancialNumber(s.amountReceived, saleTotal)));
      }

      const saleCashRatio = saleTotal > 0 ? (saleCashReceived / saleTotal) : 1;

      for (const item of s.items) {
        const qty = safeFinancialNumber(item.netQuantity !== undefined ? item.netQuantity : item.quantity, 0);
        if (qty <= 0) continue;

        const prod = prodMap.get(item.productId) || prodMap.get(item.internalId);
        const lineRevenue = safeFinancialNumber(item.netLineTotal ?? (qty * item.unitPrice), 0);

        // Accurate COGS calculation: priority FIFO cogs -> fifoCost * qty -> item.costPrice * qty -> prod.costPrice * qty
        const lineCogs = safeFinancialNumber(
          item.cogs ?? (item.fifoCost ? item.fifoCost * qty : (item.costPrice ? item.costPrice * qty : (prod?.costPrice ? prod.costPrice * qty : 0))),
          0
        );
        const lineCashInHand = Math.round(lineRevenue * saleCashRatio);
        const lineReceivable = Math.max(0, lineRevenue - lineCashInHand);

        // Resolve vendor
        let matchedVendorId = productToVendorMap.get(item.productId) || productToVendorMap.get(item.internalId);
        if (!matchedVendorId && prod && prod.vendorId) {
          matchedVendorId = prod.vendorId;
        }

        const targetVendor = (matchedVendorId && vendorMap.has(matchedVendorId)) 
          ? vendorMap.get(matchedVendorId)! 
          : unassigned;

        // Aggregate vendor totals
        targetVendor.revenueGenerated += lineRevenue;
        targetVendor.cogs += lineCogs;
        targetVendor.cashInHand += lineCashInHand;
        targetVendor.receivables += lineReceivable;
        targetVendor.itemsSold += qty;

        // Aggregate item breakdown
        const itemKey = item.productId || item.internalId || item.productName || 'unknown-item';
        let itemPerf = targetVendor.itemsMap.get(itemKey);
        if (!itemPerf) {
          const itemCost = safeFinancialNumber(item.fifoCost || item.costPrice || prod?.costPrice, 0);
          itemPerf = {
            productId: item.productId || '',
            internalId: item.internalId || prod?.internalId || '',
            productName: item.productName || prod?.name || 'Unnamed Item',
            brandName: item.brandName || prod?.brandName || '',
            typeName: item.typeName || prod?.typeName || '',
            quantitySold: 0,
            avgSellingPrice: item.unitPrice || 0,
            unitCost: itemCost,
            revenueGenerated: 0,
            cogs: 0,
            grossProfit: 0,
            grossMarginPercent: 0,
            cashInHand: 0,
            receivables: 0,
          };
          targetVendor.itemsMap.set(itemKey, itemPerf);
        }

        itemPerf.quantitySold += qty;
        itemPerf.revenueGenerated += lineRevenue;
        itemPerf.cogs += lineCogs;
        itemPerf.grossProfit = itemPerf.revenueGenerated - itemPerf.cogs;
        itemPerf.grossMarginPercent = itemPerf.revenueGenerated > 0 
          ? Math.round((itemPerf.grossProfit / itemPerf.revenueGenerated) * 1000) / 10 
          : 0;
        itemPerf.cashInHand += lineCashInHand;
        itemPerf.receivables += lineReceivable;
        itemPerf.avgSellingPrice = itemPerf.quantitySold > 0 
          ? Math.round((itemPerf.revenueGenerated / itemPerf.quantitySold) * 10) / 10 
          : itemPerf.avgSellingPrice;
      }
    }

    // Available liquid cash across physical till and bank accounts
    const totalLiquidCash = Math.max(0, cashMetrics.allTimeCashInHand);
    const disbursableCashPool = Math.round(totalLiquidCash * (paybackBufferPercent / 100));

    // Convert map to final intelligence list and compute smart recommendations
    const rawList = Array.from(vendorMap.values());
    if (unassigned.revenueGenerated > 0 || unassigned.itemsSold > 0) {
      rawList.push(unassigned);
    }

    // Filter suppliers that have either sales activity or non-zero payable
    const relevantSuppliers = rawList.filter(v => v.revenueGenerated > 0 || v.itemsSold > 0 || v.currentPayable !== 0);

    const supplierList: SupplierFinancialIntelligence[] = relevantSuppliers.map(v => {
      const grossProfit = v.revenueGenerated - v.cogs;
      const grossMarginPercent = v.revenueGenerated > 0 
        ? Math.round((grossProfit / v.revenueGenerated) * 1000) / 10 
        : 0;

      const itemsList = Array.from(v.itemsMap.values()).sort((a, b) => b.revenueGenerated - a.revenueGenerated);

      let recommendedPayback = 0;
      let advisoryStatus: 'full_settlement' | 'partial_advised' | 'no_due' | 'advance' | 'cash_constrained' = 'no_due';
      let advisoryNote = '';

      if (v.id === 'unassigned') {
        advisoryStatus = 'no_due';
        advisoryNote = 'Direct / non-vendor inventory. ₨ 0 payable.';
      } else if (v.currentPayable < 0) {
        advisoryStatus = 'advance';
        advisoryNote = `Advance balance of ${formatPKR(Math.abs(v.currentPayable))} with supplier. No payback due.`;
      } else if (v.currentPayable === 0) {
        advisoryStatus = 'no_due';
        advisoryNote = 'All supplier bills are fully settled (₨ 0 owed).';
      } else {
        // currentPayable > 0
        if (totalLiquidCash <= 0) {
          recommendedPayback = 0;
          advisoryStatus = 'cash_constrained';
          advisoryNote = 'Liquidity Warning: Total business cash in hand is ₨ 0 or negative. Hold vendor paybacks until customer debt recovers.';
        } else {
          // If items sold realized enough cash to clear or exceed payable
          if (v.cashInHand >= v.currentPayable) {
            recommendedPayback = Math.min(v.currentPayable, disbursableCashPool);
            if (disbursableCashPool >= v.currentPayable) {
              advisoryStatus = 'full_settlement';
              advisoryNote = `100% Safe Settlement: Item sales realized ${formatPKR(v.cashInHand)} cash in hand, fully covering the ${formatPKR(v.currentPayable)} payable. Ready to settle in full.`;
            } else {
              advisoryStatus = 'partial_advised';
              advisoryNote = `Item sales earned ${formatPKR(v.cashInHand)} cash, but business cash reserve limit of ${formatPKR(disbursableCashPool)} caps disbursement to maintain operating cushion.`;
            }
          } else if (v.cashInHand > 0) {
            // Partial cash realized from item sales
            const basePayout = Math.min(v.currentPayable, v.cashInHand);
            // Can we allocate up to basePayout or proportional share of pool?
            recommendedPayback = Math.min(v.currentPayable, disbursableCashPool, Math.max(basePayout, Math.round(v.currentPayable * 0.4)));
            advisoryStatus = 'partial_advised';
            advisoryNote = `Advised Payback: ${formatPKR(recommendedPayback)}. Disburses ${formatPKR(v.cashInHand)} cash collected from item sales${v.receivables > 0 ? ` (${formatPKR(v.receivables)} remains pending customer credit)` : ''}.`;
          } else {
            // v.cashInHand === 0
            if (v.revenueGenerated > 0) {
              recommendedPayback = Math.min(v.currentPayable, disbursableCashPool);
              advisoryStatus = 'partial_advised';
              advisoryNote = `Items generated ${formatPKR(v.revenueGenerated)} revenue but 100% is pending customer credit. Pay up to ${formatPKR(recommendedPayback)} from business cash reserve if payment is due.`;
            } else {
              recommendedPayback = Math.min(v.currentPayable, disbursableCashPool);
              advisoryStatus = 'partial_advised';
              advisoryNote = `No items sold this period. Outstanding payable is ${formatPKR(v.currentPayable)}. Up to ${formatPKR(recommendedPayback)} can be disbursed from cash reserve.`;
            }
          }
        }
      }

      const paybackCoverageRatio = v.currentPayable > 0 
        ? Math.min(100, Math.round((recommendedPayback / v.currentPayable) * 100)) 
        : 100;

      return {
        id: v.id,
        name: v.name,
        phone: v.phone,
        contactPerson: v.contactPerson,
        itemsSold: v.itemsSold,
        distinctProductsCount: itemsList.length,
        revenueGenerated: v.revenueGenerated,
        cogs: v.cogs,
        grossProfit,
        grossMarginPercent,
        cashInHand: v.cashInHand,
        receivables: v.receivables,
        currentPayable: v.currentPayable,
        recommendedPayback,
        paybackCoverageRatio,
        advisoryStatus,
        advisoryNote,
        itemsList,
      };
    });

    // Summary totals
    const totalSupplierPayables = supplierList.reduce((acc, s) => s.currentPayable > 0 ? acc + s.currentPayable : acc, 0);
    const totalSupplierRevenue = supplierList.reduce((acc, s) => acc + s.revenueGenerated, 0);
    const totalSupplierCogs = supplierList.reduce((acc, s) => acc + s.cogs, 0);
    const totalSupplierProfit = totalSupplierRevenue - totalSupplierCogs;
    const totalSupplierCashInHand = supplierList.reduce((acc, s) => acc + s.cashInHand, 0);
    const totalSupplierReceivables = supplierList.reduce((acc, s) => acc + s.receivables, 0);
    const totalRecommendedPayback = supplierList.reduce((acc, s) => acc + s.recommendedPayback, 0);

    return {
      supplierList,
      totalSupplierPayables,
      totalSupplierRevenue,
      totalSupplierCogs,
      totalSupplierProfit,
      totalSupplierCashInHand,
      totalSupplierReceivables,
      totalRecommendedPayback,
      disbursableCashPool,
      totalLiquidCash,
    };
  }, [sales, purchases, vendorLedger, vendorReturns, products, vendors, dateBoundaries, cashMetrics, paybackBufferPercent]);

  // Filtered and Sorted Suppliers for the UI
  const filteredSuppliers = useMemo(() => {
    let list = advancedBreakdown.supplierList;

    if (supplierSearchQuery.trim()) {
      const q = supplierSearchQuery.toLowerCase().trim();
      list = list.filter(s => 
        s.name.toLowerCase().includes(q) ||
        (s.contactPerson && s.contactPerson.toLowerCase().includes(q)) ||
        (s.phone && s.phone.toLowerCase().includes(q)) ||
        s.itemsList.some(it => 
          it.productName.toLowerCase().includes(q) ||
          it.internalId.toLowerCase().includes(q) ||
          it.brandName.toLowerCase().includes(q) ||
          it.typeName.toLowerCase().includes(q)
        )
      );
    }

    if (supplierFilterType === 'with_payables') {
      list = list.filter(s => s.currentPayable > 0);
    } else if (supplierFilterType === 'with_sales') {
      list = list.filter(s => s.revenueGenerated > 0 || s.itemsSold > 0);
    } else if (supplierFilterType === 'settled') {
      list = list.filter(s => s.currentPayable <= 0);
    }

    return [...list].sort((a, b) => {
      if (supplierSortBy === 'payable') return b.currentPayable - a.currentPayable;
      if (supplierSortBy === 'revenue') return b.revenueGenerated - a.revenueGenerated;
      if (supplierSortBy === 'profit') return b.grossProfit - a.grossProfit;
      if (supplierSortBy === 'cashInHand') return b.cashInHand - a.cashInHand;
      if (supplierSortBy === 'recommended') return b.recommendedPayback - a.recommendedPayback;
      return 0;
    });
  }, [advancedBreakdown.supplierList, supplierSearchQuery, supplierFilterType, supplierSortBy]);

  // Helpers for expandable supplier items
  const toggleExpandSupplier = (vendorId: string) => {
    setExpandedSupplierIds(prev => {
      const next = new Set(prev);
      if (next.has(vendorId)) {
        next.delete(vendorId);
      } else {
        next.add(vendorId);
      }
      return next;
    });
  };

  const expandAllSuppliers = () => {
    setExpandedSupplierIds(new Set(advancedBreakdown.supplierList.map(s => s.id)));
  };

  const collapseAllSuppliers = () => {
    setExpandedSupplierIds(new Set());
  };

  // Handle Expense Modal Actions
  const handleOpenAddExpense = () => {
    setEditingExpense(null);
    setExpenseForm({
      title: '',
      category: 'Shop Rent',
      amount: '',
      date: new Date().toISOString().split('T')[0],
      paymentMethod: 'Cash',
      paidTo: '',
      receiptNumber: '',
      notes: '',
    });
    setShowExpenseModal(true);
  };

  const handleOpenEditExpense = (expense: Expense) => {
    setEditingExpense(expense);
    setExpenseForm({
      title: expense.title,
      category: expense.category,
      amount: expense.amount,
      date: expense.date,
      paymentMethod: expense.paymentMethod || 'Cash',
      paidTo: expense.paidTo || '',
      receiptNumber: expense.receiptNumber || '',
      notes: expense.notes || '',
    });
    setShowExpenseModal(true);
  };

  const handleSaveExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!expenseForm.title.trim()) return;
    const numAmount = Math.max(0, Number(expenseForm.amount) || 0);

    onSaveExpense({
      id: editingExpense?.id,
      title: expenseForm.title.trim(),
      category: expenseForm.category,
      amount: numAmount,
      date: expenseForm.date,
      paymentMethod: expenseForm.paymentMethod,
      paidTo: expenseForm.paidTo.trim() || undefined,
      receiptNumber: expenseForm.receiptNumber.trim() || undefined,
      notes: expenseForm.notes.trim() || undefined,
    });

    setShowExpenseModal(false);
  };

  // Filtered Expenses List
  const filteredExpenses = useMemo(() => {
    return expenses.filter(e => {
      const matchesSearch = 
        (e.title || '').toLowerCase().includes(expenseSearch.toLowerCase()) ||
        (e.expenseNumber || '').toLowerCase().includes(expenseSearch.toLowerCase()) ||
        (e.paidTo || '').toLowerCase().includes(expenseSearch.toLowerCase()) ||
        (e.receiptNumber || '').toLowerCase().includes(expenseSearch.toLowerCase());
      
      const matchesCategory = expenseCategoryFilter === 'all' || e.category === expenseCategoryFilter;
      return matchesSearch && matchesCategory;
    }).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [expenses, expenseSearch, expenseCategoryFilter]);

  // Export Income Statement to Excel / CSV
  const handleExportStatementExcel = () => {
    const data = [
      ['KFH FILTER HOUSE & PRECISION SPARE PARTS'],
      ['STATEMENT OF PROFIT AND LOSS (INCOME STATEMENT)'],
      [`Period: ${dateBoundaries.label} (${dateBoundaries.startStr} to ${dateBoundaries.endStr})`],
      [`Generated: ${new Date().toLocaleString('en-PK')}`],
      ['Currency: Pakistani Rupee (PKR - ₨)'],
      [''],
      ['ACCOUNTING CLASSIFICATION', 'CURRENT PERIOD (PKR)', 'NOTES / DETAIL'],
      ['I. REVENUE FROM OPERATIONS', '', ''],
      ['  Gross Sales (Invoiced Revenue)', statement.grossSales, `${statement.salesCount} Sales Invoices`],
      ['  Less: Sales Returns & Credit Notes', -statement.salesReturns, `${statement.customerReturnsCount} Return Vouchers`],
      ['  Less: Trade Discounts Allowed', -statement.salesDiscounts, 'Cash & Volume Discounts'],
      ['TOTAL NET REVENUE', statement.netSales, 'Net Operating Inflow'],
      [''],
      ['II. COST OF GOODS SOLD (COGS)', '', ''],
      ['  Cost of Stock Sold (FIFO Valuation)', statement.fifoCOGS, 'Direct Weighted Landed Cost'],
      ['  Damaged / Scrap Inventory Losses', statement.damagedLoss, 'Write-offs from Returns'],
      ['TOTAL COST OF GOODS SOLD', statement.totalCOGS, 'Cost of Goods Sold'],
      [''],
      ['GROSS PROFIT / (TRADING LOSS)', statement.grossProfit, `Gross Margin: ${statement.grossProfitMargin.toFixed(2)}%`],
      [''],
      ['III. OPERATING EXPENSES (OPEX)', '', ''],
      ...EXPENSE_CATEGORIES.map(cat => [
        `  ${cat}`,
        statement.expensesByCategory[cat] || 0,
        'Shop Overhead'
      ]),
      ['TOTAL OPERATING EXPENSES', statement.totalOperatingExpenses, `${statement.expensesCount} Logged Expenses`],
      [''],
      ['OPERATING INCOME / EBIT', statement.operatingIncome, `Operating Margin: ${statement.operatingMargin.toFixed(2)}%`],
      [''],
      ['IV. OTHER INCOME / ADJUSTMENTS', '', ''],
      ['  Restock & Handling Fees Collected', statement.restockFeesCollected, 'Sales Returns Restock Fee'],
      ['TOTAL OTHER INCOME', statement.otherIncomeTotal, 'Non-core Inflow'],
      [''],
      ['NET PROFIT / NET INCOME (BOTTOM LINE)', statement.netIncome, `Net Margin: ${statement.netProfitMargin.toFixed(2)}%`],
      [''],
      ['V. CASH IN HAND & REALIZED LIQUIDITY RECONCILIATION', '', ''],
      ['  Opening Cash in Hand (Period Start)', cashMetrics.openingCashInHand, 'Beginning Liquid Cash (Physical + Accounts)'],
      ['  Add: Counter POS Cash Sales', cashMetrics.posCashInflows, 'Cash Collected at Counter Checkout'],
      ['  Add: Customer Recoveries & Collections', cashMetrics.customerRecoveryInflows, 'Customer Ledger Debt Payments'],
      ['  Add: Supplier Cash Refunds Received', cashMetrics.vendorRefundInflows, 'Vendor Cash Returns'],
      ['  Add: Return Restock Fees Collected', cashMetrics.restockFeeInflows, 'Cash Handling Fees'],
      ['  Add: Non-Cash Receipts (Bank / Raast)', cashMetrics.totalPeriodBankInflows, 'Direct Bank/Online Receipts'],
      ['TOTAL CASH & OPERATING INFLOWS', cashMetrics.totalPeriodOperatingInflows, 'Total Liquid Operating Inflows'],
      ['  Less: Operating Expenses Paid in Cash', -cashMetrics.expenseCashOutflows, 'Cash Shop Overheads'],
      ['  Less: Operating Expenses Paid via Bank', -cashMetrics.expenseBankOutflows, 'Bank/Online Shop Overheads'],
      ['  Less: Cash Paid to Suppliers (Purchases)', -cashMetrics.supplierCashOutflows, 'Cash Stock Purchases & Sent'],
      ['  Less: Bank Paid to Suppliers (Purchases)', -cashMetrics.supplierBankOutflows, 'Bank Stock Purchases & Sent'],
      ['  Less: Refunds Paid on Returns', -cashMetrics.customerReturnRefundOutflows, 'Cash Returned to Customers'],
      ['TOTAL CASH & OPERATING OUTFLOWS', -cashMetrics.totalPeriodOperatingOutflows, 'Total Liquid Operating Disbursements'],
      ['NET OPERATING CASH FLOW (PERIOD)', cashMetrics.netPeriodCashFlow, 'Net Liquid Operating Cash Flow'],
      ['CLOSING CASH IN HAND (PERIOD END)', cashMetrics.closingCashInHand, 'Ending Total Liquid Cash Balance'],
      ['CUMULATIVE CASH IN HAND (TOTAL LIQUID)', cashMetrics.allTimeCashInHand, 'Live Cash in Hand (Physical + Bank Accounts)'],
      [''],
      ['VI. LIQUIDITY QUALITY & RATIOS', '', ''],
      ['  Cash Realization Rate', `${cashMetrics.cashRealizationPercent.toFixed(1)}%`, 'Percent of Sales Realized in Cash'],
      ['  Profit in Hand (Realized from Cash Collections)', cashMetrics.profitInHand, 'Cash-Backed Net Income'],
      ['  Profit in Receivables (Locked in Customer Debt)', cashMetrics.profitInReceivables, 'Accrual Profit Pending Collection'],
    ];

    const ws = XLSX.utils.aoa_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Income Statement');
    XLSX.writeFile(wb, `Income_Statement_${dateBoundaries.startStr}_to_${dateBoundaries.endStr}.xlsx`);
  };

  // Export Detailed Cash Journal to Excel
  const handleExportCashJournalExcel = () => {
    const targetTxs = (cashViewScope === 'period' 
      ? allCashTransactions.filter(t => isDateInRange(t.date, dateBoundaries.start, dateBoundaries.end))
      : allCashTransactions
    );

    let runningBalance = cashViewScope === 'period' ? cashMetrics.openingCashInHand : 0;
    const rows = targetTxs.map((t, idx) => {
      const delta = t.type === 'inflow' ? t.amount : -t.amount;
      runningBalance += delta;
      const { dateStr, timeStr } = formatTransactionDateTime(t.date);
      return {
        '#': idx + 1,
        'Date': dateStr,
        'Time': timeStr,
        'Direction': t.type === 'inflow' ? 'Cash Inflow (+)' : 'Cash Outflow (-)',
        'Category / Source': t.category,
        'Description': t.description,
        'Party / Entity': t.entityName || '',
        'Reference ID': t.referenceId || '',
        'Payment Channel': t.paymentMethod,
        'Channel Type': t.isPhysicalCash ? 'Physical Cash (Handover)' : 'Bank / Online Account (Direct)',
        'Inflow Amount (PKR)': t.type === 'inflow' ? t.amount : '',
        'Outflow Amount (PKR)': t.type === 'outflow' ? t.amount : '',
        'Cash in Hand Balance (PKR)': runningBalance,
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cash Journal');
    XLSX.writeFile(wb, `Cash_Journal_${cashViewScope === 'period' ? dateBoundaries.startStr + '_to_' + dateBoundaries.endStr : 'All_Time'}.xlsx`);
  };

  // Computations for Cash Flow Journal Audit Modal
  const modalCashJournalData = useMemo(() => {
    const targetTxs = cashViewScope === 'period'
      ? allCashTransactions.filter(t => isDateInRange(t.date, dateBoundaries.start, dateBoundaries.end))
      : allCashTransactions;

    // Baseline opening balance for the active view scope
    const openingBalance = cashViewScope === 'period' 
      ? (cashJournalFilter === 'cash_only' 
          ? cashMetrics.openingPhysicalCash 
          : (cashJournalFilter === 'bank_only' 
              ? cashMetrics.openingBankCash 
              : cashMetrics.openingCashInHand))
      : 0;

    let running = openingBalance;

    const withRunning = targetTxs.map((t) => {
      let delta = t.type === 'inflow' ? t.amount : -t.amount;
      if (cashJournalFilter === 'cash_only' && !t.isPhysicalCash) {
        delta = 0;
      } else if (cashJournalFilter === 'bank_only' && t.isPhysicalCash) {
        delta = 0;
      }
      running += delta;

      return {
        ...t,
        runningBalance: running,
      };
    });

    const filtered = withRunning.filter((t) => {
      if (cashJournalFilter === 'inflow' && t.type !== 'inflow') return false;
      if (cashJournalFilter === 'outflow' && t.type !== 'outflow') return false;
      if (cashJournalFilter === 'cash_only' && !t.isPhysicalCash) return false;
      if (cashJournalFilter === 'bank_only' && t.isPhysicalCash) return false;

      if (cashJournalSearch.trim()) {
        const q = cashJournalSearch.toLowerCase();
        const match =
          t.description.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          (t.entityName && t.entityName.toLowerCase().includes(q)) ||
          (t.referenceId && t.referenceId.toLowerCase().includes(q)) ||
          t.paymentMethod.toLowerCase().includes(q) ||
          t.amount.toString().includes(q);
        if (!match) return false;
      }
      return true;
    });

    const totalCashInflows = targetTxs
      .filter(t => t.type === 'inflow' && t.isPhysicalCash)
      .reduce((s, t) => s + t.amount, 0);

    const totalBankInflows = targetTxs
      .filter(t => t.type === 'inflow' && !t.isPhysicalCash)
      .reduce((s, t) => s + t.amount, 0);

    const totalCashOutflows = targetTxs
      .filter(t => t.type === 'outflow' && t.isPhysicalCash)
      .reduce((s, t) => s + t.amount, 0);

    const totalBankOutflows = targetTxs
      .filter(t => t.type === 'outflow' && !t.isPhysicalCash)
      .reduce((s, t) => s + t.amount, 0);

    const totalInflows = totalCashInflows + totalBankInflows;
    const totalOutflows = totalCashOutflows + totalBankOutflows;
    const netCashFlow = totalInflows - totalOutflows;
    const netDrawerFlow = totalCashInflows - totalCashOutflows;
    const closingBalance = openingBalance + (
      cashJournalFilter === 'cash_only' ? netDrawerFlow :
      cashJournalFilter === 'bank_only' ? (totalBankInflows - totalBankOutflows) :
      netCashFlow
    );

    return {
      transactions: filtered,
      totalCount: targetTxs.length,
      filteredCount: filtered.length,
      openingBalance,
      totalCashInflows,
      totalBankInflows,
      totalInflows,
      totalCashOutflows,
      totalBankOutflows,
      totalOutflows,
      netCashFlow,
      netDrawerFlow,
      closingBalance,
    };
  }, [allCashTransactions, cashViewScope, cashJournalFilter, cashJournalSearch, dateBoundaries, cashMetrics.openingCashInHand, cashMetrics.openingPhysicalCash, cashMetrics.openingBankCash]);

  // Direct Print Window
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      
      {/* 1. HEADER & PERIOD CONTROLS (Screen view only) */}
      <section className="bg-white rounded-3xl p-4 sm:p-6 border border-slate-300 shadow-lg print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          
          {/* Title & Brand */}
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-black shadow-md shadow-emerald-600/20">
                <TrendingUp className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                  Income Statement (P&L)
                  <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-black rounded-lg">
                    Multi-Step Accounting
                  </span>
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 font-medium">
                  Official Statement of Profit & Loss with revenue deductions, FIFO COGS, and operating expenses.
                </p>
              </div>
            </div>
          </div>

          {/* Navigation Mode Tabs & Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            
            {/* View Tab Toggle */}
            <div className="flex items-center gap-1 bg-slate-200 p-1 rounded-xl border border-slate-200 text-xs font-bold">
              <button
                type="button"
                onClick={() => setActiveTab('statement')}
                className={`px-3 py-1.5 rounded-lg transition-all ${
                  activeTab === 'statement' ? 'bg-white text-slate-900 shadow-sm font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                P&L Statement
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('expenses_manager')}
                className={`px-3 py-1.5 rounded-lg transition-all ${
                  activeTab === 'expenses_manager' ? 'bg-white text-slate-900 shadow-sm font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Expenses Manager ({expenses.length})
              </button>
            </div>

            {/* + Add Expense Button */}
            <button
              type="button"
              onClick={handleOpenAddExpense}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              title="Record shop rent, electricity, wages or courier expense"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>Record Expense</span>
            </button>

            {/* Print Button */}
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              title="Print formal Income Statement sheet"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print P&L</span>
            </button>

            {/* Export Excel Button */}
            <button
              type="button"
              onClick={handleExportStatementExcel}
              className="px-3 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 border border-slate-300 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              title="Export complete financial statement to Excel"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span className="hidden sm:inline">Export Excel</span>
            </button>
          </div>
        </div>

        {/* Reporting Period Filter Bar */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
          
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400 font-bold flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-red-600" /> Period:
            </span>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as IncomeStatementPeriod)}
              className="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 border border-slate-300 rounded-xl text-xs font-black text-slate-800 focus:outline-none cursor-pointer"
            >
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="this_week">This Week</option>
              <option value="this_month">This Month ({new Date().toLocaleString('default', { month: 'short' })})</option>
              <option value="last_month">Last Month</option>
              <option value="this_quarter">This Quarter</option>
              <option value="this_year">This Fiscal Year ({new Date().getFullYear()})</option>
              <option value="last_year">Last Fiscal Year ({new Date().getFullYear() - 1})</option>
              <option value="all_time">All Time Cumulative</option>
              <option value="custom">Custom Date Range...</option>
            </select>

            {period === 'custom' && (
              <div className="flex items-center gap-1.5 bg-slate-200 p-1 rounded-xl border border-slate-200 text-xs">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                />
                <span className="text-slate-400 font-bold">to</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold"
                />
              </div>
            )}

            {/* Comparison Mode Toggle */}
            <label className="flex items-center gap-1.5 ml-2 cursor-pointer select-none text-slate-600 font-bold">
              <input
                type="checkbox"
                checked={compareWithPrevious}
                onChange={(e) => setCompareWithPrevious(e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500 cursor-pointer"
              />
              <span>Compare with Previous Period</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-slate-500">
              Scope: <strong>{dateBoundaries.startStr}</strong> to <strong>{dateBoundaries.endStr}</strong>
            </span>
          </div>
        </div>
      </section>

      {/* 2. EXECUTIVE HIGHLIGHT CARDS (P&L Snapshot) */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 print:hidden">
        
        {/* Net Sales */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block truncate">
            1. Net Revenue
          </span>
          <span className="text-base sm:text-xl font-black text-slate-900 block font-mono mt-1 truncate">
            {formatPKRShort(statement.netSales)}
          </span>
          <span className="text-[10px] text-slate-400 block font-medium mt-0.5 truncate">
            Gross: {formatPKRShort(statement.grossSales)}
          </span>
        </div>

        {/* COGS */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block truncate">
            2. Cost of Sales
          </span>
          <span className="text-base sm:text-xl font-black text-slate-900 block font-mono mt-1 truncate">
            {formatPKRShort(statement.totalCOGS)}
          </span>
          <span className="text-[10px] text-slate-400 block font-medium mt-0.5 truncate">
            FIFO Product Cost
          </span>
        </div>

        {/* Gross Profit */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block truncate">
            3. Gross Profit
          </span>
          <span className={`text-base sm:text-xl font-black block font-mono mt-1 truncate ${
            statement.grossProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
          }`}>
            {formatPKRShort(statement.grossProfit)}
          </span>
          <span className="text-[10px] font-bold text-slate-600 block mt-0.5">
            Margin: <strong>{statement.grossProfitMargin.toFixed(1)}%</strong>
          </span>
        </div>

        {/* OPEX */}
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200 shadow-sm">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block truncate">
            4. Overheads
          </span>
          <span className="text-base sm:text-xl font-black text-slate-900 block font-mono mt-1 truncate">
            {formatPKRShort(statement.totalOperatingExpenses)}
          </span>
          <span className="text-[10px] text-slate-400 block font-medium mt-0.5 truncate">
            {statement.expensesCount} Overheads Logged
          </span>
        </div>

        {/* Net Income */}
        <div className="bg-slate-900 text-white p-3.5 sm:p-4 rounded-2xl shadow-md border border-slate-800">
          <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block truncate">
            5. Net Profit
          </span>
          <span className={`text-base sm:text-xl font-black block font-mono mt-1 truncate ${
            statement.netIncome >= 0 ? 'text-emerald-400' : 'text-rose-400'
          }`}>
            {formatPKRShort(statement.netIncome)}
          </span>
          <span className="text-[10px] font-bold text-slate-300 block mt-0.5">
            Margin: <strong>{statement.netProfitMargin.toFixed(1)}%</strong>
          </span>
        </div>

        {/* 6. Cash in Hand (Net Flow & Total Liquid) */}
        <div 
          onClick={() => setShowCashJournalModal(true)}
          className="bg-emerald-950/20 hover:bg-emerald-950/30 p-3.5 sm:p-4 rounded-2xl border-2 border-emerald-500/50 hover:border-emerald-500 transition-all cursor-pointer shadow-sm group"
          title="Click to inspect complete Cash in Hand Journal (Cash Book)"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black text-emerald-800 uppercase tracking-wider block truncate flex items-center gap-1">
              <Banknote className="w-3.5 h-3.5 text-emerald-600 inline" /> 6. Cash in Hand
            </span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-600 text-white font-black group-hover:scale-105 transition-transform">
              Cash Book
            </span>
          </div>
          <span className={`text-base sm:text-xl font-black block font-mono mt-1 truncate ${
            cashMetrics.netPeriodCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'
          }`}>
            {formatPKRShort(cashMetrics.netPeriodCashFlow)}
          </span>
          <span className="text-[10px] text-slate-600 block font-bold mt-0.5 truncate">
            Total Liquid: <strong className="text-slate-900 font-mono">{formatPKRShort(cashMetrics.allTimeCashInHand)}</strong>
          </span>
        </div>

      </section>

      {/* 3. MAIN P&L STATEMENT TABLE (Print-Formatted & Formal Accounting Sheet) */}
      {activeTab === 'statement' ? (
        <section className="bg-white rounded-3xl p-4 sm:p-8 border border-slate-200 shadow-sm space-y-6 print:p-0 print:border-none print:shadow-none">
          
          {/* Formal Accounting Report Title Header */}
          <div className="text-center pb-5 border-b-2 border-slate-900 space-y-1">
            <div className="flex items-center justify-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-red-600 text-white font-black text-xs flex items-center justify-center">
                ₨
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 uppercase tracking-tight">
                KFH Filter House & Precision Parts
              </h2>
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-700 uppercase tracking-wider">
              Statement of Profit and Loss (Income Statement)
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              For the Period Ended: <strong className="text-slate-800">{dateBoundaries.label}</strong> ({dateBoundaries.startStr} to {dateBoundaries.endStr})
            </p>
            <p className="text-[11px] font-mono text-slate-400 font-semibold">
              Amounts Expressed in Pakistani Rupees (PKR)
            </p>
          </div>

          {/* Statement Accounting Ledger Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm text-left border-collapse">
              <thead>
                <tr className="border-b-2 border-slate-800 text-slate-900 text-xs font-black uppercase tracking-wider">
                  <th className="py-2.5 px-3">Account Description</th>
                  <th className="py-2.5 px-3 text-right">Details (₨)</th>
                  <th className="py-2.5 px-3 text-right">Current Period ({dateBoundaries.label})</th>
                  {compareWithPrevious && (
                    <>
                      <th className="py-2.5 px-3 text-right text-slate-500">Prior ({dateBoundaries.prevLabel})</th>
                      <th className="py-2.5 px-3 text-right text-slate-500">Variance</th>
                    </>
                  )}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                
                {/* ---------------- 1. REVENUE FROM OPERATIONS ---------------- */}
                <tr className="bg-slate-200/80 font-black text-slate-900">
                  <td colSpan={compareWithPrevious ? 5 : 3} className="py-2 px-3 tracking-wide">
                    1. REVENUE FROM OPERATIONS
                  </td>
                </tr>

                {/* Gross Sales */}
                <tr className="hover:bg-slate-300/50">
                  <td className="py-2 px-3 pl-6">
                    <span className="font-semibold text-slate-800">Gross Sales Revenue</span>
                    <span className="text-[11px] text-slate-400 block">({statement.salesCount} Invoices generated)</span>
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-slate-600">
                    {formatPKR(statement.grossSales)}
                  </td>
                  <td className="py-2 px-3 text-right font-mono"></td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-2 px-3 text-right font-mono text-slate-400">{formatPKR(priorStatement.grossSales)}</td>
                      <td className="py-2 px-3 text-right font-mono text-xs">
                        {statement.grossSales >= priorStatement.grossSales ? (
                          <span className="text-emerald-600">+{((statement.grossSales - priorStatement.grossSales) / (priorStatement.grossSales || 1) * 100).toFixed(1)}%</span>
                        ) : (
                          <span className="text-rose-600">{((statement.grossSales - priorStatement.grossSales) / (priorStatement.grossSales || 1) * 100).toFixed(1)}%</span>
                        )}
                      </td>
                    </>
                  )}
                </tr>

                {/* Sales Returns */}
                <tr className="hover:bg-slate-300/50 text-slate-700">
                  <td className="py-2 px-3 pl-6">
                    <span className="text-rose-700 font-semibold">Less: Sales Returns & Allowances</span>
                    <span className="text-[11px] text-slate-400 block">({statement.customerReturnsCount} Credit notes issued to customers)</span>
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-rose-700">
                    ({formatPKR(statement.salesReturns)})
                  </td>
                  <td className="py-2 px-3 text-right font-mono"></td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-2 px-3 text-right font-mono text-slate-400">({formatPKR(priorStatement.salesReturns)})</td>
                      <td className="py-2 px-3 text-right font-mono text-xs text-slate-400">—</td>
                    </>
                  )}
                </tr>

                {/* Sales Discounts */}
                {statement.salesDiscounts > 0 && (
                  <tr className="hover:bg-slate-300/50 text-slate-700">
                    <td className="py-2 px-3 pl-6">
                      <span className="text-rose-700 font-semibold">Less: Trade Discounts Allowed</span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-rose-700">
                      ({formatPKR(statement.salesDiscounts)})
                    </td>
                    <td className="py-2 px-3 text-right font-mono"></td>
                    {compareWithPrevious && (
                      <>
                        <td className="py-2 px-3 text-right font-mono text-slate-400">({formatPKR(priorStatement.salesDiscounts)})</td>
                        <td className="py-2 px-3 text-right font-mono text-xs text-slate-400">—</td>
                      </>
                    )}
                  </tr>
                )}

                {/* Net Sales Subtotal */}
                <tr className="bg-slate-200/70 font-black text-slate-900 border-t border-b border-slate-300">
                  <td className="py-2.5 px-3 pl-6">
                    TOTAL NET REVENUE (A)
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-500"></td>
                  <td className="py-2.5 px-3 text-right font-mono text-emerald-700 text-sm sm:text-base">
                    {formatPKR(statement.netSales)}
                  </td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-600">{formatPKR(priorStatement.netSales)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs font-black">
                        {statement.netSales >= priorStatement.netSales ? (
                          <span className="text-emerald-600">+{((statement.netSales - priorStatement.netSales) / (priorStatement.netSales || 1) * 100).toFixed(1)}%</span>
                        ) : (
                          <span className="text-rose-600">{((statement.netSales - priorStatement.netSales) / (priorStatement.netSales || 1) * 100).toFixed(1)}%</span>
                        )}
                      </td>
                    </>
                  )}
                </tr>

                {/* ---------------- 2. COST OF GOODS SOLD (COGS) ---------------- */}
                <tr className="bg-slate-200/80 font-black text-slate-900">
                  <td colSpan={compareWithPrevious ? 5 : 3} className="py-2 px-3 tracking-wide">
                    2. COST OF GOODS SOLD (COGS)
                  </td>
                </tr>

                <tr className="hover:bg-slate-300/50">
                  <td className="py-2 px-3 pl-6">
                    <span className="font-semibold text-slate-800">Direct FIFO Inventory Cost of Sold Parts</span>
                    <span className="text-[11px] text-slate-400 block">Weighted average cost basis per batch sold</span>
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-slate-600">
                    {formatPKR(statement.fifoCOGS)}
                  </td>
                  <td className="py-2 px-3 text-right font-mono"></td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-2 px-3 text-right font-mono text-slate-400">{formatPKR(priorStatement.fifoCOGS)}</td>
                      <td className="py-2 px-3 text-right font-mono text-xs text-slate-400">—</td>
                    </>
                  )}
                </tr>

                {statement.damagedLoss > 0 && (
                  <tr className="hover:bg-slate-300/50">
                    <td className="py-2 px-3 pl-6">
                      <span className="font-semibold text-slate-800">Damaged & Scrap Parts Written-off</span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-600">
                      {formatPKR(statement.damagedLoss)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono"></td>
                    {compareWithPrevious && (
                      <>
                        <td className="py-2 px-3 text-right font-mono text-slate-400">{formatPKR(priorStatement.damagedLoss)}</td>
                        <td className="py-2 px-3 text-right font-mono text-xs text-slate-400">—</td>
                      </>
                    )}
                  </tr>
                )}

                {/* Total COGS Subtotal */}
                <tr className="bg-slate-200/70 font-black text-slate-900 border-t border-b border-slate-300">
                  <td className="py-2.5 px-3 pl-6">
                    TOTAL COST OF GOODS SOLD (B)
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-500"></td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-900 text-sm sm:text-base">
                    ({formatPKR(statement.totalCOGS)})
                  </td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-600">({formatPKR(priorStatement.totalCOGS)})</td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-400">—</td>
                    </>
                  )}
                </tr>

                {/* ---------------- 3. GROSS PROFIT ---------------- */}
                <tr className="bg-emerald-50/90 font-black text-emerald-950 border-t-2 border-b-2 border-emerald-400 text-sm sm:text-base">
                  <td className="py-3 px-3">
                    GROSS PROFIT / (LOSS) (A - B)
                    <span className="text-xs font-bold text-emerald-800 block mt-0.5">
                      Gross Margin: {statement.grossProfitMargin.toFixed(2)}% of Net Sales
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono"></td>
                  <td className="py-3 px-3 text-right font-mono text-emerald-900 font-black text-base sm:text-lg">
                    {formatPKR(statement.grossProfit)}
                  </td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-3 px-3 text-right font-mono text-slate-700 font-black">{formatPKR(priorStatement.grossProfit)}</td>
                      <td className="py-3 px-3 text-right font-mono text-xs font-black">
                        {statement.grossProfit >= priorStatement.grossProfit ? (
                          <span className="text-emerald-700">+{((statement.grossProfit - priorStatement.grossProfit) / (priorStatement.grossProfit || 1) * 100).toFixed(1)}%</span>
                        ) : (
                          <span className="text-rose-700">{((statement.grossProfit - priorStatement.grossProfit) / (priorStatement.grossProfit || 1) * 100).toFixed(1)}%</span>
                        )}
                      </td>
                    </>
                  )}
                </tr>

                {/* ---------------- 4. OPERATING EXPENSES (OPEX) ---------------- */}
                <tr className="bg-slate-200/80 font-black text-slate-900">
                  <td colSpan={compareWithPrevious ? 5 : 3} className="py-2 px-3 tracking-wide flex items-center justify-between">
                    <span>3. OPERATING OVERHEAD EXPENSES (OPEX)</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('expenses_manager')}
                      className="text-xs text-red-600 hover:text-red-700 hover:underline font-bold print:hidden"
                    >
                      Manage Logged Expenses ({expenses.length}) →
                    </button>
                  </td>
                </tr>

                {EXPENSE_CATEGORIES.map(cat => {
                  const amt = statement.expensesByCategory[cat] || 0;
                  const priorAmt = priorStatement.expensesByCategory[cat] || 0;

                  return (
                    <tr key={cat} className={`hover:bg-slate-300/50 ${amt === 0 ? 'text-slate-400' : 'text-slate-800'}`}>
                      <td className="py-1.5 px-3 pl-6">
                        <span className="font-semibold">{cat}</span>
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono">
                        {amt > 0 ? formatPKR(amt) : '—'}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono"></td>
                      {compareWithPrevious && (
                        <>
                          <td className="py-1.5 px-3 text-right font-mono text-slate-400">{priorAmt > 0 ? formatPKR(priorAmt) : '—'}</td>
                          <td className="py-1.5 px-3 text-right font-mono text-xs text-slate-400">—</td>
                        </>
                      )}
                    </tr>
                  );
                })}

                {/* Total Operating Expenses Subtotal */}
                <tr className="bg-slate-200/70 font-black text-slate-900 border-t border-b border-slate-300">
                  <td className="py-2.5 px-3 pl-6">
                    TOTAL OPERATING OVERHEADS (C)
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-500"></td>
                  <td className="py-2.5 px-3 text-right font-mono text-rose-700 text-sm sm:text-base">
                    ({formatPKR(statement.totalOperatingExpenses)})
                  </td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-600">({formatPKR(priorStatement.totalOperatingExpenses)})</td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-400">—</td>
                    </>
                  )}
                </tr>

                {/* ---------------- 5. OPERATING INCOME (EBIT) ---------------- */}
                <tr className="bg-slate-200/80 font-black text-slate-900 border-t border-b border-slate-300">
                  <td className="py-2.5 px-3">
                    OPERATING INCOME / EBIT (Gross Profit - OPEX)
                    <span className="text-xs font-bold text-slate-500 block">
                      Operating Margin: {statement.operatingMargin.toFixed(2)}%
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-500"></td>
                  <td className={`py-2.5 px-3 text-right font-mono font-black text-sm sm:text-base ${
                    statement.operatingIncome >= 0 ? 'text-slate-900' : 'text-rose-700'
                  }`}>
                    {formatPKR(statement.operatingIncome)}
                  </td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-600">{formatPKR(priorStatement.operatingIncome)}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-400">—</td>
                    </>
                  )}
                </tr>

                {/* ---------------- 6. OTHER INCOME / ADJUSTMENTS ---------------- */}
                <tr className="bg-slate-200/80 font-black text-slate-900">
                  <td colSpan={compareWithPrevious ? 5 : 3} className="py-2 px-3 tracking-wide">
                    4. OTHER INCOME & ADJUSTMENTS
                  </td>
                </tr>

                <tr className="hover:bg-slate-300/50">
                  <td className="py-2 px-3 pl-6">
                    <span className="font-semibold text-slate-800">Restock & Handling Fees Collected</span>
                    <span className="text-[11px] text-slate-400 block">Fees charged on returned goods</span>
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-slate-600">
                    {formatPKR(statement.restockFeesCollected)}
                  </td>
                  <td className="py-2 px-3 text-right font-mono"></td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-2 px-3 text-right font-mono text-slate-400">{formatPKR(priorStatement.restockFeesCollected)}</td>
                      <td className="py-2 px-3 text-right font-mono text-xs text-slate-400">—</td>
                    </>
                  )}
                </tr>

                {/* ---------------- 7. NET PROFIT / NET INCOME (BOTTOM LINE) ---------------- */}
                <tr className="bg-slate-900 text-white font-black border-t-4 border-b-4 border-slate-950 text-base sm:text-lg">
                  <td className="py-4 px-3">
                    <div className="flex items-center gap-2">
                      <span>NET PROFIT / (NET LOSS) (BOTTOM LINE)</span>
                      <span className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase ${
                        statement.netIncome >= 0 ? 'bg-emerald-500 text-slate-950' : 'bg-rose-500 text-white'
                      }`}>
                        {statement.netIncome >= 0 ? 'Profitable' : 'Net Loss'}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-slate-300 block mt-0.5">
                      Net Profit Margin: <strong>{statement.netProfitMargin.toFixed(2)}%</strong> of Net Revenue
                    </span>
                  </td>
                  <td className="py-4 px-3 text-right font-mono"></td>
                  <td className={`py-4 px-3 text-right font-mono font-black text-lg sm:text-2xl ${
                    statement.netIncome >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}>
                    {formatPKR(statement.netIncome)}
                  </td>
                  {compareWithPrevious && (
                    <>
                      <td className="py-4 px-3 text-right font-mono text-slate-300 text-base font-black">{formatPKR(priorStatement.netIncome)}</td>
                      <td className="py-4 px-3 text-right font-mono text-xs font-black">
                        {statement.netIncome >= priorStatement.netIncome ? (
                          <span className="text-emerald-400">+{((statement.netIncome - priorStatement.netIncome) / (Math.abs(priorStatement.netIncome) || 1) * 100).toFixed(1)}%</span>
                        ) : (
                          <span className="text-rose-400">{((statement.netIncome - priorStatement.netIncome) / (Math.abs(priorStatement.netIncome) || 1) * 100).toFixed(1)}%</span>
                        )}
                      </td>
                    </>
                  )}
                </tr>

                {/* ---------------- 8. SECTION V: CASH IN HAND & REALIZED LIQUIDITY RECONCILIATION ---------------- */}
                <tr className="bg-slate-100 text-slate-800 font-black border-t-2 border-slate-300">
                  <td colSpan={compareWithPrevious ? 5 : 3} className="py-2.5 px-3 uppercase text-xs tracking-wider text-slate-700 bg-slate-200">
                    V. Cash in Hand & Realized Liquidity Reconciliation
                  </td>
                </tr>
                <tr className="hover:bg-slate-50 text-xs">
                  <td className="py-2 px-3 pl-6">
                    <span className="font-semibold text-slate-800">Opening Cash in Hand (Period Start)</span>
                    <span className="text-[11px] text-slate-400 block">Total liquid cash (physical cash + bank accounts) at beginning of period</span>
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-slate-600"></td>
                  <td className="py-2 px-3 text-right font-mono font-bold text-slate-900">{formatPKR(cashMetrics.openingCashInHand)}</td>
                  {compareWithPrevious && <td colSpan={2} className="py-2 px-3"></td>}
                </tr>
                <tr className="hover:bg-slate-50 text-xs">
                  <td className="py-2 px-3 pl-6">
                    <span className="font-semibold text-emerald-700">Add: Total Cash & Bank Inflows</span>
                    <span className="text-[11px] text-slate-400 block">
                      POS counter sales ({formatPKRShort(cashMetrics.posCashInflows)}), customer recoveries ({formatPKRShort(cashMetrics.customerRecoveryInflows)}) & refunds
                      {cashMetrics.totalPeriodBankInflows > 0 && ` • Bank/Raast: ${formatPKRShort(cashMetrics.totalPeriodBankInflows)}`}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-emerald-600 font-bold">+{formatPKR(cashMetrics.totalPeriodOperatingInflows)}</td>
                  <td className="py-2 px-3 text-right font-mono"></td>
                  {compareWithPrevious && <td colSpan={2} className="py-2 px-3"></td>}
                </tr>
                <tr className="hover:bg-slate-50 text-xs">
                  <td className="py-2 px-3 pl-6">
                    <span className="font-semibold text-rose-700">Less: Total Cash & Bank Outflows</span>
                    <span className="text-[11px] text-slate-400 block">
                      Operating expenses ({formatPKRShort(cashMetrics.expenseCashOutflows + cashMetrics.expenseBankOutflows)}), supplier payments ({formatPKRShort(cashMetrics.supplierCashOutflows + cashMetrics.supplierBankOutflows)}) & refunds ({formatPKRShort(cashMetrics.customerReturnRefundOutflows)})
                    </span>
                  </td>
                  <td className="py-2 px-3 text-right font-mono text-rose-600 font-bold">-{formatPKR(cashMetrics.totalPeriodOperatingOutflows)}</td>
                  <td className="py-2 px-3 text-right font-mono"></td>
                  {compareWithPrevious && <td colSpan={2} className="py-2 px-3"></td>}
                </tr>
                <tr className="bg-emerald-50/60 font-bold text-xs border-t border-slate-200">
                  <td className="py-2.5 px-3 pl-6">
                    <span className="text-emerald-950 font-black">Net Cash Flow Generated in Period</span>
                    <span className="text-[11px] text-emerald-700 block">
                      Net liquid funds added / (drawn) across all physical and bank accounts
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono"></td>
                  <td className={`py-2.5 px-3 text-right font-mono font-black ${cashMetrics.netPeriodCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {formatPKR(cashMetrics.netPeriodCashFlow)}
                  </td>
                  {compareWithPrevious && <td colSpan={2} className="py-2 px-3"></td>}
                </tr>
                <tr className="bg-slate-800 text-white font-black text-xs sm:text-sm">
                  <td className="py-3 px-3 pl-6">
                    <span className="text-white font-black">Closing Cash in Hand (Period End)</span>
                    <span className="text-[11px] text-slate-300 block">Total actual liquid cash available (Opening + Inflows - Outflows)</span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono"></td>
                  <td className="py-3 px-3 text-right font-mono font-black text-emerald-400 text-sm sm:text-base">
                    {formatPKR(cashMetrics.closingCashInHand)}
                  </td>
                  {compareWithPrevious && <td colSpan={2} className="py-2 px-3"></td>}
                </tr>

              </tbody>
            </table>
          </div>

          {/* Advanced Financial Breakdown: Cash in Hand Intelligence & Supplier Payables Distribution */}
          <div className="mt-8 bg-gradient-to-br from-slate-900 via-slate-900 to-slate-950 text-white rounded-3xl p-5 sm:p-8 shadow-2xl border border-slate-800 space-y-6 print:hidden">
            
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-800 pb-4 gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-lg border border-emerald-500/30">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black tracking-tight text-white flex items-center gap-2">
                    <span>Cash in Hand & Direct Cash Flow Intelligence</span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black border border-emerald-500/30">
                      Live Cash Position
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400">
                    Real-time cash in hand reconciliation across physical counter cash, customer debt recoveries, and all bank & online accounts
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowCashBookEntryModal(true)}
                  className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  <span>+ Record Cash Entry</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowDailyClosingModal(true)}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
                >
                  <Scale className="w-4 h-4" />
                  <span>Daily Cash Closing</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCashJournalModal(true)}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-slate-950 rounded-xl text-xs font-black flex items-center gap-2 shadow-md shadow-emerald-900/30 transition-all cursor-pointer"
                >
                  <BookOpen className="w-4 h-4 stroke-[2.5]" />
                  <span>Open Cash Book ({cashMetrics.periodTransactionsCount})</span>
                </button>
              </div>
            </div>

            {/* 4 Core Liquidity KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              
              {/* Card 1: Total Liquid Cash in Hand (All-Time Live) */}
              <div className="bg-slate-950/70 p-4 rounded-2xl border-2 border-emerald-500/40 space-y-1">
                <div className="flex items-center justify-between text-slate-400 text-xs">
                  <span className="font-bold flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-emerald-400" />
                    Cash in Hand (Total Liquid)
                  </span>
                  <span className="text-[10px] font-black uppercase text-emerald-400 bg-emerald-950/80 px-1.5 py-0.5 rounded border border-emerald-800">
                    Live Actual
                  </span>
                </div>
                <div className="text-2xl font-mono font-black text-emerald-400">
                  {formatPKR(cashMetrics.allTimeCashInHand)}
                </div>
                <p className="text-[11px] text-slate-400">
                  Physical Notes: <strong className="text-slate-200">{formatPKRShort(cashMetrics.allTimeDrawerCash)}</strong> • Bank & Accounts: <strong className="text-slate-200">{formatPKRShort(cashMetrics.allTimeBankCash)}</strong>
                </p>
              </div>

              {/* Card 2: Net Cash Flow in Period */}
              <div className="bg-slate-950/70 p-4 rounded-2xl border border-slate-800 space-y-1">
                <div className="flex items-center justify-between text-slate-400 text-xs">
                  <span className="font-bold flex items-center gap-1.5">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    Net Period Cash Flow
                  </span>
                  <span className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded border ${
                    cashMetrics.netPeriodCashFlow >= 0 
                      ? 'text-emerald-400 bg-emerald-950/80 border-emerald-800' 
                      : 'text-rose-400 bg-rose-950/80 border-rose-800'
                  }`}>
                    {cashMetrics.netPeriodCashFlow >= 0 ? '+ Surplus' : '- Deficit'}
                  </span>
                </div>
                <div className={`text-2xl font-mono font-black ${
                  cashMetrics.netPeriodCashFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}>
                  {formatPKR(cashMetrics.netPeriodCashFlow)}
                </div>
                <p className="text-[11px] text-slate-400">
                  Net liquid funds added across all accounts this period (vs Book Profit: {formatPKRShort(statement.netIncome)}).
                </p>
              </div>

              {/* Card 3: Cash Inflows */}
              <div className="bg-slate-950/70 p-4 rounded-2xl border border-slate-800 space-y-1">
                <div className="flex items-center justify-between text-slate-400 text-xs">
                  <span className="font-bold flex items-center gap-1.5">
                    <ArrowDownRight className="w-4 h-4 text-emerald-400" />
                    Total Cash Inflows
                  </span>
                  <span className="text-[10px] font-black text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded">
                    Period
                  </span>
                </div>
                <div className="text-2xl font-mono font-black text-white">
                  {formatPKR(cashMetrics.totalPeriodOperatingInflows)}
                </div>
                <p className="text-[11px] text-slate-400 truncate">
                  POS: {formatPKRShort(cashMetrics.posCashInflows)} • Recoveries: {formatPKRShort(cashMetrics.customerRecoveryInflows)} • Bank: {formatPKRShort(cashMetrics.totalPeriodBankInflows)}
                </p>
              </div>

              {/* Card 4: Cash Outflows */}
              <div className="bg-slate-950/70 p-4 rounded-2xl border border-slate-800 space-y-1">
                <div className="flex items-center justify-between text-slate-400 text-xs">
                  <span className="font-bold flex items-center gap-1.5">
                    <ArrowUpRight className="w-4 h-4 text-rose-400" />
                    Total Cash Outflows
                  </span>
                  <span className="text-[10px] font-black text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded">
                    Period
                  </span>
                </div>
                <div className="text-2xl font-mono font-black text-white">
                  {formatPKR(cashMetrics.totalPeriodOperatingOutflows)}
                </div>
                <p className="text-[11px] text-slate-400 truncate">
                  Expenses: {formatPKRShort(cashMetrics.expenseCashOutflows + cashMetrics.expenseBankOutflows)} • Suppliers: {formatPKRShort(cashMetrics.supplierCashOutflows + cashMetrics.supplierBankOutflows)}
                </p>
              </div>

            </div>

            {/* Inflows vs Outflows Detailed Waterfall Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              
              {/* Pillar 1: Liquid Cash Inflows */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-2">
                    <ArrowDownRight className="w-4 h-4 text-emerald-400" />
                    1. Liquid Cash Inflows (Collections & Receipts)
                  </h4>
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    +{formatPKR(cashMetrics.totalPeriodOperatingInflows)}
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
                    <div>
                      <span className="font-semibold text-slate-200 block">Direct POS Counter Cash Sales</span>
                      <span className="text-[10px] text-slate-400">Cash collected across the counter at checkout</span>
                    </div>
                    <span className="font-mono font-bold text-emerald-400">+{formatPKR(cashMetrics.posCashInflows)}</span>
                  </div>

                  <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
                    <div>
                      <span className="font-semibold text-slate-200 block">Customer Debt Collections & Recoveries</span>
                      <span className="text-[10px] text-slate-400">Cash paid on outstanding customer ledger accounts</span>
                    </div>
                    <span className="font-mono font-bold text-emerald-400">+{formatPKR(cashMetrics.customerRecoveryInflows)}</span>
                  </div>

                  {cashMetrics.vendorRefundInflows > 0 && (
                    <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
                      <div>
                        <span className="font-semibold text-slate-200 block">Supplier Cash Refunds & Credits</span>
                        <span className="text-[10px] text-slate-400">Cash returned by suppliers or purchase settlements</span>
                      </div>
                      <span className="font-mono font-bold text-emerald-400">+{formatPKR(cashMetrics.vendorRefundInflows)}</span>
                    </div>
                  )}

                  {cashMetrics.restockFeeInflows > 0 && (
                    <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
                      <div>
                        <span className="font-semibold text-slate-200 block">Customer Return Restock Fees</span>
                        <span className="text-[10px] text-slate-400">Handling fees collected in cash on returned goods</span>
                      </div>
                      <span className="font-mono font-bold text-emerald-400">+{formatPKR(cashMetrics.restockFeeInflows)}</span>
                    </div>
                  )}

                  {cashMetrics.totalPeriodBankInflows > 0 && (
                    <div className="flex justify-between items-center p-2.5 rounded-xl bg-blue-950/20 border border-blue-900/40 text-blue-300">
                      <div>
                        <span className="font-semibold block">Bank & Online Receipts (Raast / Transfer)</span>
                        <span className="text-[10px] text-blue-400">Direct digital collections into bank accounts</span>
                      </div>
                      <span className="font-mono font-bold">+{formatPKR(cashMetrics.totalPeriodBankInflows)}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Pillar 2: Liquid Cash Outflows */}
              <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-rose-400 flex items-center gap-2">
                    <ArrowUpRight className="w-4 h-4 text-rose-400" />
                    2. Liquid Cash Outflows (Disbursements)
                  </h4>
                  <span className="text-xs font-mono font-bold text-rose-400">
                    -{formatPKR(cashMetrics.totalPeriodOperatingOutflows)}
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
                    <div>
                      <span className="font-semibold text-slate-200 block">Operating Overheads Paid</span>
                      <span className="text-[10px] text-slate-400">Shop rent, electricity, wages, tea & cargo (Cash: {formatPKRShort(cashMetrics.expenseCashOutflows)}{cashMetrics.expenseBankOutflows > 0 ? ` • Bank: ${formatPKRShort(cashMetrics.expenseBankOutflows)}` : ''})</span>
                    </div>
                    <span className="font-mono font-bold text-rose-400">-{formatPKR(cashMetrics.expenseCashOutflows + cashMetrics.expenseBankOutflows)}</span>
                  </div>

                  <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
                    <div>
                      <span className="font-semibold text-slate-200 block">Paid to Suppliers & Vendors</span>
                      <span className="text-[10px] text-slate-400">Purchases & payable dues settled (Cash: {formatPKRShort(cashMetrics.supplierCashOutflows)}{cashMetrics.supplierBankOutflows > 0 ? ` • Bank/Online: ${formatPKRShort(cashMetrics.supplierBankOutflows)}` : ''})</span>
                    </div>
                    <span className="font-mono font-bold text-rose-400">-{formatPKR(cashMetrics.supplierCashOutflows + cashMetrics.supplierBankOutflows)}</span>
                  </div>

                  {cashMetrics.customerReturnRefundOutflows > 0 && (
                    <div className="flex justify-between items-center p-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
                      <div>
                        <span className="font-semibold text-slate-200 block">Refunds Paid to Customers</span>
                        <span className="text-[10px] text-slate-400">Cash returned on accepted product returns</span>
                      </div>
                      <span className="font-mono font-bold text-rose-400">-{formatPKR(cashMetrics.customerReturnRefundOutflows)}</span>
                    </div>
                  )}
                </div>
              </div>

            </div>

            {/* Realization & Profit Reconciliation Bar */}
            <div className="bg-slate-950/80 rounded-2xl p-4 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <span className="text-slate-400 block font-bold">
                  Cash Realization & Profit Reconciliation:
                </span>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  • <strong>{cashMetrics.cashRealizationPercent.toFixed(1)}%</strong> of Net Sales were realized in physical cash. 
                  • Profit in Hand (cash-backed): <strong className="text-emerald-400 font-mono">{formatPKR(cashMetrics.profitInHand)}</strong> 
                  • Profit in Receivables (credit due): <strong className="text-amber-400 font-mono">{formatPKR(cashMetrics.profitInReceivables)}</strong>
                  {cashMetrics.cashReceivables > 0 && (
                    <span className="text-slate-400"> (₨ {Math.round(cashMetrics.cashReceivables).toLocaleString()} total customer balance pending recovery).</span>
                  )}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowCashJournalModal(true)}
                className="self-start md:self-auto px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold flex items-center gap-2 border border-slate-700 transition-colors cursor-pointer text-xs shrink-0"
              >
                <Eye className="w-3.5 h-3.5 text-emerald-400" />
                <span>Inspect All Cash Entries</span>
              </button>
            </div>

            {/* Card 3: Supplier Payback Settlement Advisory & Per-Supplier Intelligence */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-6 shadow-xl">
              {/* Header & Working Capital Reserve Selector */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-800">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                      <Building2 className="w-4 h-4" />
                    </span>
                    <h4 className="text-sm font-bold text-white tracking-wide">
                      3. Supplier Payback Settlement Advisory & Per-Supplier Financial Intelligence
                    </h4>
                  </div>
                  <p className="text-xs text-slate-400">
                    Real-time item attribution: revenue generated, FIFO COGS, gross profit, and actual cash in hand with intelligent payback advisories per supplier.
                  </p>
                </div>

                {/* Working Capital Reserve Buffer Selector */}
                <div className="flex flex-wrap items-center gap-2 bg-slate-950/80 p-1.5 rounded-xl border border-slate-800 shrink-0">
                  <span className="text-[11px] font-bold text-slate-400 px-2 flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Payback Reserve Buffer:</span>
                  </span>
                  {[
                    { label: '50% Conservative', val: 50, desc: 'Preserves 50% cash runway' },
                    { label: '70% Balanced', val: 70, desc: 'Recommended operating balance' },
                    { label: '100% Aggressive', val: 100, desc: 'Full liquid till clearance' },
                  ].map((preset) => (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() => setPaybackBufferPercent(preset.val)}
                      title={preset.desc}
                      className={`px-2.5 py-1 text-xs rounded-lg font-bold transition-all cursor-pointer ${
                        paybackBufferPercent === preset.val
                          ? 'bg-amber-500 text-slate-950 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4 Summary KPI Metric Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {/* 1. Total Supplier Payables */}
                <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3.5 space-y-1">
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="text-[11px] font-semibold uppercase tracking-wider">Total Supplier Payables</span>
                    <span className="p-1 rounded-md bg-rose-500/10 text-rose-400">
                      <Building2 className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="text-lg font-black text-rose-400 font-mono tabular-nums">
                    {formatPKR(advancedBreakdown.totalSupplierPayables)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Outstanding balance owed across {advancedBreakdown.supplierList.filter(s => s.currentPayable > 0).length} suppliers
                  </div>
                </div>

                {/* 2. Realized Cash in Hand from Items */}
                <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3.5 space-y-1">
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="text-[11px] font-semibold uppercase tracking-wider">Cash Realized from Items</span>
                    <span className="p-1 rounded-md bg-emerald-500/10 text-emerald-400">
                      <Banknote className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="text-lg font-black text-emerald-400 font-mono tabular-nums">
                    {formatPKR(advancedBreakdown.totalSupplierCashInHand)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Actual collected cash in hand ({formatPKR(advancedBreakdown.totalSupplierReceivables)} in credit)
                  </div>
                </div>

                {/* 3. Safe Payback Reserve Pool */}
                <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3.5 space-y-1">
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="text-[11px] font-semibold uppercase tracking-wider">Disbursable Cash Pool</span>
                    <span className="p-1 rounded-md bg-blue-500/10 text-blue-400">
                      <Wallet className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="text-lg font-black text-blue-400 font-mono tabular-nums">
                    {formatPKR(advancedBreakdown.disbursableCashPool)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Safe allocation ({paybackBufferPercent}% of {formatPKR(advancedBreakdown.totalLiquidCash)} total cash)
                  </div>
                </div>

                {/* 4. Total Recommended Payback */}
                <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3.5 space-y-1">
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="text-[11px] font-semibold uppercase tracking-wider">Recommended Payback</span>
                    <span className="p-1 rounded-md bg-purple-500/10 text-purple-400">
                      <ShieldCheck className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="text-lg font-black text-purple-400 font-mono tabular-nums">
                    {formatPKR(advancedBreakdown.totalRecommendedPayback)}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {advancedBreakdown.totalSupplierPayables > 0
                      ? `${Math.min(100, Math.round((advancedBreakdown.totalRecommendedPayback / advancedBreakdown.totalSupplierPayables) * 100))}% of supplier dues safe to disburse`
                      : 'All supplier accounts cleared'}
                  </div>
                </div>
              </div>

              {/* Search, Filter & Bulk Controls Toolbar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                {/* Search Bar */}
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={supplierSearchQuery}
                    onChange={(e) => setSupplierSearchQuery(e.target.value)}
                    placeholder="Search supplier, item/part code, or brand..."
                    className="w-full pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500 transition-colors"
                  />
                  {supplierSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setSupplierSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Filter Pills */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                  {[
                    { id: 'all', label: `All (${advancedBreakdown.supplierList.length})` },
                    { id: 'with_payables', label: `Payables Due (${advancedBreakdown.supplierList.filter(s => s.currentPayable > 0).length})` },
                    { id: 'with_sales', label: `Items Sold (${advancedBreakdown.supplierList.filter(s => s.revenueGenerated > 0 || s.itemsSold > 0).length})` },
                    { id: 'settled', label: `Settled (${advancedBreakdown.supplierList.filter(s => s.currentPayable <= 0).length})` },
                  ].map((flt) => (
                    <button
                      key={flt.id}
                      type="button"
                      onClick={() => setSupplierFilterType(flt.id as any)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        supplierFilterType === flt.id
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold'
                          : 'bg-slate-950/60 text-slate-400 hover:text-slate-200 border border-slate-800'
                      }`}
                    >
                      {flt.label}
                    </button>
                  ))}
                </div>

                {/* Sort Selector & Expand All */}
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={supplierSortBy}
                    onChange={(e) => setSupplierSortBy(e.target.value as any)}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none focus:border-amber-500 cursor-pointer"
                  >
                    <option value="payable">Sort: Highest Payable</option>
                    <option value="revenue">Sort: Highest Revenue</option>
                    <option value="profit">Sort: Highest Profit</option>
                    <option value="cashInHand">Sort: Most Cash in Hand</option>
                    <option value="recommended">Sort: Advised Payback</option>
                  </select>

                  <button
                    type="button"
                    onClick={expandedSupplierIds.size === advancedBreakdown.supplierList.length ? collapseAllSuppliers : expandAllSuppliers}
                    className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 hover:bg-slate-800 text-slate-300 rounded-xl text-xs font-medium transition-colors cursor-pointer"
                  >
                    {expandedSupplierIds.size === advancedBreakdown.supplierList.length ? 'Collapse All' : 'Expand All'}
                  </button>
                </div>
              </div>

              {/* Per-Supplier Intelligence Cards */}
              <div className="space-y-4">
                {filteredSuppliers.map((sup) => {
                  const isExpanded = expandedSupplierIds.has(sup.id);

                  return (
                    <div
                      key={sup.id}
                      className="bg-slate-950/80 border border-slate-800/90 rounded-2xl overflow-hidden hover:border-slate-700/80 transition-all duration-150"
                    >
                      {/* Top Supplier Card Header */}
                      <div className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800/60 bg-gradient-to-r from-slate-900/60 to-transparent">
                        <div className="flex items-start gap-3">
                          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center font-black text-sm shrink-0">
                            {sup.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h5 className="font-bold text-white text-sm sm:text-base tracking-tight">
                                {sup.name}
                              </h5>
                              {sup.id === 'unassigned' && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-400">
                                  Direct Stock
                                </span>
                              )}
                              {sup.currentPayable > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30">
                                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                                  Payable: {formatPKR(sup.currentPayable)}
                                </span>
                              ) : sup.currentPayable < 0 ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                  Advance: {formatPKR(Math.abs(sup.currentPayable))}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-800 text-slate-400 border border-slate-700">
                                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500"></span>
                                  Fully Settled (₨ 0 Due)
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-1">
                              {sup.contactPerson && <span>Contact: {sup.contactPerson}</span>}
                              {sup.phone && <span>Phone: {sup.phone}</span>}
                              <span className="text-slate-500">•</span>
                              <span className="text-slate-300 font-medium">
                                {sup.distinctProductsCount} distinct products sold ({sup.itemsSold} total units)
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Top Action Quick Buttons */}
                        <div className="flex items-center gap-2 self-start md:self-auto shrink-0">
                          {sup.currentPayable > 0 && onOpenCashModal && (
                            <button
                              type="button"
                              onClick={() => onOpenCashModal(sup.id, null, undefined, 'cash_sent')}
                              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
                            >
                              <Banknote className="w-3.5 h-3.5" />
                              <span>Settle / Pay</span>
                            </button>
                          )}
                          {sup.id !== 'unassigned' && (
                            <button
                              type="button"
                              onClick={() => onGoToView('vendor_ledger')}
                              className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700/80 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                              <span>Ledger</span>
                            </button>
                          )}
                          {sup.itemsList.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleExpandSupplier(sup.id)}
                              className="px-2.5 py-1.5 bg-slate-800/80 hover:bg-slate-700/80 text-white rounded-xl text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <span>{isExpanded ? 'Hide Items' : `View ${sup.itemsList.length} Items`}</span>
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 5-Column Core Financial Intelligence Strip */}
                      <div className="p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 bg-slate-950/40">
                        {/* 1. Revenue Generated */}
                        <div className="space-y-1">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Revenue Generated
                          </span>
                          <div className="text-base sm:text-lg font-black text-emerald-400 font-mono tabular-nums">
                            {formatPKR(sup.revenueGenerated)}
                          </div>
                          <span className="text-[11px] text-slate-400 block">
                            {sup.itemsSold} units sold
                          </span>
                        </div>

                        {/* 2. COGS */}
                        <div className="space-y-1">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                            COGS (Cost of Goods)
                          </span>
                          <div className="text-base sm:text-lg font-black text-amber-400 font-mono tabular-nums">
                            {formatPKR(sup.cogs)}
                          </div>
                          <span className="text-[11px] text-slate-400 block">
                            FIFO purchase cost
                          </span>
                        </div>

                        {/* 3. Gross Profit & Margin */}
                        <div className="space-y-1">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Gross Profit (Margin)
                          </span>
                          <div className="text-base sm:text-lg font-black text-blue-400 font-mono tabular-nums">
                            {formatPKR(sup.grossProfit)}
                          </div>
                          <span className="text-[11px] text-slate-400 block font-mono">
                            {sup.grossMarginPercent.toFixed(1)}% gross margin
                          </span>
                        </div>

                        {/* 4. Amount of it is in Hand (Realized Cash) */}
                        <div className="space-y-1">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Amount in Hand (Cash)
                          </span>
                          <div className="text-base sm:text-lg font-black text-emerald-300 font-mono tabular-nums">
                            {formatPKR(sup.cashInHand)}
                          </div>
                          <span className="text-[11px] text-slate-400 block">
                            {sup.receivables > 0 ? `${formatPKR(sup.receivables)} in customer credit` : '100% realized at till'}
                          </span>
                        </div>

                        {/* 5. Recommended Payback */}
                        <div className="col-span-2 sm:col-span-1 space-y-1 bg-purple-500/10 border border-purple-500/20 rounded-xl p-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-purple-300">
                              Advised Payback
                            </span>
                            <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                          </div>
                          <div className="text-base sm:text-lg font-black text-purple-300 font-mono tabular-nums">
                            {formatPKR(sup.recommendedPayback)}
                          </div>
                          <span className="text-[10px] text-purple-200/70 block">
                            {sup.currentPayable > 0
                              ? `${sup.paybackCoverageRatio}% of ${formatPKR(sup.currentPayable)} payable`
                              : 'No outstanding dues'}
                          </span>
                        </div>
                      </div>

                      {/* Advisory Guidance Callout Box */}
                      <div className="px-4 sm:px-5 py-3 border-t border-slate-800/80 bg-slate-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <div className="flex items-start sm:items-center gap-2 text-slate-300">
                          {sup.advisoryStatus === 'full_settlement' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                          ) : sup.advisoryStatus === 'cash_constrained' ? (
                            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                          ) : sup.advisoryStatus === 'partial_advised' ? (
                            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                          ) : (
                            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5 sm:mt-0" />
                          )}
                          <span className="leading-relaxed">
                            <strong className="text-white">System Advisory: </strong>
                            {sup.advisoryNote}
                          </span>
                        </div>

                        {sup.currentPayable > 0 && (
                          <div className="shrink-0 flex items-center gap-2">
                            {sup.recommendedPayback > 0 && onOpenCashModal && (
                              <button
                                type="button"
                                onClick={() => onOpenCashModal(sup.id, null, undefined, 'cash_sent')}
                                className="px-3 py-1 bg-purple-600 hover:bg-purple-500 text-white rounded-lg font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                              >
                                <span>Pay Advised {formatPKR(sup.recommendedPayback)}</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Expandable Per-Item Profitability & Cash in Hand Breakdown */}
                      {isExpanded && (
                        <div className="border-t border-slate-800 p-4 sm:p-5 bg-slate-950/95 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Package className="w-4 h-4 text-amber-400" />
                              <h6 className="text-xs font-bold text-white uppercase tracking-wider">
                                Items Sold from {sup.name} ({sup.itemsList.length} Products)
                              </h6>
                            </div>
                            <span className="text-[11px] text-slate-400">
                              Detailed FIFO cost, gross profit, and cash realized in hand per product
                            </span>
                          </div>

                          <div className="overflow-x-auto rounded-xl border border-slate-800">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="border-b border-slate-800 bg-slate-900/80 text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                                  <th className="py-2.5 px-3">Item / Filter Code</th>
                                  <th className="py-2.5 px-3">Category & Brand</th>
                                  <th className="py-2.5 px-3 text-center">Qty Sold</th>
                                  <th className="py-2.5 px-3 text-right">Avg Price</th>
                                  <th className="py-2.5 px-3 text-right">Unit FIFO Cost</th>
                                  <th className="py-2.5 px-3 text-right text-amber-400">COGS</th>
                                  <th className="py-2.5 px-3 text-right text-emerald-400">Revenue</th>
                                  <th className="py-2.5 px-3 text-right text-blue-400">Gross Profit (Margin)</th>
                                  <th className="py-2.5 px-3 text-right text-emerald-300">Amount in Hand</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/60 font-mono">
                                {sup.itemsList.map((item) => (
                                  <tr key={item.productId || item.internalId || item.productName} className="hover:bg-slate-900/40 text-slate-200">
                                    <td className="py-2.5 px-3 font-sans">
                                      <div className="font-bold text-white flex items-center gap-1.5">
                                        <span>{item.productName}</span>
                                      </div>
                                      {item.internalId && (
                                        <span className="text-[10px] font-mono text-slate-400">
                                          {item.internalId}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 font-sans text-slate-400">
                                      {item.brandName || '—'}{item.typeName ? ` • ${item.typeName}` : ''}
                                    </td>
                                    <td className="py-2.5 px-3 text-center font-bold text-slate-200">
                                      {item.quantitySold}
                                    </td>
                                    <td className="py-2.5 px-3 text-right text-slate-300">
                                      {formatPKR(item.avgSellingPrice)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right text-slate-400">
                                      {formatPKR(item.unitCost)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-bold text-amber-400">
                                      {formatPKR(item.cogs)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-bold text-emerald-400">
                                      {formatPKR(item.revenueGenerated)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right">
                                      <div className="font-bold text-blue-400">{formatPKR(item.grossProfit)}</div>
                                      <div className="text-[10px] text-slate-400">{item.grossMarginPercent.toFixed(1)}%</div>
                                    </td>
                                    <td className="py-2.5 px-3 text-right">
                                      <div className="font-bold text-emerald-300">{formatPKR(item.cashInHand)}</div>
                                      {item.receivables > 0 && (
                                        <div className="text-[10px] text-amber-400 font-sans">
                                          +{formatPKR(item.receivables)} credit
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot className="bg-slate-900/90 border-t border-slate-700/80 font-mono font-bold text-white text-xs">
                                <tr>
                                  <td colSpan={2} className="py-2.5 px-3 font-sans uppercase tracking-wider text-slate-400">
                                    Subtotal ({sup.name})
                                  </td>
                                  <td className="py-2.5 px-3 text-center text-white">{sup.itemsSold}</td>
                                  <td colSpan={2} className="py-2.5 px-3 text-right text-slate-400">—</td>
                                  <td className="py-2.5 px-3 text-right text-amber-400">{formatPKR(sup.cogs)}</td>
                                  <td className="py-2.5 px-3 text-right text-emerald-400">{formatPKR(sup.revenueGenerated)}</td>
                                  <td className="py-2.5 px-3 text-right text-blue-400">
                                    <div>{formatPKR(sup.grossProfit)}</div>
                                    <div className="text-[10px] text-slate-400 font-normal">{sup.grossMarginPercent.toFixed(1)}%</div>
                                  </td>
                                  <td className="py-2.5 px-3 text-right text-emerald-300">
                                    <div>{formatPKR(sup.cashInHand)}</div>
                                    {sup.receivables > 0 && (
                                      <div className="text-[10px] text-amber-400 font-sans font-normal">
                                        +{formatPKR(sup.receivables)} credit
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {filteredSuppliers.length === 0 && (
                  <div className="py-12 text-center text-slate-400 bg-slate-950/60 rounded-2xl border border-slate-800 space-y-2">
                    <Building2 className="w-8 h-8 text-slate-600 mx-auto" />
                    <p className="font-medium text-sm text-slate-300">No suppliers match your current filter or search</p>
                    <p className="text-xs text-slate-500">
                      Try clearing the search query or changing the filter pill to "All".
                    </p>
                    {supplierSearchQuery && (
                      <button
                        type="button"
                        onClick={() => { setSupplierSearchQuery(''); setSupplierFilterType('all'); }}
                        className="mt-2 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                      >
                        Reset Search & Filters
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Formal Statement Signatures & Verification Block (Visible in Print & Screen) */}
          <div className="pt-8 border-t-2 border-slate-300 grid grid-cols-2 sm:grid-cols-3 gap-6 text-xs text-slate-600">
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-8">
                Prepared By (Accountant / Cashier):
              </span>
              <div className="border-t border-slate-400 pt-1 font-bold text-slate-900">
                Authorized Signature & Date
              </div>
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-8">
                Audited & Verified By:
              </span>
              <div className="border-t border-slate-400 pt-1 font-bold text-slate-900">
                Internal Auditor Signature
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-8">
                Approved By:
              </span>
              <div className="border-t border-slate-400 pt-1 font-bold text-slate-900">
                Managing Director / Proprietor
              </div>
            </div>
          </div>

        </section>
      ) : (
        /* ---------------- OPERATING EXPENSES MANAGER SECTION ---------------- */
        <section className="bg-white rounded-3xl p-4 sm:p-6 border border-slate-300 shadow-lg space-y-4">
          
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-600" />
                Operating Overhead Expenses Ledger
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Log and manage shop rent, utility bills, salaries, packaging, and tea expenses.
              </p>
            </div>

            <button
              type="button"
              onClick={handleOpenAddExpense}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-sm transition-all cursor-pointer self-start sm:self-auto"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>Record New Expense</span>
            </button>
          </div>

          {/* Search & Category Filter Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={expenseSearch}
                onChange={(e) => setExpenseSearch(e.target.value)}
                placeholder="Search expense title, receipt #, payee..."
                className="w-full pl-9 pr-3 py-2 bg-slate-200 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-red-500"
              />
            </div>

            <select
              value={expenseCategoryFilter}
              onChange={(e) => setExpenseCategoryFilter(e.target.value)}
              className="px-3 py-2 bg-slate-200 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none"
            >
              <option value="all">All Categories ({expenses.length})</option>
              {EXPENSE_CATEGORIES.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          {/* Expenses Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px] font-black">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Voucher #</th>
                  <th className="py-2.5 px-3">Expense Title / Payee</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Payment Method</th>
                  <th className="py-2.5 px-3 text-right">Amount (PKR)</th>
                  <th className="py-2.5 px-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-300/80 transition-colors">
                    <td className="py-2.5 px-3 font-semibold text-slate-600 whitespace-nowrap">
                      {exp.date}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-500">
                      {exp.expenseNumber || exp.id}
                    </td>
                    <td className="py-2.5 px-3 min-w-[200px]">
                      <span className="font-bold text-slate-900 block">{exp.title}</span>
                      {exp.paidTo && (
                        <span className="text-[11px] text-slate-500 block">Paid to: {exp.paidTo}</span>
                      )}
                      {exp.notes && (
                        <span className="text-[10px] text-slate-400 italic block">{exp.notes}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 bg-slate-200 text-slate-700 rounded-md font-bold text-[10px]">
                        {exp.category}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-600 whitespace-nowrap">
                      {exp.paymentMethod || 'Cash'}
                      {exp.receiptNumber && (
                        <span className="text-[10px] text-slate-400 block font-mono">Rec #{exp.receiptNumber}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900 text-sm whitespace-nowrap">
                      {formatPKR(exp.amount)}
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenEditExpense(exp)}
                          className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-300"
                          title="Edit expense"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteExpense(exp.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                          title="Delete expense"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {filteredExpenses.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-xs text-slate-400 font-semibold">
                      No operating expenses matching current filter
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

        </section>
      )}

      {/* 4. ADD / EDIT EXPENSE MODAL */}
      {showExpenseModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs">
          <div 
            className="relative bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg p-5 sm:p-6 space-y-4 animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-slate-900 leading-tight">
                    {editingExpense ? 'Edit Operating Expense' : 'Record Operating Expense'}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Enter overhead expense details for P&L reporting
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExpenseModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveExpenseSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Expense Title / Purpose *
                </label>
                <input
                  type="text"
                  required
                  value={expenseForm.title}
                  onChange={(e) => setExpenseForm(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="e.g. Shop Rent for September, Diesel Fuel, Staff Wages"
                  className="w-full px-3 py-2 bg-slate-200 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-red-500 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Category *
                  </label>
                  <select
                    value={expenseForm.category}
                    onChange={(e) => setExpenseForm(prev => ({ ...prev, category: e.target.value as ExpenseCategory }))}
                    className="w-full px-3 py-2 bg-slate-200 border border-slate-200 rounded-xl font-bold text-slate-800 focus:outline-none"
                  >
                    {EXPENSE_CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Amount (PKR) *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={expenseForm.amount}
                    onChange={(e) => setExpenseForm(prev => ({ ...prev, amount: e.target.value }))}
                    placeholder="e.g. 25000"
                    className="w-full px-3 py-2 bg-slate-200 border border-slate-200 rounded-xl font-black text-slate-900 text-sm focus:outline-none focus:border-red-500 focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Expense Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={expenseForm.date}
                    onChange={(e) => setExpenseForm(prev => ({ ...prev, date: e.target.value }))}
                    className="w-full px-3 py-2 bg-slate-200 border border-slate-200 rounded-xl font-semibold text-slate-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={expenseForm.paymentMethod}
                    onChange={(e) => setExpenseForm(prev => ({ ...prev, paymentMethod: e.target.value as any }))}
                    className="w-full px-3 py-2 bg-slate-200 border border-slate-200 rounded-xl font-bold text-slate-800 focus:outline-none"
                  >
                    <option value="Cash">Cash In Hand</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Online / Raast">Online / Raast</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Paid To (Payee / Beneficiary)
                  </label>
                  <input
                    type="text"
                    value={expenseForm.paidTo}
                    onChange={(e) => setExpenseForm(prev => ({ ...prev, paidTo: e.target.value }))}
                    placeholder="e.g. LESCO, Landlord, Staff name"
                    className="w-full px-3 py-2 bg-slate-200 border border-slate-200 rounded-xl font-medium text-slate-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Receipt / Bill #
                  </label>
                  <input
                    type="text"
                    value={expenseForm.receiptNumber}
                    onChange={(e) => setExpenseForm(prev => ({ ...prev, receiptNumber: e.target.value }))}
                    placeholder="e.g. REC-8891"
                    className="w-full px-3 py-2 bg-slate-200 border border-slate-200 rounded-xl font-mono text-slate-800 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Notes / Description
                </label>
                <textarea
                  rows={2}
                  value={expenseForm.notes}
                  onChange={(e) => setExpenseForm(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Optional details, cheque number, or remarks..."
                  className="w-full px-3 py-2 bg-slate-200 border border-slate-200 rounded-xl font-medium text-slate-800 focus:outline-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowExpenseModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-300 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-all"
                >
                  {editingExpense ? 'Update Expense' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. CASH FLOW JOURNAL & LIVE REGISTER AUDIT MODAL (CASH BOOK) */}
      {showCashJournalModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-xs">
          <div 
            className="relative bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/80">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-black shadow-md shadow-emerald-600/20">
                  <Banknote className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black text-slate-900 leading-tight">
                      Cash in Hand & Direct Cash Book Journal
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-black uppercase">
                      Live Cash Audit
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {cashViewScope === 'period' ? (
                      <>Reporting Period: <strong className="text-slate-800">{dateBoundaries.label}</strong> ({dateBoundaries.startStr} to {dateBoundaries.endStr})</>
                    ) : (
                      <>All-Time Cumulative Cash Movements (Physical Cash in Hand + Bank & Online Accounts)</>
                    )}
                  </p>
                </div>
              </div>

              {/* Scope Switch & Close */}
              <div className="flex items-center gap-2">
                <div className="flex items-center p-1 bg-slate-200 rounded-xl text-xs font-bold text-slate-600">
                  <button
                    type="button"
                    onClick={() => setCashViewScope('period')}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                      cashViewScope === 'period'
                        ? 'bg-white text-emerald-800 shadow-xs font-black'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    This Period
                  </button>
                  <button
                    type="button"
                    onClick={() => setCashViewScope('all_time')}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                      cashViewScope === 'all_time'
                        ? 'bg-white text-emerald-800 shadow-xs font-black'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All-Time Cash in Hand
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowCashJournalModal(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
                  title="Close Modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 p-4 sm:p-5 bg-slate-100/70 border-b border-slate-200">
              
              <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                  {cashViewScope === 'period' ? 'Opening Cash in Hand' : 'Starting Cash in Hand'}
                </span>
                <span className="text-base sm:text-lg font-mono font-black text-slate-800 block mt-0.5">
                  {formatPKR(modalCashJournalData.openingBalance)}
                </span>
                <span className="text-[10px] text-slate-400 block font-medium">
                  {cashViewScope === 'period' ? 'Physical + Bank Accounts' : 'Baseline'}
                </span>
              </div>

              <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
                <span className="text-[10px] font-black text-emerald-600 uppercase tracking-wider block flex items-center gap-1">
                  <ArrowDown className="w-3 h-3 inline text-emerald-600" /> Total Inflows (+)
                </span>
                <span className="text-base sm:text-lg font-mono font-black text-emerald-600 block mt-0.5">
                  +{formatPKR(modalCashJournalData.totalInflows)}
                </span>
                <span className="text-[10px] text-slate-500 block font-medium truncate">
                  Cash: +{formatPKRShort(modalCashJournalData.totalCashInflows)} • Bank: +{formatPKRShort(modalCashJournalData.totalBankInflows)}
                </span>
              </div>

              <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
                <span className="text-[10px] font-black text-rose-600 uppercase tracking-wider block flex items-center gap-1">
                  <ArrowUp className="w-3 h-3 inline text-rose-600" /> Total Outflows (-)
                </span>
                <span className="text-base sm:text-lg font-mono font-black text-rose-600 block mt-0.5">
                  -{formatPKR(modalCashJournalData.totalOutflows)}
                </span>
                <span className="text-[10px] text-slate-500 block font-medium truncate">
                  Cash: -{formatPKRShort(modalCashJournalData.totalCashOutflows)} • Bank: -{formatPKRShort(modalCashJournalData.totalBankOutflows)}
                </span>
              </div>

              <div className="bg-slate-900 text-white p-3 rounded-2xl border border-slate-800 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-emerald-400 uppercase tracking-wider block">
                    Closing Cash in Hand
                  </span>
                  <span className={`text-[9px] px-1.5 py-0.2 rounded font-black ${
                    modalCashJournalData.netCashFlow >= 0 ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-rose-950 text-rose-300 border border-rose-800'
                  }`}>
                    {modalCashJournalData.netCashFlow >= 0 ? '+ Surplus' : '- Deficit'}
                  </span>
                </div>
                <span className="text-base sm:text-lg font-mono font-black text-emerald-400 block mt-0.5">
                  {formatPKR(modalCashJournalData.closingBalance)}
                </span>
                <span className="text-[10px] text-slate-300 block font-medium truncate">
                  Net Flow: {formatPKR(modalCashJournalData.netCashFlow)} • Physical: {formatPKRShort(modalCashJournalData.totalCashInflows - modalCashJournalData.totalCashOutflows)}
                </span>
              </div>

            </div>

            {/* Filter & Search Bar */}
            <div className="p-3 sm:px-5 py-2.5 bg-white border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              
              {/* Filter Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 text-xs">
                <button
                  type="button"
                  onClick={() => setCashJournalFilter('all')}
                  className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all cursor-pointer ${
                    cashJournalFilter === 'all'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  All ({modalCashJournalData.totalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setCashJournalFilter('cash_only')}
                  className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                    cashJournalFilter === 'cash_only'
                      ? 'bg-emerald-700 text-white shadow-xs font-black'
                      : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                  }`}
                  title="Filter only transactions that physically affected drawer paper notes"
                >
                  <Banknote className="w-3.5 h-3.5" /> Cash Drawer Only
                </button>
                <button
                  type="button"
                  onClick={() => setCashJournalFilter('bank_only')}
                  className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                    cashJournalFilter === 'bank_only'
                      ? 'bg-blue-600 text-white shadow-xs font-black'
                      : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                  }`}
                  title="Filter only bank transfers, Raast, and cheque transactions"
                >
                  <Building2 className="w-3.5 h-3.5" /> Bank & Raast Only
                </button>
                <button
                  type="button"
                  onClick={() => setCashJournalFilter('inflow')}
                  className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1 cursor-pointer ${
                    cashJournalFilter === 'inflow'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  <ArrowDown className="w-3 h-3" /> Inflows (+)
                </button>
                <button
                  type="button"
                  onClick={() => setCashJournalFilter('outflow')}
                  className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all flex items-center gap-1 cursor-pointer ${
                    cashJournalFilter === 'outflow'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                  }`}
                >
                  <ArrowUp className="w-3 h-3" /> Outflows (-)
                </button>
              </div>

              {/* Search Box */}
              <div className="relative min-w-[240px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={cashJournalSearch}
                  onChange={(e) => setCashJournalSearch(e.target.value)}
                  placeholder="Search invoice, vendor, party, category..."
                  className="w-full pl-8 pr-7 py-1.5 bg-slate-100 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:bg-white focus:border-emerald-500"
                />
                {cashJournalSearch && (
                  <button
                    type="button"
                    onClick={() => setCashJournalSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

            </div>

            {/* Context Callout on Unified Cash in Hand */}
            <div className="mx-4 sm:mx-5 mt-2.5 mb-1 px-3.5 py-2.5 rounded-2xl bg-emerald-50/90 border border-emerald-200 text-emerald-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="leading-snug">
                  <strong>Unified Cash in Hand:</strong> Reflects your total liquid money available across <em>both physical cash in hand and all bank/online accounts</em>. Every payment made to suppliers or expenses directly deducts from this live Cash in Hand balance.
                </span>
              </div>
            </div>

            {/* Journal Transactions Table */}
            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="sticky top-0 z-10 bg-slate-100 text-slate-600 uppercase tracking-wider text-[10px] font-black border-b border-slate-200 shadow-xs">
                  <tr>
                    <th className="py-2.5 px-3">Date / Time</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Category / Source</th>
                    <th className="py-2.5 px-3">Description & Reference</th>
                    <th className="py-2.5 px-3">Payment Channel</th>
                    <th className="py-2.5 px-3 text-right">Inflow (+)</th>
                    <th className="py-2.5 px-3 text-right">Outflow (-)</th>
                    <th className="py-2.5 px-3 text-right">Cash in Hand Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {/* Opening Balance Row if Period View */}
                  {cashViewScope === 'period' && (
                    <tr className="bg-slate-50/80 font-bold text-slate-700">
                      <td className="py-2.5 px-3 font-semibold text-slate-500 whitespace-nowrap">
                        {dateBoundaries.startStr}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 bg-slate-200 text-slate-700 rounded font-black text-[10px]">
                          Opening
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-800">
                        Opening Cash in Hand
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">
                        Liquid cash balance (physical + bank accounts) carried forward from prior period
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">
                        All Channels
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900">
                        {formatPKR(modalCashJournalData.openingBalance)}
                      </td>
                    </tr>
                  )}

                  {modalCashJournalData.transactions.map((t) => {
                    const { dateStr, timeStr } = formatTransactionDateTime(t.date);
                    return (
                      <tr key={t.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-2.5 px-3 font-semibold text-slate-600 whitespace-nowrap text-[11px]">
                          {dateStr}
                          {timeStr && (
                            <span className="text-[10px] text-slate-400 block font-normal">
                              {timeStr}
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded font-black text-[10px] inline-flex items-center gap-1 ${
                            t.type === 'inflow'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}>
                            {t.type === 'inflow' ? (
                              <>
                                <ArrowDown className="w-2.5 h-2.5" /> Inflow
                              </>
                            ) : (
                              <>
                                <ArrowUp className="w-2.5 h-2.5" /> Outflow
                              </>
                            )}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 font-bold text-slate-800 whitespace-nowrap">
                          {t.category}
                        </td>

                        <td className="py-2.5 px-3 min-w-[200px]">
                          <span className="font-semibold text-slate-900 block">{t.description}</span>
                          <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-0.5">
                            {t.entityName && <span>Party: <strong>{t.entityName}</strong></span>}
                            {t.referenceId && (
                              <span className="font-mono bg-slate-100 px-1 rounded text-slate-600">
                                Ref: {t.referenceId}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1 ${
                            t.isPhysicalCash 
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}>
                            {t.isPhysicalCash ? <Banknote className="w-3 h-3 text-emerald-600" /> : <Building2 className="w-3 h-3 text-blue-600" />}
                            {t.paymentMethod || (t.isPhysicalCash ? 'Cash' : 'Bank Transfer')}
                          </span>
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono font-black text-xs whitespace-nowrap text-emerald-600">
                          {t.type === 'inflow' ? `+${formatPKR(t.amount)}` : '—'}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono font-black text-xs whitespace-nowrap text-rose-600">
                          {t.type === 'outflow' ? `-${formatPKR(t.amount)}` : '—'}
                        </td>

                        <td className="py-2.5 px-3 text-right font-mono font-bold text-xs whitespace-nowrap text-slate-900">
                          <div>
                            <span className="font-mono font-black text-slate-900 text-xs sm:text-sm">
                              {formatPKR(t.runningBalance)}
                            </span>
                            <span className={`text-[9px] block font-semibold uppercase tracking-wider ${
                              t.isPhysicalCash ? 'text-emerald-700' : 'text-blue-700'
                            }`}>
                              {t.isPhysicalCash ? 'Physical Cash' : 'Bank / Online Account'}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {modalCashJournalData.transactions.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-xs text-slate-400 font-semibold">
                        <Banknote className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        No cash journal records found for the current filter criteria
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Modal Footer */}
            <div className="p-3 sm:px-6 py-3 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <span className="text-slate-500 font-medium">
                Showing <strong>{modalCashJournalData.filteredCount}</strong> of <strong>{modalCashJournalData.totalCount}</strong> movements • Live Cash in Hand: <strong className="text-emerald-700 font-mono">{formatPKR(cashMetrics.allTimeCashInHand)}</strong> (Physical: {formatPKRShort(cashMetrics.allTimeDrawerCash)} • Bank/Online: {formatPKRShort(cashMetrics.allTimeBankCash)})
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCashJournalExcel}
                  className="px-4 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Export Journal (.xlsx)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowCashJournalModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Daily Cash Closing Modal */}
      {showDailyClosingModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-xs">
          <div 
            className="relative bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg p-6 space-y-4 animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center font-black">
                  <Scale className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Daily Cash Closing & Drawer Count</h3>
                  <p className="text-xs text-slate-500">Reconcile physical paper cash drawer against expected system sales</p>
                </div>
              </div>
              <button 
                type="button" 
                onClick={() => setShowDailyClosingModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => {
              e.preventDefault();
              const expectedDrawer = cashMetrics.allTimeDrawerCash;
              const counted = Number(physicalDrawerCount) || 0;
              const variance = counted - expectedDrawer;
              recordDailyClosingAndAdjust({
                date: new Date().toISOString().split('T')[0],
                openingDrawerBalance: cashMetrics.openingCashInHand,
                drawerInflows: cashMetrics.totalPeriodOperatingInflows,
                drawerOutflows: cashMetrics.totalPeriodOperatingOutflows,
                expectedDrawerClosing: expectedDrawer,
                physicalDrawerCount: counted,
                variance,
                variancePosted: false,
                expectedBankClosing: cashMetrics.allTimeBankCash,
                notes: closingNotes,
                closedBy: 'Owner',
              }, postVarianceAdjustment);
              setShowDailyClosingModal(false);
              setPhysicalDrawerCount('');
              setClosingNotes('');
              setRefreshKey(k => k + 1);
            }} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                <div>
                  <span className="text-[10px] font-black uppercase text-slate-400 block">Expected Drawer Cash</span>
                  <span className="text-base font-mono font-black text-slate-800">{formatPKR(cashMetrics.allTimeDrawerCash)}</span>
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase text-slate-400 block">Bank / Online Balance</span>
                  <span className="text-base font-mono font-black text-blue-600">{formatPKR(cashMetrics.allTimeBankCash)}</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-black text-slate-700">Physical Drawer Cash Count (₨)</label>
                <input
                  type="number"
                  required
                  value={physicalDrawerCount}
                  onChange={(e) => setPhysicalDrawerCount(e.target.value)}
                  placeholder="Enter physical cash counted in drawer..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl font-mono font-bold text-slate-900 focus:outline-none focus:bg-white focus:border-emerald-500 text-sm"
                />
              </div>

              {physicalDrawerCount !== '' && (
                <div className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between ${
                  Number(physicalDrawerCount) - cashMetrics.allTimeDrawerCash === 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : Number(physicalDrawerCount) - cashMetrics.allTimeDrawerCash > 0
                    ? 'bg-blue-50 border-blue-200 text-blue-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}>
                  <span>Variance (Difference):</span>
                  <span className="font-mono font-black text-sm">
                    {formatPKR(Number(physicalDrawerCount) - cashMetrics.allTimeDrawerCash)}
                    {Number(physicalDrawerCount) - cashMetrics.allTimeDrawerCash > 0 ? ' (Excess)' : Number(physicalDrawerCount) - cashMetrics.allTimeDrawerCash < 0 ? ' (Shortage)' : ' (Exact match)'}
                  </span>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="postVar"
                  checked={postVarianceAdjustment}
                  onChange={(e) => setPostVarianceAdjustment(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <label htmlFor="postVar" className="text-slate-700 font-medium cursor-pointer">
                  Automatically post variance adjustment entry to Roznamcha
                </label>
              </div>

              <div className="space-y-1.5">
                <label className="block font-black text-slate-700">Closing Notes / Remarks</label>
                <textarea
                  rows={2}
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Optional day-end notes e.g. handed over to manager..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:bg-white focus:border-emerald-500 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowDailyClosingModal(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-bold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black shadow-md transition-all cursor-pointer"
                >
                  Save & Lock Daily Closing
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CashBookEntryModal
        isOpen={showCashBookEntryModal}
        onClose={() => setShowCashBookEntryModal(false)}
        onSaveCashBookEntry={handleSaveCashBookEntry}
        currentDrawerBalance={cashMetrics.allTimeDrawerCash}
        currentBankBalance={cashMetrics.allTimeBankCash}
      />

    </div>
  );
};
