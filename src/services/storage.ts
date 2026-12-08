import { 
  BatchUsage,
  Brand, 
  CompanyMachine,
  ComputedCustomerLedgerRow,
  CostBatch,
  Customer,
  CustomerLedgerEntry,
  CustomerType,
  GlobalPricingSettings, 
  LocationItem, 
  MachineDemandItem,
  Product, 
  ProductPurchaseHistoryItem,
  ProductType, 
  Purchase,
  PurchaseItem,
  Sale,
  SaleItem,
  StockLog, 
  SupabaseConfig,
  Vendor,
  VendorLedgerEntry,
  CustomerReturn,
  CustomerReturnItem,
  VendorReturn,
  VendorReturnItem,
  SaleReturnSummary,
  PurchaseReturnSummary,
  Quotation,
  QuotationItem,
  QuotationStatus,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseOrderStatus,
  PurchaseOrderFilterOptions,
  Demand,
  DemandStatus,
  DemandFilterOptions,
  Expense,
  ExpenseCategory,
  ExpenseFilterOptions,
  DiscrepancyLog,
  CashBookEntry,
  CashChannel,
  DailyClosing,
  SystemAuditLog
} from '../types';
import { DEFAULT_PRICING_SETTINGS, generateProductSellingPrices } from './pricing';
import { getEnvSupabaseConfig } from './supabase';
import {
  roundCurrency,
  roundFinancial,
  addFinancial,
  subtractFinancial,
  multiplyFinancial,
  safeFinancialNumber,
  updateRunningBalance,
  calculatePaymentBreakdown,
  calculateLineItemFinancials
} from './financialMath';

const PRODUCTS_KEY = 'kfh_inventory_products_v1';
const BRANDS_KEY = 'kfh_inventory_brands_v1';
const TYPES_KEY = 'kfh_inventory_types_v1';
const LOCATIONS_KEY = 'kfh_inventory_locations_v1';
const PRICING_SETTINGS_KEY = 'kfh_inventory_pricing_settings_v1';
const SUPABASE_CONFIG_KEY = 'kfh_inventory_supabase_config_v1';
const STOCK_LOGS_KEY = 'kfh_inventory_stock_logs_v1';
const CUSTOMERS_KEY = 'kfh_inventory_customers_v1';
const CUSTOMER_LEDGER_KEY = 'kfh_inventory_customer_ledger_v1';
const SALES_KEY = 'kfh_inventory_sales_v1';
const VENDORS_KEY = 'kfh_inventory_vendors_v1';
const PURCHASES_KEY = 'kfh_inventory_purchases_v1';
const VENDOR_LEDGER_KEY = 'kfh_inventory_vendor_ledger_v1';
const CUSTOMER_RETURNS_KEY = 'kfh_inventory_customer_returns_v1';
const VENDOR_RETURNS_KEY = 'kfh_inventory_vendor_returns_v1';
const QUOTATIONS_KEY = 'kfh_inventory_quotations_v1';
const PURCHASE_ORDERS_KEY = 'kfh_inventory_purchase_orders_v1';
const DEMANDS_KEY = 'kfh_inventory_demands_v1';
const EXPENSES_KEY = 'kfh_inventory_expenses_v1';
const CASH_BOOK_KEY = 'kfh_cash_book_entries_v1';
const DAILY_CLOSINGS_KEY = 'kfh_daily_closings_v1';
const SYSTEM_AUDIT_LOGS_KEY = 'kfh_system_audit_logs_v1';

const CLEAN_STORAGE_VERSION_KEY = 'kfh_inventory_clean_state_v1';

const pendingWrites = new Map<string, { data: any; timer: any }>();
const DEBOUNCE_DELAY_MS = 250;

function debouncedLocalStorageSet(key: string, data: any): void {
  const existing = pendingWrites.get(key);
  if (existing) {
    clearTimeout(existing.timer);
  }

  const timer = setTimeout(() => {
    pendingWrites.delete(key);
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (err) {
      console.warn(`Debounced storage write failed for ${key}:`, err);
    }
  }, DEBOUNCE_DELAY_MS);

  pendingWrites.set(key, { data, timer });
}

export function flushPendingStorageWrites(): void {
  for (const [key, { data, timer }] of pendingWrites.entries()) {
    clearTimeout(timer);
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (err) {
      console.warn(`Flush write failed for ${key}:`, err);
    }
  }
  pendingWrites.clear();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushPendingStorageWrites);
  window.addEventListener('pagehide', flushPendingStorageWrites);
}

export function ensureCleanStorage(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const defaultInitialMap: Record<string, any> = {
      [PRODUCTS_KEY]: [],
      [CUSTOMERS_KEY]: [],
      [CUSTOMER_LEDGER_KEY]: [],
      [SALES_KEY]: [],
      [VENDORS_KEY]: [],
      [PURCHASES_KEY]: [],
      [VENDOR_LEDGER_KEY]: [],
      [CUSTOMER_RETURNS_KEY]: [],
      [VENDOR_RETURNS_KEY]: [],
      [QUOTATIONS_KEY]: [],
      [PURCHASE_ORDERS_KEY]: [],
      [DEMANDS_KEY]: [],
      [EXPENSES_KEY]: [],
      [CASH_BOOK_KEY]: [],
      [DAILY_CLOSINGS_KEY]: [],
      [SYSTEM_AUDIT_LOGS_KEY]: [],
      [STOCK_LOGS_KEY]: [],
      [BRANDS_KEY]: [],
      [TYPES_KEY]: [],
      [LOCATIONS_KEY]: []
    };
    for (const [key, val] of Object.entries(defaultInitialMap)) {
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, JSON.stringify(val));
      }
    }
  } catch (err) {
    console.error('Failed to initialize storage', err);
  }
}

// Automatically ensure clean storage on load
ensureCleanStorage();

export const INITIAL_BRANDS: Brand[] = [];

export const INITIAL_TYPES: ProductType[] = [];

export const INITIAL_LOCATIONS: LocationItem[] = [];

export const INITIAL_PRODUCTS: Product[] = [];

/**
 * Calculates the active inventory unit cost according to First-In, First-Out (FIFO).
 * Finds the oldest batch with remainingQuantity > 0.
 * If all batches have 0 remaining, falls back to the most recent batch's unitCost, or the product's costPrice.
 */
export function getActiveFifoCost(prod: { costBatches?: CostBatch[]; costPrice?: number } | undefined | null): number {
  if (!prod) return 0;
  let rawBatches = prod.costBatches;
  if (typeof rawBatches === 'string') {
    try { rawBatches = JSON.parse(rawBatches); } catch { rawBatches = []; }
  }
  const batches = Array.isArray(rawBatches) ? rawBatches : [];
  if (batches.length === 0) {
    return Number(prod.costPrice) || 0;
  }

  // Sort batches chronologically (oldest first)
  const sortedBatches = [...batches].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  // Find the first/oldest batch that still has stock remaining
  const activeBatch = sortedBatches.find(b => (Number(b?.remainingQuantity) || 0) > 0);
  if (activeBatch && activeBatch.unitCost !== undefined && activeBatch.unitCost > 0) {
    return Number(activeBatch.unitCost);
  }

  // If no remaining batches, fall back to the most recent batch's unit cost
  const latestBatch = sortedBatches[sortedBatches.length - 1];
  if (latestBatch && latestBatch.unitCost !== undefined && latestBatch.unitCost > 0) {
    return Number(latestBatch.unitCost);
  }

  return Number(prod.costPrice) || 0;
}

/**
 * Accurately calculates the total financial valuation of a product's current stock
 * using explicit FIFO cost batches. Gracefully handles legacy/manual stock mismatches.
 */
export function calculateProductStockValue(prod: { stockQuantity?: number; costBatches?: CostBatch[]; costPrice?: number } | undefined | null): number {
  if (!prod) return 0;
  
  const stock = Number(prod.stockQuantity) || 0;
  if (stock <= 0) return 0;

  let rawBatches = prod.costBatches;
  if (typeof rawBatches === 'string') {
    try { rawBatches = JSON.parse(rawBatches); } catch { rawBatches = []; }
  }
  const batches = Array.isArray(rawBatches) ? rawBatches : [];
  if (batches.length === 0) {
    return (Number(prod.costPrice) || 0) * stock;
  }

  let batchTotalValue = 0;
  let batchTotalQty = 0;

  batches.forEach(b => {
    if (!b) return;
    const qty = Number(b.remainingQuantity) || 0;
    const cost = Number(b.unitCost) || 0;
    batchTotalValue += qty * cost;
    batchTotalQty += qty;
  });

  if (Math.abs(batchTotalQty - stock) < 0.01) {
    return batchTotalValue;
  }

  // Mismatch fallback
  if (batchTotalQty < stock) {
    const missingQty = stock - batchTotalQty;
    const activeCost = getActiveFifoCost(prod);
    return batchTotalValue + (missingQty * activeCost);
  } else {
    const avgCost = batchTotalQty > 0 ? batchTotalValue / batchTotalQty : getActiveFifoCost(prod);
    return stock * avgCost;
  }
}

/**
 * Ensures a product has a valid costBatches array initialized for FIFO cost tracking
 * without inappropriately reverting manually set or newly purchased costPrices.
 */
export function ensureProductBatches(prod: Product): Product {
  if (!prod) return prod;
  let rawBatches = prod.costBatches;
  if (typeof rawBatches === 'string') {
    try { rawBatches = JSON.parse(rawBatches); } catch { rawBatches = []; }
  }
  const batches = Array.isArray(rawBatches) ? rawBatches : [];

  if (batches.length > 0) {
    if (prod.costPrice === undefined || prod.costPrice === null || isNaN(prod.costPrice) || prod.costPrice === 0) {
      const activeCost = getActiveFifoCost({ ...prod, costBatches: batches });
      if (activeCost > 0) {
        return {
          ...prod,
          costPrice: activeCost,
          costBatches: batches,
        };
      }
    }
    return { ...prod, costBatches: batches };
  }
  const stock = Number(prod.stockQuantity) || 0;
  const initialBatches: CostBatch[] = stock > 0 ? [
    {
      id: `batch-init-${prod.id}`,
      purchaseId: 'initial',
      billNumber: 'Opening Stock',
      vendorId: prod.vendorId,
      vendorName: prod.vendorName || 'Opening Stock',
      date: prod.createdAt || new Date().toISOString(),
      quantity: stock,
      remainingQuantity: stock,
      unitCost: Number(prod.costPrice) || 0,
      notes: 'Initial inventory stock batch',
    }
  ] : [];

  return {
    ...prod,
    costPrice: Number(prod.costPrice) || (initialBatches[0]?.unitCost || 0),
    costBatches: initialBatches,
  };
}

export function getStoredProducts(): Product[] {
  try {
    const raw = localStorage.getItem(PRODUCTS_KEY);
    if (!raw) {
      const initialized = INITIAL_PRODUCTS.map(ensureProductBatches);
      saveStoredProducts(initialized);
      return initialized;
    }
    const parsed: Product[] = JSON.parse(raw);
    const migrated = parsed.map(p => {
      if (Array.isArray(p.sellingPrices)) {
        p.sellingPrices = p.sellingPrices.map(sp => {
          if (sp.tierId === 'tier-3') {
            const nameStr = sp.tierName ? sp.tierName.toLowerCase() : '';
            if (nameStr.includes('general') || nameStr.includes('tier 3') || !sp.tierName) {
              return { ...sp, tierId: 'tier-general', tierName: 'General Price', isOverridden: true };
            }
          }
          return sp;
        });
      }
      return p;
    });
    return migrated.map(ensureProductBatches);
  } catch (err) {
    console.error('Failed to load products', err);
    return INITIAL_PRODUCTS.map(ensureProductBatches);
  }
}

export function saveStoredProducts(products: Product[]): void {
  debouncedLocalStorageSet(PRODUCTS_KEY, products);
}

export function getStoredBrands(): Brand[] {
  try {
    const raw = localStorage.getItem(BRANDS_KEY);
    if (!raw) {
      saveStoredBrands(INITIAL_BRANDS);
      return INITIAL_BRANDS;
    }
    return JSON.parse(raw);
  } catch (err) {
    return INITIAL_BRANDS;
  }
}

export function saveStoredBrands(brands: Brand[]): void {
  debouncedLocalStorageSet(BRANDS_KEY, brands);
}

export function getStoredTypes(): ProductType[] {
  try {
    const raw = localStorage.getItem(TYPES_KEY);
    if (!raw) {
      saveStoredTypes(INITIAL_TYPES);
      return INITIAL_TYPES;
    }
    return JSON.parse(raw);
  } catch (err) {
    return INITIAL_TYPES;
  }
}

export function saveStoredTypes(types: ProductType[]): void {
  debouncedLocalStorageSet(TYPES_KEY, types);
}

export function getStoredLocations(): LocationItem[] {
  try {
    const raw = localStorage.getItem(LOCATIONS_KEY);
    if (!raw) {
      saveStoredLocations(INITIAL_LOCATIONS);
      return INITIAL_LOCATIONS;
    }
    return JSON.parse(raw);
  } catch (err) {
    return INITIAL_LOCATIONS;
  }
}

export function saveStoredLocations(locations: LocationItem[]): void {
  debouncedLocalStorageSet(LOCATIONS_KEY, locations);
}

export function getStoredPricingSettings(): GlobalPricingSettings {
  try {
    const raw = localStorage.getItem(PRICING_SETTINGS_KEY);
    if (!raw) {
      saveStoredPricingSettings(DEFAULT_PRICING_SETTINGS);
      return DEFAULT_PRICING_SETTINGS;
    }
    const parsed = JSON.parse(raw);
    
    // Inject General Price if missing
    if (!parsed.tiers.some(t => t.id === 'tier-general')) {
       parsed.tiers.splice(2, 0, { id: 'tier-general', name: 'General Price', markupPercent: 0, isDefault: true });
       if (parsed.activeTierCount < 3) {
           parsed.activeTierCount = 3;
       }
       saveStoredPricingSettings(parsed);
    }
    
    return parsed;
  } catch (err) {
    return DEFAULT_PRICING_SETTINGS;
  }
}

export function saveStoredPricingSettings(settings: GlobalPricingSettings): void {
  debouncedLocalStorageSet(PRICING_SETTINGS_KEY, settings);
}

export function getStoredSupabaseConfig(): SupabaseConfig {
  const env = getEnvSupabaseConfig();
  try {
    const raw = localStorage.getItem(SUPABASE_CONFIG_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    
    const url = (env.url || parsed?.url || '').trim();
    const anonKey = (env.anonKey || parsed?.anonKey || '').trim();
    const hasConfig = Boolean(url && anonKey);

    return {
      url,
      anonKey,
      enabled: hasConfig ? (parsed?.enabled !== undefined ? Boolean(parsed.enabled) : true) : false,
      syncStatus: hasConfig ? (parsed?.syncStatus || 'connected') : 'disconnected',
      lastSyncedAt: parsed?.lastSyncedAt,
      errorMessage: parsed?.errorMessage,
    };
  } catch (err) {
    const hasConfig = Boolean(env.url && env.anonKey);
    return {
      url: env.url || '',
      anonKey: env.anonKey || '',
      enabled: hasConfig,
      syncStatus: hasConfig ? 'connected' : 'disconnected',
    };
  }
}

export function saveStoredSupabaseConfig(config: SupabaseConfig): void {
  const env = getEnvSupabaseConfig();
  const toSave: SupabaseConfig = {
    ...config,
    url: env.url || config.url || '',
    anonKey: env.anonKey || config.anonKey || '',
  };
  debouncedLocalStorageSet(SUPABASE_CONFIG_KEY, toSave);
}

export const INITIAL_STOCK_LOGS: StockLog[] = [];

const DISCREPANCY_LOGS_KEY = 'kfh_inventory_discrepancy_logs_v1';

export function getStoredDiscrepancyLogs(): DiscrepancyLog[] {
  try {
    ensureCleanStorage();
    const raw = localStorage.getItem(DISCREPANCY_LOGS_KEY);
    if (!raw) {
      saveStoredDiscrepancyLogs([]);
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

export function saveStoredDiscrepancyLogs(logs: DiscrepancyLog[]): void {
  const trimmed = logs.slice(0, 500);
  debouncedLocalStorageSet(DISCREPANCY_LOGS_KEY, trimmed);
}

export function getStoredStockLogs(): StockLog[] {
  try {
    ensureCleanStorage();
    const raw = localStorage.getItem(STOCK_LOGS_KEY);
    if (!raw) {
      saveStoredStockLogs([]);
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

export function saveStoredStockLogs(logs: StockLog[]): void {
  const trimmed = logs.slice(0, 1000);
  debouncedLocalStorageSet(STOCK_LOGS_KEY, trimmed);
}

export function saveStockLog(log: StockLog): void {
  const logs = getStoredStockLogs();
  logs.unshift(log);
  saveStoredStockLogs(logs);
}

export function auditAndDetectStockDiscrepancies(
  products: Product[],
  stockLogs: StockLog[],
  existingDiscrepancies: DiscrepancyLog[] = []
): { updatedDiscrepancies: DiscrepancyLog[]; newDiscrepanciesCount: number } {
  const discrepancies: DiscrepancyLog[] = [...existingDiscrepancies];
  let newCount = 0;
  const now = new Date().toISOString();

  for (const prod of products) {
    const recordedStock = Number(prod.stockQuantity) || 0;
    const productLogs = stockLogs.filter(l => l.productId === prod.id);
    const netSum = productLogs.reduce((acc, l) => acc + (Number(l.change) || 0), 0);

    // If product has logs, expected calculated stock is net sum of log changes.
    // If no logs, fallback to recordedStock.
    const calculatedStock = productLogs.length > 0 ? netSum : recordedStock;
    const diff = roundFinancial(recordedStock - calculatedStock, 2);

    if (Math.abs(diff) > 0.001) {
      const existingIdx = discrepancies.findIndex(d => d.productId === prod.id && d.status === 'detected');
      if (existingIdx >= 0) {
        discrepancies[existingIdx] = {
          ...discrepancies[existingIdx],
          recordedStock,
          calculatedStock,
          difference: diff,
          notes: `Discrepancy detected: Recorded stock (${recordedStock}) vs Calculated stock from logs (${calculatedStock})`,
        };
      } else {
        const newDisc: DiscrepancyLog = {
          id: `disc-${Date.now()}-${prod.id}`,
          productId: prod.id,
          productName: prod.name,
          internalId: prod.internalId,
          recordedStock,
          calculatedStock,
          difference: diff,
          status: 'detected',
          createdAt: now,
          notes: `Discrepancy detected: Recorded stock (${recordedStock}) vs Calculated stock from logs (${calculatedStock})`,
        };
        discrepancies.unshift(newDisc);
        newCount++;
      }
    }
  }

  saveStoredDiscrepancyLogs(discrepancies);
  return { updatedDiscrepancies: discrepancies, newDiscrepanciesCount: newCount };
}

export function reconcileStockDiscrepancy(
  discrepancyId: string,
  discrepancies: DiscrepancyLog[],
  products: Product[]
): { updatedDiscrepancies: DiscrepancyLog[]; updatedProducts: Product[] } {
  const now = new Date().toISOString();
  const disc = discrepancies.find(d => d.id === discrepancyId);
  if (!disc) return { updatedDiscrepancies: discrepancies, updatedProducts: products };

  const updatedDiscrepancies = discrepancies.map(d => 
    d.id === discrepancyId ? { ...d, status: 'reconciled' as const, reconciledAt: now } : d
  );

  const updatedProducts = products.map(p => {
    if (p.id === disc.productId) {
      return {
        ...p,
        stockQuantity: disc.calculatedStock,
        updatedAt: now,
      };
    }
    return p;
  });

  saveStoredDiscrepancyLogs(updatedDiscrepancies);
  saveStoredProducts(updatedProducts);

  return { updatedDiscrepancies, updatedProducts };
}

/**
 * Calculates next internal ID starting from KFH-2501
 */
export function getNextInternalId(existingProducts: Product[]): string {
  let highestNum = 2500;
  const regex = /KFH-(\d+)/i;

  for (const p of existingProducts) {
    if (p.internalId) {
      const match = p.internalId.match(regex);
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > highestNum) {
          highestNum = num;
        }
      }
    }
  }

  const nextNum = highestNum + 1;
  return `KFH-${nextNum}`;
}

export function normalizeEntityName(name?: string): string {
  if (!name) return '';
  return name.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function findMatchingCustomerForVendor(vendor: Vendor | null | undefined, customers: Customer[]): Customer | undefined {
  if (!vendor) return undefined;
  if (vendor.linkedCustomerId) {
    const found = customers.find(c => c.id === vendor.linkedCustomerId);
    if (found) return found;
  }
  const vNorm = normalizeEntityName(vendor.businessName);
  if (!vNorm) return undefined;
  return customers.find(c => normalizeEntityName(c.name) === vNorm || (c.linkedVendorId && c.linkedVendorId === vendor.id));
}

export function findMatchingVendorForCustomer(customer: Customer | null | undefined, vendors: Vendor[]): Vendor | undefined {
  if (!customer) return undefined;
  if (customer.linkedVendorId) {
    const found = vendors.find(v => v.id === customer.linkedVendorId);
    if (found) return found;
  }
  const cNorm = normalizeEntityName(customer.name);
  if (!cNorm) return undefined;
  return vendors.find(v => normalizeEntityName(v.businessName) === cNorm || (v.linkedCustomerId && v.linkedCustomerId === customer.id));
}

export const INITIAL_CUSTOMERS: Customer[] = [];

export const INITIAL_CUSTOMER_LEDGER: CustomerLedgerEntry[] = [];

export const INITIAL_SALES: Sale[] = [];

export function getStoredCustomers(): Customer[] {
  try {
    const raw = localStorage.getItem(CUSTOMERS_KEY);
    if (!raw) {
      saveStoredCustomers(INITIAL_CUSTOMERS);
      return INITIAL_CUSTOMERS;
    }
    return JSON.parse(raw);
  } catch (err) {
    return INITIAL_CUSTOMERS;
  }
}

export function saveStoredCustomers(customers: Customer[]): void {
  debouncedLocalStorageSet(CUSTOMERS_KEY, customers);
}

export function getStoredSales(): Sale[] {
  try {
    const raw = localStorage.getItem(SALES_KEY);
    const returnsRaw = localStorage.getItem(CUSTOMER_RETURNS_KEY);
    const returns: CustomerReturn[] = returnsRaw ? JSON.parse(returnsRaw) : INITIAL_CUSTOMER_RETURNS;

    if (!raw) {
      const synced = syncSalesWithReturns(INITIAL_SALES, returns);
      saveStoredSales(synced);
      return synced;
    }
    const parsed: Sale[] = JSON.parse(raw);
    return syncSalesWithReturns(parsed, returns);
  } catch (err) {
    return INITIAL_SALES;
  }
}

export function saveStoredSales(sales: Sale[]): void {
  debouncedLocalStorageSet(SALES_KEY, sales);
}

/**
 * Calculates next sequential invoice/sale ID starting from INV-1001
 */
export function getNextSaleId(existingSales: Sale[]): string {
  let highestNum = 1000;
  const regex = /INV-(\d+)/i;

  for (const s of existingSales) {
    if (s.id) {
      const match = s.id.match(regex);
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > highestNum) {
          highestNum = num;
        }
      }
    }
  }

  const nextNum = highestNum + 1;
  return `INV-${nextNum}`;
}

/**
 * Finds the latest/last selling price for a specific customer and product.
 * Returns null if no previous purchase history exists for this combo or if customer is Walk-in.
 */
export function getCustomerLastPrice(
  customerName: string,
  productId: string,
  sales: Sale[]
): { price: number; saleId: string; date: string } | null {
  if (!customerName || customerName.trim() === '' || customerName.toLowerCase() === 'walk-in customer') {
    return null;
  }

  const normalizedCustomer = customerName.trim().toLowerCase();

  // Sort sales from newest to oldest
  const sortedSales = [...sales].sort(
    (a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
  );

  for (const sale of sortedSales) {
    if (sale.isVoided || sale.isReversal) continue;
    if (sale.customerName && sale.customerName.trim().toLowerCase() === normalizedCustomer) {
      const matchedItem = sale.items.find(item => item.productId === productId);
      if (matchedItem && matchedItem.unitPrice > 0) {
        return {
          price: matchedItem.unitPrice,
          saleId: sale.id,
          date: sale.date,
        };
      }
    }
  }

  return null;
}

export interface FifoDeductionResult {
  batchesUsed: BatchUsage[];
  totalCogs: number;
  unitAverageFifoCost: number;
  updatedBatches: CostBatch[];
}

/**
 * Deducts sold quantity from stock batches according to First-In, First-Out (FIFO)
 */
export function deductFifoStockBatches(
  batches: CostBatch[] = [],
  quantityToSell: number,
  fallbackCostPrice: number = 0,
  productInfo?: { name?: string; internalId?: string; vendorName?: string }
): FifoDeductionResult {
  let remainingNeeded = Math.max(0, quantityToSell);
  const updatedBatches: CostBatch[] = [];
  const batchesUsed: BatchUsage[] = [];
  let totalCogs = 0;

  // Sort batches chronologically (oldest first)
  const sortedBatches = [...batches].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  for (const batch of sortedBatches) {
    const currentRemaining = Math.max(0, batch.remainingQuantity || 0);

    if (remainingNeeded > 0 && currentRemaining > 0) {
      const takeQty = Math.min(remainingNeeded, currentRemaining);
      const batchCost = Number(batch.unitCost) || 0;

      batchesUsed.push({
        batchId: batch.id,
        quantity: takeQty,
        unitCost: batchCost,
        billNumber: batch.billNumber,
        vendorName: batch.vendorName,
        date: batch.date,
      });

      totalCogs = addFinancial(totalCogs, multiplyFinancial(takeQty, batchCost, 4));
      remainingNeeded = subtractFinancial(remainingNeeded, takeQty);

      updatedBatches.push({
        ...batch,
        remainingQuantity: Math.max(0, subtractFinancial(currentRemaining, takeQty)),
      });
    } else {
      updatedBatches.push({ ...batch });
    }
  }

  // If there wasn't enough quantity in tracked batches, use fallbackCostPrice
  if (remainingNeeded > 0) {
    const fallbackCost = safeFinancialNumber(fallbackCostPrice, 0);
    batchesUsed.push({
      batchId: `batch-untracked-${Date.now()}`,
      quantity: remainingNeeded,
      unitCost: fallbackCost,
      billNumber: 'Direct Stock',
      vendorName: productInfo?.vendorName || 'Inventory',
      date: new Date().toISOString(),
    });
    totalCogs = addFinancial(totalCogs, multiplyFinancial(remainingNeeded, fallbackCost, 4));
  }

  const unitAverageFifoCost = quantityToSell > 0 ? (totalCogs / quantityToSell) : safeFinancialNumber(fallbackCostPrice, 0);

  return {
    batchesUsed,
    totalCogs: roundCurrency(totalCogs),
    unitAverageFifoCost: roundFinancial(unitAverageFifoCost, 2),
    updatedBatches,
  };
}

/**
 * Records a new sale, automatically updates inventory stock via FIFO, updates product cross-references
 * and machine names in inventory if provided, and adds new customer if not existing.
 */
export function recordSaleAndUpdateInventory(
  sale: Sale,
  currentProducts: Product[],
  currentSales: Sale[],
  currentCustomers: Customer[]
): {
  updatedProducts: Product[];
  updatedSales: Sale[];
  updatedCustomers: Customer[];
  updatedVendors: Vendor[];
} {
  const processedItems: SaleItem[] = [];
  let saleTotalCogs = 0;

  // 1. Update product stock and deduct batches via FIFO
  const updatedProducts = currentProducts.map(rawProd => {
    const prod = ensureProductBatches(rawProd);
    const saleItem = sale.items.find(item => item.productId === prod.id);
    if (!saleItem) return prod;

    const previousStock = prod.stockQuantity || 0;
    const qtySold = saleItem.quantity || 1;
    const newStock = Math.max(0, previousStock - qtySold);

    // Run FIFO deduction on product's batches
    const fifoResult = deductFifoStockBatches(
      prod.costBatches || [],
      qtySold,
      prod.costPrice,
      { name: prod.name, internalId: prod.internalId, vendorName: prod.vendorName }
    );

    const nextActiveCost = getActiveFifoCost({
      costBatches: fifoResult.updatedBatches,
      costPrice: prod.costPrice,
    });

    const pricingSettings = getStoredPricingSettings();
    const nextSellingPrices = prod.sellingPrices;

    const enrichedSaleItem: SaleItem = {
      ...saleItem,
      costPrice: fifoResult.unitAverageFifoCost,
      fifoCost: fifoResult.unitAverageFifoCost,
      cogs: fifoResult.totalCogs,
      batchesUsed: fifoResult.batchesUsed,
    };
    processedItems.push(enrichedSaleItem);
    saleTotalCogs += fifoResult.totalCogs;

    // Merge cross references if user added new ones in sale
    let mergedCrossrefs = prod.crossReferences || '';
    if (saleItem.crossReferences && saleItem.crossReferences.trim() !== '') {
      const existingRefs = (prod.crossReferences || '')
        .split('\n')
        .map(r => r.trim())
        .filter(Boolean);
      const newRefs = saleItem.crossReferences
        .split('\n')
        .map(r => r.trim())
        .filter(Boolean);

      const combined = Array.from(new Set([...existingRefs, ...newRefs]));
      mergedCrossrefs = combined.join('\n');
    }

    // Merge machine names if user added new ones in sale
    let mergedMachines = prod.machineNames || '';
    if (saleItem.machineNames && saleItem.machineNames.trim() !== '') {
      const existingMachines = (prod.machineNames || '')
        .split('\n')
        .map(m => m.trim())
        .filter(Boolean);
      const newMachines = saleItem.machineNames
        .split('\n')
        .map(m => m.trim())
        .filter(Boolean);

      const combined = Array.from(new Set([...existingMachines, ...newMachines]));
      mergedMachines = combined.join('\n');
    }

    // Log stock change with dispatch location details
    const dispatchLoc = saleItem.locationName || prod.locationName || 'Main Shop';
    const dispatchCabin = saleItem.cabinNumber ? ` (${saleItem.cabinNumber})` : (prod.cabinNumber ? ` (${prod.cabinNumber})` : '');
    saveStockLog({
      id: `log-${Date.now()}-${prod.id}`,
      productId: prod.id,
      productName: prod.name,
      internalId: prod.internalId,
      brandName: prod.brandName,
      typeName: prod.typeName,
      unit: prod.unit,
      change: -qtySold,
      previousStock,
      newStock,
      reason: 'Sale',
      movementType: 'sale',
      referenceId: sale.id,
      referenceNumber: sale.id,
      entityName: sale.customerName || 'Walk-in Customer',
      unitRate: safeFinancialNumber(saleItem.unitPrice, 0),
      totalMovementValue: multiplyFinancial(qtySold, saleItem.unitPrice || 0),
      locationName: saleItem.locationName || prod.locationName,
      cabinNumber: saleItem.cabinNumber || prod.cabinNumber,
      timestamp: sale.date || new Date().toISOString(),
      notes: `Sale ${sale.id} to ${sale.customerName || 'Walk-in'} (Qty: ${qtySold} @ FIFO Cost ₨ ${fifoResult.unitAverageFifoCost.toLocaleString()}) • Dispatched: ${dispatchLoc}${dispatchCabin}`,
    });

    return {
      ...prod,
      stockQuantity: newStock,
      costPrice: prod.costPrice,
      sellingPrices: nextSellingPrices,
      costBatches: fifoResult.updatedBatches,
      crossReferences: mergedCrossrefs,
      machineNames: mergedMachines,
      updatedAt: new Date().toISOString(),
    };
  });

  // 2. Finalize sale object with calculated FIFO COGS and Profit
  const netReceived = Math.max(0, (Number(sale.amountReceived) || 0) - (Number(sale.changeGiven) || 0));
  const isCredit = netReceived <= 0 && (
    sale.paymentType === 'credit' ||
    sale.paymentStatus === 'credit' ||
    (typeof sale.paymentMethod === 'string' && sale.paymentMethod.toLowerCase() === 'credit') ||
    (Number(sale.balanceDue) >= Number(sale.totalAmount) && Number(sale.totalAmount) > 0)
  );
  const finalizedSale: Sale = {
    ...sale,
    amountReceived: isCredit ? 0 : sale.amountReceived,
    balanceDue: isCredit ? (sale.netAmount !== undefined ? sale.netAmount : sale.totalAmount) : sale.balanceDue,
    paymentType: isCredit ? 'credit' : sale.paymentType,
    paymentStatus: isCredit ? 'credit' : sale.paymentStatus,
    paymentMethod: isCredit ? 'Credit' : (sale.paymentMethod || 'Cash'),
    items: processedItems.length > 0 ? processedItems : sale.items,
    totalCost: roundCurrency(saleTotalCogs),
    totalProfit: roundCurrency(subtractFinancial(sale.totalAmount || 0, saleTotalCogs)),
  };

  // 3. Counterparty synchronization: detect if sale is to a vendor or matches an existing vendor
  const allStoredVendors = getStoredVendors();
  let updatedVendors = [...allStoredVendors];

  let matchingVendor: Vendor | undefined = undefined;
  if (sale.vendorId) {
    matchingVendor = updatedVendors.find(v => v.id === sale.vendorId);
  }
  if (!matchingVendor && sale.isVendorSale && sale.customerId) {
    matchingVendor = updatedVendors.find(v => v.id === sale.customerId);
  }
  if (!matchingVendor && sale.customerName) {
    const sNameNorm = normalizeEntityName(sale.customerName);
    matchingVendor = updatedVendors.find(v => normalizeEntityName(v.businessName) === sNameNorm);
  }

  // Add or update customer in customer list
  const updatedCustomers = [...currentCustomers];
  let targetCustomerId = sale.customerId;

  if (sale.customerName && sale.customerName.trim().toLowerCase() !== 'walk-in customer') {
    const sNameNorm = normalizeEntityName(sale.customerName);
    const existingIndex = updatedCustomers.findIndex(
      c => (targetCustomerId && c.id === targetCustomerId) ||
           (matchingVendor && (c.linkedVendorId === matchingVendor.id || c.id === matchingVendor.linkedCustomerId)) ||
           normalizeEntityName(c.name) === sNameNorm
    );

    if (existingIndex >= 0) {
      const current = updatedCustomers[existingIndex];
      targetCustomerId = current.id;
      const syncedOpening = (matchingVendor && (current.openingBalance === undefined || Number(current.openingBalance) === 0) && Number(matchingVendor.openingBalance || 0) !== 0)
        ? -safeFinancialNumber(matchingVendor.openingBalance, 0)
        : current.openingBalance;
      updatedCustomers[existingIndex] = {
        ...current,
        phone: sale.customerPhone || current.phone,
        openingBalance: syncedOpening,
        openingBalanceDate: current.openingBalanceDate || matchingVendor?.openingBalanceDate,
        linkedVendorId: matchingVendor ? matchingVendor.id : current.linkedVendorId,
        totalPurchases: (current.totalPurchases || 0) + sale.totalAmount,
        updatedAt: new Date().toISOString(),
      };
    } else {
      const newCustId = (targetCustomerId && !targetCustomerId.startsWith('vend-')) ? targetCustomerId : `cust-${Date.now()}`;
      targetCustomerId = newCustId;
      const mirroredOpening = matchingVendor && Number(matchingVendor.openingBalance || 0) !== 0
        ? -safeFinancialNumber(matchingVendor.openingBalance, 0)
        : 0;
      updatedCustomers.push({
        id: newCustId,
        type: 'customer',
        name: sale.customerName.trim(),
        phone: sale.customerPhone?.trim(),
        openingBalance: mirroredOpening,
        openingBalanceDate: matchingVendor?.openingBalanceDate,
        linkedVendorId: matchingVendor ? matchingVendor.id : undefined,
        totalPurchases: sale.totalAmount,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  // If vendor was matched, link vendor's linkedCustomerId and save
  if (matchingVendor && targetCustomerId) {
    updatedVendors = updatedVendors.map(v => {
      if (v.id === matchingVendor!.id) {
        return {
          ...v,
          linkedCustomerId: targetCustomerId,
          updatedAt: new Date().toISOString(),
        };
      }
      return v;
    });
    saveStoredVendors(updatedVendors);
  }

  // Ensure finalizedSale has both counterparty fields set
  if (matchingVendor) {
    finalizedSale.isVendorSale = true;
    finalizedSale.vendorId = matchingVendor.id;
    finalizedSale.vendorName = matchingVendor.businessName;
  }
  if (targetCustomerId) {
    finalizedSale.customerId = targetCustomerId;
  }

  // 4. Prepend the new sale to sales list (newest first)
  const updatedSales = [finalizedSale, ...currentSales];

  // Save to localStorage
  saveStoredProducts(updatedProducts);
  saveStoredSales(updatedSales);
  saveStoredCustomers(updatedCustomers);

  return {
    updatedProducts,
    updatedSales,
    updatedCustomers,
    updatedVendors,
  };
}

// ----------------------------------------------------
// CUSTOMER LEDGER & COMPANY DEMAND SYNC HELPERS
// ----------------------------------------------------

export function deduplicateCustomerLedger(entries: CustomerLedgerEntry[]): CustomerLedgerEntry[] {
  if (!entries || !Array.isArray(entries)) return [];
  const seenIds = new Set<string>();
  const seenSyncPayKeys = new Set<string>();
  const seenPaymentKeys = new Set<string>();
  const result: CustomerLedgerEntry[] = [];

  for (const e of entries) {
    if (!e || !e.id) continue;
    if (seenIds.has(e.id)) continue;

    const isPayment = e.type === 'payment_received' || (e.type as string) === 'credit';
    const ref = (e.referenceId || e.billNumber || '').trim().toLowerCase();
    const amt = Number(e.amount ?? e.credit ?? 0);
    const tsMs = new Date(e.createdAt || e.date || '').getTime();
    const tsBucket = !isNaN(tsMs) && tsMs > 0 ? String(Math.floor(tsMs / 5000)) : (e.createdAt || e.date || '');
    const receipt = (e.receiptNumber || '').trim().toLowerCase();

    // Synthetic checkout sync rows (`cleg-pay-*`) should collapse duplicates referencing the same sale & amount
    let syncPayKey = '';
    if (isPayment && amt > 0 && e.id.startsWith('cleg-pay-') && ref) {
      syncPayKey = `cleg-pay:${e.customerId}:${ref}:${amt}`;
    }

    // Manual/regular payment entries only deduplicate if timestamp falls in the exact same 5-second window
    let paymentKey = '';
    if (isPayment && amt > 0 && !e.id.startsWith('cleg-pay-') && !e.id.startsWith('CLE-CR-')) {
      if (ref) {
        paymentKey = `cust-pay:${e.customerId}:${ref}:${amt}:${receipt}:${tsBucket}`;
      } else {
        const descKey = (e.description || e.entryCode || '').trim().toLowerCase();
        paymentKey = `cust-pay:${e.customerId}:noref:${amt}:${receipt}:${tsBucket}:${descKey}`;
      }
    }

    if ((syncPayKey && seenSyncPayKeys.has(syncPayKey)) || (paymentKey && seenPaymentKeys.has(paymentKey))) {
      continue;
    }

    seenIds.add(e.id);
    if (syncPayKey) seenSyncPayKeys.add(syncPayKey);
    if (paymentKey) seenPaymentKeys.add(paymentKey);
    result.push(e);
  }
  return result;
}

export function getStoredCustomerLedger(): CustomerLedgerEntry[] {
  try {
    const raw = localStorage.getItem(CUSTOMER_LEDGER_KEY);
    if (!raw) {
      saveStoredCustomerLedger(INITIAL_CUSTOMER_LEDGER);
      return INITIAL_CUSTOMER_LEDGER;
    }
    const parsed: CustomerLedgerEntry[] = JSON.parse(raw);
    const deduplicated = deduplicateCustomerLedger(parsed);
    return deduplicated.sort((a, b) => {
      const tA = new Date(a.date || a.createdAt).getTime();
      const tB = new Date(b.date || b.createdAt).getTime();
      return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
    });
  } catch (err) {
    return INITIAL_CUSTOMER_LEDGER;
  }
}

export const getStoredCustomerLedgerEntries = getStoredCustomerLedger;

export function saveStoredCustomerLedger(entries: CustomerLedgerEntry[]): void {
  const clean = deduplicateCustomerLedger(entries);
  debouncedLocalStorageSet(CUSTOMER_LEDGER_KEY, clean);
}

export const saveStoredCustomerLedgerEntries = saveStoredCustomerLedger;

/**
 * Extracts standard calendar day string YYYY-MM-DD from any date string or ISO timestamp.
 */
export function extractCalendarDate(dateStr?: string): string {
  if (!dateStr) return '1970-01-01';
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[1]}-${match[2]}-${match[3]}`;
  }
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '1970-01-01';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Safely parses any date string into a timestamp in milliseconds.
 */
export function parseDateTimestamp(dateStr?: string): number {
  if (!dateStr) return 0;
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

export function isCustomerReturnCashSettledMethod(refundMethod?: string): boolean {
  return refundMethod === 'cash_refund' || refundMethod === 'bank_refund' || refundMethod === 'cash';
}

export function isCustomerReturnCashRefundLedgerEntry(
  entry: {
    id?: string;
    type?: string;
    referenceId?: string;
    billNumber?: string;
    entryCode?: string;
    description?: string;
  },
  cr: CustomerReturn
): boolean {
  if (!entry || !cr) return false;
  if (entry.id?.startsWith('VLE-VR-') || entry.id?.startsWith('CLE-VR-')) return false;
  if (
    entry.id === `CLE-CR-PAY-${cr.id}` ||
    entry.id === `pay-cr-${cr.id}` ||
    entry.id === `VLE-CR-PAY-${cr.id}` ||
    entry.referenceId === `PAY-${cr.id}`
  ) {
    return true;
  }
  const matchesReturn =
    entry.referenceId === cr.id ||
    (Boolean(cr.returnNumber) && entry.billNumber === cr.returnNumber);
  if (!matchesReturn) return false;

  return (
    entry.type === 'cash_refund' ||
    entry.type === 'cash_sent' ||
    Boolean(entry.id?.includes('PAY')) ||
    entry.entryCode === 'Cash Refund' ||
    Boolean(entry.description?.toLowerCase().includes('refund paid'))
  );
}

export function shouldSuppressCustomerReturnCashRefundEntry(
  entry: {
    id?: string;
    type?: string;
    referenceId?: string;
    billNumber?: string;
    entryCode?: string;
    description?: string;
  },
  customerReturns: CustomerReturn[],
  salesList: Sale[],
  customerEntries: CustomerLedgerEntry[] = [],
  vendorEntries: VendorLedgerEntry[] = []
): boolean {
  if (!entry || !customerReturns || customerReturns.length === 0) return false;
  const matchedReturn = customerReturns.find(cr => isCustomerReturnCashRefundLedgerEntry(entry, cr));
  if (!matchedReturn) return false;

  if (!isCustomerReturnCashSettledMethod(matchedReturn.refundMethod)) {
    return true;
  }
  return isUnpaidCreditSaleForReturn(matchedReturn, salesList, customerEntries, vendorEntries);
}

/**
 * Checks whether an invoice/sale linked to a customer return had zero cash ever received
 * (i.e. 100% credit sale with no checkout cash and no payments recorded against the sale).
 */
export function isUnpaidCreditSaleForReturn(
  cr: CustomerReturn,
  salesList: Sale[],
  customerEntries: CustomerLedgerEntry[] = [],
  vendorEntries: VendorLedgerEntry[] = []
): boolean {
  if (!cr.saleId) return false;
  const linkedSale = salesList.find(s => isMatchingSaleId(s, cr.saleId));
  if (!linkedSale) return false;

  const netSaleReceived = Math.max(0, subtractFinancial(linkedSale.amountReceived || 0, linkedSale.changeGiven || 0));
  const directCustPaid = customerEntries
    .filter(e =>
      (e.referenceId === linkedSale.id || e.billNumber === linkedSale.id) &&
      (e.type === 'payment_received' || (e.type as string) === 'credit') &&
      !e.id?.startsWith('CLE-CR-') &&
      !e.id?.startsWith('CLE-VR-')
    )
    .reduce((acc, e) => addFinancial(acc, e.amount ?? e.credit ?? 0), 0);
  const directVendPaid = vendorEntries
    .filter(e =>
      (e.referenceId === linkedSale.id || e.billNumber === linkedSale.id) &&
      (e.type === 'cash_received' || (e.type as string) === 'credit') &&
      !e.id?.startsWith('VLE-CR-') &&
      !e.id?.startsWith('VLE-VR-')
    )
    .reduce((acc, e) => addFinancial(acc, e.amount ?? e.credit ?? 0), 0);

  return netSaleReceived <= 0 && directCustPaid <= 0 && directVendPaid <= 0;
}

/**
 * Calculates current net balance that a customer owes us in PKR:
 * Balance Customer Owes Us =
 *   Opening Balance (Debit if positive, Credit if negative)
 *   + Total Invoiced Sales (Debit)
 *   - Cash Received on Invoices (Credit)
 *   - Direct Payments Received in Ledger (Credit)
 *   + Cash Refunds Given to Customer (Debit)
 *   + Adjustments (Debit - Credit)
 * 
 * Positive = Customer Owes Us (Receivable / Dr)
 * Negative = Customer has Advance Balance (Credit / Cr)
 * 0 = Settled
 */
export function calculateCustomerNetBalance(
  customerId: string,
  openingBalance: number = 0,
  sales: Sale[] = [],
  ledgerEntries: CustomerLedgerEntry[] = [],
  customerName?: string,
  vendors?: Vendor[],
  purchases?: Purchase[],
  vendorLedger?: VendorLedgerEntry[]
): number {
  if (!customerId && !customerName) return 0;
  const resolvedVendors = vendors !== undefined ? vendors : getStoredVendors();
  const resolvedPurchases = purchases !== undefined ? purchases : getStoredPurchases();
  const resolvedVendorLedger = vendorLedger !== undefined ? vendorLedger : getStoredVendorLedger();
  const cNameNorm = normalizeEntityName(customerName);

  let matchingVendor: Vendor | undefined = undefined;
  if (customerId || customerName) {
    matchingVendor = findMatchingVendorForCustomer({ id: customerId, name: customerName || '' } as any, resolvedVendors);
  }
  const vNameNorm = matchingVendor ? normalizeEntityName(matchingVendor.businessName) : '';

  const matchedCustomerIds = new Set<string>();
  if (customerId) matchedCustomerIds.add(customerId);
  if (matchingVendor?.linkedCustomerId) matchedCustomerIds.add(matchingVendor.linkedCustomerId);

  const matchedVendorIds = new Set<string>();
  if (matchingVendor?.id) matchedVendorIds.add(matchingVendor.id);
  if (customerId) {
    const custObj = getStoredCustomers().find(c => c.id === customerId);
    if (custObj?.linkedVendorId) matchedVendorIds.add(custObj.linkedVendorId);
  }

  // 1. Filter sales for this customer by ID, counterparty link, or normalized Name match (active non-voided)
  const customerSales = sales.filter(s => {
    if (s.isVoided || s.isReversal) return false;
    if (s.customerId && (matchedCustomerIds.has(s.customerId) || matchedVendorIds.has(s.customerId))) return true;
    if (s.vendorId && matchedVendorIds.has(s.vendorId)) return true;
    const sCustNorm = normalizeEntityName(s.customerName);
    if (sCustNorm && (sCustNorm === cNameNorm || (vNameNorm && sCustNorm === vNameNorm))) return true;
    const sVendNorm = normalizeEntityName(s.vendorName);
    if (sVendNorm && (sVendNorm === cNameNorm || (vNameNorm && sVendNorm === vNameNorm))) return true;
    return false;
  });

  // 2. Filter direct ledger entries for this customer (deduplicated, active non-voided)
  const customerEntries = deduplicateCustomerLedger(ledgerEntries).filter(e => {
    if (e.isVoided || e.isReversal) return false;
    if (e.customerId && (matchedCustomerIds.has(e.customerId) || matchedVendorIds.has(e.customerId))) return true;
    const eCustNorm = normalizeEntityName(e.customerName);
    if (eCustNorm && (eCustNorm === cNameNorm || (vNameNorm && eCustNorm === vNameNorm))) return true;
    return false;
  });

  // 2.5 Filter matching vendor ledger entries early so direct sale cash_received entries are not double-subtracted
  const vEntries = matchingVendor
    ? deduplicateVendorLedger(resolvedVendorLedger).filter(e =>
        !e.isVoided && !e.isReversal && (
          (e.vendorId && (matchedVendorIds.has(e.vendorId) || matchedCustomerIds.has(e.vendorId))) ||
          (vNameNorm && e.vendorName && normalizeEntityName(e.vendorName) === vNameNorm) ||
          (cNameNorm && e.vendorName && normalizeEntityName(e.vendorName) === cNameNorm)
        )
      )
    : [];

  let totalInvoicedSales = 0;
  for (const s of customerSales) {
    totalInvoicedSales = addFinancial(totalInvoicedSales, s.totalAmount || 0);
  }

  let totalSalesCashReceived = 0;
  for (const s of customerSales) {
    const netReceived = Math.max(0, subtractFinancial(s.amountReceived || 0, s.changeGiven || 0));
    const directCustForThisSale = customerEntries
      .filter(e => (e.referenceId === s.id || e.billNumber === s.id) && (e.type === 'payment_received' || (e.type as string) === 'credit'))
      .reduce((acc, e) => addFinancial(acc, e.amount ?? e.credit ?? 0), 0);
    const directVendForThisSale = vEntries
      .filter(e => (e.referenceId === s.id || e.billNumber === s.id) && (e.type === 'cash_received' || (e.type as string) === 'credit') && !e.id?.startsWith('VLE-CR-') && !e.id?.startsWith('VLE-VR-'))
      .reduce((acc, e) => addFinancial(acc, e.amount ?? e.credit ?? 0), 0);
    const directForThisSale = addFinancial(directCustForThisSale, directVendForThisSale);
    const checkoutCash = Math.max(0, subtractFinancial(netReceived, directForThisSale));
    totalSalesCashReceived = addFinancial(totalSalesCashReceived, checkoutCash);
  }
  
  const allCustomerReturns = getStoredCustomerReturns().filter(r => !r.isVoided && !r.isReversal);
  let ledgerDebits = 0;
  let ledgerCredits = 0;
  let openEntryChosen: CustomerLedgerEntry | null = null;
  let openEntryTime = -1;

  for (const entry of customerEntries) {
    if (matchingVendor && entry.id?.startsWith('CLE-VR-')) continue; // Handled cleanly via vendorLedger & VendorReturn
    const eType = (entry.type as string) === 'debit' ? 'sale' : ((entry.type as string) === 'credit' ? 'payment_received' : entry.type);
    if (eType === 'opening_balance') {
      const isCanonical = Boolean(entry.id?.startsWith('CLE-OPEN-'));
      const ts = parseDateTimestamp(entry.updatedAt || entry.createdAt || entry.date || '');
      const prevCanonical = Boolean(openEntryChosen?.id?.startsWith('CLE-OPEN-'));
      if (!openEntryChosen || (isCanonical && !prevCanonical) || (isCanonical === prevCanonical && ts >= openEntryTime)) {
        openEntryChosen = entry;
        openEntryTime = ts;
      }
    } else if (eType === 'payment_received') {
      ledgerCredits = addFinancial(ledgerCredits, entry.amount ?? entry.credit ?? 0);
    } else if (eType === 'cash_refund') {
      if (shouldSuppressCustomerReturnCashRefundEntry(entry, allCustomerReturns, sales, customerEntries, vEntries)) {
        continue;
      }
      ledgerDebits = addFinancial(ledgerDebits, entry.amount ?? entry.debit ?? 0);
    } else if (eType === 'adjustment') {
      ledgerDebits = addFinancial(ledgerDebits, entry.debit ?? (entry.amount > 0 ? entry.amount : 0));
      ledgerCredits = addFinancial(ledgerCredits, entry.credit ?? (entry.amount < 0 ? Math.abs(entry.amount) : 0));
    }
  }

  let openBalFromLedger: number | null = null;
  if (openEntryChosen) {
    const d = safeFinancialNumber(openEntryChosen.debit) || (openEntryChosen.amount > 0 ? safeFinancialNumber(openEntryChosen.amount) : 0);
    const c = safeFinancialNumber(openEntryChosen.credit) || (openEntryChosen.amount < 0 ? Math.abs(safeFinancialNumber(openEntryChosen.amount)) : 0);
    openBalFromLedger = subtractFinancial(d, c);
  }

  let vendorPurchasesTotal = 0;
  let vendorCredits = 0;
  let vendorDebits = 0;
  if (matchingVendor) {
    const vPurchases = resolvedPurchases.filter(p =>
      !p.isVoided && !p.isReversal && (
        (p.vendorId && (matchedVendorIds.has(p.vendorId) || matchedCustomerIds.has(p.vendorId))) ||
        (p.customerId && matchedCustomerIds.has(p.customerId)) ||
        (p.vendorName && (normalizeEntityName(p.vendorName) === vNameNorm || (cNameNorm && normalizeEntityName(p.vendorName) === cNameNorm)))
      )
    );
    for (const p of vPurchases) {
      vendorPurchasesTotal = addFinancial(vendorPurchasesTotal, p.totalAmount || 0);
      const directPurPaid = vEntries
        .filter(e => (e.referenceId === p.id || e.id === `CSH-PUR-${p.id}` || (p.billNumber && e.billNumber === p.billNumber)) && (e.type === 'cash_sent' || (e.type as string) === 'debit'))
        .reduce((acc, e) => addFinancial(acc, e.amount ?? e.debit ?? 0), 0);
      const checkoutPurPaid = Math.max(0, subtractFinancial(p.amountPaid || 0, directPurPaid));
      if (checkoutPurPaid > 0) {
        vendorDebits = addFinancial(vendorDebits, checkoutPurPaid);
      }
    }
    for (const ve of vEntries) {
      if (ve.type === 'opening_balance') continue;
      if (ve.id?.startsWith('VLE-CR-')) continue; // CustomerReturn handled natively via customerEntries & allCustomerReturns
      if (ve.type === 'purchase') {
        const alreadyInPurchases = vPurchases.some(p =>
          p.id === ve.id ||
          p.id === ve.referenceId ||
          (ve.referenceId && (p.poId === ve.referenceId || p.id === `PUR-${ve.referenceId.replace(/^PO-/, '')}`)) ||
          (ve.billNumber && p.billNumber && p.billNumber.trim().toLowerCase() === ve.billNumber.trim().toLowerCase())
        );
        if (alreadyInPurchases) continue;
      }
      const cAmt = Number(ve.credit ?? (ve.type === 'cash_received' || ve.type === 'adjustment' || ve.type === 'purchase' ? ve.amount : 0)) || 0;
      const dAmt = Number(ve.debit ?? (ve.type === 'cash_sent' ? ve.amount : 0)) || 0;
      vendorCredits = addFinancial(vendorCredits, cAmt);
      vendorDebits = addFinancial(vendorDebits, dAmt);
    }
  }

  // Ensure historical/standalone customer returns settled in cash/bank don't leave residual balance if pay entry was omitted
  for (const cr of allCustomerReturns) {
    const crCustNorm = normalizeEntityName(cr.customerName);
    const matchesCustReturn =
      (cr.saleId && customerSales.some(s => s.id === cr.saleId)) ||
      (cr.customerId && (matchedCustomerIds.has(cr.customerId) || matchedVendorIds.has(cr.customerId))) ||
      (crCustNorm && (crCustNorm === cNameNorm || (vNameNorm && crCustNorm === vNameNorm)));
    if (matchesCustReturn) {
      const isCash = cr.refundMethod === 'cash_refund' || cr.refundMethod === 'bank_refund' || (cr as any).refundMethod === 'cash';
      if ((cr.totalRefundAmount || 0) > 0) {
        const hasCreditEntry = customerEntries.some(ce => ce.id === `CLE-CR-${cr.id}` || (ce.referenceId === cr.id && !ce.id?.includes('PAY') && ce.type !== 'cash_refund' && (ce.credit === cr.totalRefundAmount || ce.type === 'payment_received')));
        if (!hasCreditEntry) {
          ledgerCredits = addFinancial(ledgerCredits, cr.totalRefundAmount);
        }
        if (isCash && !isUnpaidCreditSaleForReturn(cr, sales, customerEntries, vEntries)) {
          const hasPayEntry = customerEntries.some(ce => ce.id === `CLE-CR-PAY-${cr.id}` || (ce.referenceId === cr.id && (ce.type === 'cash_refund' || ce.debit === cr.totalRefundAmount)));
          if (!hasPayEntry) {
            ledgerDebits = addFinancial(ledgerDebits, cr.totalRefundAmount);
          }
        }
      }
    }
  }

  let vendorOpenEntryChosen: VendorLedgerEntry | null = null;
  let openBalFromVendorLedger: number | null = null;
  if (matchingVendor) {
    const openVendorEntries = vEntries.filter(e => e.type === 'opening_balance');
    vendorOpenEntryChosen = openVendorEntries.find(e => e.id?.startsWith('VLE-OPEN-')) || openVendorEntries[0] || null;
    if (vendorOpenEntryChosen) {
      const vc = safeFinancialNumber(vendorOpenEntryChosen.credit) || (Number(vendorOpenEntryChosen.amount) > 0 ? safeFinancialNumber(vendorOpenEntryChosen.amount) : 0);
      const vd = safeFinancialNumber(vendorOpenEntryChosen.debit) || (Number(vendorOpenEntryChosen.amount) < 0 ? Math.abs(safeFinancialNumber(vendorOpenEntryChosen.amount)) : 0);
      // Vendor Credit (we owe) -> negative customer net; Vendor Debit (they owe us) -> positive customer net
      openBalFromVendorLedger = subtractFinancial(vd, vc);
    }
  }

  const directCustOpening = safeFinancialNumber(openingBalance, 0);
  const vendorCardOpening = matchingVendor ? -safeFinancialNumber(matchingVendor.openingBalance, 0) : 0;
  const custHasCanonical = Boolean(openEntryChosen?.id?.startsWith('CLE-OPEN-'));
  const vendHasCanonical = Boolean(vendorOpenEntryChosen?.id?.startsWith('VLE-OPEN-'));

  let effectiveOpeningBalance = 0;
  if (vendHasCanonical && !custHasCanonical) {
    effectiveOpeningBalance = openBalFromVendorLedger !== null ? openBalFromVendorLedger : vendorCardOpening;
  } else if (custHasCanonical && vendHasCanonical && openEntryChosen && vendorOpenEntryChosen) {
    const custTs = parseDateTimestamp(openEntryChosen.updatedAt || openEntryChosen.createdAt || '');
    const vendTs = parseDateTimestamp(vendorOpenEntryChosen.updatedAt || vendorOpenEntryChosen.createdAt || '');
    effectiveOpeningBalance = vendTs > custTs
      ? (openBalFromVendorLedger ?? vendorCardOpening)
      : (openBalFromLedger ?? directCustOpening);
  } else {
    effectiveOpeningBalance = openBalFromLedger !== null
      ? openBalFromLedger
      : (directCustOpening !== 0
          ? directCustOpening
          : (openBalFromVendorLedger !== null ? openBalFromVendorLedger : vendorCardOpening));
  }
  const netBalance = addFinancial(
    effectiveOpeningBalance,
    totalInvoicedSales,
    -totalSalesCashReceived,
    ledgerDebits,
    -ledgerCredits,
    -vendorPurchasesTotal,
    vendorDebits,
    -vendorCredits
  );
  return roundCurrency(netBalance);
}

/**
 * Builds chronological ledger rows for a customer, calculating running balance step by step.
 * Uses robust calendar-date sorting and standard accounting priority (Invoice strictly before Payment on the same date).
 */
export function computeCustomerLedgerRows(
  customer: Customer,
  sales: Sale[] = [],
  ledgerEntries: CustomerLedgerEntry[] = [],
  vendors?: Vendor[],
  purchases?: Purchase[],
  vendorLedger?: VendorLedgerEntry[]
): ComputedCustomerLedgerRow[] {
  const rows: ComputedCustomerLedgerRow[] = [];
  const resolvedVendors = vendors !== undefined ? vendors : getStoredVendors();
  const resolvedPurchases = purchases !== undefined ? purchases : getStoredPurchases();
  const resolvedVendorLedger = vendorLedger !== undefined ? vendorLedger : getStoredVendorLedger();
  const customerId = customer.id;
  const cNameNorm = normalizeEntityName(customer.name);
  const matchingVendor = findMatchingVendorForCustomer(customer, resolvedVendors);
  const vNameNorm = matchingVendor ? normalizeEntityName(matchingVendor.businessName) : '';

  const matchedCustomerIds = new Set<string>();
  if (customerId) matchedCustomerIds.add(customerId);
  if (matchingVendor?.linkedCustomerId) matchedCustomerIds.add(matchingVendor.linkedCustomerId);

  const matchedVendorIds = new Set<string>();
  if (matchingVendor?.id) matchedVendorIds.add(matchingVendor.id);
  if (customer.linkedVendorId) matchedVendorIds.add(customer.linkedVendorId);

  // 1. Direct Customer Ledger Entries for this customer (deduplicated, active non-voided)
  const directEntries = deduplicateCustomerLedger(ledgerEntries).filter(e => {
    if (e.isVoided || e.isReversal) return false;
    if (e.customerId && (matchedCustomerIds.has(e.customerId) || matchedVendorIds.has(e.customerId))) return true;
    const eCustNorm = normalizeEntityName(e.customerName);
    if (eCustNorm && (eCustNorm === cNameNorm || (vNameNorm && eCustNorm === vNameNorm))) return true;
    return false;
  });

  // Counterparty Vendor Ledger entries (if customer is also a supplier, active non-voided)
  const matchingVendorEntries = matchingVendor
    ? deduplicateVendorLedger(resolvedVendorLedger).filter(e =>
        !e.isVoided && !e.isReversal && (
          (e.vendorId && (matchedVendorIds.has(e.vendorId) || matchedCustomerIds.has(e.vendorId))) ||
          (vNameNorm && e.vendorName && normalizeEntityName(e.vendorName) === vNameNorm) ||
          (cNameNorm && e.vendorName && normalizeEntityName(e.vendorName) === cNameNorm)
        )
      )
    : [];

  // 2. Opening Balance row
  const custOpenEntries = directEntries.filter(e => e.type === 'opening_balance');
  const openEntry = custOpenEntries.find(e => e.id?.startsWith('CLE-OPEN-')) || custOpenEntries[0];
  const vendOpenEntries = matchingVendorEntries.filter(e => e.type === 'opening_balance');
  const openVendorEntry = vendOpenEntries.find(e => e.id?.startsWith('VLE-OPEN-')) || vendOpenEntries[0];
  let openDebit = 0;
  let openCredit = 0;
  let openDate = customer.openingBalanceDate || matchingVendor?.openingBalanceDate || customer.createdAt || new Date(Date.now() - 365 * 86400000).toISOString();
  let fromVendorOpening = false;

  const custHasCanonical = Boolean(openEntry?.id?.startsWith('CLE-OPEN-'));
  const vendHasCanonical = Boolean(openVendorEntry?.id?.startsWith('VLE-OPEN-'));
  const preferVendorCanonical = Boolean(
    matchingVendor && (
      (vendHasCanonical && !custHasCanonical) ||
      (vendHasCanonical && custHasCanonical && openEntry && openVendorEntry &&
        parseDateTimestamp(openVendorEntry.updatedAt || openVendorEntry.createdAt || '') >
        parseDateTimestamp(openEntry.updatedAt || openEntry.createdAt || ''))
    )
  );

  if (preferVendorCanonical && openVendorEntry) {
    fromVendorOpening = true;
    openCredit = Number(openVendorEntry.credit) || (Number(openVendorEntry.amount) > 0 ? Number(openVendorEntry.amount) : 0);
    openDebit = Number(openVendorEntry.debit) || (Number(openVendorEntry.amount) < 0 ? Math.abs(Number(openVendorEntry.amount)) : 0);
    openDate = openVendorEntry.date || openVendorEntry.createdAt || matchingVendor?.openingBalanceDate || openDate;
  } else if (preferVendorCanonical && matchingVendor) {
    fromVendorOpening = true;
    const rawCustomerOpening = -(Number(matchingVendor.openingBalance) || 0);
    if (rawCustomerOpening > 0) openDebit = rawCustomerOpening;
    else if (rawCustomerOpening < 0) openCredit = Math.abs(rawCustomerOpening);
    openDate = matchingVendor.openingBalanceDate || openDate;
  } else if (openEntry) {
    openDebit = Number(openEntry.debit) || (Number(openEntry.amount) > 0 ? Number(openEntry.amount) : 0);
    openCredit = Number(openEntry.credit) || (Number(openEntry.amount) < 0 ? Math.abs(Number(openEntry.amount)) : 0);
    openDate = openEntry.date || openEntry.createdAt || openDate;
  } else if (customer.openingBalance !== undefined && Number(customer.openingBalance) !== 0) {
    const rawOpening = Number(customer.openingBalance) || 0;
    if (rawOpening > 0) openDebit = rawOpening;
    else if (rawOpening < 0) openCredit = Math.abs(rawOpening);
  } else if (openVendorEntry) {
    fromVendorOpening = true;
    // In Vendor Ledger: Credit = We Owe Vendor (-> Credit in Customer Ledger), Debit = Vendor Owes Us (-> Debit in Customer Ledger)
    openCredit = Number(openVendorEntry.credit) || (Number(openVendorEntry.amount) > 0 ? Number(openVendorEntry.amount) : 0);
    openDebit = Number(openVendorEntry.debit) || (Number(openVendorEntry.amount) < 0 ? Math.abs(Number(openVendorEntry.amount)) : 0);
    openDate = openVendorEntry.date || openVendorEntry.createdAt || openDate;
  } else if (matchingVendor && Number(matchingVendor.openingBalance || 0) !== 0) {
    fromVendorOpening = true;
    // Vendor openingBalance > 0 = We Owe Vendor (Credit in Customer Ledger); < 0 = Vendor Owes Us (Debit in Customer Ledger)
    const rawCustomerOpening = -(Number(matchingVendor.openingBalance) || 0);
    if (rawCustomerOpening > 0) openDebit = rawCustomerOpening;
    else if (rawCustomerOpening < 0) openCredit = Math.abs(rawCustomerOpening);
    openDate = matchingVendor.openingBalanceDate || openDate;
  }

  if (openDebit > 0 || openCredit > 0) {
    const vendorOpenDesc = matchingVendor
      ? `Opening balance brought forward (from Supplier ${matchingVendor.businessName} - ${openDebit > 0 ? 'Vendor Owes Us' : 'We Owe Vendor'})`
      : 'Opening balance brought forward';
    rows.push({
      id: openEntry?.id || `open-${customer.id}`,
      sourceType: 'opening_balance',
      date: openDate,
      entryCode: openEntry?.entryCode || openVendorEntry?.entryCode || 'Opening Bal',
      description: openEntry?.description || (fromVendorOpening ? vendorOpenDesc : 'Opening balance brought forward'),
      debit: openDebit,
      credit: openCredit,
      runningBalance: 0,
      rawObject: openEntry || (fromVendorOpening ? (openVendorEntry || matchingVendor) : customer),
    });
  }

  // 3. Sales made to this customer (active non-voided)
  const customerSales = sales.filter(s => {
    if (s.isVoided || s.isReversal) return false;
    if (s.customerId && (matchedCustomerIds.has(s.customerId) || matchedVendorIds.has(s.customerId))) return true;
    if (s.vendorId && matchedVendorIds.has(s.vendorId)) return true;
    const sCustNorm = normalizeEntityName(s.customerName);
    if (sCustNorm && (sCustNorm === cNameNorm || (vNameNorm && sCustNorm === vNameNorm))) return true;
    const sVendNorm = normalizeEntityName(s.vendorName);
    if (sVendNorm && (sVendNorm === cNameNorm || (vNameNorm && sVendNorm === vNameNorm))) return true;
    return false;
  });

  for (const sale of customerSales) {
    const saleDate = sale.date || sale.createdAt || new Date().toISOString();
    
    // Invoice Row (Debit) - Recorded FIRST
    rows.push({
      id: `sale-inv-${sale.id}`,
      sourceType: 'sale',
      date: saleDate,
      entryCode: sale.id,
      billNumber: sale.id,
      referenceId: sale.id,
      description: `Sales Invoice ${sale.id} (${sale.items.length} item${sale.items.length === 1 ? '' : 's'})${sale.notes ? ` - ${sale.notes}` : ''}`,
      debit: Number(sale.totalAmount) || 0,
      credit: 0,
      runningBalance: 0,
      rawObject: sale,
    });

    // Payment on Invoice Row (Credit) - Recorded AFTER the invoice entry
    // Only display initial payment made at checkout; subsequent payments against this invoice
    // are displayed as individual ledger entries with their own date/time and slip references.
    const netReceived = Math.max(0, subtractFinancial(Number(sale.amountReceived) || 0, Number(sale.changeGiven) || 0));
    const isCredit = netReceived <= 0 && (
      sale.paymentType === 'credit' ||
      sale.paymentStatus === 'credit' ||
      (typeof sale.paymentMethod === 'string' && sale.paymentMethod.toLowerCase() === 'credit') ||
      (Number(sale.balanceDue) >= Number(sale.totalAmount) && Number(sale.totalAmount) > 0)
    );
    const directCustPaymentsForSale = directEntries
      .filter(e => (e.referenceId === sale.id || e.billNumber === sale.id) && (e.type === 'payment_received' || (e.type as string) === 'credit'))
      .reduce((acc, e) => addFinancial(acc, Number(e.amount ?? e.credit) || 0), 0);
    const directVendPaymentsForSale = matchingVendorEntries
      .filter(e => (e.referenceId === sale.id || e.billNumber === sale.id) && (e.type === 'cash_received' || (e.type as string) === 'credit') && !e.id?.startsWith('VLE-CR-') && !e.id?.startsWith('VLE-VR-'))
      .reduce((acc, e) => addFinancial(acc, Number(e.amount ?? e.credit) || 0), 0);
    const directPaymentsForSale = addFinancial(directCustPaymentsForSale, directVendPaymentsForSale);
    const amountReceivedAtCheckout = isCredit ? 0 : Math.max(0, subtractFinancial(netReceived, directPaymentsForSale));

    if (amountReceivedAtCheckout > 0) {
      const isFull = amountReceivedAtCheckout >= (Number(sale.totalAmount) || 0);
      const isHalf = !isFull && Math.abs(amountReceivedAtCheckout - Math.round((Number(sale.totalAmount) || 0) / 2)) <= 1;
      const isPartial = !isFull;
      
      // Sequenced with slightly forward sub-second timestamp so strict chronological ordering is maintained
      const baseMs = parseDateTimestamp(saleDate);
      const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : saleDate;

      let payCode = 'Cash Paid';
      let payDesc = `Payment received for ${sale.id} (Full Cash Paid: ₨ ${amountReceivedAtCheckout.toLocaleString()})`;
      
      if (isHalf) {
        payCode = 'Half Paid';
        payDesc = `Half / 50% payment received for ${sale.id} (Paid: ₨ ${amountReceivedAtCheckout.toLocaleString()}, Balance Due: ₨ ${(sale.balanceDue || 0).toLocaleString()})`;
      } else if (isPartial) {
        payCode = 'Semi-Paid';
        payDesc = `Partial payment received for ${sale.id} (Paid: ₨ ${amountReceivedAtCheckout.toLocaleString()}, Balance Due: ₨ ${(sale.balanceDue || 0).toLocaleString()})`;
      }

      rows.push({
        id: `sale-pay-${sale.id}`,
        sourceType: 'payment_received',
        date: payDate,
        entryCode: payCode,
        billNumber: sale.id,
        referenceId: sale.id,
        description: payDesc,
        debit: 0,
        credit: amountReceivedAtCheckout,
        runningBalance: 0,
        paymentMethod: sale.paymentMethod && sale.paymentMethod.toLowerCase() !== 'credit' ? sale.paymentMethod : 'Cash',
        rawObject: sale,
      });
    }
  }

  const allCustomerReturns = getStoredCustomerReturns().filter(r => !r.isVoided && !r.isReversal);

  // 4. Other Direct Customer Ledger Entries
  for (const entry of directEntries) {
    const eType = (entry.type as string) === 'debit' ? 'sale' : ((entry.type as string) === 'credit' ? 'payment_received' : entry.type);
    if (eType === 'opening_balance') continue; // Handled as opening balance row above

    let debit = 0;
    let credit = 0;

    if (eType === 'payment_received') {
      const creditAmt = Number(entry.amount ?? entry.credit ?? 0);
      const alreadyInRows = rows.some(r => 
        r.id === entry.id ||
        (entry.referenceId && r.id === `sale-pay-${entry.referenceId}` && r.credit === creditAmt)
      );
      if (alreadyInRows) continue;
      credit = creditAmt;
    } else if (eType === 'cash_refund') {
      if (shouldSuppressCustomerReturnCashRefundEntry(entry, allCustomerReturns, sales, directEntries, matchingVendorEntries)) {
        continue;
      }
      debit = Number(entry.amount ?? entry.debit ?? 0);
    } else if (eType === 'adjustment') {
      debit = Number(entry.debit ?? (entry.amount > 0 ? entry.amount : 0));
      credit = Number(entry.credit ?? (entry.amount < 0 ? Math.abs(entry.amount) : 0));
    } else if (eType === 'sale') {
      // If a sale row is already present from sales array, skip to avoid double counting
      const alreadyInRows = rows.some(r => r.referenceId === entry.referenceId || r.billNumber === entry.billNumber || r.id === entry.id);
      if (alreadyInRows) continue;
      debit = Number(entry.amount ?? entry.debit ?? 0);
    } else {
      debit = Number(entry.debit || 0);
      credit = Number(entry.credit || 0);
    }

    rows.push({
      id: entry.id,
      sourceType: eType as any,
      date: entry.date || entry.createdAt || new Date().toISOString(),
      entryCode: entry.entryCode || (eType === 'payment_received' ? 'Payment' : (eType === 'cash_refund' ? 'Refund' : 'Adjustment')),
      billNumber: entry.billNumber || entry.receiptNumber,
      referenceId: entry.referenceId,
      description: entry.description || (entry.type === 'payment_received' ? 'Payment received' : (entry.type === 'cash_refund' ? 'Cash refund paid' : 'Adjustment entry')),
      debit,
      credit,
      runningBalance: 0,
      paymentMethod: entry.paymentMethod,
      rawObject: entry,
    });
  }

  // 4.5. Counterparty Purchases & Vendor Ledger Entries if matching vendor exists
  if (matchingVendor) {
    const vPurchases = resolvedPurchases.filter(p =>
      !p.isVoided && !p.isReversal && (
        (p.vendorId && (matchedVendorIds.has(p.vendorId) || matchedCustomerIds.has(p.vendorId))) ||
        (p.customerId && matchedCustomerIds.has(p.customerId)) ||
        (p.vendorName && (normalizeEntityName(p.vendorName) === vNameNorm || (cNameNorm && normalizeEntityName(p.vendorName) === cNameNorm)))
      )
    );

    for (const pur of vPurchases) {
      const purDate = pur.date || pur.createdAt || new Date().toISOString();
      const itemsSummary = pur.items?.map(it => `${it.productName} (${it.quantity})`).join(', ') || '';
      rows.push({
        id: `vend-pur-${pur.id}`,
        sourceType: 'purchase',
        date: purDate,
        entryCode: pur.billNumber ? `Bill #${pur.billNumber}` : pur.id,
        billNumber: pur.billNumber || pur.id,
        referenceId: pur.id,
        description: `Purchase Bill #${pur.billNumber || pur.id} from ${matchingVendor.businessName}${itemsSummary ? ` (${itemsSummary})` : ''}`,
        debit: 0,
        credit: Number(pur.totalAmount) || 0,
        runningBalance: 0,
        rawObject: pur,
      });

      const directCashPaid = matchingVendorEntries
        .filter(e => (e.referenceId === pur.id || e.id === `CSH-PUR-${pur.id}` || (pur.billNumber && e.billNumber === pur.billNumber)) && (e.type === 'cash_sent' || (e.type as string) === 'debit'))
        .reduce((acc, e) => addFinancial(acc, Number(e.amount ?? e.debit) || 0), 0);
      const amountPaidAtCheckout = Math.max(0, subtractFinancial(Number(pur.amountPaid) || 0, directCashPaid));
      if (amountPaidAtCheckout > 0) {
        const baseMs = parseDateTimestamp(purDate);
        const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : purDate;
        rows.push({
          id: `vend-pur-pay-${pur.id}`,
          sourceType: 'cash_sent',
          date: payDate,
          entryCode: 'Cash Paid',
          billNumber: pur.billNumber || pur.id,
          referenceId: pur.id,
          description: `Cash paid on Purchase Bill #${pur.billNumber || pur.id}`,
          debit: amountPaidAtCheckout,
          credit: 0,
          runningBalance: 0,
          paymentMethod: pur.paymentMethod || 'Cash',
          rawObject: pur,
        });
      }
    }

    for (const ve of matchingVendorEntries) {
      if (ve.type === 'opening_balance') continue;

      if (ve.type === 'purchase') {
        const alreadyInPurchases = rows.some(r =>
          r.sourceType === 'purchase' && (
            r.id === ve.id ||
            r.id === `vend-pur-${ve.referenceId}` ||
            r.referenceId === ve.referenceId ||
            (ve.referenceId && r.rawObject && ((r.rawObject as any).poId === ve.referenceId || r.rawObject.id === ve.referenceId)) ||
            (ve.billNumber && r.billNumber && r.billNumber.trim().toLowerCase() === ve.billNumber.trim().toLowerCase())
          )
        );
        if (alreadyInPurchases) continue;
      }

      const debit = Number(ve.debit ?? (ve.type === 'cash_sent' ? (ve.amount ?? 0) : 0)) || 0;
      const credit = Number(ve.credit ?? (ve.type === 'cash_received' || ve.type === 'adjustment' || ve.type === 'purchase' ? (ve.amount ?? 0) : 0)) || 0;
      const isReturnCredit = (ve.id?.startsWith('VLE-CR-') || ve.id?.startsWith('VLE-VR-')) && !ve.id?.includes('PAY');
      const isReturnPay = ve.id?.startsWith('VLE-CR-PAY-') || ve.id?.startsWith('CLE-CR-PAY-') || ve.id?.startsWith('VLE-VR-PAY-');
      if (
        (isReturnPay || ve.type === 'cash_sent') &&
        shouldSuppressCustomerReturnCashRefundEntry(ve, allCustomerReturns, sales, directEntries, matchingVendorEntries)
      ) {
        continue;
      }
      const isReturn = isReturnCredit || isReturnPay || ve.entryCode?.includes('Credit Note') || ve.entryCode?.includes('Debit Note') || ve.description?.includes('Return');
      const sourceType = ve.type === 'purchase'
        ? 'purchase'
        : (ve.id?.startsWith('VLE-CR-PAY-')
            ? 'cash_refund'
            : (ve.id?.startsWith('VLE-CR-')
                ? 'payment_received'
                : (credit > 0 ? 'payment_received' : 'cash_sent')));

      const alreadyInRows = rows.some(r =>
        r.id === ve.id ||
        r.id === `vend-leg-${ve.id}` ||
        (ve.id?.startsWith('VLE-CR-') && !ve.id?.includes('PAY') && ve.referenceId && (r.id === `CLE-CR-${ve.referenceId}` || (r.referenceId === ve.referenceId && !r.id.includes('PAY') && r.credit === credit))) ||
        (ve.id?.startsWith('VLE-CR-PAY-') && ve.referenceId && (r.id === `CLE-CR-PAY-${ve.referenceId}` || (r.referenceId === ve.referenceId && r.id.includes('PAY') && r.debit === debit))) ||
        (ve.id?.startsWith('VLE-VR-') && !ve.id?.includes('PAY') && ve.referenceId && (r.id === `CLE-VR-${ve.referenceId}` || (r.referenceId === ve.referenceId && !r.id.includes('PAY') && r.debit === debit))) ||
        (ve.id?.startsWith('VLE-VR-PAY-') && ve.referenceId && (r.id === `CLE-VR-PAY-${ve.referenceId}` || (r.referenceId === ve.referenceId && r.id.includes('PAY') && r.credit === credit))) ||
        (credit > 0 && ve.referenceId && r.id === `sale-pay-${ve.referenceId}` && r.credit === credit) ||
        (debit > 0 && ve.referenceId && r.id === `vend-pur-pay-${ve.referenceId}` && r.debit === debit)
      );
      if (alreadyInRows) continue;

      rows.push({
        id: `vend-leg-${ve.id}`,
        sourceType: sourceType as any,
        date: ve.date || ve.createdAt || new Date().toISOString(),
        entryCode: ve.entryCode || (isReturn ? 'Credit Note' : (credit > 0 ? 'Cash Recv' : 'Cash Sent')),
        billNumber: ve.billNumber,
        referenceId: ve.referenceId || ve.id,
        description: ve.description || `Counterparty ledger entry: ${ve.entryCode}`,
        debit,
        credit,
        runningBalance: 0,
        paymentMethod: ve.paymentMethod,
        rawObject: ve,
      });
    }
  }

  // 4.6. Ensure all Customer Returns (Credit Notes & Cash Refunds) are properly represented
  const returnsForCustomer = allCustomerReturns.filter(cr => {
    const crCustNorm = normalizeEntityName(cr.customerName);
    return (cr.saleId && customerSales.some(s => s.id === cr.saleId)) ||
      (cr.customerId && (matchedCustomerIds.has(cr.customerId) || matchedVendorIds.has(cr.customerId))) ||
      (crCustNorm && (crCustNorm === cNameNorm || (vNameNorm && crCustNorm === vNameNorm)));
  });

  for (const cr of returnsForCustomer) {
    const crDate = cr.date || cr.createdAt || new Date().toISOString();
    const isCashSettled = cr.refundMethod === 'cash_refund' || cr.refundMethod === 'bank_refund' || (cr as any).refundMethod === 'cash';
    const refundAmt = Number(cr.totalRefundAmount) || 0;
    if (refundAmt <= 0) continue;

    // Check if Credit Note row is in rows
    const hasCreditNoteRow = rows.some(r => 
      r.id === `CLE-CR-${cr.id}` || 
      (r.referenceId === cr.id && r.credit === refundAmt && (r.entryCode?.includes('Credit') || r.description?.includes('Return')))
    );

    if (!hasCreditNoteRow) {
      rows.push({
        id: `CLE-CR-${cr.id}`,
        sourceType: 'payment_received',
        date: crDate,
        entryCode: cr.creditNoteNumber || 'Credit Note',
        billNumber: cr.returnNumber,
        referenceId: cr.id,
        description: `Sales Return Credit Note #${cr.returnNumber} (${cr.items.map(it => `${it.productName} x${it.quantity}`).join(', ')})${cr.saleId ? ` [Ref: ${cr.saleId}]` : ''}`,
        debit: 0,
        credit: refundAmt,
        runningBalance: 0,
        rawObject: cr,
      });
    }

    // Check if Cash Refund Paid row is in rows (when cash settled and NOT an unpaid credit sale)
    if (isCashSettled && !isUnpaidCreditSaleForReturn(cr, sales, directEntries, matchingVendorEntries)) {
      const hasPayRow = rows.some(r => 
        r.id === `CLE-CR-PAY-${cr.id}` || 
        r.id === `pay-cr-${cr.id}` ||
        (r.referenceId === cr.id && r.debit === refundAmt && (r.entryCode?.includes('Refund') || r.description?.includes('refund')))
      );

      if (!hasPayRow) {
        const baseMs = parseDateTimestamp(crDate);
        const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : crDate;
        rows.push({
          id: `CLE-CR-PAY-${cr.id}`,
          sourceType: 'cash_refund',
          date: payDate,
          entryCode: 'Cash Refund',
          billNumber: cr.returnNumber,
          referenceId: cr.id,
          description: `Cash refund paid to customer for Return #${cr.returnNumber}${cr.saleId ? ` [Ref: ${cr.saleId}]` : ''}`,
          debit: refundAmt,
          credit: 0,
          runningBalance: 0,
          paymentMethod: cr.refundMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash',
          rawObject: cr,
        });
      }
    }
  }

  // 5. Sort strictly chronologically (oldest to newest) by timestamp (date / createdAt)
  rows.sort((a, b) => {
    const timeA = parseDateTimestamp(a.date);
    const timeB = parseDateTimestamp(b.date);
    if (timeA !== timeB && timeA > 0 && timeB > 0) {
      return timeA - timeB;
    }

    // Same millisecond tiebreaker: invoice before its immediate payment
    if (a.id.startsWith('sale-inv') && b.id.startsWith('sale-pay')) return -1;
    if (a.id.startsWith('sale-pay') && b.id.startsWith('sale-inv')) return 1;
    if (a.id.startsWith('vend-pur-') && !a.id.startsWith('vend-pur-pay-') && b.id.startsWith('vend-pur-pay-')) return -1;
    if (b.id.startsWith('vend-pur-') && !b.id.startsWith('vend-pur-pay-') && a.id.startsWith('vend-pur-pay-')) return 1;

    // Credit Note strictly before its cash refund on the same date/timestamp
    if (a.id.includes('CR') && !a.id.includes('PAY') && b.id.includes('PAY')) return -1;
    if (b.id.includes('CR') && !b.id.includes('PAY') && a.id.includes('PAY')) return 1;

    const priorityOrder: Record<string, number> = {
      opening_balance: 1,
      sale: 2,
      purchase: 2,
      payment_received: 3,
      cash_sent: 4,
      cash_refund: 4,
      adjustment: 5,
    };
    const pA = priorityOrder[a.sourceType] || 10;
    const pB = priorityOrder[b.sourceType] || 10;
    if (pA !== pB) return pA - pB;

    return a.id.localeCompare(b.id);
  });

  // 6. Calculate cumulative running balance (Receivable = Debit - Credit)
  let running = 0;
  for (const row of rows) {
    running = updateRunningBalance(running, row.debit || 0, row.credit || 0);
    row.runningBalance = running;
  }

  return rows;
}

/**
 * Records a new direct customer payment or cash refund
 */
export function recordCustomerPayment(
  entryData: Omit<CustomerLedgerEntry, 'id' | 'createdAt'>,
  currentLedger: CustomerLedgerEntry[]
): CustomerLedgerEntry[] {
  const entryDate = entryData.date || new Date().toISOString();
  const newEntry: CustomerLedgerEntry = {
    ...entryData,
    id: `CLE-${Date.now()}`,
    date: entryDate,
    createdAt: (entryData as any).createdAt || entryDate,
  };

  const updatedLedger = [...currentLedger, newEntry].sort((a, b) => {
    const tA = new Date(a.date || a.createdAt).getTime();
    const tB = new Date(b.date || b.createdAt).getTime();
    return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
  });
  saveStoredCustomerLedger(updatedLedger);
  return updatedLedger;
}

export function updateCustomerPayment(
  updatedEntry: CustomerLedgerEntry,
  currentLedger: CustomerLedgerEntry[]
): CustomerLedgerEntry[] {
  const updatedLedger = currentLedger
    .map(e => e.id === updatedEntry.id ? { ...updatedEntry, updatedAt: new Date().toISOString() } : e)
    .sort((a, b) => {
      const tA = new Date(a.date || a.createdAt).getTime();
      const tB = new Date(b.date || b.createdAt).getTime();
      return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
    });
  saveStoredCustomerLedger(updatedLedger);
  return updatedLedger;
}

export function deleteCustomerPayment(
  entryId: string,
  currentLedger: CustomerLedgerEntry[],
  voidReason: string = 'Voided customer ledger entry',
  voidedBy: string = 'Admin'
): CustomerLedgerEntry[] {
  const now = new Date().toISOString();
  const updatedLedger = currentLedger.map(e =>
    e.id === entryId && !e.isVoided
      ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason }
      : e
  );
  saveStoredCustomerLedger(updatedLedger);
  return updatedLedger;
}

export function recordCustomerPaymentAndUpdateAll(
  entryData: Omit<CustomerLedgerEntry, 'id' | 'createdAt'>,
  currentLedger: CustomerLedgerEntry[],
  currentCustomers: Customer[],
  currentSales?: Sale[]
): {
  createdEntry?: CustomerLedgerEntry;
  updatedLedgerEntries: CustomerLedgerEntry[];
  updatedCustomers: Customer[];
  updatedSales?: Sale[];
} {
  const isPayment = entryData.type === 'payment_received';
  const numAmt = Number(entryData.amount ?? (isPayment ? entryData.credit : entryData.debit) ?? 0);
  const refClean = (entryData.referenceId || entryData.billNumber || '').trim().toLowerCase();

  // Double-submission guard: prevent accidental double-click duplicate within 10 seconds
  const existingRecent = currentLedger.find(e => {
    if (e.customerId !== entryData.customerId || e.type !== entryData.type) return false;
    const eAmt = Number(e.amount ?? (isPayment ? e.credit : e.debit) ?? 0);
    if (Math.abs(eAmt - numAmt) > 0.01) return false;
    const timeDiff = Math.abs(new Date((e as any).createdAt || e.date).getTime() - Date.now());
    if (timeDiff < 10000) {
      const eRef = (e.referenceId || e.billNumber || '').trim().toLowerCase();
      if (!refClean || !eRef || eRef === refClean) return true;
    }
    return false;
  });

  if (existingRecent) {
    return {
      createdEntry: existingRecent,
      updatedLedgerEntries: currentLedger,
      updatedCustomers: currentCustomers,
      updatedSales: currentSales,
    };
  }

  const matchedCustomer = currentCustomers.find(c => c.id === entryData.customerId);
  const entryDate = entryData.date || new Date().toISOString();
  const newEntry: CustomerLedgerEntry = {
    ...entryData,
    customerName: entryData.customerName || matchedCustomer?.name,
    id: `CLE-${Date.now()}`,
    date: entryDate,
    createdAt: (entryData as any).createdAt || entryDate,
  };

  const updatedLedger = deduplicateCustomerLedger([...currentLedger, newEntry]).sort((a, b) => {
    const tA = new Date(a.date || a.createdAt).getTime();
    const tB = new Date(b.date || b.createdAt).getTime();
    return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
  });
  saveStoredCustomerLedger(updatedLedger);

  const salesList = currentSales || getStoredSales();
  let updatedSales = [...salesList];

  if (entryData.type === 'payment_received' && entryData.referenceId) {
    const saleId = entryData.referenceId;
    let saleUpdated = false;
    updatedSales = updatedSales.map(s => {
      if (s.id === saleId) {
        saleUpdated = true;
        const payAmount = Number(entryData.credit ?? entryData.amount ?? 0);
        const newReceived = roundCurrency(addFinancial(s.amountReceived || 0, payAmount));
        const totalToPay = s.netAmount !== undefined ? s.netAmount : s.totalAmount;
        const newBalance = Math.max(0, roundCurrency(subtractFinancial(totalToPay, newReceived)));
        const nextPaymentStatus = newBalance <= 0 ? ('paid' as const) : (newReceived > 0 ? ('partial' as const) : ('credit' as const));
        const nextPaymentType = newBalance <= 0 ? ('cash' as const) : (newReceived > 0 ? ('partial' as const) : ('credit' as const));
        const nextPaymentMethod = newReceived > 0
          ? (s.paymentMethod && s.paymentMethod.toLowerCase() !== 'credit' ? s.paymentMethod : (entryData.paymentMethod || 'Cash'))
          : 'Credit';
        return {
          ...s,
          amountReceived: newReceived,
          balanceDue: newBalance,
          netBalanceDue: newBalance,
          paymentStatus: nextPaymentStatus,
          paymentType: nextPaymentType,
          paymentMethod: nextPaymentMethod,
          updatedAt: new Date().toISOString(),
        };
      }
      return s;
    });
    if (saleUpdated) {
      saveStoredSales(updatedSales);
    }
  }

  return {
    createdEntry: newEntry,
    updatedLedgerEntries: updatedLedger,
    updatedCustomers: currentCustomers,
    updatedSales,
  };
}

export function updateCustomerPaymentAndUpdateAll(
  entryId: string,
  entryData: Partial<CustomerLedgerEntry>,
  currentLedger: CustomerLedgerEntry[],
  currentCustomers: Customer[],
  currentSales?: Sale[]
): {
  createdEntry?: CustomerLedgerEntry;
  updatedLedgerEntries: CustomerLedgerEntry[];
  updatedCustomers: Customer[];
  updatedSales?: Sale[];
} {
  const existing = currentLedger.find(e => e.id === entryId);
  const salesList = currentSales || getStoredSales();
  let updatedSales = [...salesList];

  if (!existing) {
    return {
      updatedLedgerEntries: currentLedger,
      updatedCustomers: currentCustomers,
      updatedSales,
    };
  }

  let salesChanged = false;
  const isPayment = (entryData.type || existing.type) === 'payment_received';
  const newAmount = Number(entryData.amount ?? existing.amount);
  const oldAmount = Number(existing.amount ?? existing.credit ?? 0);
  const targetRefId = entryData.referenceId !== undefined ? entryData.referenceId : existing.referenceId;

  // If previous entry was against a sale, rollback previous payment
  if (existing.type === 'payment_received' && existing.referenceId) {
    updatedSales = updatedSales.map(s => {
      if (s.id === existing.referenceId) {
        salesChanged = true;
        const reversedReceived = Math.max(0, roundCurrency(subtractFinancial(s.amountReceived || 0, oldAmount)));
        const totalToPay = s.netAmount !== undefined ? s.netAmount : s.totalAmount;
        const newBalance = Math.max(0, roundCurrency(subtractFinancial(totalToPay, reversedReceived)));
        return {
          ...s,
          amountReceived: reversedReceived,
          balanceDue: newBalance,
          netBalanceDue: newBalance,
          paymentStatus: newBalance <= 0 ? ('paid' as const) : (reversedReceived > 0 ? ('partial' as const) : ('credit' as const)),
          paymentType: newBalance <= 0 ? ('cash' as const) : (reversedReceived > 0 ? ('partial' as const) : ('credit' as const)),
          paymentMethod: reversedReceived > 0 ? (s.paymentMethod && s.paymentMethod.toLowerCase() !== 'credit' ? s.paymentMethod : 'Cash') : 'Credit',
          updatedAt: new Date().toISOString(),
        };
      }
      return s;
    });
  }

  // If new / updated entry is against a sale, apply new payment
  if (isPayment && targetRefId) {
    updatedSales = updatedSales.map(s => {
      if (s.id === targetRefId) {
        salesChanged = true;
        const newReceived = roundCurrency(addFinancial(s.amountReceived || 0, newAmount));
        const totalToPay = s.netAmount !== undefined ? s.netAmount : s.totalAmount;
        const newBalance = Math.max(0, roundCurrency(subtractFinancial(totalToPay, newReceived)));
        return {
          ...s,
          amountReceived: newReceived,
          balanceDue: newBalance,
          netBalanceDue: newBalance,
          paymentStatus: newBalance <= 0 ? ('paid' as const) : (newReceived > 0 ? ('partial' as const) : ('credit' as const)),
          paymentType: newBalance <= 0 ? ('cash' as const) : (newReceived > 0 ? ('partial' as const) : ('credit' as const)),
          paymentMethod: newReceived > 0 ? (s.paymentMethod && s.paymentMethod.toLowerCase() !== 'credit' ? s.paymentMethod : (entryData.paymentMethod || 'Cash')) : 'Credit',
          updatedAt: new Date().toISOString(),
        };
      }
      return s;
    });
  }

  if (salesChanged) {
    saveStoredSales(updatedSales);
  }

  const updatedEntry: CustomerLedgerEntry = {
    ...existing,
    ...entryData,
    id: entryId,
    entryCode: entryData.entryCode || existing.entryCode || (isPayment ? 'Payment' : 'Refund'),
    credit: isPayment ? Number(entryData.amount ?? existing.amount) : 0,
    debit: !isPayment ? Number(entryData.amount ?? existing.amount) : 0,
    updatedAt: new Date().toISOString(),
  };
  const updatedLedger = updateCustomerPayment(updatedEntry, currentLedger);
  return {
    createdEntry: updatedEntry,
    updatedLedgerEntries: updatedLedger,
    updatedCustomers: currentCustomers,
    updatedSales,
  };
}

export function voidCustomerPaymentAndReverse(
  entryId: string,
  voidReason: string = 'Voided customer payment / ledger entry',
  voidedBy: string = 'Admin',
  currentLedger: CustomerLedgerEntry[],
  currentCustomers: Customer[],
  currentSales?: Sale[],
  currentCashBook?: CashBookEntry[]
): {
  updatedLedgerEntries: CustomerLedgerEntry[];
  updatedCustomers: Customer[];
  updatedSales?: Sale[];
  updatedCashBook: CashBookEntry[];
  createdCashReversal?: CashBookEntry;
  auditLogEntry?: SystemAuditLog;
} {
  const existing = currentLedger.find(e => e.id === entryId);
  const cashBookList = currentCashBook || getStoredCashBookEntries();
  if (!existing || existing.isVoided) {
    return {
      updatedLedgerEntries: currentLedger,
      updatedCustomers: currentCustomers,
      updatedSales: currentSales,
      updatedCashBook: cashBookList,
    };
  }

  const now = new Date().toISOString();
  const salesList = currentSales || getStoredSales();
  let updatedSales = [...salesList];

  if (existing.type === 'payment_received' && existing.referenceId) {
    const payAmount = Number(existing.credit ?? existing.amount ?? 0);
    let salesChanged = false;
    updatedSales = updatedSales.map(s => {
      if (s.id === existing.referenceId) {
        salesChanged = true;
        const reversedReceived = Math.max(0, roundCurrency(subtractFinancial(s.amountReceived || 0, payAmount)));
        const totalToPay = s.netAmount !== undefined ? s.netAmount : s.totalAmount;
        const newBalance = Math.max(0, roundCurrency(subtractFinancial(totalToPay, reversedReceived)));
        return {
          ...s,
          amountReceived: reversedReceived,
          balanceDue: newBalance,
          netBalanceDue: newBalance,
          paymentStatus: newBalance <= 0 ? ('paid' as const) : (reversedReceived > 0 ? ('partial' as const) : ('credit' as const)),
          paymentType: newBalance <= 0 ? ('cash' as const) : (reversedReceived > 0 ? ('partial' as const) : ('credit' as const)),
          paymentMethod: reversedReceived > 0 ? (s.paymentMethod && s.paymentMethod.toLowerCase() !== 'credit' ? s.paymentMethod : 'Cash') : 'Credit',
          updatedAt: now,
        };
      }
      return s;
    });
    if (salesChanged) {
      saveStoredSales(updatedSales);
    }
  }

  const revId = `CLE-REV-${existing.id}-${Date.now()}`;
  const isPayIn = existing.type === 'payment_received' || (existing.type as string) === 'credit';
  const isRefundOut = existing.type === 'cash_refund';
  const rawAmt = Number(existing.amount ?? (isPayIn ? existing.credit : existing.debit) ?? 0);

  const reversalEntry: CustomerLedgerEntry = {
    id: revId,
    customerId: existing.customerId,
    customerName: existing.customerName,
    date: now,
    type: 'adjustment',
    entryCode: `VOID-${existing.entryCode || existing.id}`,
    billNumber: existing.billNumber,
    referenceId: existing.referenceId,
    description: `REVERSAL of ${existing.entryCode || existing.id}: ${voidReason}`,
    debit: isPayIn ? rawAmt : 0,
    credit: isRefundOut ? rawAmt : 0,
    amount: isPayIn ? rawAmt : -rawAmt,
    paymentMethod: existing.paymentMethod,
    receiptNumber: existing.receiptNumber,
    isReversal: true,
    reversesId: existing.id,
    voidReason,
    createdAt: now,
    updatedAt: now,
  };

  const updatedLedger = [
    ...currentLedger.map(e =>
      e.id === entryId
        ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, reversedById: revId, updatedAt: now }
        : e
    ),
    reversalEntry,
  ];
  saveStoredCustomerLedger(updatedLedger);

  // Reverse cash impact in Roznamcha Cash Book if this wasn't a synthetic CR-PAY / adjustment
  let updatedCashBook = [...cashBookList];
  let createdCashReversal: CashBookEntry | undefined;
  const shouldReverseCash = (isPayIn || isRefundOut) && rawAmt > 0 && !existing.id?.startsWith('CLE-CR-');
  if (shouldReverseCash) {
    const ch = resolveChannelFromMethodLocal(existing.paymentMethod);
    createdCashReversal = {
      id: `CBR-REV-CLE-${Date.now()}`,
      entryNumber: getNextCashBookNumber(updatedCashBook),
      date: now,
      entryType: 'void_reversal',
      classification: 'void_reversal',
      affectsProfit: false,
      direction: isPayIn ? 'out' : 'in',
      amount: rawAmt,
      channel: ch,
      paymentMethod: existing.paymentMethod || 'Cash',
      partyName: existing.customerName || 'Customer',
      sourceEntityType: 'customer_ledger',
      sourceEntityId: existing.id,
      reversesId: existing.id,
      isReversal: true,
      voidReason,
      title: `Void Customer ${isPayIn ? 'Payment' : 'Refund'} (${existing.entryCode || existing.id})`,
      notes: `Reversed via Void & Reverse • Reason: ${voidReason}`,
      createdBy: voidedBy,
      createdAt: now,
      updatedAt: now,
    };
    updatedCashBook = [createdCashReversal, ...updatedCashBook];
    saveStoredCashBookEntries(updatedCashBook);
  }

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'customer_ledger',
    entityId: existing.id,
    referenceNumber: existing.billNumber || existing.receiptNumber || existing.id,
    partyName: existing.customerName,
    amount: rawAmt,
    cashImpact: createdCashReversal ? (createdCashReversal.direction === 'in' ? rawAmt : -rawAmt) : 0,
    drawerImpact: createdCashReversal && createdCashReversal.channel === 'cash_drawer' ? (createdCashReversal.direction === 'in' ? rawAmt : -rawAmt) : 0,
    bankImpact: createdCashReversal && createdCashReversal.channel === 'bank' ? (createdCashReversal.direction === 'in' ? rawAmt : -rawAmt) : 0,
    reason: voidReason,
    reversalId: revId,
    performedBy: voidedBy,
    summary: `Voided customer ledger entry ${existing.entryCode || existing.id} (₨ ${rawAmt.toLocaleString()})`,
  });

  return {
    updatedLedgerEntries: updatedLedger,
    updatedCustomers: currentCustomers,
    updatedSales,
    updatedCashBook,
    createdCashReversal,
    auditLogEntry,
  };
}

export function deleteCustomerPaymentAndUpdateAll(
  entryId: string,
  currentLedger: CustomerLedgerEntry[],
  currentCustomers: Customer[],
  currentSales?: Sale[],
  voidReason: string = 'Voided customer payment entry',
  voidedBy: string = 'Admin'
) {
  return voidCustomerPaymentAndReverse(entryId, voidReason, voidedBy, currentLedger, currentCustomers, currentSales);
}

/**
 * Saves or updates a machine for a company, AND automatically synchronizes:
 * 1. Customer's Item Number into inventory product's `crossReferences` field.
 * 2. Machine Name into inventory product's `machineNames` field.
 */
export function saveCompanyMachineAndSyncInventory(
  customerId: string,
  machine: CompanyMachine,
  currentCustomers: Customer[],
  currentProducts: Product[]
): {
  updatedCustomers: Customer[];
  updatedProducts: Product[];
} {
  // 1. Update machine inside customer
  const updatedCustomers = currentCustomers.map(cust => {
    if (cust.id !== customerId) return cust;

    const existingMachines = cust.machines || [];
    const machineIndex = existingMachines.findIndex(m => m.id === machine.id);

    let newMachines: CompanyMachine[];
    if (machineIndex >= 0) {
      newMachines = existingMachines.map(m => m.id === machine.id ? { ...machine, updatedAt: new Date().toISOString() } : m);
    } else {
      newMachines = [...existingMachines, { ...machine, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }];
    }

    return {
      ...cust,
      machines: newMachines,
      updatedAt: new Date().toISOString(),
    };
  });

  // 2. Synchronize inventory product crossReferences & machineNames
  const updatedProducts = currentProducts.map(prod => {
    // Find all demand items in this machine matching this product
    const matchingDemandItems = machine.items.filter(item => item.productId === prod.id);
    if (matchingDemandItems.length === 0) return prod;

    let modified = false;
    let currentCrossrefs = (prod.crossReferences || '')
      .split('\n')
      .map(r => r.trim())
      .filter(Boolean);

    let currentMachines = (prod.machineNames || '')
      .split('\n')
      .map(m => m.trim())
      .filter(Boolean);

    // Sync Machine Name if present
    if (machine.machineName && machine.machineName.trim() !== '') {
      const normalizedMachineName = machine.machineName.trim();
      const alreadyHasMachine = currentMachines.some(m => m.toLowerCase() === normalizedMachineName.toLowerCase());
      if (!alreadyHasMachine) {
        currentMachines.push(normalizedMachineName);
        modified = true;
      }
    }

    // Sync Customer Item Numbers
    for (const dItem of matchingDemandItems) {
      if (dItem.customerItemNumber && dItem.customerItemNumber.trim() !== '') {
        const itemCode = dItem.customerItemNumber.trim();
        const alreadyHasCode = currentCrossrefs.some(c => c.toLowerCase() === itemCode.toLowerCase());
        if (!alreadyHasCode) {
          currentCrossrefs.push(itemCode);
          modified = true;
        }
      }
    }

    if (!modified) return prod;

    return {
      ...prod,
      crossReferences: currentCrossrefs.join('\n'),
      machineNames: currentMachines.join('\n'),
      updatedAt: new Date().toISOString(),
    };
  });

  saveStoredCustomers(updatedCustomers);
  saveStoredProducts(updatedProducts);

  return {
    updatedCustomers,
    updatedProducts,
  };
}

/**
 * Deletes a machine from a company
 */
export function deleteCompanyMachine(
  customerId: string,
  machineId: string,
  currentCustomers: Customer[]
): Customer[] {
  const updatedCustomers = currentCustomers.map(cust => {
    if (cust.id !== customerId) return cust;
    return {
      ...cust,
      machines: (cust.machines || []).filter(m => m.id !== machineId),
      updatedAt: new Date().toISOString(),
    };
  });

  saveStoredCustomers(updatedCustomers);
  return updatedCustomers;
}

/**
 * Saves a new or updated Customer / Company
 */
export function saveCustomer(
  customerData: Partial<Customer>,
  currentCustomers: Customer[]
): Customer[] {
  let updatedCustomers: Customer[];

  if (customerData.id) {
    updatedCustomers = currentCustomers.map(c => 
      c.id === customerData.id 
        ? { ...c, ...customerData, updatedAt: new Date().toISOString() } as Customer
        : c
    );
  } else {
    const nowIso = new Date().toISOString();
    const newCustomer: Customer = {
      id: `cust-${Date.now()}`,
      type: customerData.type || 'customer',
      name: customerData.name?.trim() || 'New Customer',
      contactPerson: customerData.contactPerson?.trim(),
      phone: customerData.phone?.trim(),
      secondaryPhone: customerData.secondaryPhone?.trim(),
      email: customerData.email?.trim(),
      city: customerData.city?.trim(),
      address: customerData.address?.trim(),
      ntn: customerData.ntn?.trim(),
      strn: customerData.strn?.trim(),
      openingBalance: Number(customerData.openingBalance) || 0,
      openingBalanceDate: customerData.openingBalanceDate || customerData.createdAt || nowIso,
      linkedVendorId: customerData.linkedVendorId,
      notes: customerData.notes?.trim(),
      totalPurchases: Number(customerData.totalPurchases) || 0,
      machines: customerData.machines || [],
      createdAt: customerData.createdAt || customerData.openingBalanceDate || nowIso,
      updatedAt: nowIso,
    };
    updatedCustomers = [newCustomer, ...currentCustomers];
  }

  saveStoredCustomers(updatedCustomers);
  flushPendingStorageWrites();
  return updatedCustomers;
}

/**
 * Saves a Vendor profile and synchronizes its canonical opening balance (amount, sign, date, time)
 * to both vendor_ledger and any linked/matching Customer account + customer_ledger.
 */
export function saveVendorAndSyncCounterparty(
  vendorToSave: Vendor,
  currentVendors: Vendor[],
  currentVendorLedger: VendorLedgerEntry[],
  currentCustomers: Customer[],
  currentCustomerLedger: CustomerLedgerEntry[]
): {
  updatedVendors: Vendor[];
  updatedVendorLedger: VendorLedgerEntry[];
  updatedCustomers: Customer[];
  updatedCustomerLedger: CustomerLedgerEntry[];
  deletedVendorLedgerIds: string[];
  deletedCustomerLedgerIds: string[];
  savedVendor: Vendor;
  syncedCustomer?: Customer;
} {
  const nowIso = new Date().toISOString();
  const normalizedOb = Number(vendorToSave.openingBalance) || 0;
  const openDate = vendorToSave.openingBalanceDate || vendorToSave.createdAt || nowIso;

  const matchedCustomer = findMatchingCustomerForVendor(vendorToSave, currentCustomers);
  const savedVendor: Vendor = {
    ...vendorToSave,
    openingBalance: normalizedOb,
    openingBalanceDate: openDate,
    linkedCustomerId: matchedCustomer ? matchedCustomer.id : vendorToSave.linkedCustomerId,
    updatedAt: nowIso,
  };

  const exists = currentVendors.some(v => v.id === savedVendor.id);
  const updatedVendors = exists
    ? currentVendors.map(v => (v.id === savedVendor.id ? savedVendor : v))
    : [savedVendor, ...currentVendors];

  // Sync canonical Vendor Opening Balance ledger entry & clean stale duplicates
  const vNameNorm = normalizeEntityName(savedVendor.businessName);
  const matchedVendorIds = new Set<string>([savedVendor.id]);
  if (savedVendor.linkedCustomerId) matchedVendorIds.add(savedVendor.linkedCustomerId);
  if (matchedCustomer?.id) matchedVendorIds.add(matchedCustomer.id);

  const deletedVendorLedgerIds: string[] = [];
  const canonicalVId = `VLE-OPEN-${savedVendor.id}`;

  let updatedVendorLedger = deduplicateVendorLedger(currentVendorLedger).filter(e => {
    if (e.type !== 'opening_balance') return true;
    const isForThisVendor =
      (e.vendorId && matchedVendorIds.has(e.vendorId)) ||
      (vNameNorm && e.vendorName && normalizeEntityName(e.vendorName) === vNameNorm);
    if (!isForThisVendor) return true;
    if (normalizedOb !== 0 && e.id === canonicalVId) return false; // replaced below
    deletedVendorLedgerIds.push(e.id);
    return false;
  });

  if (normalizedOb !== 0) {
    const vCredit = normalizedOb > 0 ? normalizedOb : 0;
    const vDebit = normalizedOb < 0 ? Math.abs(normalizedOb) : 0;
    const vOpenEntry: VendorLedgerEntry = {
      id: canonicalVId,
      vendorId: savedVendor.id,
      vendorName: savedVendor.businessName,
      date: openDate,
      type: 'opening_balance',
      entryCode: 'Opening',
      description: normalizedOb < 0
        ? 'Opening Balance (Initial Amount Vendor Owes Us)'
        : 'Opening Balance (Initial Amount We Owe)',
      debit: vDebit,
      credit: vCredit,
      amount: normalizedOb,
      createdAt: savedVendor.createdAt || nowIso,
      updatedAt: nowIso,
    };
    updatedVendorLedger = [vOpenEntry, ...updatedVendorLedger];
  }

  // Sync linked Customer & Customer Opening Balance ledger entry if counterparty exists
  let updatedCustomers = currentCustomers;
  let updatedCustomerLedger = currentCustomerLedger;
  const deletedCustomerLedgerIds: string[] = [];
  let syncedCustomer: Customer | undefined = undefined;

  if (matchedCustomer) {
    const mirroredCustOb = normalizedOb === 0 ? 0 : -normalizedOb;
    syncedCustomer = {
      ...matchedCustomer,
      openingBalance: mirroredCustOb,
      openingBalanceDate: openDate,
      linkedVendorId: savedVendor.id,
      updatedAt: nowIso,
    };
    updatedCustomers = currentCustomers.map(c => (c.id === syncedCustomer!.id ? syncedCustomer! : c));

    const cNameNorm = normalizeEntityName(syncedCustomer.name);
    const matchedCustIds = new Set<string>([syncedCustomer.id, savedVendor.id]);
    const canonicalCId = `CLE-OPEN-${syncedCustomer.id}`;

    updatedCustomerLedger = deduplicateCustomerLedger(currentCustomerLedger).filter(e => {
      if (e.type !== 'opening_balance') return true;
      const isForThisCust =
        (e.customerId && matchedCustIds.has(e.customerId)) ||
        (cNameNorm && e.customerName && normalizeEntityName(e.customerName) === cNameNorm) ||
        (vNameNorm && e.customerName && normalizeEntityName(e.customerName) === vNameNorm);
      if (!isForThisCust) return true;
      if (mirroredCustOb !== 0 && e.id === canonicalCId) return false; // replaced below
      deletedCustomerLedgerIds.push(e.id);
      return false;
    });

    if (mirroredCustOb !== 0) {
      const cDebit = mirroredCustOb > 0 ? mirroredCustOb : 0;
      const cCredit = mirroredCustOb < 0 ? Math.abs(mirroredCustOb) : 0;
      const cOpenEntry: CustomerLedgerEntry = {
        id: canonicalCId,
        customerId: syncedCustomer.id,
        customerName: syncedCustomer.name,
        date: openDate,
        type: 'opening_balance',
        entryCode: 'Opening Bal',
        description: `Opening balance brought forward (${cDebit > 0 ? 'Vendor Owes Us' : 'We Owe Vendor'})`,
        debit: cDebit,
        credit: cCredit,
        amount: mirroredCustOb,
        createdAt: syncedCustomer.createdAt || nowIso,
        updatedAt: nowIso,
      };
      updatedCustomerLedger = [cOpenEntry, ...updatedCustomerLedger];
    }

    saveStoredCustomers(updatedCustomers);
    saveStoredCustomerLedger(updatedCustomerLedger);
  }

  saveStoredVendors(updatedVendors);
  saveStoredVendorLedgerEntries(updatedVendorLedger);
  flushPendingStorageWrites();

  return {
    updatedVendors,
    updatedVendorLedger,
    updatedCustomers,
    updatedCustomerLedger,
    deletedVendorLedgerIds,
    deletedCustomerLedgerIds,
    savedVendor,
    syncedCustomer,
  };
}

/**
 * Saves a Customer/Company profile and synchronizes its canonical opening balance (amount, sign, date, time)
 * to customer_ledger and any linked/matching Vendor account + vendor_ledger.
 */
export function saveCustomerAndSyncCounterparty(
  customerData: Partial<Customer>,
  currentCustomers: Customer[],
  currentCustomerLedger: CustomerLedgerEntry[],
  currentVendors: Vendor[],
  currentVendorLedger: VendorLedgerEntry[]
): {
  updatedCustomers: Customer[];
  updatedCustomerLedger: CustomerLedgerEntry[];
  updatedVendors: Vendor[];
  updatedVendorLedger: VendorLedgerEntry[];
  deletedCustomerLedgerIds: string[];
  deletedVendorLedgerIds: string[];
  savedCustomer: Customer;
  syncedVendor?: Vendor;
} {
  const nowIso = new Date().toISOString();
  const baseCustomers = saveCustomer(customerData, currentCustomers);
  const targetId = customerData.id || baseCustomers[0]?.id;
  const savedCustomerRaw = baseCustomers.find(c => c.id === targetId) || baseCustomers[0];

  const matchedVendor = findMatchingVendorForCustomer(savedCustomerRaw, currentVendors);
  const normalizedOb = Number(savedCustomerRaw.openingBalance) || 0;
  const openDate = savedCustomerRaw.openingBalanceDate || savedCustomerRaw.createdAt || nowIso;

  const savedCustomer: Customer = {
    ...savedCustomerRaw,
    openingBalance: normalizedOb,
    openingBalanceDate: openDate,
    linkedVendorId: matchedVendor ? matchedVendor.id : savedCustomerRaw.linkedVendorId,
    updatedAt: nowIso,
  };

  const updatedCustomers = baseCustomers.map(c => (c.id === savedCustomer.id ? savedCustomer : c));

  const cNameNorm = normalizeEntityName(savedCustomer.name);
  const matchedCustIds = new Set<string>([savedCustomer.id]);
  if (savedCustomer.linkedVendorId) matchedCustIds.add(savedCustomer.linkedVendorId);
  if (matchedVendor?.id) matchedCustIds.add(matchedVendor.id);

  const deletedCustomerLedgerIds: string[] = [];
  const canonicalCId = `CLE-OPEN-${savedCustomer.id}`;

  let updatedCustomerLedger = deduplicateCustomerLedger(currentCustomerLedger).filter(e => {
    if (e.type !== 'opening_balance') return true;
    const isForThisCust =
      (e.customerId && matchedCustIds.has(e.customerId)) ||
      (cNameNorm && e.customerName && normalizeEntityName(e.customerName) === cNameNorm);
    if (!isForThisCust) return true;
    if (normalizedOb !== 0 && e.id === canonicalCId) return false;
    deletedCustomerLedgerIds.push(e.id);
    return false;
  });

  if (normalizedOb !== 0) {
    const cDebit = normalizedOb > 0 ? normalizedOb : 0;
    const cCredit = normalizedOb < 0 ? Math.abs(normalizedOb) : 0;
    const cOpenEntry: CustomerLedgerEntry = {
      id: canonicalCId,
      customerId: savedCustomer.id,
      customerName: savedCustomer.name,
      date: openDate,
      type: 'opening_balance',
      entryCode: 'Opening Bal',
      description: matchedVendor
        ? `Opening balance brought forward (${cDebit > 0 ? 'Vendor Owes Us' : 'We Owe Vendor'})`
        : 'Opening balance brought forward',
      debit: cDebit,
      credit: cCredit,
      amount: normalizedOb,
      createdAt: savedCustomer.createdAt || nowIso,
      updatedAt: nowIso,
    };
    updatedCustomerLedger = [cOpenEntry, ...updatedCustomerLedger];
  }

  let updatedVendors = currentVendors;
  let updatedVendorLedger = currentVendorLedger;
  const deletedVendorLedgerIds: string[] = [];
  let syncedVendor: Vendor | undefined = undefined;

  if (matchedVendor) {
    const mirroredVendOb = normalizedOb === 0 ? 0 : -normalizedOb;
    syncedVendor = {
      ...matchedVendor,
      openingBalance: mirroredVendOb,
      openingBalanceDate: openDate,
      linkedCustomerId: savedCustomer.id,
      updatedAt: nowIso,
    };
    updatedVendors = currentVendors.map(v => (v.id === syncedVendor!.id ? syncedVendor! : v));

    const vNameNorm = normalizeEntityName(syncedVendor.businessName);
    const matchedVendIds = new Set<string>([syncedVendor.id, savedCustomer.id]);
    const canonicalVId = `VLE-OPEN-${syncedVendor.id}`;

    updatedVendorLedger = deduplicateVendorLedger(currentVendorLedger).filter(e => {
      if (e.type !== 'opening_balance') return true;
      const isForThisVend =
        (e.vendorId && matchedVendIds.has(e.vendorId)) ||
        (vNameNorm && e.vendorName && normalizeEntityName(e.vendorName) === vNameNorm) ||
        (cNameNorm && e.vendorName && normalizeEntityName(e.vendorName) === cNameNorm);
      if (!isForThisVend) return true;
      if (mirroredVendOb !== 0 && e.id === canonicalVId) return false;
      deletedVendorLedgerIds.push(e.id);
      return false;
    });

    if (mirroredVendOb !== 0) {
      const vCredit = mirroredVendOb > 0 ? mirroredVendOb : 0;
      const vDebit = mirroredVendOb < 0 ? Math.abs(mirroredVendOb) : 0;
      const vOpenEntry: VendorLedgerEntry = {
        id: canonicalVId,
        vendorId: syncedVendor.id,
        vendorName: syncedVendor.businessName,
        date: openDate,
        type: 'opening_balance',
        entryCode: 'Opening',
        description: mirroredVendOb < 0
          ? 'Opening Balance (Initial Amount Vendor Owes Us)'
          : 'Opening Balance (Initial Amount We Owe)',
        debit: vDebit,
        credit: vCredit,
        amount: mirroredVendOb,
        createdAt: syncedVendor.createdAt || nowIso,
        updatedAt: nowIso,
      };
      updatedVendorLedger = [vOpenEntry, ...updatedVendorLedger];
    }

    saveStoredVendors(updatedVendors);
    saveStoredVendorLedgerEntries(updatedVendorLedger);
  }

  saveStoredCustomers(updatedCustomers);
  saveStoredCustomerLedger(updatedCustomerLedger);
  flushPendingStorageWrites();

  return {
    updatedCustomers,
    updatedCustomerLedger,
    updatedVendors,
    updatedVendorLedger,
    deletedCustomerLedgerIds,
    deletedVendorLedgerIds,
    savedCustomer,
    syncedVendor,
  };
}

/**
 * Voids/Archives a customer account instead of hard deleting (preserves ledger & historical sales).
 */
export function voidCustomer(
  customerId: string,
  voidReason: string = 'Customer account archived / voided',
  voidedBy: string = 'Admin',
  currentCustomers: Customer[],
  currentLedger: CustomerLedgerEntry[]
): {
  updatedCustomers: Customer[];
  updatedLedger: CustomerLedgerEntry[];
  auditLogEntry?: SystemAuditLog;
} {
  const target = currentCustomers.find(c => c.id === customerId);
  const now = new Date().toISOString();
  const updatedCustomers = currentCustomers.map(c =>
    c.id === customerId
      ? { ...c, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : c
  );

  saveStoredCustomers(updatedCustomers);
  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'customer',
    entityId: customerId,
    referenceNumber: customerId,
    partyName: target?.name || customerId,
    reason: voidReason,
    performedBy: voidedBy,
    summary: `Archived/Voided customer account "${target?.name || customerId}"`,
  });

  return {
    updatedCustomers,
    updatedLedger: currentLedger,
    auditLogEntry,
  };
}

export function deleteCustomer(
  customerId: string,
  currentCustomers: Customer[],
  currentSales: Sale[],
  currentLedger: CustomerLedgerEntry[],
  voidReason: string = 'Customer account archived / voided',
  voidedBy: string = 'Admin'
): {
  updatedCustomers: Customer[];
  updatedLedger: CustomerLedgerEntry[];
  auditLogEntry?: SystemAuditLog;
} {
  return voidCustomer(customerId, voidReason, voidedBy, currentCustomers, currentLedger);
}


export const INITIAL_VENDORS: Vendor[] = [];

export const INITIAL_PURCHASES: Purchase[] = [];

export const INITIAL_LEDGER_ENTRIES: VendorLedgerEntry[] = [];

// ----------------------------------------------------
// VENDOR GETTERS & SETTERS
// ----------------------------------------------------

export function getStoredVendors(): Vendor[] {
  try {
    const raw = localStorage.getItem(VENDORS_KEY);
    if (!raw) {
      saveStoredVendors(INITIAL_VENDORS);
      return INITIAL_VENDORS;
    }
    return JSON.parse(raw);
  } catch (err) {
    return INITIAL_VENDORS;
  }
}

export function saveStoredVendors(vendors: Vendor[]): void {
  debouncedLocalStorageSet(VENDORS_KEY, vendors);
}

export function getStoredPurchases(): Purchase[] {
  try {
    const raw = localStorage.getItem(PURCHASES_KEY);
    const returnsRaw = localStorage.getItem(VENDOR_RETURNS_KEY);
    const returns: VendorReturn[] = returnsRaw ? JSON.parse(returnsRaw) : INITIAL_VENDOR_RETURNS;
    const poRaw = localStorage.getItem(PURCHASE_ORDERS_KEY);
    const purchaseOrders: PurchaseOrder[] = poRaw ? JSON.parse(poRaw) : getInitialPurchaseOrdersSeed();

    let purchases: Purchase[] = raw ? JSON.parse(raw) : INITIAL_PURCHASES;
    purchases = syncPurchasesWithReturns(purchases, returns);
    purchases = syncPurchasesWithCompletedPOs(purchases, purchaseOrders);
    
    saveStoredPurchases(purchases);
    return purchases;
  } catch (err) {
    return INITIAL_PURCHASES;
  }
}

export function saveStoredPurchases(purchases: Purchase[]): void {
  debouncedLocalStorageSet(PURCHASES_KEY, purchases);
}

export function deduplicateVendorLedger(entries: VendorLedgerEntry[]): VendorLedgerEntry[] {
  if (!entries || !Array.isArray(entries)) return [];
  const seenIds = new Set<string>();
  const seenSyncPayKeys = new Set<string>();
  const seenPaymentKeys = new Set<string>();
  const result: VendorLedgerEntry[] = [];

  for (const e of entries) {
    if (!e || !e.id) continue;
    if (seenIds.has(e.id)) continue;

    const isPayment = e.type === 'cash_sent' || (e.type as string) === 'debit';
    const ref = (e.referenceId || e.billNumber || '').trim().toLowerCase();
    const amt = Number(e.amount ?? e.debit ?? 0);
    const tsMs = new Date(e.createdAt || e.date || '').getTime();
    const tsBucket = !isNaN(tsMs) && tsMs > 0 ? String(Math.floor(tsMs / 5000)) : (e.createdAt || e.date || '');

    let syncPayKey = '';
    if (isPayment && amt > 0 && e.id.startsWith('vleg-pay-') && ref) {
      syncPayKey = `vleg-pay:${e.vendorId}:${ref}:${amt}`;
    }

    let paymentKey = '';
    if (isPayment && amt > 0 && !e.id.startsWith('vleg-pay-') && !e.id.startsWith('VLE-')) {
      if (ref) {
        paymentKey = `vendor-pay:${e.vendorId}:${ref}:${amt}:${tsBucket}`;
      } else {
        const descKey = (e.description || e.entryCode || '').trim().toLowerCase();
        paymentKey = `vendor-pay:${e.vendorId}:noref:${amt}:${tsBucket}:${descKey}`;
      }
    }

    if ((syncPayKey && seenSyncPayKeys.has(syncPayKey)) || (paymentKey && seenPaymentKeys.has(paymentKey))) {
      continue;
    }

    seenIds.add(e.id);
    if (syncPayKey) seenSyncPayKeys.add(syncPayKey);
    if (paymentKey) seenPaymentKeys.add(paymentKey);
    result.push(e);
  }
  return result;
}

export function getStoredVendorLedger(): VendorLedgerEntry[] {
  try {
    const raw = localStorage.getItem(VENDOR_LEDGER_KEY);
    if (!raw) {
      saveStoredVendorLedger(INITIAL_LEDGER_ENTRIES);
      return INITIAL_LEDGER_ENTRIES;
    }
    const parsed: VendorLedgerEntry[] = JSON.parse(raw);
    const deduplicated = deduplicateVendorLedger(parsed);
    return deduplicated.sort((a, b) => {
      const tA = new Date(a.date || a.createdAt).getTime();
      const tB = new Date(b.date || b.createdAt).getTime();
      return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
    });
  } catch (err) {
    return INITIAL_LEDGER_ENTRIES;
  }
}

export const getStoredVendorLedgerEntries = getStoredVendorLedger;

export function saveStoredVendorLedger(entries: VendorLedgerEntry[]): void {
  const clean = deduplicateVendorLedger(entries);
  debouncedLocalStorageSet(VENDOR_LEDGER_KEY, clean);
}

export const saveStoredVendorLedgerEntries = saveStoredVendorLedger;

/**
 * Calculates current net balance that we owe to a vendor in PKR:
 * Balance We Owe =
 *   Opening Balance (Credit if positive, Debit if negative)
 * + Total Purchases (Credit - increases what we owe)
 * - Payments Made / Cash Sent to Vendor (Debit - decreases what we owe)
 * + Cash Received / Refunds from Vendor (Credit - increases what we owe or reduces overpayment)
 * - Sales made to Vendor from us (Debit - decreases what we owe / offsets purchases)
 */
export function calculateVendorBalance(
  vendorId: string,
  vendors: Vendor[],
  purchases: Purchase[],
  sales: Sale[],
  ledgerEntries: VendorLedgerEntry[],
  vendorName?: string,
  customers?: Customer[],
  customerLedger?: CustomerLedgerEntry[]
): number {
  const vendor = vendors.find(v => 
    v.id === vendorId || 
    (vendorName && v.businessName && v.businessName.trim().toLowerCase() === vendorName.trim().toLowerCase())
  );
  const vNameLower = (vendor?.businessName || vendorName)?.trim().toLowerCase();
  const vId = vendor?.id || vendorId;

  if (!vId && !vNameLower) return 0;

  const allCusts = (customers && customers.length > 0) ? customers : getStoredCustomers();
  const allCustLedger = (customerLedger && customerLedger.length > 0) ? customerLedger : getStoredCustomerLedger();
  const matchingCustomer = findMatchingCustomerForVendor(vendor || ({ id: vId, businessName: vendorName || '' } as any), allCusts);

  const matchedVendorIds = new Set<string>();
  if (vId) matchedVendorIds.add(vId);
  if (vendor?.linkedCustomerId) matchedVendorIds.add(vendor.linkedCustomerId);
  if (matchingCustomer?.id) matchedVendorIds.add(matchingCustomer.id);
  if (matchingCustomer?.linkedVendorId) matchedVendorIds.add(matchingCustomer.linkedVendorId);

  const matchedCustomerIds = new Set<string>();
  if (matchingCustomer?.id) matchedCustomerIds.add(matchingCustomer.id);
  if (vendor?.linkedCustomerId) matchedCustomerIds.add(vendor.linkedCustomerId);
  if (vId && vId.startsWith('cust-')) matchedCustomerIds.add(vId);

  const vNameNorm = normalizeEntityName(vendor?.businessName || vendorName);
  const cNameNorm = matchingCustomer ? normalizeEntityName(matchingCustomer.name) : vNameNorm;

  // Check if an explicit opening balance entry exists in ledgerEntries (deduplicated, active non-voided)
  const vendorEntries = deduplicateVendorLedger(ledgerEntries).filter(e => 
    !e.isVoided && !e.isReversal && (
      (e.vendorId && matchedVendorIds.has(e.vendorId)) || 
      (vNameNorm && e.vendorName && (normalizeEntityName(e.vendorName) === vNameNorm || (cNameNorm && normalizeEntityName(e.vendorName) === cNameNorm)))
    )
  );

  // Direct customer ledger entries for this counterparty (needed for return refund suppression & sales offset, active non-voided)
  const custEntries = deduplicateCustomerLedger(allCustLedger).filter(e => {
    if (e.isVoided || e.isReversal) return false;
    if (e.customerId && matchedCustomerIds.has(e.customerId)) return true;
    const eCustNorm = normalizeEntityName(e.customerName);
    if (eCustNorm && (eCustNorm === vNameNorm || eCustNorm === cNameNorm)) return true;
    return false;
  });
  const allCustReturns = getStoredCustomerReturns().filter(r => !r.isVoided && !r.isReversal);

  let openEntryChosen: VendorLedgerEntry | null = null;
  let openEntryTime = -1;
  let ledgerDebits = 0;
  let ledgerCredits = 0;

  for (const entry of vendorEntries) {
    const eType = (entry.type as string) === 'credit' ? 'purchase' : ((entry.type as string) === 'debit' ? 'cash_sent' : entry.type);
    if (eType === 'opening_balance') {
      const isCanonical = Boolean(entry.id?.startsWith('VLE-OPEN-'));
      const ts = parseDateTimestamp(entry.updatedAt || entry.createdAt || entry.date || '');
      const prevCanonical = Boolean(openEntryChosen?.id?.startsWith('VLE-OPEN-'));
      if (!openEntryChosen || (isCanonical && !prevCanonical) || (isCanonical === prevCanonical && ts >= openEntryTime)) {
        openEntryChosen = entry;
        openEntryTime = ts;
      }
    } else if (eType === 'cash_sent') {
      if (shouldSuppressCustomerReturnCashRefundEntry(entry, allCustReturns, sales, custEntries, vendorEntries)) {
        continue;
      }
      ledgerDebits = addFinancial(ledgerDebits, entry.amount ?? entry.debit ?? 0);
    } else if (eType === 'cash_received') {
      ledgerCredits = addFinancial(ledgerCredits, entry.amount ?? entry.credit ?? 0);
    } else if (eType === 'adjustment') {
      ledgerDebits = addFinancial(ledgerDebits, entry.debit ?? (entry.amount < 0 ? Math.abs(entry.amount) : 0));
      ledgerCredits = addFinancial(ledgerCredits, entry.credit ?? (entry.amount > 0 ? entry.amount : 0));
    } else if (eType === 'purchase') {
      // If purchase is already in purchases array, skip to avoid double counting
      const alreadyInPurchases = purchases.some(p => 
        p.id === entry.id || 
        p.id === entry.referenceId || 
        (entry.referenceId && (p.poId === entry.referenceId || p.id === `PUR-${entry.referenceId.replace(/^PO-/, '')}`)) ||
        (entry.billNumber && p.billNumber && p.billNumber.trim().toLowerCase() === entry.billNumber.trim().toLowerCase())
      );
      if (!alreadyInPurchases) {
        ledgerCredits = addFinancial(ledgerCredits, entry.credit ?? entry.amount ?? 0);
        ledgerDebits = addFinancial(ledgerDebits, entry.debit ?? 0);
      }
    }
  }

  // Ensure historical/standalone vendor returns settled in cash/bank don't leave residual balance if pay entry was omitted
  const allVendorReturns = getStoredVendorReturns().filter(vr => !vr.isVoided && !vr.isReversal);
  for (const vr of allVendorReturns) {
    if ((vr.vendorId && matchedVendorIds.has(vr.vendorId)) || (vNameNorm && vr.vendorName && normalizeEntityName(vr.vendorName) === vNameNorm)) {
      const isCash = vr.settlementMethod === 'cash_refund' || vr.settlementMethod === 'bank_refund' || (vr as any).settlementMethod === 'cash';
      if (isCash && (vr.totalAmount || 0) > 0) {
        const hasPayEntry = vendorEntries.some(ve => ve.id === `VLE-VR-PAY-${vr.id}` || (ve.referenceId === vr.id && (ve.type === 'cash_received' || ve.credit === vr.totalAmount)));
        if (!hasPayEntry) {
          ledgerCredits = addFinancial(ledgerCredits, vr.totalAmount);
        }
      }
    }
  }

  let openBalFromLedger: number | null = null;
  if (openEntryChosen) {
    const c = safeFinancialNumber(openEntryChosen.credit) || (Number(openEntryChosen.amount) > 0 ? safeFinancialNumber(openEntryChosen.amount) : 0);
    const d = safeFinancialNumber(openEntryChosen.debit) || (Number(openEntryChosen.amount) < 0 ? Math.abs(safeFinancialNumber(openEntryChosen.amount)) : 0);
    openBalFromLedger = subtractFinancial(c, d);
  }

  const effectiveOpeningBalance = openBalFromLedger !== null ? openBalFromLedger : safeFinancialNumber(vendor?.openingBalance, 0);
  let balance = effectiveOpeningBalance;

  // 1. Add purchases from vendor (Credit - increases what we owe)
  const vendorPurchases = purchases.filter(p => {
    if (p.isVoided || p.isReversal) return false;
    if (p.vendorId && matchedVendorIds.has(p.vendorId)) return true;
    if (p.customerId && matchedCustomerIds.has(p.customerId)) return true;
    const pVendNorm = normalizeEntityName(p.vendorName);
    if (pVendNorm && (pVendNorm === vNameNorm || pVendNorm === cNameNorm)) return true;
    return false;
  });
  let totalPurchasesCashPaid = 0;
  for (const pur of vendorPurchases) {
    balance = addFinancial(balance, pur.totalAmount || 0);
    const directForThisPur = vendorEntries
      .filter(e => (e.referenceId === pur.id || e.billNumber === pur.billNumber) && (e.type === 'cash_sent' || (e.type as string) === 'debit'))
      .reduce((acc, e) => addFinancial(acc, e.amount ?? e.debit ?? 0), 0);
    const checkoutCash = Math.max(0, subtractFinancial(pur.amountPaid || 0, directForThisPur));
    totalPurchasesCashPaid = addFinancial(totalPurchasesCashPaid, checkoutCash);
  }

  // 2. Add net ledger credits - debits, and subtract checkout cash
  balance = addFinancial(balance, ledgerCredits, -ledgerDebits, -totalPurchasesCashPaid);

  // 3. Subtract sales made to this vendor from us (sales offset what we owe)
  // and add back any payments received on those sales (payments received restore what we owe or settle the offset)
  // Supports both isVendorSale and regular sales to the matched customer account
  const vendorSales = sales.filter(s => {
    if (s.isVoided || s.isReversal) return false;
    if (s.vendorId && matchedVendorIds.has(s.vendorId)) return true;
    if (s.isVendorSale && s.customerId && (matchedVendorIds.has(s.customerId) || matchedCustomerIds.has(s.customerId))) return true;
    if (s.customerId && matchedCustomerIds.has(s.customerId)) return true;
    const sVendNorm = normalizeEntityName(s.vendorName);
    if (sVendNorm && (sVendNorm === vNameNorm || sVendNorm === cNameNorm)) return true;
    const sCustNorm = normalizeEntityName(s.customerName);
    if (sCustNorm && (sCustNorm === vNameNorm || sCustNorm === cNameNorm)) return true;
    return false;
  });

  for (const sale of vendorSales) {
    balance = subtractFinancial(balance, sale.totalAmount || 0);

    // Direct cash received entries recorded in vendor ledger for this sale are already counted in ledgerCredits
    const directCashReceivedVend = vendorEntries
      .filter(e => (e.referenceId === sale.id || e.billNumber === sale.id) && (e.type === 'cash_received' || (e.type as string) === 'credit'))
      .reduce((acc, e) => addFinancial(acc, e.amount ?? e.credit ?? 0), 0);

    // Direct payments in customer ledger for this sale
    const directCashReceivedCust = custEntries
      .filter(e => (e.referenceId === sale.id || e.billNumber === sale.id) && e.type === 'payment_received' && !e.id?.startsWith('CLE-CR-') && !e.id?.startsWith('CLE-VR-'))
      .reduce((acc, e) => addFinancial(acc, e.amount ?? e.credit ?? 0), 0);

    const directCashReceived = addFinancial(directCashReceivedVend, directCashReceivedCust);

    // Any checkout cash received or invoice payment not yet in vendorEntries as cash_received
    const netSaleReceived = Math.max(0, subtractFinancial(sale.amountReceived || 0, sale.changeGiven || 0));
    const amountReceivedAtCheckout = Math.max(0, subtractFinancial(netSaleReceived, directCashReceived));
    if (amountReceivedAtCheckout > 0) {
      balance = addFinancial(balance, amountReceivedAtCheckout);
    }
    // Also add the customer payment received recorded in customer ledger
    if (directCashReceivedCust > 0) {
      balance = addFinancial(balance, directCashReceivedCust);
    }
  }

  // 4. Any standalone customer payments received (not tied to a specific sale already processed above, excluding synthetic return entries)
  const standaloneCustPayments = custEntries.filter(e => 
    e.type === 'payment_received' && 
    !e.id?.startsWith('CLE-CR-') &&
    !e.id?.startsWith('CLE-VR-') &&
    (!e.referenceId || !vendorSales.some(s => s.id === e.referenceId))
  );
  for (const pay of standaloneCustPayments) {
    const inVend = vendorEntries.some(ve => ve.id === pay.id || (pay.billNumber && ve.billNumber === pay.billNumber));
    if (!inVend) {
      balance = addFinancial(balance, pay.amount ?? pay.credit ?? 0);
    }
  }

  // 5. Ensure all counterparty Customer Sales Returns (Credit Note & Cash Refund Paid) are both reflected in Vendor balance
  for (const cr of allCustReturns) {
    const crCustNorm = normalizeEntityName(cr.customerName);
    const matchesCounterparty =
      (cr.saleId && vendorSales.some(s => s.id === cr.saleId)) ||
      (cr.customerId && (matchedCustomerIds.has(cr.customerId) || matchedVendorIds.has(cr.customerId))) ||
      (crCustNorm && (crCustNorm === vNameNorm || (cNameNorm && crCustNorm === cNameNorm)));
    if (!matchesCounterparty) continue;

    const refundAmt = Number(cr.totalRefundAmount) || 0;
    if (refundAmt <= 0) continue;

    const hasCreditNoteInVend = vendorEntries.some(ve =>
      ve.id === `VLE-CR-${cr.id}` ||
      (ve.referenceId === cr.id && !ve.id?.includes('PAY') && (Number(ve.credit ?? 0) === refundAmt || ve.type === 'adjustment'))
    );
    if (!hasCreditNoteInVend) {
      balance = addFinancial(balance, refundAmt);
    }

    const isCash = cr.refundMethod === 'cash_refund' || cr.refundMethod === 'bank_refund' || (cr as any).refundMethod === 'cash';
    if (isCash && !isUnpaidCreditSaleForReturn(cr, sales, custEntries, vendorEntries)) {
      const hasPayInVend = vendorEntries.some(ve =>
        ve.id === `VLE-CR-PAY-${cr.id}` ||
        (ve.referenceId === cr.id && (ve.id?.includes('PAY') || ve.type === 'cash_sent') && Number(ve.debit ?? ve.amount ?? 0) === refundAmt)
      );
      if (!hasPayInVend) {
        balance = subtractFinancial(balance, refundAmt);
      }
    }
  }

  return roundCurrency(balance);
}

/**
 * Unified Chronological Ledger Entry Item with Computed Running Balance
 */
export interface ComputedLedgerRow {
  id: string;
  sourceType: 'opening_balance' | 'cash_sent' | 'cash_received' | 'purchase' | 'sale' | 'adjustment';
  date: string;
  entryCode: string; // e.g. "Cash", "SF-9842", "INV-1001"
  billNumber?: string;
  referenceId?: string;
  description: string;
  debit: number; // Reduces balance we owe (Cash Sent, Sale to Vendor)
  credit: number; // Increases balance we owe (Purchases, Cash Received)
  runningBalance: number; // Balance we owe after this transaction
  paymentMethod?: string;
  rawObject?: VendorLedgerEntry | Purchase | Sale | CustomerLedgerEntry;
}

/**
 * Generates the complete, sorted statement ledger for a vendor with running balances.
 * Seamlessly integrates counterparty sales and customer payments with calendar-date sorting.
 */
export function getVendorFullLedger(
  vendorId: string,
  vendors: Vendor[],
  purchases: Purchase[],
  sales: Sale[],
  ledgerEntries: VendorLedgerEntry[],
  customers?: Customer[],
  customerLedger?: CustomerLedgerEntry[]
): ComputedLedgerRow[] {
  const vendor = vendors.find(v => v.id === vendorId || (v.businessName && v.businessName.toLowerCase() === vendorId.toLowerCase()));
  if (!vendor) return [];
  const vNameLower = vendor.businessName?.trim().toLowerCase();

  const allCusts = (customers && customers.length > 0) ? customers : getStoredCustomers();
  const allCustLedger = (customerLedger && customerLedger.length > 0) ? customerLedger : getStoredCustomerLedger();
  const matchingCustomer = findMatchingCustomerForVendor(vendor, allCusts);

  const matchedVendorIds = new Set<string>();
  if (vendor.id) matchedVendorIds.add(vendor.id);
  if (vendor.linkedCustomerId) matchedVendorIds.add(vendor.linkedCustomerId);
  if (matchingCustomer?.id) matchedVendorIds.add(matchingCustomer.id);
  if (matchingCustomer?.linkedVendorId) matchedVendorIds.add(matchingCustomer.linkedVendorId);

  const matchedCustomerIds = new Set<string>();
  if (matchingCustomer?.id) matchedCustomerIds.add(matchingCustomer.id);
  if (vendor.linkedCustomerId) matchedCustomerIds.add(vendor.linkedCustomerId);

  const vNameNorm = normalizeEntityName(vendor.businessName);
  const cNameNorm = matchingCustomer ? normalizeEntityName(matchingCustomer.name) : vNameNorm;

  const rawRows: {
    id: string;
    sourceType: 'opening_balance' | 'cash_sent' | 'cash_received' | 'purchase' | 'sale' | 'adjustment';
    date: string;
    entryCode: string;
    billNumber?: string;
    referenceId?: string;
    description: string;
    debit: number;
    credit: number;
    paymentMethod?: string;
    rawObject?: any;
  }[] = [];

  const vEntries = deduplicateVendorLedger(ledgerEntries).filter(e => 
    !e.isVoided && !e.isReversal && (
      (e.vendorId && matchedVendorIds.has(e.vendorId)) || 
      (vNameNorm && e.vendorName && (normalizeEntityName(e.vendorName) === vNameNorm || (cNameNorm && normalizeEntityName(e.vendorName) === cNameNorm)))
    )
  );

  // 1. Opening Balance row
  const vOpenEntries = vEntries.filter(e => e.type === 'opening_balance');
  const openEntry = vOpenEntries.find(e => e.id?.startsWith('VLE-OPEN-')) || vOpenEntries[0];
  let openDebit = 0;
  let openCredit = 0;
  let openDate = vendor.openingBalanceDate || vendor.createdAt || new Date(Date.now() - 365 * 86400000).toISOString();

  if (openEntry) {
    openDebit = Number(openEntry.debit) || (Number(openEntry.amount) < 0 ? Math.abs(Number(openEntry.amount)) : 0);
    openCredit = Number(openEntry.credit) || (Number(openEntry.amount) > 0 ? Number(openEntry.amount) : 0);
    openDate = openEntry.date || openEntry.createdAt || openDate;
  } else {
    const rawOpening = Number(vendor.openingBalance) || 0;
    if (rawOpening > 0) openCredit = rawOpening;
    else if (rawOpening < 0) openDebit = Math.abs(rawOpening);
  }

  if (openDebit > 0 || openCredit > 0) {
    rawRows.push({
      id: openEntry?.id || `open-${vendor.id}`,
      sourceType: 'opening_balance',
      date: openDate,
      entryCode: openEntry?.entryCode || 'Opening',
      description: openEntry?.description || (openDebit > 0 ? 'Opening Balance (Initial Amount Vendor Owes Us)' : 'Opening Balance (Initial Amount We Owe)'),
      debit: openDebit,
      credit: openCredit,
      rawObject: openEntry || vendor,
    });
  }

  // 2. Purchases from Vendor (Increase what we owe -> Credit)
  const vPurchases = purchases.filter(p => 
    !p.isVoided && !p.isReversal && (
      (p.vendorId && matchedVendorIds.has(p.vendorId)) || 
      (p.customerId && matchedCustomerIds.has(p.customerId)) ||
      (vNameNorm && p.vendorName && (normalizeEntityName(p.vendorName) === vNameNorm || (cNameNorm && normalizeEntityName(p.vendorName) === cNameNorm)))
    )
  );
  for (const pur of vPurchases) {
    const itemsSummary = pur.items?.map(it => `${it.productName} (${it.quantity})`).join(', ') || '';
    rawRows.push({
      id: pur.id,
      sourceType: 'purchase',
      date: pur.date || pur.createdAt || new Date().toISOString(),
      entryCode: pur.billNumber ? `Bill #${pur.billNumber}` : pur.id,
      billNumber: pur.billNumber || pur.id,
      referenceId: pur.id,
      description: `Purchase Bill #${pur.billNumber || pur.id} • ${pur.items?.length || 0} items (${itemsSummary})${pur.notes ? ` • ${pur.notes}` : ''}`,
      debit: 0,
      credit: Number(pur.totalAmount) || 0,
      rawObject: pur,
    });

    // Check if initial checkout payment was made and not already recorded as a standalone ledger entry
    const directCashPaid = vEntries
      .filter(e => (e.referenceId === pur.id || e.id === `CSH-PUR-${pur.id}` || (pur.billNumber && e.billNumber === pur.billNumber)) && (e.type === 'cash_sent' || (e.type as string) === 'debit'))
      .reduce((acc, e) => acc + (Number(e.amount ?? e.debit) || 0), 0);
    const amountPaidAtCheckout = Math.max(0, (Number(pur.amountPaid) || 0) - directCashPaid);
    if (amountPaidAtCheckout > 0) {
      const purDate = pur.date || pur.createdAt || new Date().toISOString();
      const baseMs = parseDateTimestamp(purDate);
      const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : purDate;
      rawRows.push({
        id: `pur-pay-${pur.id}`,
        sourceType: 'cash_sent',
        date: payDate,
        entryCode: 'Cash Paid',
        billNumber: pur.billNumber || pur.id,
        referenceId: pur.id,
        description: `Cash payment made for Bill #${pur.billNumber || pur.id} (Paid: ₨ ${amountPaidAtCheckout.toLocaleString()})`,
        debit: amountPaidAtCheckout,
        credit: 0,
        paymentMethod: 'Cash',
        rawObject: pur,
      });
    }
  }

  // Customer Ledger payments from this counterparty & Customer Returns (needed for suppression)
  const custEntries = deduplicateCustomerLedger(allCustLedger).filter(e => {
    if (e.isVoided || e.isReversal) return false;
    if (e.customerId && matchedCustomerIds.has(e.customerId)) return true;
    const eCustNorm = normalizeEntityName(e.customerName);
    if (eCustNorm && (eCustNorm === vNameNorm || eCustNorm === cNameNorm)) return true;
    return false;
  });
  const allCustReturnsForLedger = getStoredCustomerReturns().filter(r => !r.isVoided && !r.isReversal);

  // 3. Cash Entries, Adjustments & Purchase Entries (including pending 0-balance PO entries)
  const vEntriesWithoutOpen = vEntries.filter(e => e.type !== 'opening_balance');
  for (const entry of vEntriesWithoutOpen) {
    const eType = (entry.type as string) === 'credit' ? 'purchase' : ((entry.type as string) === 'debit' ? 'cash_sent' : entry.type);
    if (
      (eType === 'cash_sent' || entry.id?.startsWith('VLE-CR-PAY-')) &&
      shouldSuppressCustomerReturnCashRefundEntry(entry, allCustReturnsForLedger, sales, custEntries, vEntries)
    ) {
      continue;
    }
    if (eType === 'purchase') {
      const alreadyInRawRows = rawRows.some(r => 
        r.id === entry.id || 
        r.referenceId === entry.referenceId || 
        r.referenceId === entry.id ||
        r.id === entry.referenceId ||
        (entry.referenceId && r.rawObject && ((r.rawObject as any).poId === entry.referenceId || r.rawObject.id === entry.referenceId)) ||
        (entry.billNumber && r.billNumber && r.billNumber.trim().toLowerCase() === entry.billNumber.trim().toLowerCase())
      );
      if (alreadyInRawRows) {
        continue;
      }
    } else if (eType === 'cash_sent') {
      const debitAmt = Number(entry.amount ?? entry.debit ?? 0);
      const alreadyInRawRows = rawRows.some(r => 
        r.id === entry.id ||
        (entry.referenceId && r.id === `pur-pay-${entry.referenceId}` && r.debit === debitAmt) ||
        (entry.billNumber && r.billNumber === entry.billNumber && r.sourceType === 'cash_sent' && r.debit === debitAmt)
      );
      if (alreadyInRawRows) {
        continue;
      }
    }

    let debit = 0;
    let credit = 0;
    if (eType === 'cash_sent') {
      debit = Number(entry.amount ?? entry.debit ?? 0);
    } else if (eType === 'cash_received') {
      credit = Number(entry.amount ?? entry.credit ?? 0);
    } else if (eType === 'adjustment') {
      debit = Number(entry.debit ?? (entry.amount < 0 ? Math.abs(entry.amount) : 0));
      credit = Number(entry.credit ?? (entry.amount > 0 ? entry.amount : 0));
    } else if (eType === 'purchase') {
      debit = Number(entry.debit || 0);
      credit = Number(entry.credit ?? entry.amount ?? 0);
    } else {
      debit = Number(entry.debit || 0);
      credit = Number(entry.credit || 0);
    }

    rawRows.push({
      id: entry.id,
      sourceType: eType as any,
      date: entry.date || entry.createdAt || new Date().toISOString(),
      entryCode: entry.entryCode || (eType === 'cash_sent' ? 'Cash Sent' : (eType === 'cash_received' ? 'Cash Recv' : (eType === 'purchase' ? (credit === 0 ? 'PO (Pending)' : 'Purchase') : 'Adjustment'))),
      billNumber: entry.billNumber,
      referenceId: entry.referenceId || entry.id,
      description: entry.description || (eType === 'cash_sent' ? 'Cash payment sent' : (eType === 'cash_received' ? 'Cash payment received' : (eType === 'purchase' ? 'Purchase Order Cargo Received' : 'Balance adjustment'))),
      debit,
      credit,
      paymentMethod: entry.paymentMethod,
      rawObject: entry,
    });
  }

  // 4. Sales to this Counterparty / Vendor (Reduces what we owe -> Debit)
  // Both sales made via "Sale to Vendor" and sales to matched customer account
  const vSales = sales.filter(s => {
    if (s.isVoided || s.isReversal) return false;
    if (s.vendorId && matchedVendorIds.has(s.vendorId)) return true;
    if (s.isVendorSale && s.customerId && (matchedVendorIds.has(s.customerId) || matchedCustomerIds.has(s.customerId))) return true;
    if (s.customerId && matchedCustomerIds.has(s.customerId)) return true;
    const sVendNorm = normalizeEntityName(s.vendorName);
    if (sVendNorm && (sVendNorm === vNameNorm || sVendNorm === cNameNorm)) return true;
    const sCustNorm = normalizeEntityName(s.customerName);
    if (sCustNorm && (sCustNorm === vNameNorm || sCustNorm === cNameNorm)) return true;
    return false;
  });

  for (const sale of vSales) {
    const itemsSummary = sale.items?.map(it => `${it.productName} (${it.quantity})`).join(', ') || '';
    rawRows.push({
      id: sale.id,
      sourceType: 'sale',
      date: sale.date || sale.createdAt || new Date().toISOString(),
      entryCode: sale.id,
      billNumber: sale.id,
      referenceId: sale.id,
      description: `Sale / Invoice ${sale.id} to counterparty • ${sale.items?.length || 0} items (${itemsSummary})${sale.notes ? ` • ${sale.notes}` : ''}`,
      debit: Number(sale.totalAmount) || 0,
      credit: 0,
      rawObject: sale,
    });

    // Check if initial checkout payment or invoice payment was received
    const directCashReceivedVend = vEntries
      .filter(e => (e.referenceId === sale.id || e.billNumber === sale.id) && (e.type === 'cash_received' || (e.type as string) === 'credit'))
      .reduce((acc, e) => acc + (Number(e.amount ?? e.credit) || 0), 0);
    const directCashReceivedCust = custEntries
      .filter(e => (e.referenceId === sale.id || e.billNumber === sale.id) && e.type === 'payment_received' && !e.id?.startsWith('CLE-CR-') && !e.id?.startsWith('CLE-VR-'))
      .reduce((acc, e) => acc + (Number(e.amount ?? e.credit) || 0), 0);

    const directCashReceived = directCashReceivedVend + directCashReceivedCust;
    const netSaleReceived = Math.max(0, (Number(sale.amountReceived) || 0) - (Number(sale.changeGiven) || 0));
    const amountReceivedAtCheckout = Math.max(0, netSaleReceived - directCashReceived);

    if (amountReceivedAtCheckout > 0) {
      const saleDate = sale.date || sale.createdAt || new Date().toISOString();
      const baseMs = parseDateTimestamp(saleDate);
      const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : saleDate;
      const isFull = amountReceivedAtCheckout >= (Number(sale.totalAmount) || 0);
      const isHalf = !isFull && Math.abs(amountReceivedAtCheckout - Math.round((Number(sale.totalAmount) || 0) / 2)) <= 1;
      const isPartial = !isFull;

      let payCode = 'Cash Recv';
      let payDesc = `Payment received for Invoice #${sale.id} (Paid: ₨ ${amountReceivedAtCheckout.toLocaleString()})`;
      if (isHalf) {
        payCode = 'Half Recv';
        payDesc = `Half / 50% payment received for Invoice #${sale.id} (Paid: ₨ ${amountReceivedAtCheckout.toLocaleString()}, Due: ₨ ${(sale.balanceDue || 0).toLocaleString()})`;
      } else if (isPartial) {
        payCode = 'Semi-Recv';
        payDesc = `Partial payment received for Invoice #${sale.id} (Paid: ₨ ${amountReceivedAtCheckout.toLocaleString()}, Due: ₨ ${(sale.balanceDue || 0).toLocaleString()})`;
      }

      rawRows.push({
        id: `sale-pay-${sale.id}`,
        sourceType: 'cash_received',
        date: payDate,
        entryCode: payCode,
        billNumber: sale.id,
        referenceId: sale.id,
        description: payDesc,
        debit: 0,
        credit: amountReceivedAtCheckout,
        paymentMethod: sale.paymentMethod || 'Cash',
        rawObject: sale,
      });
    }

    // Add direct customer payments linked to this sale
    for (const custPay of custEntries.filter(e => (e.referenceId === sale.id || e.billNumber === sale.id) && e.type === 'payment_received' && !e.id?.startsWith('CLE-CR-') && !e.id?.startsWith('CLE-VR-'))) {
      const alreadyInRawRows = rawRows.some(r => r.id === custPay.id || r.referenceId === custPay.id);
      if (!alreadyInRawRows) {
        rawRows.push({
          id: custPay.id,
          sourceType: 'cash_received',
          date: custPay.date || custPay.createdAt || new Date().toISOString(),
          entryCode: custPay.entryCode || 'Cash Recv',
          billNumber: custPay.billNumber || sale.id,
          referenceId: custPay.referenceId || sale.id,
          description: custPay.description || `Payment received for Invoice #${sale.id}`,
          debit: 0,
          credit: Number(custPay.credit ?? custPay.amount ?? 0),
          paymentMethod: custPay.paymentMethod || 'Cash',
          rawObject: custPay,
        });
      }
    }
  }

  // 5. Standalone customer payments received not tied to sales (excluding synthetic return entries)
  const standaloneCustPayments = custEntries.filter(e => 
    e.type === 'payment_received' && 
    !e.id?.startsWith('CLE-CR-') &&
    !e.id?.startsWith('CLE-VR-') &&
    (!e.referenceId || !vSales.some(s => s.id === e.referenceId))
  );
  for (const pay of standaloneCustPayments) {
    const alreadyInRawRows = rawRows.some(r => r.id === pay.id || r.referenceId === pay.id);
    if (!alreadyInRawRows) {
      rawRows.push({
        id: pay.id,
        sourceType: 'cash_received',
        date: pay.date || pay.createdAt || new Date().toISOString(),
        entryCode: pay.entryCode || 'Cash Recv',
        billNumber: pay.billNumber,
        referenceId: pay.referenceId || pay.id,
        description: pay.description || 'Payment received from counterparty',
        debit: 0,
        credit: Number(pay.credit ?? pay.amount ?? 0),
        paymentMethod: pay.paymentMethod || 'Cash',
        rawObject: pay,
      });
    }
  }

  // 5.1. Ensure all Vendor Purchase Returns (Debit Notes & Cash Refunds) are properly represented
  const allVendorReturns = getStoredVendorReturns().filter(vr => !vr.isVoided && !vr.isReversal);
  const returnsForVendor = allVendorReturns.filter(vr => 
    (vr.vendorId && matchedVendorIds.has(vr.vendorId)) || 
    (vNameNorm && vr.vendorName && normalizeEntityName(vr.vendorName) === vNameNorm)
  );

  for (const vr of returnsForVendor) {
    const vrDate = vr.date || vr.createdAt || new Date().toISOString();
    const isCashSettled = vr.settlementMethod === 'cash_refund' || vr.settlementMethod === 'bank_refund' || (vr as any).settlementMethod === 'cash';
    const returnAmt = Number(vr.totalAmount) || 0;
    if (returnAmt <= 0) continue;

    // Check if Debit Note row is in rawRows
    const hasDebitNoteRow = rawRows.some(r => 
      r.id === `VLE-VR-${vr.id}` || 
      (r.referenceId === vr.id && r.debit === returnAmt && (r.entryCode?.includes('Debit') || r.description?.includes('Return')))
    );

    if (!hasDebitNoteRow) {
      rawRows.push({
        id: `VLE-VR-${vr.id}`,
        sourceType: 'cash_sent',
        date: vrDate,
        entryCode: vr.debitNoteNumber || 'Debit Note',
        billNumber: vr.returnNumber,
        referenceId: vr.id,
        description: `Purchase Return Debit Note #${vr.debitNoteNumber || vr.returnNumber} (${vr.items.map(it => `${it.productName} x${it.quantity}`).join(', ')})${vr.purchaseId ? ` [Ref: ${vr.purchaseId}]` : ''}`,
        debit: returnAmt,
        credit: 0,
        rawObject: vr,
      });
    }

    // Check if Cash Refund Received row is in rawRows (when cash settled)
    if (isCashSettled) {
      const hasPayRow = rawRows.some(r => 
        r.id === `VLE-VR-PAY-${vr.id}` || 
        (r.referenceId === vr.id && r.credit === returnAmt && (r.entryCode?.includes('Refund') || r.description?.includes('refund')))
      );

      if (!hasPayRow) {
        const baseMs = parseDateTimestamp(vrDate);
        const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : vrDate;
        rawRows.push({
          id: `VLE-VR-PAY-${vr.id}`,
          sourceType: 'cash_received',
          date: payDate,
          entryCode: 'Cash Refund',
          billNumber: vr.returnNumber,
          referenceId: vr.id,
          description: `Cash refund received from supplier for Return #${vr.returnNumber}${vr.purchaseId ? ` [Ref: ${vr.purchaseId}]` : ''}`,
          debit: 0,
          credit: returnAmt,
          paymentMethod: vr.settlementMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash',
          rawObject: vr,
        });
      }
    }
  }

  // 5.2. Ensure all Counterparty Customer Sales Returns (Credit Notes & Cash Refunds Paid) are properly represented
  const custReturnsForVendor = allCustReturnsForLedger.filter(cr => {
    const crCustNorm = normalizeEntityName(cr.customerName);
    return (cr.saleId && vSales.some(s => s.id === cr.saleId)) ||
      (cr.customerId && (matchedCustomerIds.has(cr.customerId) || matchedVendorIds.has(cr.customerId))) ||
      (crCustNorm && (crCustNorm === vNameNorm || (cNameNorm && crCustNorm === cNameNorm)));
  });

  for (const cr of custReturnsForVendor) {
    const crDate = cr.date || cr.createdAt || new Date().toISOString();
    const isCashSettled = cr.refundMethod === 'cash_refund' || cr.refundMethod === 'bank_refund' || (cr as any).refundMethod === 'cash';
    const refundAmt = Number(cr.totalRefundAmount) || 0;
    if (refundAmt <= 0) continue;

    // Check if Credit Note row (what we owe counterparty for returned item) is in rawRows
    const hasCreditNoteRow = rawRows.some(r =>
      r.id === `VLE-CR-${cr.id}` ||
      r.id === `CLE-CR-${cr.id}` ||
      (r.referenceId === cr.id && r.credit === refundAmt && !r.id?.includes('PAY'))
    );

    if (!hasCreditNoteRow) {
      rawRows.push({
        id: `VLE-CR-${cr.id}`,
        sourceType: 'adjustment',
        date: crDate,
        entryCode: cr.creditNoteNumber || 'Credit Note',
        billNumber: cr.returnNumber,
        referenceId: cr.id,
        description: `Sales Return Credit Note #${cr.returnNumber} from Vendor (${cr.items.map(it => `${it.productName} x${it.quantity}`).join(', ')})${cr.saleId ? ` [Ref: ${cr.saleId}]` : ''}`,
        debit: 0,
        credit: refundAmt,
        rawObject: cr,
      });
    }

    // Check if Cash Refund Paid row (cash paid back to counterparty) is in rawRows
    if (isCashSettled && !isUnpaidCreditSaleForReturn(cr, sales, custEntries, vEntries)) {
      const hasPayRow = rawRows.some(r =>
        r.id === `VLE-CR-PAY-${cr.id}` ||
        r.id === `CLE-CR-PAY-${cr.id}` ||
        (r.referenceId === cr.id && r.debit === refundAmt && (r.id?.includes('PAY') || r.entryCode?.includes('Refund') || r.description?.toLowerCase().includes('refund')))
      );

      if (!hasPayRow) {
        const baseMs = parseDateTimestamp(crDate);
        const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : crDate;
        rawRows.push({
          id: `VLE-CR-PAY-${cr.id}`,
          sourceType: 'cash_sent',
          date: payDate,
          entryCode: 'Cash Refund',
          billNumber: cr.returnNumber,
          referenceId: cr.id,
          description: `Cash refund paid to vendor for Return #${cr.returnNumber}${cr.saleId ? ` [Ref: ${cr.saleId}]` : ''}`,
          debit: refundAmt,
          credit: 0,
          paymentMethod: cr.refundMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash',
          rawObject: cr,
        });
      }
    }
  }

  // Sort strictly chronologically (oldest to newest) by timestamp (date / createdAt)
  rawRows.sort((a, b) => {
    const timeA = new Date(a.date).getTime();
    const timeB = new Date(b.date).getTime();
    if (timeA !== timeB && !isNaN(timeA) && !isNaN(timeB)) {
      return timeA - timeB;
    }

    // Tiebreaker: Return Note (VR or CR) strictly before its cash refund on the same date/timestamp
    if ((a.id.includes('VR') || a.id.includes('CR')) && !a.id.includes('PAY') && b.id.includes('PAY')) return -1;
    if ((b.id.includes('VR') || b.id.includes('CR')) && !b.id.includes('PAY') && a.id.includes('PAY')) return 1;

    const priority: Record<string, number> = {
      opening_balance: 1,
      purchase: 2,
      sale: 3,
      cash_sent: 4,
      cash_received: 5,
      adjustment: 6,
    };
    const pA = priority[a.sourceType] || 10;
    const pB = priority[b.sourceType] || 10;
    if (pA !== pB) return pA - pB;

    return a.id.localeCompare(b.id);
  });

  let running = 0;
  const result: ComputedLedgerRow[] = rawRows.map(row => {
    running = updateRunningBalance(running, row.credit || 0, row.debit || 0);
    return {
      ...row,
      runningBalance: running,
    };
  });

  return result;
}

/**
 * Updates an edited sale across ALL tabs in the app:
 * 1. Adjusts Inventory Stock quantities (reverts old quantities and subtracts new ones)
 * 2. Creates stock adjustment logs
 * 3. Updates customer totalPurchases
 * 4. Updates sales list
 * 5. Synchronizes vendor ledger if sale is linked to a vendor
 */
export function updateSaleAndUpdateAll(
  editedSale: Sale,
  originalSale: Sale,
  currentProducts: Product[],
  currentSales: Sale[],
  currentCustomers: Customer[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[]
): {
  updatedProducts: Product[];
  updatedSales: Sale[];
  updatedCustomers: Customer[];
  updatedVendors: Vendor[];
  updatedLedger: VendorLedgerEntry[];
  updatedLedgerEntries: VendorLedgerEntry[];
} {
  // 1. Calculate stock difference for each affected product
  const updatedProducts = currentProducts.map(prod => {
    const oldItem = originalSale.items.find(it => it.productId === prod.id);
    const newItem = editedSale.items.find(it => it.productId === prod.id);

    const oldQty = oldItem ? (oldItem.quantity || 1) : 0;
    const newQty = newItem ? (newItem.quantity || 1) : 0;
    const stockDelta = oldQty - newQty; // Positive means stock returned, negative means more stock sold

    if (stockDelta === 0 && !newItem) return prod;

    const currentStock = prod.stockQuantity || 0;
    const newStock = Math.max(0, currentStock + stockDelta);

    if (stockDelta !== 0) {
      saveStockLog({
        id: `log-${Date.now()}-${prod.id}`,
        productId: prod.id,
        productName: prod.name,
        internalId: prod.internalId,
        brandName: prod.brandName,
        typeName: prod.typeName,
        unit: prod.unit,
        change: stockDelta,
        previousStock: currentStock,
        newStock,
        reason: 'Sale',
        movementType: 'sale',
        referenceId: editedSale.id,
        referenceNumber: editedSale.id,
        entityName: editedSale.customerName || 'Walk-in Customer',
        unitRate: Number(newItem?.unitPrice || oldItem?.unitPrice || 0),
        totalMovementValue: Math.abs(stockDelta) * Number(newItem?.unitPrice || oldItem?.unitPrice || 0),
        locationName: prod.locationName,
        cabinNumber: prod.cabinNumber,
        timestamp: new Date().toISOString(),
        notes: `Edited Sale ${editedSale.id} (Old Qty: ${oldQty} -> New Qty: ${newQty})`,
      });
    }

    return {
      ...prod,
      stockQuantity: newStock,
      updatedAt: new Date().toISOString(),
    };
  });

  // 2. Update Sales List
  const netEditedReceived = Math.max(0, (Number(editedSale.amountReceived) || 0) - (Number(editedSale.changeGiven) || 0));
  const isCredit = netEditedReceived <= 0 && (
    editedSale.paymentType === 'credit' ||
    editedSale.paymentStatus === 'credit' ||
    (typeof editedSale.paymentMethod === 'string' && editedSale.paymentMethod.toLowerCase() === 'credit') ||
    (Number(editedSale.balanceDue) >= Number(editedSale.totalAmount) && Number(editedSale.totalAmount) > 0)
  );
  const sanitizedSale: Sale = {
    ...editedSale,
    amountReceived: isCredit ? 0 : editedSale.amountReceived,
    balanceDue: isCredit ? (editedSale.netAmount !== undefined ? editedSale.netAmount : editedSale.totalAmount) : editedSale.balanceDue,
    paymentType: isCredit ? 'credit' : editedSale.paymentType,
    paymentStatus: isCredit ? 'credit' : editedSale.paymentStatus,
    paymentMethod: isCredit ? 'Credit' : (editedSale.paymentMethod || 'Cash'),
    updatedAt: new Date().toISOString(),
  };
  const updatedSales = currentSales.map(s => (s.id === editedSale.id ? sanitizedSale : s));

  // 3. Update Customer records
  const amountDelta = (editedSale.totalAmount || 0) - (originalSale.totalAmount || 0);
  const updatedCustomers = currentCustomers.map(cust => {
    const isTarget = (editedSale.customerId && cust.id === editedSale.customerId) ||
      (editedSale.customerName && cust.name.toLowerCase() === editedSale.customerName.toLowerCase());
    if (isTarget) {
      return {
        ...cust,
        phone: editedSale.customerPhone || cust.phone,
        totalPurchases: Math.max(0, (cust.totalPurchases || 0) + amountDelta),
        updatedAt: new Date().toISOString(),
      };
    }
    return cust;
  });

  // 4. Update or sync Vendor Ledger if linked
  let updatedLedger = [...currentLedger];
  if (editedSale.vendorId || originalSale.vendorId) {
    const targetVendorId = editedSale.vendorId || originalSale.vendorId;
    // Find existing ledger entry for this sale if any
    const existingEntryIndex = updatedLedger.findIndex(e => e.referenceId === editedSale.id || (e.billNumber === editedSale.id && e.vendorId === targetVendorId));
    if (existingEntryIndex >= 0) {
      if (editedSale.vendorId) {
        updatedLedger[existingEntryIndex] = {
          ...updatedLedger[existingEntryIndex],
          vendorId: editedSale.vendorId,
          date: editedSale.date || editedSale.createdAt,
          amount: editedSale.totalAmount,
          debit: editedSale.totalAmount,
          description: `Sale / Invoice ${editedSale.id} to vendor (Updated)`,
          updatedAt: new Date().toISOString(),
        };
      } else {
        // Vendor unlinked from sale
        updatedLedger = updatedLedger.filter((_, idx) => idx !== existingEntryIndex);
      }
    }
  }

  // Persist all changes
  saveStoredProducts(updatedProducts);
  saveStoredSales(updatedSales);
  saveStoredCustomers(updatedCustomers);
  saveStoredVendors(currentVendors);
  saveStoredVendorLedger(updatedLedger);

  return {
    updatedProducts,
    updatedSales,
    updatedCustomers,
    updatedVendors: currentVendors,
    updatedLedger,
    updatedLedgerEntries: updatedLedger,
  };
}

/**
 * Voids a sale invoice, restores all inventory stock & FIFO batches, voids linked ledger entries,
 * creates cash reversal in Roznamcha (preserving historical closing), and logs to Audit Trail.
 */
export function voidSaleAndUpdateAll(
  saleId: string,
  voidReason: string = 'Invoice voided & reversed',
  voidedBy: string = 'Admin',
  currentProducts: Product[],
  currentSales: Sale[],
  currentCustomers: Customer[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[],
  currentCustomerLedger?: CustomerLedgerEntry[],
  currentCashBook?: CashBookEntry[]
): {
  updatedProducts: Product[];
  updatedSales: Sale[];
  updatedCustomers: Customer[];
  updatedVendors: Vendor[];
  updatedLedger: VendorLedgerEntry[];
  updatedLedgerEntries: VendorLedgerEntry[];
  updatedCustomerLedger: CustomerLedgerEntry[];
  updatedCashBook: CashBookEntry[];
  createdCashReversal?: CashBookEntry;
  auditLogEntry?: SystemAuditLog;
} {
  const saleToVoid = currentSales.find(s => s.id === saleId);
  const custLedgerList = currentCustomerLedger || getStoredCustomerLedger();
  const cashBookList = currentCashBook || getStoredCashBookEntries();

  if (!saleToVoid || saleToVoid.isVoided) {
    return {
      updatedProducts: currentProducts,
      updatedSales: currentSales,
      updatedCustomers: currentCustomers,
      updatedVendors: currentVendors,
      updatedLedger: currentLedger,
      updatedLedgerEntries: currentLedger,
      updatedCustomerLedger: custLedgerList,
      updatedCashBook: cashBookList,
    };
  }

  const now = new Date().toISOString();
  const restoredItemsSummary: string[] = [];

  // 1. Restore product stock & FIFO batches
  const updatedProducts = currentProducts.map(prod => {
    const saleItem = saleToVoid.items.find(it => it.productId === prod.id);
    if (!saleItem) return prod;

    const returnQty = Math.max(0, (saleItem.quantity || 0) - (saleItem.returnedQuantity || 0));
    const currentStock = prod.stockQuantity || 0;
    const newStock = currentStock + returnQty;
    if (returnQty > 0) {
      restoredItemsSummary.push(`${prod.name} +${returnQty}`);
    }

    if (returnQty > 0) {
      saveStockLog({
        id: `log-void-${Date.now()}-${prod.id}`,
        productId: prod.id,
        productName: prod.name,
        internalId: prod.internalId,
        brandName: prod.brandName,
        typeName: prod.typeName,
        unit: prod.unit,
        change: returnQty,
        previousStock: currentStock,
        newStock,
        reason: 'Void / Reversal',
        movementType: 'void_reversal',
        referenceId: saleToVoid.id,
        referenceNumber: saleToVoid.id,
        entityName: saleToVoid.customerName || 'Customer',
        unitRate: Number(saleItem.unitPrice) || 0,
        totalMovementValue: Math.round(returnQty * (Number(saleItem.unitPrice) || 0)),
        locationName: prod.locationName,
        cabinNumber: prod.cabinNumber,
        timestamp: now,
        notes: `Void & Reverse Sale ${saleToVoid.id} (Qty: +${returnQty}) • Reason: ${voidReason}`,
      });
    }

    let updatedBatches = [...(prod.costBatches || [])];
    if (returnQty > 0) {
      if (saleItem.batchesUsed && saleItem.batchesUsed.length > 0) {
        let toRestore = returnQty;
        for (const used of saleItem.batchesUsed) {
          if (toRestore <= 0) break;
          const restoreChunk = Math.min(toRestore, used.quantity);
          updatedBatches = updatedBatches.map(b =>
            b.id === used.batchId ? { ...b, remainingQuantity: (b.remainingQuantity || 0) + restoreChunk } : b
          );
          toRestore -= restoreChunk;
        }
      } else if (updatedBatches.length > 0) {
        updatedBatches = updatedBatches.map((b, idx) =>
          idx === 0 ? { ...b, remainingQuantity: (b.remainingQuantity || 0) + returnQty } : b
        );
      }
    }

    return {
      ...prod,
      stockQuantity: newStock,
      costBatches: updatedBatches,
      updatedAt: now,
    };
  });

  // 2. Calculate direct ledger entries referencing this sale so we know exact checkout cash vs ledger recovery cash
  const directCustPaid = custLedgerList
    .filter(
      ce =>
        !ce.isVoided &&
        !ce.isReversal &&
        (ce.referenceId === saleId || ce.billNumber === saleId) &&
        (ce.type === 'payment_received' || (ce.type as string) === 'credit') &&
        !ce.id?.startsWith('cleg-pay-') &&
        !ce.id?.startsWith('CLE-CR-') &&
        !ce.id?.startsWith('CLE-VR-')
    )
    .reduce((acc, ce) => addFinancial(acc, Number(ce.amount ?? ce.credit ?? 0)), 0);

  const directVendPaid = currentLedger
    .filter(
      ve =>
        !ve.isVoided &&
        !ve.isReversal &&
        (ve.referenceId === saleId || ve.billNumber === saleId) &&
        (ve.type === 'cash_received' || (ve.type as string) === 'credit') &&
        !ve.id?.startsWith('VLE-CR-') &&
        !ve.id?.startsWith('VLE-VR-')
    )
    .reduce((acc, ve) => addFinancial(acc, Number(ve.amount ?? ve.credit ?? 0)), 0);

  const totalCashPaidOnSale = Math.max(0, subtractFinancial(saleToVoid.amountReceived || 0, saleToVoid.changeGiven || 0));
  // Mark linked ledger rows voided and reverse full cash paid on this sale via Roznamcha void_reversal
  const updatedLedger = currentLedger.map(e =>
    (e.referenceId === saleId || e.billNumber === saleId) && !e.isVoided
      ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason: `Invoice ${saleId} voided: ${voidReason}`, updatedAt: now }
      : e
  );
  const updatedCustomerLedger = custLedgerList.map(e =>
    (e.referenceId === saleId || e.billNumber === saleId) && !e.isVoided
      ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason: `Invoice ${saleId} voided: ${voidReason}`, updatedAt: now }
      : e
  );

  // Reverse any standalone cash paid (checkout + linked ledger payments that weren't separately voided)
  const cashToReverse = roundCurrency(Math.max(totalCashPaidOnSale, addFinancial(directCustPaid, directVendPaid)));
  let updatedCashBook = [...cashBookList];
  let createdCashReversal: CashBookEntry | undefined;
  const revCashId = `CBR-REV-SALE-${saleId}-${Date.now()}`;

  if (cashToReverse > 0) {
    const ch = resolveChannelFromMethodLocal(saleToVoid.paymentMethod);
    createdCashReversal = {
      id: revCashId,
      entryNumber: getNextCashBookNumber(updatedCashBook),
      date: now,
      entryType: 'void_reversal',
      classification: 'void_reversal',
      affectsProfit: false,
      direction: 'out',
      amount: cashToReverse,
      channel: ch,
      paymentMethod: (saleToVoid.paymentMethod && saleToVoid.paymentMethod.toLowerCase() !== 'credit' ? saleToVoid.paymentMethod : 'Cash') as any,
      partyName: saleToVoid.customerName || 'Walk-in Customer',
      sourceEntityType: 'sale',
      sourceEntityId: saleId,
      reversesId: saleId,
      isReversal: true,
      voidReason,
      title: `Void Sale Invoice #${saleId}`,
      notes: `Reversed cash receipt (₨ ${cashToReverse.toLocaleString()}) • Reason: ${voidReason}`,
      createdBy: voidedBy,
      createdAt: now,
      updatedAt: now,
    };
    updatedCashBook = [createdCashReversal, ...updatedCashBook];
    saveStoredCashBookEntries(updatedCashBook);
  }

  // 3. Mark sale as voided (NEVER remove it!)
  const updatedSales = currentSales.map(s =>
    s.id === saleId
      ? {
          ...s,
          isVoided: true,
          voidedAt: now,
          voidedBy,
          voidReason,
          reversedById: createdCashReversal?.id || `VOID-${saleId}`,
          updatedAt: now,
        }
      : s
  );

  // 4. Adjust customer cumulative totalPurchases
  const updatedCustomers = currentCustomers.map(cust => {
    const isTarget =
      (saleToVoid.customerId && cust.id === saleToVoid.customerId) ||
      (saleToVoid.customerName && cust.name.toLowerCase() === saleToVoid.customerName.toLowerCase());
    if (isTarget) {
      return {
        ...cust,
        totalPurchases: Math.max(0, (cust.totalPurchases || 0) - saleToVoid.totalAmount),
        updatedAt: now,
      };
    }
    return cust;
  });

  saveStoredProducts(updatedProducts);
  saveStoredSales(updatedSales);
  saveStoredCustomers(updatedCustomers);
  saveStoredVendors(currentVendors);
  saveStoredVendorLedger(updatedLedger);
  saveStoredCustomerLedger(updatedCustomerLedger);

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'sale',
    entityId: saleId,
    referenceNumber: saleId,
    partyName: saleToVoid.customerName || 'Walk-in Customer',
    amount: saleToVoid.totalAmount,
    cashImpact: createdCashReversal ? -cashToReverse : 0,
    drawerImpact: createdCashReversal && createdCashReversal.channel === 'cash_drawer' ? -cashToReverse : 0,
    bankImpact: createdCashReversal && createdCashReversal.channel === 'bank' ? -cashToReverse : 0,
    stockImpactSummary: restoredItemsSummary.join(', ') || 'No stock change',
    reason: voidReason,
    reversalId: createdCashReversal?.id,
    performedBy: voidedBy,
    summary: `Voided Sale ${saleId} (₨ ${saleToVoid.totalAmount.toLocaleString()}) • Cash Reversed: ₨ ${cashToReverse.toLocaleString()}`,
  });

  return {
    updatedProducts,
    updatedSales,
    updatedCustomers,
    updatedVendors: currentVendors,
    updatedLedger,
    updatedLedgerEntries: updatedLedger,
    updatedCustomerLedger,
    updatedCashBook,
    createdCashReversal,
    auditLogEntry,
  };
}

export function deleteSaleAndUpdateAll(
  saleId: string,
  currentProducts: Product[],
  currentSales: Sale[],
  currentCustomers: Customer[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[],
  voidReason: string = 'Sale invoice voided & reversed',
  voidedBy: string = 'Admin'
) {
  return voidSaleAndUpdateAll(
    saleId,
    voidReason,
    voidedBy,
    currentProducts,
    currentSales,
    currentCustomers,
    currentVendors,
    currentLedger
  );
}

/**
 * Records a new Cash Entry (Cash Sent / Cash Received) into Vendor Ledger
 */
export function recordCashEntry(
  entry: Omit<VendorLedgerEntry, 'id' | 'createdAt'>,
  currentLedger: VendorLedgerEntry[]
): VendorLedgerEntry[] {
  const isSent = entry.type === 'cash_sent';
  const prefix = isSent ? 'CSH' : 'RCV';
  const nextNum = 1000 + currentLedger.length + 1;
  const newId = `${prefix}-${nextNum}`;
  const entryDate = entry.date || new Date().toISOString();

  const newEntry: VendorLedgerEntry = {
    ...entry,
    id: newId,
    date: entryDate,
    entryCode: entry.entryCode || (isSent ? 'Cash' : 'Cash Recv'),
    debit: entry.debit !== undefined ? entry.debit : (isSent ? entry.amount : 0),
    credit: entry.credit !== undefined ? entry.credit : (!isSent ? entry.amount : 0),
    createdAt: (entry as any).createdAt || entryDate,
    updatedAt: new Date().toISOString(),
  };

  const updatedLedger = [...currentLedger, newEntry].sort((a, b) => {
    const tA = new Date(a.date || a.createdAt).getTime();
    const tB = new Date(b.date || b.createdAt).getTime();
    return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
  });
  saveStoredVendorLedger(updatedLedger);
  return updatedLedger;
}

/**
 * Updates an existing Cash Entry in Vendor Ledger
 */
export function updateCashEntry(
  editedEntry: VendorLedgerEntry,
  currentLedger: VendorLedgerEntry[]
): VendorLedgerEntry[] {
  const isSent = editedEntry.type === 'cash_sent';
  const updated = {
    ...editedEntry,
    entryCode: editedEntry.entryCode || (isSent ? 'Cash' : 'Cash Recv'),
    debit: editedEntry.debit !== undefined ? editedEntry.debit : (isSent ? editedEntry.amount : 0),
    credit: editedEntry.credit !== undefined ? editedEntry.credit : (!isSent ? editedEntry.amount : 0),
    updatedAt: new Date().toISOString(),
  };

  const updatedLedger = currentLedger
    .map(e => (e.id === editedEntry.id ? updated : e))
    .sort((a, b) => {
      const tA = new Date(a.date || a.createdAt).getTime();
      const tB = new Date(b.date || b.createdAt).getTime();
      return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
    });
  saveStoredVendorLedger(updatedLedger);
  return updatedLedger;
}

/**
 * Deletes a Cash Entry from Vendor Ledger
 */
export function deleteCashEntry(
  entryId: string,
  currentLedger: VendorLedgerEntry[],
  voidReason: string = 'Voided vendor ledger entry',
  voidedBy: string = 'Admin'
): VendorLedgerEntry[] {
  const now = new Date().toISOString();
  const updatedLedger = currentLedger.map(e =>
    e.id === entryId && !e.isVoided
      ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : e
  );
  saveStoredVendorLedger(updatedLedger);
  return updatedLedger;
}

export function recordCashEntryAndUpdateAll(
  entryData: Omit<VendorLedgerEntry, 'id' | 'createdAt'>,
  currentLedger: VendorLedgerEntry[],
  currentVendors: Vendor[]
): {
  createdEntry: VendorLedgerEntry;
  updatedLedgerEntries: VendorLedgerEntry[];
  updatedVendors: Vendor[];
} {
  const isSent = entryData.type === 'cash_sent';
  const numAmt = Number(entryData.amount ?? (isSent ? entryData.debit : entryData.credit) ?? 0);
  const refClean = (entryData.referenceId || entryData.billNumber || '').trim().toLowerCase();

  // Double-submission guard: prevent accidental double-click duplicate within 10 seconds
  const existingRecent = currentLedger.find(e => {
    if (e.vendorId !== entryData.vendorId || e.type !== entryData.type) return false;
    const eAmt = Number(e.amount ?? (isSent ? e.debit : e.credit) ?? 0);
    if (Math.abs(eAmt - numAmt) > 0.01) return false;
    const timeDiff = Math.abs(new Date(e.createdAt || e.date).getTime() - Date.now());
    if (timeDiff < 10000) {
      const eRef = (e.referenceId || e.billNumber || '').trim().toLowerCase();
      if (!refClean || !eRef || eRef === refClean) return true;
    }
    return false;
  });

  if (existingRecent) {
    return {
      createdEntry: existingRecent,
      updatedLedgerEntries: currentLedger,
      updatedVendors: currentVendors,
    };
  }

  const newId = `CSH-${Date.now()}`;
  const entryDate = entryData.date || new Date().toISOString();
  const foundVendor = currentVendors.find(v => v.id === entryData.vendorId);
  const vendorName = entryData.vendorName || foundVendor?.businessName || 'Vendor';

  const newEntry: VendorLedgerEntry = {
    ...entryData,
    vendorName,
    id: newId,
    date: entryDate,
    entryCode: entryData.entryCode || (isSent ? 'Cash' : 'Cash Recv'),
    debit: entryData.debit !== undefined ? entryData.debit : (isSent ? entryData.amount : 0),
    credit: entryData.credit !== undefined ? entryData.credit : (!isSent ? entryData.amount : 0),
    createdAt: (entryData as any).createdAt || entryDate,
    updatedAt: new Date().toISOString(),
  };

  const updatedLedger = deduplicateVendorLedger([...currentLedger, newEntry]).sort((a, b) => {
    const tA = new Date(a.date || a.createdAt).getTime();
    const tB = new Date(b.date || b.createdAt).getTime();
    return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
  });
  saveStoredVendorLedger(updatedLedger);

  return {
    createdEntry: newEntry,
    updatedLedgerEntries: updatedLedger,
    updatedVendors: currentVendors,
  };
}

export function updateCashEntryAndUpdateAll(
  entryId: string,
  entryData: Partial<VendorLedgerEntry>,
  currentLedger: VendorLedgerEntry[],
  currentVendors: Vendor[]
): {
  updatedLedgerEntries: VendorLedgerEntry[];
  updatedVendors: Vendor[];
} {
  const existing = currentLedger.find(e => e.id === entryId);
  if (!existing) {
    return {
      updatedLedgerEntries: currentLedger,
      updatedVendors: currentVendors,
    };
  }
  const foundVendor = currentVendors.find(v => v.id === (entryData.vendorId || existing.vendorId));
  const vendorName = entryData.vendorName || foundVendor?.businessName || existing.vendorName || 'Vendor';
  const isSent = (entryData.type || existing.type) === 'cash_sent';
  const updatedEntry: VendorLedgerEntry = {
    ...existing,
    ...entryData,
    vendorName,
    id: entryId,
    entryCode: entryData.entryCode || existing.entryCode || (isSent ? 'Cash' : 'Cash Recv'),
    debit: isSent ? Number(entryData.amount ?? existing.amount) : 0,
    credit: !isSent ? Number(entryData.amount ?? existing.amount) : 0,
    updatedAt: new Date().toISOString(),
  };
  const updatedLedger = updateCashEntry(updatedEntry, currentLedger);
  return {
    updatedLedgerEntries: updatedLedger,
    updatedVendors: currentVendors,
  };
}

export function voidVendorLedgerEntryAndReverse(
  entryId: string,
  voidReason: string = 'Voided vendor payment / ledger entry',
  voidedBy: string = 'Admin',
  currentLedger: VendorLedgerEntry[],
  currentVendors: Vendor[],
  currentPurchases?: Purchase[],
  currentSales?: Sale[],
  currentCashBook?: CashBookEntry[]
): {
  updatedLedgerEntries: VendorLedgerEntry[];
  updatedVendors: Vendor[];
  updatedPurchases?: Purchase[];
  updatedSales?: Sale[];
  updatedCashBook: CashBookEntry[];
  createdCashReversal?: CashBookEntry;
  auditLogEntry?: SystemAuditLog;
} {
  const existing = currentLedger.find(e => e.id === entryId);
  const cashBookList = currentCashBook || getStoredCashBookEntries();
  if (!existing || existing.isVoided) {
    return {
      updatedLedgerEntries: currentLedger,
      updatedVendors: currentVendors,
      updatedPurchases: currentPurchases,
      updatedSales: currentSales,
      updatedCashBook: cashBookList,
    };
  }

  const now = new Date().toISOString();
  const purchaseList = currentPurchases || getStoredPurchases();
  let updatedPurchases = [...purchaseList];
  const salesList = currentSales || getStoredSales();
  let updatedSales = [...salesList];

  if (existing.type === 'cash_sent' && existing.referenceId) {
    const payAmount = Number(existing.debit ?? existing.amount ?? 0);
    let purChanged = false;
    updatedPurchases = updatedPurchases.map(p => {
      if (p.id === existing.referenceId) {
        purChanged = true;
        const reversedPaid = Math.max(0, (p.amountPaid || 0) - payAmount);
        const totalToPay = p.netAmount !== undefined ? p.netAmount : p.totalAmount;
        const newBalance = Math.max(0, totalToPay - reversedPaid);
        return {
          ...p,
          amountPaid: reversedPaid,
          balanceDue: newBalance,
          netBalanceDue: newBalance,
          paymentStatus: newBalance <= 0 ? ('paid' as const) : (reversedPaid > 0 ? ('partial' as const) : ('unpaid' as const)),
          updatedAt: now,
        };
      }
      return p;
    });
    if (purChanged) {
      saveStoredPurchases(updatedPurchases);
    }
  }

  if (existing.type === 'cash_received' && existing.referenceId) {
    const payAmount = Number(existing.credit ?? existing.amount ?? 0);
    let saleChanged = false;
    updatedSales = updatedSales.map(s => {
      if (s.id === existing.referenceId) {
        saleChanged = true;
        const reversedReceived = Math.max(0, roundCurrency(subtractFinancial(s.amountReceived || 0, payAmount)));
        const totalToPay = s.netAmount !== undefined ? s.netAmount : s.totalAmount;
        const newBalance = Math.max(0, roundCurrency(subtractFinancial(totalToPay, reversedReceived)));
        return {
          ...s,
          amountReceived: reversedReceived,
          balanceDue: newBalance,
          netBalanceDue: newBalance,
          paymentStatus: newBalance <= 0 ? ('paid' as const) : (reversedReceived > 0 ? ('partial' as const) : ('credit' as const)),
          paymentType: newBalance <= 0 ? ('cash' as const) : (reversedReceived > 0 ? ('partial' as const) : ('credit' as const)),
          paymentMethod: reversedReceived > 0 ? (s.paymentMethod && s.paymentMethod.toLowerCase() !== 'credit' ? s.paymentMethod : 'Cash') : 'Credit',
          updatedAt: now,
        };
      }
      return s;
    });
    if (saleChanged) {
      saveStoredSales(updatedSales);
    }
  }

  const isSent = existing.type === 'cash_sent' || (existing.type as string) === 'debit';
  const isRecv = existing.type === 'cash_received' || (existing.type as string) === 'credit';
  const rawAmt = Number(existing.amount ?? (isSent ? existing.debit : existing.credit) ?? 0);
  const revId = `VLE-REV-${existing.id}-${Date.now()}`;

  const reversalEntry: VendorLedgerEntry = {
    id: revId,
    vendorId: existing.vendorId,
    vendorName: existing.vendorName,
    date: now,
    type: 'adjustment',
    entryCode: `VOID-${existing.entryCode || existing.id}`,
    billNumber: existing.billNumber,
    referenceId: existing.referenceId,
    description: `REVERSAL of ${existing.entryCode || existing.id}: ${voidReason}`,
    debit: isRecv ? rawAmt : 0,
    credit: isSent ? rawAmt : 0,
    amount: rawAmt,
    paymentMethod: existing.paymentMethod,
    receiptNumber: existing.receiptNumber,
    isReversal: true,
    reversesId: existing.id,
    voidReason,
    createdAt: now,
    updatedAt: now,
  };

  const updatedLedgerEntries = [
    ...currentLedger.map(e =>
      e.id === entryId
        ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, reversedById: revId, updatedAt: now }
        : e
    ),
    reversalEntry,
  ];
  saveStoredVendorLedger(updatedLedgerEntries);

  let updatedCashBook = [...cashBookList];
  let createdCashReversal: CashBookEntry | undefined;
  const shouldReverseCash = (isSent || isRecv) && rawAmt > 0 && !existing.id?.startsWith('VLE-CR-') && !existing.id?.startsWith('VLE-VR-');
  if (shouldReverseCash) {
    const ch = resolveChannelFromMethodLocal(existing.paymentMethod);
    createdCashReversal = {
      id: `CBR-REV-VLE-${Date.now()}`,
      entryNumber: getNextCashBookNumber(updatedCashBook),
      date: now,
      entryType: 'void_reversal',
      classification: 'void_reversal',
      affectsProfit: false,
      direction: isSent ? 'in' : 'out', // Reversing cash sent returns cash IN; reversing cash received takes cash OUT
      amount: rawAmt,
      channel: ch,
      paymentMethod: existing.paymentMethod || 'Cash',
      partyName: existing.vendorName || 'Vendor',
      sourceEntityType: 'vendor_ledger',
      sourceEntityId: existing.id,
      reversesId: existing.id,
      isReversal: true,
      voidReason,
      title: `Void Supplier ${isSent ? 'Payback' : 'Receipt'} (${existing.entryCode || existing.id})`,
      notes: `Reversed via Void & Reverse • Reason: ${voidReason}`,
      createdBy: voidedBy,
      createdAt: now,
      updatedAt: now,
    };
    updatedCashBook = [createdCashReversal, ...updatedCashBook];
    saveStoredCashBookEntries(updatedCashBook);
  }

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'vendor_ledger',
    entityId: existing.id,
    referenceNumber: existing.billNumber || existing.receiptNumber || existing.id,
    partyName: existing.vendorName,
    amount: rawAmt,
    cashImpact: createdCashReversal ? (createdCashReversal.direction === 'in' ? rawAmt : -rawAmt) : 0,
    drawerImpact: createdCashReversal && createdCashReversal.channel === 'cash_drawer' ? (createdCashReversal.direction === 'in' ? rawAmt : -rawAmt) : 0,
    bankImpact: createdCashReversal && createdCashReversal.channel === 'bank' ? (createdCashReversal.direction === 'in' ? rawAmt : -rawAmt) : 0,
    reason: voidReason,
    reversalId: revId,
    performedBy: voidedBy,
    summary: `Voided vendor ledger entry ${existing.entryCode || existing.id} (₨ ${rawAmt.toLocaleString()})`,
  });

  return {
    updatedLedgerEntries,
    updatedVendors: currentVendors,
    updatedPurchases,
    updatedSales,
    updatedCashBook,
    createdCashReversal,
    auditLogEntry,
  };
}

export function deleteCashEntryAndUpdateAll(
  entryId: string,
  currentLedger: VendorLedgerEntry[],
  currentVendors: Vendor[],
  currentPurchases?: Purchase[],
  currentSales?: Sale[],
  voidReason: string = 'Voided vendor ledger entry',
  voidedBy: string = 'Admin'
) {
  return voidVendorLedgerEntryAndReverse(
    entryId,
    voidReason,
    voidedBy,
    currentLedger,
    currentVendors,
    currentPurchases,
    currentSales
  );
}

/**
 * Saves a new or updated vendor
 */
export function saveOrUpdateVendor(
  vendor: Vendor,
  currentVendors: Vendor[]
): Vendor[] {
  const exists = currentVendors.some(v => v.id === vendor.id);
  let updated: Vendor[];
  if (exists) {
    updated = currentVendors.map(v => (v.id === vendor.id ? { ...vendor, updatedAt: new Date().toISOString() } : v));
  } else {
    updated = [vendor, ...currentVendors];
  }
  saveStoredVendors(updated);
  return updated;
}

/**
 * Voids/Archives a vendor instead of hard deletion (preserves historical purchases & ledger).
 */
export function voidVendor(
  vendorId: string,
  voidReason: string = 'Vendor account archived / voided',
  voidedBy: string = 'Admin',
  currentVendors: Vendor[]
): { updatedVendors: Vendor[]; auditLogEntry?: SystemAuditLog } {
  const target = currentVendors.find(v => v.id === vendorId);
  const now = new Date().toISOString();
  const updatedVendors = currentVendors.map(v =>
    v.id === vendorId
      ? { ...v, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : v
  );
  saveStoredVendors(updatedVendors);
  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'vendor',
    entityId: vendorId,
    referenceNumber: vendorId,
    partyName: target?.businessName || vendorId,
    reason: voidReason,
    performedBy: voidedBy,
    summary: `Archived/Voided vendor "${target?.businessName || vendorId}"`,
  });
  return { updatedVendors, auditLogEntry };
}

export function deleteVendor(
  vendorId: string,
  currentVendors: Vendor[],
  voidReason: string = 'Vendor account archived / voided',
  voidedBy: string = 'Admin'
): Vendor[] {
  return voidVendor(vendorId, voidReason, voidedBy, currentVendors).updatedVendors;
}

/**
 * Links / Unlinks products to a vendor (Bi-directional update)
 */
export function linkProductsToVendor(
  vendorId: string,
  productIds: string[],
  currentVendors: Vendor[],
  currentProducts: Product[]
): {
  updatedVendors: Vendor[];
  updatedProducts: Product[];
} {
  const vendor = currentVendors.find(v => v.id === vendorId);
  const vendorName = vendor ? vendor.businessName : '';

  // 1. Update Vendor
  const updatedVendors = currentVendors.map(v => {
    if (v.id === vendorId) {
      return {
        ...v,
        linkedProductIds: productIds,
        updatedAt: new Date().toISOString(),
      };
    }
    return v;
  });

  // 2. Update Products
  const updatedProducts = currentProducts.map(p => {
    const shouldLink = productIds.includes(p.id);
    if (shouldLink) {
      return {
        ...p,
        vendorId,
        vendorName,
        updatedAt: new Date().toISOString(),
      };
    } else if (p.vendorId === vendorId) {
      // Unlink if was previously linked to this vendor
      return {
        ...p,
        vendorId: undefined,
        vendorName: undefined,
        updatedAt: new Date().toISOString(),
      };
    }
    return p;
  });

  saveStoredVendors(updatedVendors);
  saveStoredProducts(updatedProducts);

  return {
    updatedVendors,
    updatedProducts,
  };
}

/**
 * Records a new purchase bill from a vendor and increases inventory stock
 */
export function recordPurchaseAndUpdateInventory(
  purchase: Purchase,
  currentProducts: Product[],
  currentPurchases: Purchase[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[]
): {
  updatedProducts: Product[];
  updatedPurchases: Purchase[];
  updatedVendors: Vendor[];
  updatedLedger: VendorLedgerEntry[];
  updatedLedgerEntries: VendorLedgerEntry[];
} {
  const pricingSettings = getStoredPricingSettings();

  // 1. Update product stock and cost batches for purchased items
  const updatedProducts = currentProducts.map(originalProd => {
    const pItem = purchase.items.find(it => 
      it.productId === originalProd.id ||
      (it.internalId && originalProd.internalId && it.internalId.trim().toLowerCase() === originalProd.internalId.trim().toLowerCase()) ||
      (it.productName && originalProd.name && it.productName.trim().toLowerCase() === originalProd.name.trim().toLowerCase())
    );
    if (!pItem) return originalProd;

    // Ensure product batches are initialized
    const prod = ensureProductBatches(originalProd);

    const previousStock = prod.stockQuantity || 0;
    const qtyAdded = pItem.quantity || 1;
    const newStock = previousStock + qtyAdded;
    const purchaseUnitPrice = Number(pItem.unitPrice) || 0;

    // Build the new CostBatch for this purchase
    const newBatch: CostBatch = {
      id: `batch-pur-${purchase.id}-${pItem.productId}-${Date.now()}`,
      purchaseId: purchase.id,
      billNumber: purchase.billNumber,
      vendorId: purchase.vendorId,
      vendorName: purchase.vendorName,
      date: purchase.date || new Date().toISOString(),
      quantity: qtyAdded,
      remainingQuantity: qtyAdded,
      unitCost: purchaseUnitPrice,
      notes: purchase.notes || `Purchase Bill #${purchase.billNumber} from ${purchase.vendorName}`,
    };

    const updatedCostBatches = [...(prod.costBatches || []), newBatch];

    // Determine if inventory catalog prices should be updated
    const shouldUpdatePrices = purchase.updatePricesInInventory !== false;
    let newCostPrice = prod.costPrice;
    let newSellingPrices = prod.sellingPrices;

    if (shouldUpdatePrices && purchaseUnitPrice > 0) {
      newCostPrice = purchaseUnitPrice;
      newSellingPrices = generateProductSellingPrices(purchaseUnitPrice, pricingSettings, prod.sellingPrices);
    } else if ((prod.costPrice === undefined || prod.costPrice === 0) && purchaseUnitPrice > 0) {
      newCostPrice = purchaseUnitPrice;
      newSellingPrices = generateProductSellingPrices(purchaseUnitPrice, pricingSettings, prod.sellingPrices);
    }

    saveStockLog({
      id: `log-${Date.now()}-${prod.id}`,
      productId: prod.id,
      productName: prod.name,
      internalId: prod.internalId,
      brandName: prod.brandName,
      typeName: prod.typeName,
      unit: prod.unit,
      change: qtyAdded,
      previousStock,
      newStock,
      reason: 'Purchase',
      movementType: 'purchase',
      referenceId: purchase.id,
      referenceNumber: purchase.billNumber || purchase.id,
      entityName: purchase.vendorName,
      unitRate: purchaseUnitPrice,
      totalMovementValue: Math.round(qtyAdded * purchaseUnitPrice),
      locationName: prod.locationName,
      cabinNumber: prod.cabinNumber,
      timestamp: purchase.date || new Date().toISOString(),
      notes: `Purchase bill #${purchase.billNumber || purchase.id} from ${purchase.vendorName} (+${qtyAdded} ${prod.unit} @ ₨ ${purchaseUnitPrice.toLocaleString()})`,
    });

    return {
      ...prod,
      stockQuantity: newStock,
      costPrice: newCostPrice,
      sellingPrices: newSellingPrices,
      lastPurchasePrice: purchaseUnitPrice > 0 ? purchaseUnitPrice : prod.lastPurchasePrice,
      lastPurchaseDate: purchase.date || new Date().toISOString(),
      costBatches: updatedCostBatches,
      vendorId: purchase.vendorId || prod.vendorId,
      vendorName: purchase.vendorName || prod.vendorName,
      updatedAt: new Date().toISOString(),
    };
  });

  // 2. Counterparty link: check if vendor matches an existing customer
  const currentCustomers = getStoredCustomers();
  const targetVendor = currentVendors.find(v => v.id === purchase.vendorId);
  const matchingCustomer = targetVendor ? findMatchingCustomerForVendor(targetVendor, currentCustomers) : undefined;

  const finalizedPurchase: Purchase = {
    ...purchase,
    customerId: matchingCustomer ? matchingCustomer.id : purchase.customerId,
  };

  if (matchingCustomer && targetVendor) {
    if (matchingCustomer.linkedVendorId !== targetVendor.id) {
      const updatedCusts = currentCustomers.map(c => 
        c.id === matchingCustomer.id ? { ...c, linkedVendorId: targetVendor.id, updatedAt: new Date().toISOString() } : c
      );
      saveStoredCustomers(updatedCusts);
    }
  }

  // Add purchase to list
  const updatedPurchases = [finalizedPurchase, ...currentPurchases];

  // 3. If amount paid on spot > 0, record Cash Sent entry with deterministic ID
  let updatedLedger = deduplicateVendorLedger(currentLedger);
  if (purchase.amountPaid > 0) {
    const cashEntryId = `CSH-PUR-${purchase.id}`;
    const cashEntry: VendorLedgerEntry = {
      id: cashEntryId,
      vendorId: purchase.vendorId,
      vendorName: purchase.vendorName,
      date: purchase.date || new Date().toISOString(),
      type: 'cash_sent',
      entryCode: 'Cash',
      billNumber: purchase.billNumber || purchase.id,
      referenceId: purchase.id,
      description: `Cash payment made against bill #${purchase.billNumber || purchase.id}`,
      debit: purchase.amountPaid,
      credit: 0,
      amount: purchase.amountPaid,
      paymentMethod: (purchase.paymentMethod as any) || 'Cash',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const withoutExisting = updatedLedger.filter(e => e.id !== cashEntryId && !(e.referenceId === purchase.id && (e.id.startsWith('vleg-pay-') || e.id.startsWith('CSH-'))));
    updatedLedger = [cashEntry, ...withoutExisting];
  }

  // 4. Update vendor's linkedProductIds and recalculate balance & totalPurchases
  const purchasedProdIds = purchase.items.map(it => it.productId);
  const updatedVendors = currentVendors.map(v => {
    if (v.id === purchase.vendorId) {
      const merged = Array.from(new Set([...(v.linkedProductIds || []), ...purchasedProdIds]));
      const newBal = calculateVendorBalance(v.id, currentVendors, updatedPurchases, [], updatedLedger, v.businessName, currentCustomers);
      const newTotalPurchases = updatedPurchases
        .filter(p => p.vendorId === v.id)
        .reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
      return {
        ...v,
        linkedCustomerId: matchingCustomer ? matchingCustomer.id : v.linkedCustomerId,
        currentBalance: newBal,
        totalPurchases: newTotalPurchases,
        linkedProductIds: merged,
        updatedAt: new Date().toISOString(),
      };
    }
    return v;
  });

  // Persist all
  saveStoredProducts(updatedProducts);
  saveStoredPurchases(updatedPurchases);
  saveStoredVendors(updatedVendors);
  saveStoredVendorLedger(updatedLedger);

  return {
    updatedProducts,
    updatedPurchases,
    updatedVendors,
    updatedLedger,
    updatedLedgerEntries: updatedLedger,
  };
}

/**
 * Updates an edited purchase bill and adjusts inventory stock differences
 */
export function updatePurchaseAndUpdateAll(
  editedPurchase: Purchase,
  originalPurchase: Purchase,
  currentProducts: Product[],
  currentPurchases: Purchase[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[]
): {
  updatedProducts: Product[];
  updatedPurchases: Purchase[];
  updatedVendors: Vendor[];
  updatedLedger: VendorLedgerEntry[];
  updatedLedgerEntries: VendorLedgerEntry[];
} {
  const pricingSettings = getStoredPricingSettings();

  // 1. Adjust stock delta & batches
  const updatedProducts = currentProducts.map(originalProd => {
    const oldItem = originalPurchase.items.find(it => 
      it.productId === originalProd.id ||
      (it.internalId && originalProd.internalId && it.internalId.trim().toLowerCase() === originalProd.internalId.trim().toLowerCase()) ||
      (it.productName && originalProd.name && it.productName.trim().toLowerCase() === originalProd.name.trim().toLowerCase())
    );
    const newItem = editedPurchase.items.find(it => 
      it.productId === originalProd.id ||
      (it.internalId && originalProd.internalId && it.internalId.trim().toLowerCase() === originalProd.internalId.trim().toLowerCase()) ||
      (it.productName && originalProd.name && it.productName.trim().toLowerCase() === originalProd.name.trim().toLowerCase())
    );

    if (!oldItem && !newItem) return originalProd;

    const prod = ensureProductBatches(originalProd);

    const oldQty = oldItem ? (oldItem.quantity || 1) : 0;
    const newQty = newItem ? (newItem.quantity || 1) : 0;
    const stockDelta = newQty - oldQty;

    const currentStock = prod.stockQuantity || 0;
    const newStock = Math.max(0, currentStock + stockDelta);

    let updatedBatches = (prod.costBatches || []).map(batch => {
      if (batch.purchaseId === editedPurchase.id) {
        if (!newItem) {
          return null; // removed from bill
        }
        const deltaBatchQty = newQty - oldQty;
        const newRemaining = Math.max(0, (batch.remainingQuantity || 0) + deltaBatchQty);
        return {
          ...batch,
          billNumber: editedPurchase.billNumber,
          vendorId: editedPurchase.vendorId,
          vendorName: editedPurchase.vendorName,
          date: editedPurchase.date || batch.date,
          quantity: newQty,
          remainingQuantity: newRemaining,
          unitCost: newItem.unitPrice,
        };
      }
      return batch;
    }).filter(Boolean) as CostBatch[];

    if (newItem && !oldItem) {
      const newBatch: CostBatch = {
        id: `batch-pur-${editedPurchase.id}-${newItem.productId}-${Date.now()}`,
        purchaseId: editedPurchase.id,
        billNumber: editedPurchase.billNumber,
        vendorId: editedPurchase.vendorId,
        vendorName: editedPurchase.vendorName,
        date: editedPurchase.date || new Date().toISOString(),
        quantity: newQty,
        remainingQuantity: newQty,
        unitCost: newItem.unitPrice,
        notes: `Purchase Bill #${editedPurchase.billNumber}`,
      };
      updatedBatches.push(newBatch);
    }

    if (stockDelta !== 0) {
      saveStockLog({
        id: `log-${Date.now()}-${prod.id}`,
        productId: prod.id,
        productName: prod.name,
        internalId: prod.internalId,
        brandName: prod.brandName,
        typeName: prod.typeName,
        unit: prod.unit,
        change: stockDelta,
        previousStock: currentStock,
        newStock,
        reason: 'Adjustment',
        movementType: 'purchase',
        referenceId: editedPurchase.id,
        referenceNumber: editedPurchase.billNumber || editedPurchase.id,
        entityName: editedPurchase.vendorName,
        unitRate: Number(newItem?.unitPrice || 0),
        totalMovementValue: Math.abs(stockDelta) * Number(newItem?.unitPrice || 0),
        locationName: prod.locationName,
        cabinNumber: prod.cabinNumber,
        timestamp: new Date().toISOString(),
        notes: `Updated Purchase bill #${editedPurchase.billNumber} (Old Qty: ${oldQty} -> New Qty: ${newQty})`,
      });
    }

    const shouldUpdatePrices = editedPurchase.updatePricesInInventory !== false;
    let newCostPrice = prod.costPrice;
    let newSellingPrices = prod.sellingPrices;

    if (shouldUpdatePrices && newItem && Number(newItem.unitPrice) > 0) {
      newCostPrice = Number(newItem.unitPrice);
      newSellingPrices = generateProductSellingPrices(newCostPrice, pricingSettings, prod.sellingPrices);
    } else if (prod.costPrice === undefined || prod.costPrice === 0) {
      const activeFifoCost = getActiveFifoCost({
        costBatches: updatedBatches,
        costPrice: prod.costPrice,
      });
      if (activeFifoCost > 0) {
        newCostPrice = activeFifoCost;
        newSellingPrices = generateProductSellingPrices(activeFifoCost, pricingSettings, prod.sellingPrices);
      }
    }

    return {
      ...prod,
      stockQuantity: newStock,
      costPrice: newCostPrice,
      sellingPrices: newSellingPrices,
      lastPurchasePrice: (newItem && Number(newItem.unitPrice) > 0) ? Number(newItem.unitPrice) : prod.lastPurchasePrice,
      lastPurchaseDate: editedPurchase.date || prod.lastPurchaseDate,
      costBatches: updatedBatches,
      updatedAt: new Date().toISOString(),
    };
  });

  // 2. Update purchases list
  const updatedPurchases = currentPurchases.map(p => (p.id === editedPurchase.id ? { ...editedPurchase, updatedAt: new Date().toISOString() } : p));

  // 3. Update cash entry if amountPaid changed
  let updatedLedger = [...currentLedger];
  const cashEntryIndex = updatedLedger.findIndex(e => e.referenceId === editedPurchase.id && e.type === 'cash_sent');
  
  if (editedPurchase.amountPaid > 0) {
    if (cashEntryIndex >= 0) {
      updatedLedger[cashEntryIndex] = {
        ...updatedLedger[cashEntryIndex],
        vendorId: editedPurchase.vendorId,
        date: editedPurchase.date || updatedLedger[cashEntryIndex].date,
        billNumber: editedPurchase.billNumber,
        amount: editedPurchase.amountPaid,
        debit: editedPurchase.amountPaid,
        description: `Cash payment made against bill #${editedPurchase.billNumber || editedPurchase.id}`,
        updatedAt: new Date().toISOString(),
      };
    } else {
      updatedLedger.push({
        id: `CSH-${Date.now()}`,
        vendorId: editedPurchase.vendorId,
        date: editedPurchase.date || new Date().toISOString(),
        type: 'cash_sent',
        entryCode: 'Cash',
        billNumber: editedPurchase.billNumber,
        referenceId: editedPurchase.id,
        description: `Cash payment made against bill #${editedPurchase.billNumber || editedPurchase.id}`,
        debit: editedPurchase.amountPaid,
        credit: 0,
        amount: editedPurchase.amountPaid,
        paymentMethod: 'Cash',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  } else {
    if (cashEntryIndex >= 0) {
      updatedLedger.splice(cashEntryIndex, 1);
    }
  }

  saveStoredProducts(updatedProducts);
  saveStoredPurchases(updatedPurchases);
  saveStoredVendors(currentVendors);
  saveStoredVendorLedger(updatedLedger);

  return {
    updatedProducts,
    updatedPurchases,
    updatedVendors: currentVendors,
    updatedLedger,
    updatedLedgerEntries: updatedLedger,
  };
}

/**
 * Deletes a purchase bill and reverts added inventory stock
 */
export function voidPurchaseAndUpdateAll(
  purchaseId: string,
  voidReason: string = 'Voided purchase bill',
  voidedBy: string = 'Admin',
  currentProducts: Product[],
  currentPurchases: Purchase[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[],
  currentCashBook?: CashBookEntry[]
): {
  updatedProducts: Product[];
  updatedPurchases: Purchase[];
  updatedVendors: Vendor[];
  updatedLedger: VendorLedgerEntry[];
  updatedLedgerEntries: VendorLedgerEntry[];
  updatedCashBook: CashBookEntry[];
  createdCashReversal?: CashBookEntry;
  auditLogEntry?: SystemAuditLog;
} {
  const purchaseToVoid = currentPurchases.find(p => p.id === purchaseId);
  const cashBookList = currentCashBook || getStoredCashBookEntries();
  if (!purchaseToVoid || purchaseToVoid.isVoided) {
    return {
      updatedProducts: currentProducts,
      updatedPurchases: currentPurchases,
      updatedVendors: currentVendors,
      updatedLedger: currentLedger,
      updatedLedgerEntries: currentLedger,
      updatedCashBook: cashBookList,
    };
  }

  const now = new Date().toISOString();
  const pricingSettings = getStoredPricingSettings();

  // 1. Revert product stock & remove batches from this purchase
  const updatedProducts = currentProducts.map(originalProd => {
    const pItem = purchaseToVoid.items.find(it => it.productId === originalProd.id);
    if (!pItem) return originalProd;

    const prod = ensureProductBatches(originalProd);
    const qtyToRemove = pItem.quantity || 1;
    const currentStock = prod.stockQuantity || 0;
    const newStock = Math.max(0, currentStock - qtyToRemove);

    const updatedBatches = (prod.costBatches || []).filter(b => b.purchaseId !== purchaseId);

    saveStockLog({
      id: `log-void-pur-${Date.now()}-${prod.id}`,
      productId: prod.id,
      productName: prod.name,
      internalId: prod.internalId,
      brandName: prod.brandName,
      typeName: prod.typeName,
      unit: prod.unit,
      change: -qtyToRemove,
      previousStock: currentStock,
      newStock,
      reason: 'Adjustment',
      movementType: 'void_reversal',
      referenceId: purchaseToVoid.id,
      referenceNumber: purchaseToVoid.billNumber || purchaseToVoid.id,
      entityName: purchaseToVoid.vendorName,
      unitRate: Number(pItem.unitPrice || 0),
      totalMovementValue: Math.round(qtyToRemove * Number(pItem.unitPrice || 0)),
      locationName: prod.locationName,
      cabinNumber: prod.cabinNumber,
      timestamp: now,
      notes: `VOIDED Purchase #${purchaseToVoid.billNumber || purchaseToVoid.id} (-${qtyToRemove}) • Reason: ${voidReason}`,
    });

    const activeFifoCost = getActiveFifoCost({
      costBatches: updatedBatches,
      costPrice: prod.costPrice,
    });

    let newCostPrice = prod.costPrice;
    if (prod.costPrice === Number(pItem.unitPrice)) {
      const remainingWithStock = updatedBatches.filter(b => (b.remainingQuantity || 0) > 0);
      const latestRemaining = remainingWithStock[remainingWithStock.length - 1] || updatedBatches[updatedBatches.length - 1];
      if (latestRemaining && latestRemaining.unitCost > 0) {
        newCostPrice = latestRemaining.unitCost;
      } else if (activeFifoCost > 0) {
        newCostPrice = activeFifoCost;
      }
    }

    const nextSellingPrices = newCostPrice > 0
      ? generateProductSellingPrices(newCostPrice, pricingSettings, prod.sellingPrices)
      : prod.sellingPrices;

    return {
      ...prod,
      stockQuantity: newStock,
      costPrice: newCostPrice,
      sellingPrices: nextSellingPrices,
      costBatches: updatedBatches,
      updatedAt: now,
    };
  });

  // 2. Mark Purchase as voided (never remove)
  const updatedPurchases = currentPurchases.map(p =>
    p.id === purchaseId
      ? { ...p, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : p
  );

  // 3. Void linked ledger entries
  const purBillNum = purchaseToVoid.billNumber?.trim().toLowerCase();
  const purIdLower = purchaseId.trim().toLowerCase();
  let linkedCashPaid = 0;

  const updatedLedger = deduplicateVendorLedger(currentLedger).map(e => {
    const matchesRef = Boolean(e.referenceId && e.referenceId.trim().toLowerCase() === purIdLower);
    const matchesId = e.id === purchaseId || e.id === `CSH-PUR-${purchaseId}` || e.id.toLowerCase().includes(purIdLower);
    const matchesBill = Boolean(purBillNum && e.billNumber && e.billNumber.trim().toLowerCase() === purBillNum && e.vendorId === purchaseToVoid.vendorId);
    if ((matchesRef || matchesId || matchesBill) && !e.isVoided) {
      if (e.type === 'cash_sent' || (e.type as string) === 'debit') {
        linkedCashPaid = addFinancial(linkedCashPaid, Number(e.debit ?? e.amount ?? 0));
      }
      return { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now };
    }
    return e;
  });

  // 4. Reverse cash outflow in Cash Book if any payment was made
  const cashPaidToReverse = Math.max(Number(purchaseToVoid.amountPaid) || 0, linkedCashPaid);
  let updatedCashBook = [...cashBookList];
  let createdCashReversal: CashBookEntry | undefined;
  if (cashPaidToReverse > 0) {
    const ch = resolveChannelFromMethodLocal(purchaseToVoid.paymentMethod);
    createdCashReversal = {
      id: `CBR-REV-PUR-${Date.now()}`,
      entryNumber: getNextCashBookNumber(updatedCashBook),
      date: now,
      entryType: 'void_reversal',
      classification: 'void_reversal',
      affectsProfit: false,
      direction: 'in',
      amount: cashPaidToReverse,
      channel: ch,
      paymentMethod: (purchaseToVoid.paymentMethod as any) || 'Cash',
      partyName: purchaseToVoid.vendorName || 'Supplier',
      sourceEntityType: 'purchase',
      sourceEntityId: purchaseToVoid.id,
      reversesId: purchaseToVoid.id,
      isReversal: true,
      voidReason,
      title: `Void Purchase Bill #${purchaseToVoid.billNumber || purchaseToVoid.id}`,
      notes: `Reversed purchase payment • Reason: ${voidReason}`,
      createdBy: voidedBy,
      createdAt: now,
      updatedAt: now,
    };
    updatedCashBook = [createdCashReversal, ...updatedCashBook];
    saveStoredCashBookEntries(updatedCashBook);
  }

  // 5. Recalculate vendor balance and active totalPurchases
  const updatedVendors = currentVendors.map(v => {
    if (v.id === purchaseToVoid.vendorId) {
      const newBalance = calculateVendorBalance(v.id, currentVendors, updatedPurchases, [], updatedLedger);
      const newTotalPurchases = updatedPurchases
        .filter(p => !p.isVoided && !p.isReversal && p.vendorId === v.id)
        .reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
      return {
        ...v,
        currentBalance: newBalance,
        totalPurchases: newTotalPurchases,
        updatedAt: now,
      };
    }
    return v;
  });

  saveStoredProducts(updatedProducts);
  saveStoredPurchases(updatedPurchases);
  saveStoredVendors(updatedVendors);
  saveStoredVendorLedger(updatedLedger);

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'purchase',
    entityId: purchaseToVoid.id,
    referenceNumber: purchaseToVoid.billNumber || purchaseToVoid.id,
    partyName: purchaseToVoid.vendorName,
    amount: Number(purchaseToVoid.totalAmount) || 0,
    cashImpact: createdCashReversal ? cashPaidToReverse : 0,
    drawerImpact: createdCashReversal && createdCashReversal.channel === 'cash_drawer' ? cashPaidToReverse : 0,
    bankImpact: createdCashReversal && createdCashReversal.channel === 'bank' ? cashPaidToReverse : 0,
    reason: voidReason,
    reversalId: createdCashReversal?.id,
    performedBy: voidedBy,
    summary: `Voided Purchase #${purchaseToVoid.billNumber || purchaseToVoid.id} (Total ₨ ${(purchaseToVoid.totalAmount || 0).toLocaleString()}, Cash Reversed ₨ ${cashPaidToReverse.toLocaleString()})`,
  });

  return {
    updatedProducts,
    updatedPurchases,
    updatedVendors,
    updatedLedger,
    updatedLedgerEntries: updatedLedger,
    updatedCashBook,
    createdCashReversal,
    auditLogEntry,
  };
}

export function deletePurchaseAndUpdateAll(
  purchaseId: string,
  currentProducts: Product[],
  currentPurchases: Purchase[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[],
  voidReason: string = 'Voided purchase bill',
  voidedBy: string = 'Admin'
) {
  return voidPurchaseAndUpdateAll(purchaseId, voidReason, voidedBy, currentProducts, currentPurchases, currentVendors, currentLedger);
}

/**
 * Retrieves the complete purchase order history for a specific product
 */
export function getProductPurchaseHistory(
  productId: string,
  purchases: Purchase[]
): ProductPurchaseHistoryItem[] {
  const history: ProductPurchaseHistoryItem[] = [];

  for (const p of purchases) {
    if (!p.items) continue;
    const item = p.items.find(it => it.productId === productId);
    if (item) {
      history.push({
        purchaseId: p.id,
        billNumber: p.billNumber || p.id,
        vendorId: p.vendorId,
        vendorName: p.vendorName || 'Vendor',
        date: p.date || p.createdAt,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.totalPrice || (item.quantity * item.unitPrice),
      });
    }
  }

  return history.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

// ----------------------------------------------------------------------------
// CUSTOMER & VENDOR RETURNS ENGINE
// ----------------------------------------------------------------------------

export const INITIAL_CUSTOMER_RETURNS: CustomerReturn[] = [];

export const INITIAL_VENDOR_RETURNS: VendorReturn[] = [];

export function getStoredCustomerReturns(): CustomerReturn[] {
  try {
    const raw = localStorage.getItem(CUSTOMER_RETURNS_KEY);
    if (!raw) {
      saveStoredCustomerReturns(INITIAL_CUSTOMER_RETURNS);
      return INITIAL_CUSTOMER_RETURNS;
    }
    return JSON.parse(raw);
  } catch (err) {
    return INITIAL_CUSTOMER_RETURNS;
  }
}

export function saveStoredCustomerReturns(returns: CustomerReturn[]): void {
  debouncedLocalStorageSet(CUSTOMER_RETURNS_KEY, returns);
}

export function getStoredVendorReturns(): VendorReturn[] {
  try {
    const raw = localStorage.getItem(VENDOR_RETURNS_KEY);
    if (!raw) {
      saveStoredVendorReturns(INITIAL_VENDOR_RETURNS);
      return INITIAL_VENDOR_RETURNS;
    }
    return JSON.parse(raw);
  } catch (err) {
    return INITIAL_VENDOR_RETURNS;
  }
}

export function saveStoredVendorReturns(returns: VendorReturn[]): void {
  debouncedLocalStorageSet(VENDOR_RETURNS_KEY, returns);
}

export function getNextCustomerReturnId(returns: CustomerReturn[]): { id: string; returnNumber: string; creditNoteNumber: string } {
  let highestNum = 1000;
  for (const r of returns) {
    const match = (r.id || '').match(/CRTN-(\d+)/i) || (r.returnNumber || '').match(/CR-.*-(\d+)/i);
    if (match && match[1]) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > highestNum) highestNum = num;
    }
  }
  const nextNum = highestNum + 1;
  const year = new Date().getFullYear();
  return {
    id: `CRTN-${nextNum}`,
    returnNumber: `CR-${year}-${String(nextNum).slice(-3)}`,
    creditNoteNumber: `CN-${nextNum}`,
  };
}

export function getNextVendorReturnId(returns: VendorReturn[]): { id: string; returnNumber: string; debitNoteNumber: string } {
  let highestNum = 2000;
  let highestDebitNote = 100;
  for (const r of returns) {
    const match = (r.id || '').match(/VRTN-(\d+)/i) || (r.returnNumber || '').match(/VR-.*-(\d+)/i);
    if (match && match[1]) {
      const num = parseInt(match[1], 10);
      if (!isNaN(num) && num > highestNum) highestNum = num;
    }
    const dnMatch = (r.debitNoteNumber || '').match(/DN-(\d+)/i);
    if (dnMatch && dnMatch[1]) {
      const num = parseInt(dnMatch[1], 10);
      if (!isNaN(num) && num > highestDebitNote) highestDebitNote = num;
    }
  }
  const nextNum = highestNum + 1;
  const nextDn = highestDebitNote + 1;
  const year = new Date().getFullYear();
  return {
    id: `VRTN-${nextNum}`,
    returnNumber: `VR-${year}-${String(nextNum).slice(-3)}`,
    debitNoteNumber: `DN-${nextDn}`,
  };
}

export function isMatchingReturnItem(
  sourceItem: { productId?: string; internalId?: string; productName?: string },
  returnItem: { productId?: string; internalId?: string; productName?: string }
): boolean {
  if (sourceItem.productId && returnItem.productId) {
    return sourceItem.productId === returnItem.productId;
  }
  if (sourceItem.internalId && returnItem.internalId) {
    return sourceItem.internalId.trim().toLowerCase() === returnItem.internalId.trim().toLowerCase();
  }
  if (sourceItem.productName && returnItem.productName) {
    return sourceItem.productName.trim().toLowerCase() === returnItem.productName.trim().toLowerCase();
  }
  return false;
}

export function isMatchingSaleId(
  sale: Sale,
  referencedSaleId?: string
): boolean {
  if (!referencedSaleId) return false;
  const ref = referencedSaleId.trim().toLowerCase().replace(/^[#\s]+/, '');
  const sId = (sale.id || '').trim().toLowerCase().replace(/^[#\s]+/, '');
  const sInv = ((sale as any).invoiceNumber || '').trim().toLowerCase().replace(/^[#\s]+/, '');
  if (ref === sId || (sInv !== '' && ref === sInv)) return true;
  // Also match pure numeric IDs e.g. "INV-1001" and "1001"
  const refDigits = ref.replace(/\D/g, '');
  const sIdDigits = sId.replace(/\D/g, '');
  if (refDigits && sIdDigits && refDigits === sIdDigits) return true;
  return false;
}

export function isMatchingPurchaseId(
  purchase: Purchase,
  referencedPurchaseId?: string,
  referencedBillNumber?: string
): boolean {
  const pId = purchase.id.trim().toLowerCase();
  const pBill = purchase.billNumber ? purchase.billNumber.trim().toLowerCase() : '';
  
  if (referencedPurchaseId) {
    const refP = referencedPurchaseId.trim().toLowerCase();
    if (refP === pId || (pBill !== '' && refP === pBill)) return true;
  }
  if (referencedBillNumber) {
    const refB = referencedBillNumber.trim().toLowerCase();
    if (refB === pId || (pBill !== '' && refB === pBill)) return true;
  }
  return false;
}

/**
 * Calculates the exact return eligibility for an item from a specific Sale.
 * It computes original sold quantity, already returned quantity across other credit notes,
 * and the remaining returnable quantity to prevent double-returning.
 */
export function calculateSaleItemReturnableQty(
  sale: Sale,
  item: { productId?: string; internalId?: string; productName?: string },
  customerReturns: CustomerReturn[] = [],
  excludeReturnId?: string
): {
  soldQty: number;
  alreadyReturnedQty: number;
  remainingQty: number;
  isFullyReturned: boolean;
} {
  const saleItem = (sale.items || []).find(sItem => isMatchingReturnItem(sItem, item));

  const soldQty = saleItem ? (Number(saleItem.quantity) || 0) : 0;

  // Find all other returns linked to this exact sale
  const linkedReturns = customerReturns.filter(r => {
    if (excludeReturnId && r.id === excludeReturnId) return false;
    return isMatchingSaleId(sale, r.saleId);
  });

  let alreadyReturnedQty = 0;
  for (const ret of linkedReturns) {
    for (const rItem of ret.items || []) {
      if (isMatchingReturnItem(item, rItem) || (saleItem && isMatchingReturnItem(saleItem, rItem))) {
        alreadyReturnedQty += (Number(rItem.quantity) || 0);
      }
    }
  }

  const remainingQty = Math.max(0, soldQty - alreadyReturnedQty);
  return {
    soldQty,
    alreadyReturnedQty,
    remainingQty,
    isFullyReturned: soldQty > 0 && remainingQty === 0,
  };
}

/**
 * Calculates the exact return eligibility for an item from a specific Purchase.
 */
export function calculatePurchaseItemReturnableQty(
  purchase: Purchase,
  item: { productId?: string; internalId?: string; productName?: string },
  vendorReturns: VendorReturn[] = [],
  excludeReturnId?: string
): {
  purchasedQty: number;
  alreadyReturnedQty: number;
  remainingQty: number;
  isFullyReturned: boolean;
} {
  const purchaseItem = (purchase.items || []).find(pItem => isMatchingReturnItem(pItem, item));

  const purchasedQty = purchaseItem ? (Number(purchaseItem.quantity) || 0) : 0;

  const linkedReturns = vendorReturns.filter(r => {
    if (excludeReturnId && r.id === excludeReturnId) return false;
    return isMatchingPurchaseId(purchase, r.purchaseId, (r as any).billNumber);
  });

  let alreadyReturnedQty = 0;
  for (const ret of linkedReturns) {
    for (const rItem of ret.items || []) {
      if (isMatchingReturnItem(item, rItem) || (purchaseItem && isMatchingReturnItem(purchaseItem, rItem))) {
        alreadyReturnedQty += (Number(rItem.quantity) || 0);
      }
    }
  }

  const remainingQty = Math.max(0, purchasedQty - alreadyReturnedQty);
  return {
    purchasedQty,
    alreadyReturnedQty,
    remainingQty,
    isFullyReturned: purchasedQty > 0 && remainingQty === 0,
  };
}

/**
 * Synchronizes a list of sales with customer returns, dynamically computing
 * net quantities, net invoice totals, and linked return summaries.
 */
export function syncSalesWithReturns(
  sales: Sale[],
  returns: CustomerReturn[]
): Sale[] {
  const activeReturns = (returns || []).filter(r => !r.isVoided && !r.isReversal);
  return sales.map(sale => {
    // Find all active returns that reference this sale
    const linkedReturns = activeReturns.filter(r => isMatchingSaleId(sale, r.saleId));

    if (linkedReturns.length === 0) {
      const cleanedItems = (sale.items || []).map(item => ({
        ...item,
        returnedQuantity: 0,
        netQuantity: item.quantity,
        netTotalPrice: item.totalPrice || (item.quantity * item.unitPrice),
      }));

      return {
        ...sale,
        items: cleanedItems,
        hasReturns: false,
        totalReturnedAmount: 0,
        totalCashRefunded: 0,
        netAmountReceived: sale.amountReceived,
        netAmount: sale.totalAmount,
        netBalanceDue: sale.balanceDue,
        returnedItemsCount: 0,
        returnsList: [],
      };
    }

    const updatedItems = (sale.items || []).map(item => {
      let itemReturnedQty = 0;
      for (const ret of linkedReturns) {
        for (const rItem of ret.items || []) {
          if (isMatchingReturnItem(item, rItem)) {
            itemReturnedQty += (Number(rItem.quantity) || 0);
          }
        }
      }

      const boundedRetQty = Math.min(item.quantity, itemReturnedQty);
      const netQty = Math.max(0, item.quantity - boundedRetQty);
      const netTotal = netQty * item.unitPrice;

      return {
        ...item,
        returnedQuantity: boundedRetQty,
        netQuantity: netQty,
        netTotalPrice: netTotal,
      };
    });

    const totalRefunds = linkedReturns.reduce((sum, r) => sum + (Number(r.totalRefundAmount) || 0), 0);
    const totalUnitsReturned = updatedItems.reduce((sum, it) => sum + (it.returnedQuantity || 0), 0);
    const netAmount = Math.max(0, (sale.totalAmount || 0) - totalRefunds);

    // Track total cash/bank refunds issued on this sale
    const totalCashRefunds = linkedReturns
      .filter(r => r.refundMethod === 'cash_refund' || r.refundMethod === 'bank_refund' || (r as any).refundMethod === 'cash')
      .reduce((sum, r) => sum + (Number(r.totalRefundAmount) || 0), 0);

    const isCreditOrPartial = sale.paymentType === 'credit' || sale.paymentType === 'partial' || (sale.balanceDue > 0);
    const netBalanceDue = isCreditOrPartial 
      ? Math.max(0, netAmount - (Number(sale.amountReceived) || 0))
      : 0;

    const netAmountReceived = Math.max(0, (Number(sale.amountReceived) || 0) - totalCashRefunds);

    const returnSummaries: SaleReturnSummary[] = linkedReturns.map(r => ({
      returnId: r.id,
      returnNumber: r.returnNumber,
      creditNoteNumber: r.creditNoteNumber,
      date: r.date || r.createdAt,
      totalRefundAmount: Number(r.totalRefundAmount) || 0,
      refundMethod: r.refundMethod,
      itemsCount: r.items?.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0) || 0,
    }));

    return {
      ...sale,
      items: updatedItems,
      hasReturns: totalRefunds > 0 || totalUnitsReturned > 0,
      totalReturnedAmount: totalRefunds,
      totalCashRefunded: totalCashRefunds,
      netAmountReceived,
      netAmount,
      netBalanceDue,
      returnedItemsCount: totalUnitsReturned,
      returnsList: returnSummaries,
    };
  });
}

/**
 * Synchronizes a list of purchases with vendor returns, dynamically computing
 * net quantities, net bill totals, and linked return summaries.
 */
export function syncPurchasesWithReturns(
  purchases: Purchase[],
  returns: VendorReturn[]
): Purchase[] {
  const activeReturns = (returns || []).filter(r => !r.isVoided && !r.isReversal);
  return purchases.map(purchase => {
    const linkedReturns = activeReturns.filter(r => isMatchingPurchaseId(purchase, r.purchaseId, (r as any).billNumber));

    if (linkedReturns.length === 0) {
      const cleanedItems = (purchase.items || []).map(item => ({
        ...item,
        returnedQuantity: 0,
        netQuantity: item.quantity,
        netTotalPrice: item.totalPrice || (item.quantity * item.unitPrice),
      }));

      return {
        ...purchase,
        items: cleanedItems,
        hasReturns: false,
        totalReturnedAmount: 0,
        netAmount: purchase.totalAmount,
        netBalanceDue: purchase.balanceDue,
        returnedItemsCount: 0,
        returnsList: [],
      };
    }

    const updatedItems = (purchase.items || []).map(item => {
      let itemReturnedQty = 0;
      for (const ret of linkedReturns) {
        for (const rItem of ret.items || []) {
          if (isMatchingReturnItem(item, rItem)) {
            itemReturnedQty += (Number(rItem.quantity) || 0);
          }
        }
      }

      const boundedRetQty = Math.min(item.quantity, itemReturnedQty);
      const netQty = Math.max(0, item.quantity - boundedRetQty);
      const netTotal = netQty * item.unitPrice;

      return {
        ...item,
        returnedQuantity: boundedRetQty,
        netQuantity: netQty,
        netTotalPrice: netTotal,
      };
    });

    const totalRefunds = linkedReturns.reduce((sum, r) => sum + (Number(r.totalAmount) || 0), 0);
    const totalUnitsReturned = updatedItems.reduce((sum, it) => sum + (it.returnedQuantity || 0), 0);
    const netAmount = Math.max(0, (purchase.totalAmount || 0) - totalRefunds);
    const netBalanceDue = Math.max(0, netAmount - (Number(purchase.amountPaid) || 0));

    const returnSummaries: PurchaseReturnSummary[] = linkedReturns.map(r => ({
      returnId: r.id,
      returnNumber: r.returnNumber,
      debitNoteNumber: r.debitNoteNumber,
      date: r.date || r.createdAt,
      totalAmount: Number(r.totalAmount) || 0,
      settlementMethod: r.settlementMethod,
      itemsCount: r.items?.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0) || 0,
    }));

    return {
      ...purchase,
      items: updatedItems,
      hasReturns: totalRefunds > 0 || totalUnitsReturned > 0,
      totalReturnedAmount: totalRefunds,
      netAmount,
      netBalanceDue,
      returnedItemsCount: totalUnitsReturned,
      returnsList: returnSummaries,
    };
  });
}

/**
 * Records a Customer Return (Sales Return / Inward Return):
 * 1. Restocks products if condition === 'restock' (increases inventory count & adds StockLog)
 * 2. If refundMethod === 'khata_credit' and linked to a Customer, creates a CustomerLedgerEntry (Credit Note)
 *    so customer's receivable balance is accurately reduced
 * 3. Updates linked Sale invoice records dynamically
 * 4. Persists everything atomically.
 */
export function recordCustomerReturnAndUpdateInventory(
  returnDoc: CustomerReturn,
  currentProducts: Product[],
  currentReturns: CustomerReturn[],
  currentCustomers: Customer[] = [],
  currentLedger: CustomerLedgerEntry[] = [],
  currentSales: Sale[] = []
): {
  updatedProducts: Product[];
  updatedReturns: CustomerReturn[];
  updatedCustomers: Customer[];
  updatedLedger: CustomerLedgerEntry[];
  updatedSales: Sale[];
  updatedVendorLedger?: VendorLedgerEntry[];
} {
  const stockLogs = getStoredStockLogs();
  const now = new Date().toISOString();

  // 1. Process Product Restocking
  const updatedProducts = currentProducts.map(prod => {
    const returnItemsForProd = returnDoc.items.filter(it => it.productId === prod.id && it.condition === 'restock');
    if (returnItemsForProd.length === 0) return prod;

    const restockQty = returnItemsForProd.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
    if (restockQty <= 0) return prod;

    const previousStock = Number(prod.stockQuantity) || 0;
    const newStock = previousStock + restockQty;

    stockLogs.unshift({
      id: `log-cr-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      productId: prod.id,
      productName: prod.name,
      internalId: prod.internalId,
      brandName: prod.brandName,
      typeName: prod.typeName,
      unit: prod.unit,
      change: restockQty,
      previousStock,
      newStock,
      reason: 'Damage / Return',
      movementType: 'customer_return',
      referenceId: returnDoc.id,
      referenceNumber: returnDoc.returnNumber,
      entityName: returnDoc.customerName,
      unitRate: returnItemsForProd[0]?.returnRate || 0,
      totalMovementValue: Math.round(restockQty * (returnItemsForProd[0]?.returnRate || 0)),
      locationName: prod.locationName,
      cabinNumber: prod.cabinNumber,
      timestamp: returnDoc.date || now,
      notes: `Customer Return #${returnDoc.returnNumber} from ${returnDoc.customerName} (+${restockQty} restocked)`,
    });

    return {
      ...prod,
      stockQuantity: newStock,
      updatedAt: now,
    };
  });

  // 2. Add return to returns list
  const updatedReturns = [returnDoc, ...currentReturns.filter(r => r.id !== returnDoc.id)];

  // 3. Update customer total purchases if applicable
  const updatedCustomers = currentCustomers.map(cust => {
    if (returnDoc.customerId && cust.id === returnDoc.customerId) {
      return {
        ...cust,
        totalPurchases: Math.max(0, (cust.totalPurchases || 0) - (returnDoc.totalRefundAmount || 0)),
        updatedAt: now,
      };
    }
    return cust;
  });

  // 4. Customer Ledger entry for Credit Note
  let updatedLedger = [...currentLedger];
  if (returnDoc.customerId) {
    const existingEntryIndex = updatedLedger.findIndex(e => (e.id === `CLE-CR-${returnDoc.id}` || (e.referenceId === returnDoc.id && !e.id?.includes('PAY') && e.type !== 'cash_refund')));
    const ledgerEntry: CustomerLedgerEntry = {
      id: `CLE-CR-${returnDoc.id}`,
      customerId: returnDoc.customerId,
      customerName: returnDoc.customerName,
      date: returnDoc.date || now,
      type: 'payment_received', // In customer Khata, credits reduce what customer owes
      entryCode: returnDoc.creditNoteNumber || 'Credit Note',
      billNumber: returnDoc.returnNumber,
      referenceId: returnDoc.id,
      description: `Sales Return Credit Note #${returnDoc.returnNumber} (${returnDoc.items.map(it => `${it.productName} x${it.quantity}`).join(', ')})${returnDoc.saleId ? ` [Ref: ${returnDoc.saleId}]` : ''}`,
      debit: 0,
      credit: returnDoc.totalRefundAmount,
      amount: returnDoc.totalRefundAmount,
      receiptNumber: returnDoc.creditNoteNumber || returnDoc.returnNumber,
      notes: returnDoc.notes,
      createdAt: returnDoc.createdAt || now,
      updatedAt: now,
    };

    if (existingEntryIndex >= 0) {
      updatedLedger[existingEntryIndex] = ledgerEntry;
    } else {
      updatedLedger.push(ledgerEntry);
    }

    // 4.1. If refund was given in cash / bank, also record Cash Refund Paid entry so customer balance correctly nets to zero
    const isCashSettled = returnDoc.refundMethod === 'cash_refund' || returnDoc.refundMethod === 'bank_refund' || (returnDoc as any).refundMethod === 'cash';
    if (isCashSettled && returnDoc.totalRefundAmount > 0) {
      const payEntryId = `CLE-CR-PAY-${returnDoc.id}`;
      const existingPayIndex = updatedLedger.findIndex(e => e.id === payEntryId || e.referenceId === `PAY-${returnDoc.id}`);
      const baseMs = parseDateTimestamp(returnDoc.date || now);
      const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : now;

      const cashRefundEntry: CustomerLedgerEntry = {
        id: payEntryId,
        customerId: returnDoc.customerId,
        customerName: returnDoc.customerName,
        date: payDate,
        type: 'cash_refund',
        entryCode: 'Cash Refund',
        billNumber: returnDoc.returnNumber,
        referenceId: returnDoc.id,
        description: `Cash refund paid to customer for Return #${returnDoc.returnNumber}${returnDoc.saleId ? ` [Ref: ${returnDoc.saleId}]` : ''}`,
        debit: returnDoc.totalRefundAmount,
        credit: 0,
        amount: returnDoc.totalRefundAmount,
        paymentMethod: returnDoc.refundMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash',
        receiptNumber: returnDoc.returnNumber,
        notes: returnDoc.notes,
        createdAt: payDate,
        updatedAt: now,
      };

      if (existingPayIndex >= 0) {
        updatedLedger[existingPayIndex] = cashRefundEntry;
      } else {
        updatedLedger.push(cashRefundEntry);
      }
    } else {
      updatedLedger = updatedLedger.filter(e =>
        e.id !== `CLE-CR-PAY-${returnDoc.id}` &&
        e.referenceId !== `PAY-${returnDoc.id}` &&
        !(e.referenceId === returnDoc.id && e.type === 'cash_refund')
      );
    }
  }

  // 4.5. Also synchronize Vendor Ledger if the returned sale or customer is linked to a Vendor
  const salesToSyncForVendorCheck = currentSales.length > 0 ? currentSales : getStoredSales();
  const targetSaleForVendor = salesToSyncForVendorCheck.find(s => s.id === returnDoc.saleId);
  const allStoredVendors = getStoredVendors();
  const returnCustomerObj = currentCustomers.find(c => c.id === returnDoc.customerId) ||
    (returnDoc.customerName ? currentCustomers.find(c => normalizeEntityName(c.name) === normalizeEntityName(returnDoc.customerName)) : undefined);
  const matchedVendorForReturn =
    (targetSaleForVendor?.vendorId ? allStoredVendors.find(v => v.id === targetSaleForVendor.vendorId) : undefined) ||
    (targetSaleForVendor?.isVendorSale && targetSaleForVendor?.customerId ? allStoredVendors.find(v => v.id === targetSaleForVendor.customerId) : undefined) ||
    findMatchingVendorForCustomer(returnCustomerObj || ({ id: returnDoc.customerId || '', name: returnDoc.customerName || '' } as Customer), allStoredVendors);
  const vendorIdForReturn = matchedVendorForReturn?.id || targetSaleForVendor?.vendorId || (targetSaleForVendor?.isVendorSale ? targetSaleForVendor.customerId : undefined);
  let updatedVendorLedger: VendorLedgerEntry[] | undefined = undefined;
  if (vendorIdForReturn && returnDoc.totalRefundAmount > 0) {
    const currentVendorLedger = getStoredVendorLedger();
    const existingVendorEntryIndex = currentVendorLedger.findIndex(e => (e.referenceId === returnDoc.id || e.billNumber === returnDoc.returnNumber || e.id === `VLE-CR-${returnDoc.id}`) && e.id !== `VLE-CR-PAY-${returnDoc.id}`);
    const vendorLedgerEntry: VendorLedgerEntry = {
      id: `VLE-CR-${returnDoc.id}`,
      vendorId: vendorIdForReturn,
      vendorName: matchedVendorForReturn?.businessName || targetSaleForVendor?.vendorName || returnDoc.customerName,
      date: returnDoc.date || now,
      type: 'adjustment',
      entryCode: returnDoc.creditNoteNumber || 'Credit Note',
      billNumber: returnDoc.returnNumber,
      referenceId: returnDoc.id,
      description: `Sales Return Credit Note #${returnDoc.returnNumber} from Vendor (${returnDoc.items.map(it => `${it.productName} x${it.quantity}`).join(', ')})${returnDoc.saleId ? ` [Ref: ${returnDoc.saleId}]` : ''}`,
      debit: 0,
      credit: returnDoc.totalRefundAmount,
      amount: returnDoc.totalRefundAmount,
      receiptNumber: returnDoc.creditNoteNumber || returnDoc.returnNumber,
      notes: returnDoc.notes,
      createdAt: returnDoc.createdAt || now,
      updatedAt: now,
    };

    updatedVendorLedger = [...currentVendorLedger];
    if (existingVendorEntryIndex >= 0) {
      updatedVendorLedger[existingVendorEntryIndex] = vendorLedgerEntry;
    } else {
      updatedVendorLedger.push(vendorLedgerEntry);
    }

    const isCashSettled = returnDoc.refundMethod === 'cash_refund' || returnDoc.refundMethod === 'bank_refund' || (returnDoc as any).refundMethod === 'cash';
    if (isCashSettled) {
      const payEntryId = `VLE-CR-PAY-${returnDoc.id}`;
      const existingPayIndex = updatedVendorLedger.findIndex(e => e.id === payEntryId);
      const baseMs = parseDateTimestamp(returnDoc.date || now);
      const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : now;

      const vendorCashRefundEntry: VendorLedgerEntry = {
        id: payEntryId,
        vendorId: vendorIdForReturn,
        vendorName: matchedVendorForReturn?.businessName || targetSaleForVendor?.vendorName || returnDoc.customerName,
        date: payDate,
        type: 'cash_sent',
        entryCode: 'Cash Refund',
        billNumber: returnDoc.returnNumber,
        referenceId: returnDoc.id,
        description: `Cash refund paid to vendor for Return #${returnDoc.returnNumber}${returnDoc.saleId ? ` [Ref: ${returnDoc.saleId}]` : ''}`,
        debit: returnDoc.totalRefundAmount,
        credit: 0,
        amount: returnDoc.totalRefundAmount,
        paymentMethod: returnDoc.refundMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash',
        receiptNumber: returnDoc.returnNumber,
        notes: returnDoc.notes,
        createdAt: payDate,
        updatedAt: now,
      };

      if (existingPayIndex >= 0) {
        updatedVendorLedger[existingPayIndex] = vendorCashRefundEntry;
      } else {
        updatedVendorLedger.push(vendorCashRefundEntry);
      }
    } else {
      updatedVendorLedger = updatedVendorLedger.filter(e =>
        e.id !== `VLE-CR-PAY-${returnDoc.id}` &&
        !(e.referenceId === returnDoc.id && e.type === 'cash_sent')
      );
    }

    saveStoredVendorLedger(updatedVendorLedger);
  }

  // 5. Synchronize Sales Invoices
  const salesToSync = currentSales.length > 0 ? currentSales : getStoredSales();
  const updatedSales = syncSalesWithReturns(salesToSync, updatedReturns);

  saveStoredProducts(updatedProducts);
  saveStoredStockLogs(stockLogs);
  saveStoredCustomerReturns(updatedReturns);
  saveStoredCustomers(updatedCustomers);
  saveStoredCustomerLedger(updatedLedger);
  saveStoredSales(updatedSales);

  return {
    updatedProducts,
    updatedReturns,
    updatedCustomers,
    updatedLedger,
    updatedSales,
    updatedVendorLedger,
  };
}

/**
 * Deletes a Customer Return, rolling back any inventory restocks and removing linked ledger credit entries.
 */
export function voidCustomerReturnAndUpdateAll(
  returnId: string,
  voidReason: string = 'Voided customer return / credit note',
  voidedBy: string = 'Admin',
  currentProducts: Product[],
  currentReturns: CustomerReturn[],
  currentCustomers: Customer[] = [],
  currentLedger: CustomerLedgerEntry[] = [],
  currentSales: Sale[] = [],
  currentCashBook?: CashBookEntry[]
): {
  updatedProducts: Product[];
  updatedReturns: CustomerReturn[];
  updatedCustomers: Customer[];
  updatedLedger: CustomerLedgerEntry[];
  updatedSales: Sale[];
  updatedVendorLedger?: VendorLedgerEntry[];
  updatedCashBook: CashBookEntry[];
  createdCashReversal?: CashBookEntry;
  auditLogEntry?: SystemAuditLog;
} {
  const returnToVoid = currentReturns.find(r => r.id === returnId);
  const cashBookList = currentCashBook || getStoredCashBookEntries();
  if (!returnToVoid || returnToVoid.isVoided) {
    const salesToSync = currentSales.length > 0 ? currentSales : getStoredSales();
    const updatedSales = syncSalesWithReturns(salesToSync, currentReturns);
    return {
      updatedProducts: currentProducts,
      updatedReturns: currentReturns,
      updatedCustomers: currentCustomers,
      updatedLedger: currentLedger,
      updatedSales,
      updatedCashBook: cashBookList,
    };
  }

  const stockLogs = getStoredStockLogs();
  const now = new Date().toISOString();

  // 1. Revert Restocked quantities
  const updatedProducts = currentProducts.map(prod => {
    const returnItemsForProd = returnToVoid.items.filter(it => it.productId === prod.id && it.condition === 'restock');
    if (returnItemsForProd.length === 0) return prod;

    const qtyToRevert = returnItemsForProd.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
    if (qtyToRevert <= 0) return prod;

    const previousStock = Number(prod.stockQuantity) || 0;
    const newStock = Math.max(0, previousStock - qtyToRevert);

    stockLogs.unshift({
      id: `log-cr-void-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      productId: prod.id,
      productName: prod.name,
      internalId: prod.internalId,
      brandName: prod.brandName,
      typeName: prod.typeName,
      unit: prod.unit,
      change: -qtyToRevert,
      previousStock,
      newStock,
      reason: 'Damage / Return',
      movementType: 'void_reversal',
      referenceId: returnToVoid.id,
      referenceNumber: returnToVoid.returnNumber,
      entityName: returnToVoid.customerName,
      unitRate: returnItemsForProd[0]?.returnRate || 0,
      totalMovementValue: Math.round(qtyToRevert * (returnItemsForProd[0]?.returnRate || 0)),
      locationName: prod.locationName,
      cabinNumber: prod.cabinNumber,
      timestamp: now,
      notes: `VOIDED Customer Return #${returnToVoid.returnNumber} (-${qtyToRevert}) • Reason: ${voidReason}`,
    });

    return {
      ...prod,
      stockQuantity: newStock,
      updatedAt: now,
    };
  });

  // 2. Mark return as voided
  const updatedReturns = currentReturns.map(r =>
    r.id === returnId
      ? { ...r, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : r
  );

  // 3. Mark linked Customer Ledger entries as voided
  const updatedLedger = currentLedger.map(e => {
    const matches =
      e.referenceId === returnId ||
      e.billNumber === returnToVoid.returnNumber ||
      e.id === `CLE-CR-${returnId}` ||
      e.id === `CLE-CR-PAY-${returnId}`;
    return matches && !e.isVoided
      ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : e;
  });

  // 4. Restore customer totalPurchases
  const updatedCustomers = currentCustomers.map(cust => {
    if (returnToVoid.customerId && cust.id === returnToVoid.customerId) {
      return {
        ...cust,
        totalPurchases: (cust.totalPurchases || 0) + (returnToVoid.totalRefundAmount || 0),
        updatedAt: now,
      };
    }
    return cust;
  });

  // 5. Re-sync sales with active returns
  const salesToSync = currentSales.length > 0 ? currentSales : getStoredSales();
  const updatedSales = syncSalesWithReturns(salesToSync, updatedReturns);

  // 6. Void linked vendor ledger entries if counterparty
  const currentVendorLedger = getStoredVendorLedger();
  const updatedVendorLedger = currentVendorLedger.map(e => {
    const matches =
      e.referenceId === returnId ||
      e.billNumber === returnToVoid.returnNumber ||
      e.id === `VLE-CR-${returnId}` ||
      e.id === `VLE-CR-PAY-${returnId}`;
    return matches && !e.isVoided
      ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : e;
  });

  // 7. Reverse cash refund in Cash Book if cash/bank refund had actually occurred
  const isCashRefund = isCustomerReturnCashSettledMethod(returnToVoid.refundMethod) &&
    !isUnpaidCreditSaleForReturn(returnToVoid, salesToSync, currentLedger, currentVendorLedger);
  const refundAmt = Number(returnToVoid.totalRefundAmount) || 0;
  let updatedCashBook = [...cashBookList];
  let createdCashReversal: CashBookEntry | undefined;

  if (isCashRefund && refundAmt > 0) {
    const ch: CashChannel = returnToVoid.refundMethod === 'bank_refund' ? 'bank' : 'cash_drawer';
    createdCashReversal = {
      id: `CBR-REV-CR-${Date.now()}`,
      entryNumber: getNextCashBookNumber(updatedCashBook),
      date: now,
      entryType: 'void_reversal',
      classification: 'void_reversal',
      affectsProfit: false,
      direction: 'in',
      amount: refundAmt,
      channel: ch,
      paymentMethod: returnToVoid.refundMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash',
      partyName: returnToVoid.customerName || 'Customer',
      sourceEntityType: 'customer_return',
      sourceEntityId: returnToVoid.id,
      reversesId: returnToVoid.id,
      isReversal: true,
      voidReason,
      title: `Void Customer Return #${returnToVoid.returnNumber}`,
      notes: `Reversed cash refund • Reason: ${voidReason}`,
      createdBy: voidedBy,
      createdAt: now,
      updatedAt: now,
    };
    updatedCashBook = [createdCashReversal, ...updatedCashBook];
    saveStoredCashBookEntries(updatedCashBook);
  }

  saveStoredProducts(updatedProducts);
  saveStoredStockLogs(stockLogs);
  saveStoredCustomerReturns(updatedReturns);
  saveStoredCustomers(updatedCustomers);
  saveStoredCustomerLedger(updatedLedger);
  saveStoredSales(updatedSales);
  saveStoredVendorLedger(updatedVendorLedger);

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'customer_return',
    entityId: returnToVoid.id,
    referenceNumber: returnToVoid.returnNumber,
    partyName: returnToVoid.customerName,
    amount: refundAmt,
    cashImpact: createdCashReversal ? refundAmt : 0,
    drawerImpact: createdCashReversal && createdCashReversal.channel === 'cash_drawer' ? refundAmt : 0,
    bankImpact: createdCashReversal && createdCashReversal.channel === 'bank' ? refundAmt : 0,
    reason: voidReason,
    reversalId: createdCashReversal?.id,
    performedBy: voidedBy,
    summary: `Voided Customer Return #${returnToVoid.returnNumber} (₨ ${refundAmt.toLocaleString()})`,
  });

  return {
    updatedProducts,
    updatedReturns,
    updatedCustomers,
    updatedLedger,
    updatedSales,
    updatedVendorLedger,
    updatedCashBook,
    createdCashReversal,
    auditLogEntry,
  };
}

/**
 * Legacy wrapper: performs Void-and-Reverse instead of hard delete.
 */
export function deleteCustomerReturnAndUpdateAll(
  returnId: string,
  currentProducts: Product[],
  currentReturns: CustomerReturn[],
  currentCustomers: Customer[] = [],
  currentLedger: CustomerLedgerEntry[] = [],
  currentSales: Sale[] = [],
  voidReason: string = 'Voided customer return',
  voidedBy: string = 'Admin'
) {
  return voidCustomerReturnAndUpdateAll(returnId, voidReason, voidedBy, currentProducts, currentReturns, currentCustomers, currentLedger, currentSales);
}

export function purgeOrphanedKhataReturnRefundEntries(
  currentReturns: CustomerReturn[],
  currentCustomerLedger: CustomerLedgerEntry[],
  currentVendorLedger: VendorLedgerEntry[]
): {
  purgedCount: number;
  updatedCustomerLedger: CustomerLedgerEntry[];
  updatedVendorLedger: VendorLedgerEntry[];
  deletedCustomerLedgerIds: string[];
  deletedVendorLedgerIds: string[];
} {
  const nonCashReturns = currentReturns.filter(cr => !isCustomerReturnCashSettledMethod(cr.refundMethod));
  if (nonCashReturns.length === 0) {
    return {
      purgedCount: 0,
      updatedCustomerLedger: currentCustomerLedger,
      updatedVendorLedger: currentVendorLedger,
      deletedCustomerLedgerIds: [],
      deletedVendorLedgerIds: [],
    };
  }

  const deletedCustomerLedgerIds: string[] = [];
  const updatedCustomerLedger = currentCustomerLedger.filter(e => {
    const isOrphan = nonCashReturns.some(cr => isCustomerReturnCashRefundLedgerEntry(e, cr));
    if (isOrphan) {
      if (e.id) deletedCustomerLedgerIds.push(e.id);
      return false;
    }
    return true;
  });

  const deletedVendorLedgerIds: string[] = [];
  const updatedVendorLedger = currentVendorLedger.filter(e => {
    const isOrphan = nonCashReturns.some(cr => isCustomerReturnCashRefundLedgerEntry(e, cr));
    if (isOrphan) {
      if (e.id) deletedVendorLedgerIds.push(e.id);
      return false;
    }
    return true;
  });

  const purgedCount = deletedCustomerLedgerIds.length + deletedVendorLedgerIds.length;
  if (purgedCount > 0) {
    saveStoredCustomerLedger(updatedCustomerLedger);
    saveStoredVendorLedger(updatedVendorLedger);
    flushPendingStorageWrites();
  }

  return {
    purgedCount,
    updatedCustomerLedger,
    updatedVendorLedger,
    deletedCustomerLedgerIds,
    deletedVendorLedgerIds,
  };
}

/**
 * Permanently repairs legacy Customer Returns that were linked to unpaid credit sales
 * (zero cash received) but marked as cash_refund / bank_refund, converting them to khata_credit
 * and removing any stale cash_refund ledger entries tied to those returns (as well as any
 * orphaned cash_refund entries still remaining on returns already set to khata_credit / exchange).
 */
export function fixLegacyCreditSaleReturns(
  currentReturns: CustomerReturn[],
  currentSales: Sale[],
  currentCustomerLedger: CustomerLedgerEntry[],
  currentVendorLedger: VendorLedgerEntry[]
): {
  fixedCount: number;
  updatedReturns: CustomerReturn[];
  updatedCustomerLedger: CustomerLedgerEntry[];
  updatedVendorLedger: VendorLedgerEntry[];
  updatedSales: Sale[];
  deletedCustomerLedgerIds: string[];
  deletedVendorLedgerIds: string[];
} {
  const now = new Date().toISOString();
  const affectedIds = new Set<string>();

  const updatedReturns = currentReturns.map(cr => {
    const isCashMethod = isCustomerReturnCashSettledMethod(cr.refundMethod);
    const hasCustCashRefund = currentCustomerLedger.some(e => isCustomerReturnCashRefundLedgerEntry(e, cr));
    const hasVendCashRefund = currentVendorLedger.some(e => isCustomerReturnCashRefundLedgerEntry(e, cr));

    const isUnpaidCredit =
      (isCashMethod || hasCustCashRefund || hasVendCashRefund) &&
      isUnpaidCreditSaleForReturn(cr, currentSales, currentCustomerLedger, currentVendorLedger);

    const hasOrphanedRefundOnNonCashReturn =
      !isCashMethod && (hasCustCashRefund || hasVendCashRefund);

    if (isUnpaidCredit || hasOrphanedRefundOnNonCashReturn) {
      affectedIds.add(cr.id);
      if (isCashMethod) {
        return {
          ...cr,
          refundMethod: 'khata_credit' as const,
          updatedAt: now,
        };
      }
    }
    return cr;
  });

  if (affectedIds.size === 0) {
    return {
      fixedCount: 0,
      updatedReturns: currentReturns,
      updatedCustomerLedger: currentCustomerLedger,
      updatedVendorLedger: currentVendorLedger,
      updatedSales: currentSales,
      deletedCustomerLedgerIds: [],
      deletedVendorLedgerIds: [],
    };
  }

  const affectedReturns = updatedReturns.filter(cr => affectedIds.has(cr.id));

  const deletedCustomerLedgerIds: string[] = [];
  const updatedCustomerLedger = currentCustomerLedger.filter(e => {
    const shouldRemove = affectedReturns.some(cr => isCustomerReturnCashRefundLedgerEntry(e, cr));
    if (shouldRemove) {
      if (e.id) deletedCustomerLedgerIds.push(e.id);
      return false;
    }
    return true;
  });

  // Ensure each repaired customer return has its Credit Note entry present in customerLedger
  for (const cr of affectedReturns) {
    if (!cr.customerId || (Number(cr.totalRefundAmount) || 0) <= 0) continue;
    const hasCreditNote = updatedCustomerLedger.some(
      e => e.id === `CLE-CR-${cr.id}` || (e.referenceId === cr.id && !e.id?.includes('PAY') && e.type !== 'cash_refund')
    );
    if (!hasCreditNote) {
      updatedCustomerLedger.push({
        id: `CLE-CR-${cr.id}`,
        customerId: cr.customerId,
        customerName: cr.customerName,
        date: cr.date || now,
        type: 'payment_received',
        entryCode: cr.creditNoteNumber || 'Credit Note',
        billNumber: cr.returnNumber,
        referenceId: cr.id,
        description: `Sales Return Credit Note #${cr.returnNumber} (${cr.items.map(it => `${it.productName} x${it.quantity}`).join(', ')})${cr.saleId ? ` [Ref: ${cr.saleId}]` : ''}`,
        debit: 0,
        credit: cr.totalRefundAmount,
        amount: cr.totalRefundAmount,
        receiptNumber: cr.creditNoteNumber || cr.returnNumber,
        notes: cr.notes,
        createdAt: cr.createdAt || now,
        updatedAt: now,
      });
    }
  }

  const deletedVendorLedgerIds: string[] = [];
  const updatedVendorLedger = currentVendorLedger.filter(e => {
    const shouldRemove = affectedReturns.some(cr => isCustomerReturnCashRefundLedgerEntry(e, cr));
    if (shouldRemove) {
      if (e.id) deletedVendorLedgerIds.push(e.id);
      return false;
    }
    return true;
  });

  const updatedSales = syncSalesWithReturns(currentSales, updatedReturns);

  saveStoredCustomerReturns(updatedReturns);
  saveStoredCustomerLedger(updatedCustomerLedger);
  saveStoredVendorLedger(updatedVendorLedger);
  saveStoredSales(updatedSales);
  flushPendingStorageWrites();

  return {
    fixedCount: affectedIds.size,
    updatedReturns,
    updatedCustomerLedger,
    updatedVendorLedger,
    updatedSales,
    deletedCustomerLedgerIds,
    deletedVendorLedgerIds,
  };
}

/**
 * Records a Vendor Return (Purchase Return / Outward Return / Debit Note):
 * 1. Decreases inventory count for items shipped back to the vendor & adds StockLog
 * 2. If settlementMethod === 'debit_note', creates a VendorLedgerEntry (Debit Note / cash_sent)
 *    so the payable balance we owe the vendor is accurately reduced
 * 3. Updates linked Purchase bill records dynamically
 * 4. Persists everything atomically.
 */
export function recordVendorReturnAndUpdateInventory(
  returnDoc: VendorReturn,
  currentProducts: Product[],
  currentReturns: VendorReturn[],
  currentVendors: Vendor[] = [],
  currentLedger: VendorLedgerEntry[] = [],
  currentPurchases: Purchase[] = []
): {
  updatedProducts: Product[];
  updatedReturns: VendorReturn[];
  updatedVendors: Vendor[];
  updatedLedger: VendorLedgerEntry[];
  updatedPurchases: Purchase[];
  updatedCustomerLedger?: CustomerLedgerEntry[];
} {
  const stockLogs = getStoredStockLogs();
  const now = new Date().toISOString();

  // 1. Process Product Stock Deduction (returned to vendor)
  const updatedProducts = currentProducts.map(prod => {
    const returnItemsForProd = returnDoc.items.filter(it => it.productId === prod.id);
    if (returnItemsForProd.length === 0) return prod;

    const returnQty = returnItemsForProd.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
    if (returnQty <= 0) return prod;

    const previousStock = Number(prod.stockQuantity) || 0;
    const newStock = Math.max(0, previousStock - returnQty);

    stockLogs.unshift({
      id: `log-vr-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      productId: prod.id,
      productName: prod.name,
      internalId: prod.internalId,
      brandName: prod.brandName,
      typeName: prod.typeName,
      unit: prod.unit,
      change: -returnQty,
      previousStock,
      newStock,
      reason: 'Damage / Return',
      movementType: 'vendor_return',
      referenceId: returnDoc.id,
      referenceNumber: returnDoc.returnNumber,
      entityName: returnDoc.vendorName,
      unitRate: returnItemsForProd[0]?.unitCost || 0,
      totalMovementValue: Math.round(returnQty * (returnItemsForProd[0]?.unitCost || 0)),
      locationName: prod.locationName,
      cabinNumber: prod.cabinNumber,
      timestamp: returnDoc.date || now,
      notes: `Vendor Return #${returnDoc.returnNumber} to ${returnDoc.vendorName} (-${returnQty} returned to supplier)`,
    });

    return {
      ...prod,
      stockQuantity: newStock,
      updatedAt: now,
    };
  });

  // 2. Add return to returns list
  const updatedReturns = [returnDoc, ...currentReturns.filter(r => r.id !== returnDoc.id)];

  // 3. Vendor Ledger Entry for Debit Note
  let updatedLedger = [...currentLedger];
  if (returnDoc.vendorId) {
    const existingEntryIndex = updatedLedger.findIndex(e => (e.referenceId === returnDoc.id || e.id === `VLE-VR-${returnDoc.id}`) && e.id !== `VLE-VR-PAY-${returnDoc.id}`);
    const ledgerEntry: VendorLedgerEntry = {
      id: `VLE-VR-${returnDoc.id}`,
      vendorId: returnDoc.vendorId,
      vendorName: returnDoc.vendorName,
      date: returnDoc.date || now,
      type: 'cash_sent', // In vendor ledger, debits reduce what we owe the vendor
      entryCode: returnDoc.debitNoteNumber || 'Debit Note',
      billNumber: returnDoc.returnNumber,
      referenceId: returnDoc.id,
      description: `Purchase Return Debit Note #${returnDoc.debitNoteNumber || returnDoc.returnNumber} (${returnDoc.items.map(it => `${it.productName} x${it.quantity}`).join(', ')})${returnDoc.purchaseId ? ` [Ref: ${returnDoc.purchaseId}]` : ''}`,
      debit: returnDoc.totalAmount,
      credit: 0,
      amount: returnDoc.totalAmount,
      paymentMethod: 'Other',
      receiptNumber: returnDoc.debitNoteNumber || returnDoc.returnNumber,
      notes: returnDoc.notes,
      createdAt: returnDoc.createdAt || now,
      updatedAt: now,
    };

    if (existingEntryIndex >= 0) {
      updatedLedger[existingEntryIndex] = ledgerEntry;
    } else {
      updatedLedger.push(ledgerEntry);
    }

    // 3.1. If settlement was received in cash / bank, also record Cash Refund Received entry so vendor balance correctly nets to zero
    const isCashSettled = returnDoc.settlementMethod === 'cash_refund' || returnDoc.settlementMethod === 'bank_refund' || (returnDoc as any).settlementMethod === 'cash';
    if (isCashSettled && returnDoc.totalAmount > 0) {
      const payEntryId = `VLE-VR-PAY-${returnDoc.id}`;
      const existingPayIndex = updatedLedger.findIndex(e => e.id === payEntryId || e.referenceId === `PAY-${returnDoc.id}`);
      const baseMs = parseDateTimestamp(returnDoc.date || now);
      const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : now;

      const vendorCashRefundEntry: VendorLedgerEntry = {
        id: payEntryId,
        vendorId: returnDoc.vendorId,
        vendorName: returnDoc.vendorName,
        date: payDate,
        type: 'cash_received',
        entryCode: 'Cash Refund',
        billNumber: returnDoc.returnNumber,
        referenceId: returnDoc.id,
        description: `Cash refund received from supplier for Purchase Return #${returnDoc.debitNoteNumber || returnDoc.returnNumber}${returnDoc.purchaseId ? ` [Ref: ${returnDoc.purchaseId}]` : ''}`,
        debit: 0,
        credit: returnDoc.totalAmount,
        amount: returnDoc.totalAmount,
        paymentMethod: returnDoc.settlementMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash',
        receiptNumber: returnDoc.debitNoteNumber || returnDoc.returnNumber,
        notes: returnDoc.notes,
        createdAt: payDate,
        updatedAt: now,
      };

      if (existingPayIndex >= 0) {
        updatedLedger[existingPayIndex] = vendorCashRefundEntry;
      } else {
        updatedLedger.push(vendorCashRefundEntry);
      }
    } else {
      updatedLedger = updatedLedger.filter(e => e.id !== `VLE-VR-PAY-${returnDoc.id}` && e.referenceId !== `PAY-${returnDoc.id}`);
    }
  }

  // 3.5. Also synchronize Customer Ledger if this vendor has a linked or matching customer account
  const allCustsForSync = getStoredCustomers();
  const targetVendorForSync = currentVendors.find(v => v.id === returnDoc.vendorId) || { id: returnDoc.vendorId, businessName: returnDoc.vendorName } as any;
  const matchingCustomerForSync = findMatchingCustomerForVendor(targetVendorForSync, allCustsForSync);
  let updatedCustLedger: CustomerLedgerEntry[] | undefined = undefined;
  if (matchingCustomerForSync && returnDoc.totalAmount > 0) {
    const currentCustomerLedger = getStoredCustomerLedger();
    const existingCustEntryIndex = currentCustomerLedger.findIndex(e => (e.referenceId === returnDoc.id || e.billNumber === returnDoc.returnNumber || e.id === `CLE-VR-${returnDoc.id}`) && e.id !== `CLE-VR-PAY-${returnDoc.id}`);
    const custLedgerEntry: CustomerLedgerEntry = {
      id: `CLE-VR-${returnDoc.id}`,
      customerId: matchingCustomerForSync.id,
      customerName: matchingCustomerForSync.name,
      date: returnDoc.date || now,
      type: 'adjustment',
      entryCode: returnDoc.debitNoteNumber || 'Debit Note',
      billNumber: returnDoc.returnNumber,
      referenceId: returnDoc.id,
      description: `Purchase Return Debit Note #${returnDoc.debitNoteNumber || returnDoc.returnNumber} to Supplier (${returnDoc.items.map(it => `${it.productName} x${it.quantity}`).join(', ')})${returnDoc.purchaseId ? ` [Ref: ${returnDoc.purchaseId}]` : ''}`,
      debit: returnDoc.totalAmount,
      credit: 0,
      amount: returnDoc.totalAmount,
      receiptNumber: returnDoc.debitNoteNumber || returnDoc.returnNumber,
      notes: returnDoc.notes,
      createdAt: returnDoc.createdAt || now,
      updatedAt: now,
    };

    updatedCustLedger = [...currentCustomerLedger];
    if (existingCustEntryIndex >= 0) {
      updatedCustLedger[existingCustEntryIndex] = custLedgerEntry;
    } else {
      updatedCustLedger.push(custLedgerEntry);
    }

    const isCashSettled = returnDoc.settlementMethod === 'cash_refund' || returnDoc.settlementMethod === 'bank_refund' || (returnDoc as any).settlementMethod === 'cash';
    if (isCashSettled) {
      const payEntryId = `CLE-VR-PAY-${returnDoc.id}`;
      const existingPayIndex = updatedCustLedger.findIndex(e => e.id === payEntryId);
      const baseMs = parseDateTimestamp(returnDoc.date || now);
      const payDate = baseMs > 0 ? new Date(baseMs + 1000).toISOString() : now;

      const custCashRefundEntry: CustomerLedgerEntry = {
        id: payEntryId,
        customerId: matchingCustomerForSync.id,
        customerName: matchingCustomerForSync.name,
        date: payDate,
        type: 'payment_received',
        entryCode: 'Cash Refund',
        billNumber: returnDoc.returnNumber,
        referenceId: returnDoc.id,
        description: `Cash refund received from supplier for Return #${returnDoc.returnNumber}${returnDoc.purchaseId ? ` [Ref: ${returnDoc.purchaseId}]` : ''}`,
        debit: 0,
        credit: returnDoc.totalAmount,
        amount: returnDoc.totalAmount,
        paymentMethod: returnDoc.settlementMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash',
        receiptNumber: returnDoc.debitNoteNumber || returnDoc.returnNumber,
        notes: returnDoc.notes,
        createdAt: payDate,
        updatedAt: now,
      };

      if (existingPayIndex >= 0) {
        updatedCustLedger[existingPayIndex] = custCashRefundEntry;
      } else {
        updatedCustLedger.push(custCashRefundEntry);
      }
    } else {
      updatedCustLedger = updatedCustLedger.filter(e => e.id !== `CLE-VR-PAY-${returnDoc.id}`);
    }

    saveStoredCustomerLedger(updatedCustLedger);
  }

  // 4. Synchronize Purchases
  const purchasesToSync = currentPurchases.length > 0 ? currentPurchases : getStoredPurchases();
  const updatedPurchases = syncPurchasesWithReturns(purchasesToSync, updatedReturns);

  saveStoredProducts(updatedProducts);
  saveStoredStockLogs(stockLogs);
  saveStoredVendorReturns(updatedReturns);
  saveStoredVendors(currentVendors);
  saveStoredVendorLedger(updatedLedger);
  saveStoredPurchases(updatedPurchases);

  return {
    updatedProducts,
    updatedReturns,
    updatedVendors: currentVendors,
    updatedLedger,
    updatedPurchases,
    updatedCustomerLedger: updatedCustLedger,
  };
}

/**
 * Deletes a Vendor Return, adding back the returned product quantities to stock and removing linked ledger debit notes.
 */
export function voidVendorReturnAndUpdateAll(
  returnId: string,
  voidReason: string = 'Voided vendor return / debit note',
  voidedBy: string = 'Admin',
  currentProducts: Product[],
  currentReturns: VendorReturn[],
  currentVendors: Vendor[] = [],
  currentLedger: VendorLedgerEntry[] = [],
  currentPurchases: Purchase[] = [],
  currentCashBook?: CashBookEntry[]
): {
  updatedProducts: Product[];
  updatedReturns: VendorReturn[];
  updatedVendors: Vendor[];
  updatedLedger: VendorLedgerEntry[];
  updatedPurchases: Purchase[];
  updatedCustomerLedger?: CustomerLedgerEntry[];
  updatedCashBook: CashBookEntry[];
  createdCashReversal?: CashBookEntry;
  auditLogEntry?: SystemAuditLog;
} {
  const returnToVoid = currentReturns.find(r => r.id === returnId);
  const cashBookList = currentCashBook || getStoredCashBookEntries();
  if (!returnToVoid || returnToVoid.isVoided) {
    const purchasesToSync = currentPurchases.length > 0 ? currentPurchases : getStoredPurchases();
    const updatedPurchases = syncPurchasesWithReturns(purchasesToSync, currentReturns);
    return {
      updatedProducts: currentProducts,
      updatedReturns: currentReturns,
      updatedVendors: currentVendors,
      updatedLedger: currentLedger,
      updatedPurchases,
      updatedCashBook: cashBookList,
    };
  }

  const stockLogs = getStoredStockLogs();
  const now = new Date().toISOString();

  // 1. Restore deducted quantities to inventory
  const updatedProducts = currentProducts.map(prod => {
    const returnItemsForProd = returnToVoid.items.filter(it => it.productId === prod.id);
    if (returnItemsForProd.length === 0) return prod;

    const qtyToRevert = returnItemsForProd.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
    if (qtyToRevert <= 0) return prod;

    const previousStock = Number(prod.stockQuantity) || 0;
    const newStock = previousStock + qtyToRevert;

    stockLogs.unshift({
      id: `log-vr-void-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      productId: prod.id,
      productName: prod.name,
      internalId: prod.internalId,
      brandName: prod.brandName,
      typeName: prod.typeName,
      unit: prod.unit,
      change: qtyToRevert,
      previousStock,
      newStock,
      reason: 'Damage / Return',
      movementType: 'void_reversal',
      referenceId: returnToVoid.id,
      referenceNumber: returnToVoid.returnNumber,
      entityName: returnToVoid.vendorName,
      unitRate: returnItemsForProd[0]?.unitCost || 0,
      totalMovementValue: Math.round(qtyToRevert * (returnItemsForProd[0]?.unitCost || 0)),
      locationName: prod.locationName,
      cabinNumber: prod.cabinNumber,
      timestamp: now,
      notes: `VOIDED Vendor Return #${returnToVoid.returnNumber} (+${qtyToRevert}) • Reason: ${voidReason}`,
    });

    return {
      ...prod,
      stockQuantity: newStock,
      updatedAt: now,
    };
  });

  // 2. Mark return voided
  const updatedReturns = currentReturns.map(r =>
    r.id === returnId
      ? { ...r, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : r
  );

  // 3. Void linked vendor ledger entries
  const updatedLedger = currentLedger.map(e => {
    const matches =
      e.referenceId === returnId ||
      e.billNumber === returnToVoid.returnNumber ||
      e.id === `VLE-VR-${returnId}` ||
      e.id === `VLE-VR-PAY-${returnId}`;
    return matches && !e.isVoided
      ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : e;
  });

  // 4. Sync purchases
  const purchasesToSync = currentPurchases.length > 0 ? currentPurchases : getStoredPurchases();
  const updatedPurchases = syncPurchasesWithReturns(purchasesToSync, updatedReturns);

  // 5. Void linked customer ledger entries
  const currentCustLedger = getStoredCustomerLedger();
  const updatedCustLedger = currentCustLedger.map(e => {
    const matches =
      e.referenceId === returnId ||
      e.billNumber === returnToVoid.returnNumber ||
      e.id === `CLE-VR-${returnId}` ||
      e.id === `CLE-VR-PAY-${returnId}`;
    return matches && !e.isVoided
      ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : e;
  });

  // 6. Reverse cash received from vendor if cash_refund / bank_refund
  const isCashSettlement = returnToVoid.settlementMethod === 'cash_refund' || returnToVoid.settlementMethod === 'bank_refund';
  const refundAmt = Number(returnToVoid.totalAmount) || 0;
  let updatedCashBook = [...cashBookList];
  let createdCashReversal: CashBookEntry | undefined;

  if (isCashSettlement && refundAmt > 0) {
    const ch: CashChannel = returnToVoid.settlementMethod === 'bank_refund' ? 'bank' : 'cash_drawer';
    createdCashReversal = {
      id: `CBR-REV-VR-${Date.now()}`,
      entryNumber: getNextCashBookNumber(updatedCashBook),
      date: now,
      entryType: 'void_reversal',
      classification: 'void_reversal',
      affectsProfit: false,
      direction: 'out',
      amount: refundAmt,
      channel: ch,
      paymentMethod: returnToVoid.settlementMethod === 'bank_refund' ? 'Bank Transfer' : 'Cash',
      partyName: returnToVoid.vendorName || 'Supplier',
      sourceEntityType: 'vendor_return',
      sourceEntityId: returnToVoid.id,
      reversesId: returnToVoid.id,
      isReversal: true,
      voidReason,
      title: `Void Vendor Return #${returnToVoid.returnNumber}`,
      notes: `Reversed vendor refund received • Reason: ${voidReason}`,
      createdBy: voidedBy,
      createdAt: now,
      updatedAt: now,
    };
    updatedCashBook = [createdCashReversal, ...updatedCashBook];
    saveStoredCashBookEntries(updatedCashBook);
  }

  saveStoredProducts(updatedProducts);
  saveStoredStockLogs(stockLogs);
  saveStoredVendorReturns(updatedReturns);
  saveStoredVendors(currentVendors);
  saveStoredVendorLedger(updatedLedger);
  saveStoredPurchases(updatedPurchases);
  saveStoredCustomerLedger(updatedCustLedger);

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'vendor_return',
    entityId: returnToVoid.id,
    referenceNumber: returnToVoid.returnNumber,
    partyName: returnToVoid.vendorName,
    amount: refundAmt,
    cashImpact: createdCashReversal ? -refundAmt : 0,
    drawerImpact: createdCashReversal && createdCashReversal.channel === 'cash_drawer' ? -refundAmt : 0,
    bankImpact: createdCashReversal && createdCashReversal.channel === 'bank' ? -refundAmt : 0,
    reason: voidReason,
    reversalId: createdCashReversal?.id,
    performedBy: voidedBy,
    summary: `Voided Vendor Return #${returnToVoid.returnNumber} (₨ ${refundAmt.toLocaleString()})`,
  });

  return {
    updatedProducts,
    updatedReturns,
    updatedVendors: currentVendors,
    updatedLedger,
    updatedPurchases,
    updatedCustomerLedger: updatedCustLedger,
    updatedCashBook,
    createdCashReversal,
    auditLogEntry,
  };
}

/**
 * Legacy wrapper: performs Void-and-Reverse instead of hard delete.
 */
export function deleteVendorReturnAndUpdateAll(
  returnId: string,
  currentProducts: Product[],
  currentReturns: VendorReturn[],
  currentVendors: Vendor[] = [],
  currentLedger: VendorLedgerEntry[] = [],
  currentPurchases: Purchase[] = [],
  voidReason: string = 'Voided vendor return',
  voidedBy: string = 'Admin'
) {
  return voidVendorReturnAndUpdateAll(returnId, voidReason, voidedBy, currentProducts, currentReturns, currentVendors, currentLedger, currentPurchases);
}

// ----------------------------------------------------------------------------
// QUOTATIONS & ESTIMATES STORAGE & UTILITIES
// ----------------------------------------------------------------------------

export function isQuotationExpired(quotation: Quotation): boolean {
  if (quotation.status === 'converted' || quotation.status === 'rejected') {
    return false;
  }
  const todayStr = new Date().toISOString().split('T')[0];
  const validUntilDate = quotation.validUntil ? quotation.validUntil.split('T')[0] : '';
  if (!validUntilDate) return false;
  return validUntilDate < todayStr;
}

export function getQuotationEffectiveStatus(quotation: Quotation): QuotationStatus {
  if (quotation.status === 'converted') return 'converted';
  if (quotation.status === 'rejected') return 'rejected';
  if (isQuotationExpired(quotation)) return 'expired';
  return 'active';
}

export function getQuotationDaysRemaining(quotation: Quotation): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const validDate = new Date(quotation.validUntil);
  validDate.setHours(0, 0, 0, 0);
  const diffTime = validDate.getTime() - today.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

export function calculateQuotationValidUntil(dateStr: string, validityDays: number = 7): string {
  const baseDate = new Date(dateStr || new Date().toISOString().split('T')[0]);
  baseDate.setDate(baseDate.getDate() + (Number(validityDays) || 7));
  return baseDate.toISOString().split('T')[0];
}

function getInitialQuotationsSeed(): Quotation[] {
  return [];
}

export function getStoredQuotations(): Quotation[] {
  try {
    const raw = localStorage.getItem(QUOTATIONS_KEY);
    if (!raw) {
      const initial = getInitialQuotationsSeed();
      saveStoredQuotations(initial);
      return initial;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      const initial = getInitialQuotationsSeed();
      saveStoredQuotations(initial);
      return initial;
    }
    return parsed;
  } catch (error) {
    console.error('Error reading quotations from localStorage:', error);
    return getInitialQuotationsSeed();
  }
}

export function saveStoredQuotations(quotations: Quotation[]): void {
  debouncedLocalStorageSet(QUOTATIONS_KEY, quotations);
}

export function getNextQuotationId(quotations?: Quotation[]): { id: string; quotationNumber: string } {
  const list = quotations || getStoredQuotations() || [];
  let maxNum = 1000;
  (list || []).forEach(q => {
    const numMatch = q.id?.match(/\d+/) || q.quotationNumber?.match(/\d+/);
    if (numMatch) {
      const parsed = parseInt(numMatch[0], 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  });
  const nextNum = maxNum + 1;
  return {
    id: `QUO-${nextNum}`,
    quotationNumber: `QT-${nextNum}`
  };
}

/**
 * Records a new quotation.
 * CRITICAL RULE: Quotations do NOT deduct inventory product stock!
 */
export function recordQuotation(
  quotation: Quotation,
  currentQuotations: Quotation[]
): Quotation[] {
  const updated = [quotation, ...currentQuotations];
  saveStoredQuotations(updated);
  return updated;
}

/**
 * Updates an existing quotation.
 * CRITICAL RULE: Quotations do NOT modify inventory product stock!
 */
export function updateQuotation(
  quotation: Quotation,
  currentQuotations: Quotation[]
): Quotation[] {
  const updated = currentQuotations.map(q => q.id === quotation.id ? { ...quotation, updatedAt: new Date().toISOString() } : q);
  saveStoredQuotations(updated);
  return updated;
}

/**
 * Renews an expired quotation's validity by adding additional days (default 7 days) from today.
 */
export function renewQuotationValidity(
  quotationId: string,
  additionalDays: number = 7,
  currentQuotations: Quotation[]
): Quotation[] {
  const todayStr = new Date().toISOString().split('T')[0];
  const newValidUntil = calculateQuotationValidUntil(todayStr, additionalDays);
  const now = new Date().toISOString();

  const updated = currentQuotations.map(q => {
    if (q.id !== quotationId) return q;
    return {
      ...q,
      date: todayStr,
      validUntil: newValidUntil,
      validityDays: additionalDays,
      status: 'active' as QuotationStatus,
      updatedAt: now
    };
  });

  saveStoredQuotations(updated);
  return updated;
}

/**
 * Voids a quotation without touching inventory stock (audit logged).
 */
export function voidQuotation(
  quotationId: string,
  voidReason: string = 'Voided quotation',
  voidedBy: string = 'Admin',
  currentQuotations: Quotation[]
): Quotation[] {
  const now = new Date().toISOString();
  const target = currentQuotations.find(q => q.id === quotationId);
  const updated = currentQuotations.map(q =>
    q.id === quotationId && !q.isVoided
      ? { ...q, isVoided: true, voidedAt: now, voidedBy, voidReason, status: 'rejected' as QuotationStatus, updatedAt: now }
      : q
  );
  saveStoredQuotations(updated);
  if (target && !target.isVoided) {
    appendSystemAuditLog({
      action: 'void',
      entityType: 'quotation',
      entityId: target.id,
      referenceNumber: target.quotationNumber || target.id,
      partyName: target.customerName,
      amount: Number(target.totalAmount) || 0,
      cashImpact: 0,
      reason: voidReason,
      performedBy: voidedBy,
      summary: `Voided Quotation ${target.quotationNumber || target.id} (₨ ${(target.totalAmount || 0).toLocaleString()})`,
    });
  }
  return updated;
}

export function deleteQuotation(
  quotationId: string,
  currentQuotations: Quotation[],
  voidReason: string = 'Voided quotation',
  voidedBy: string = 'Admin'
): Quotation[] {
  return voidQuotation(quotationId, voidReason, voidedBy, currentQuotations);
}

// ----------------------------------------------------------------------------
// PURCHASE ORDERS & CARGO RECEIVING SERVICE
// ----------------------------------------------------------------------------

export function getInitialPurchaseOrdersSeed(): PurchaseOrder[] {
  return [];
}

export function getStoredPurchaseOrders(): PurchaseOrder[] {
  try {
    const raw = localStorage.getItem(PURCHASE_ORDERS_KEY);
    if (!raw) {
      const initial = getInitialPurchaseOrdersSeed();
      saveStoredPurchaseOrders(initial);
      return initial;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      const initial = getInitialPurchaseOrdersSeed();
      saveStoredPurchaseOrders(initial);
      return initial;
    }
    return parsed;
  } catch (error) {
    console.error('Error reading purchase orders from localStorage:', error);
    return getInitialPurchaseOrdersSeed();
  }
}

export function saveStoredPurchaseOrders(pos: PurchaseOrder[]): void {
  debouncedLocalStorageSet(PURCHASE_ORDERS_KEY, pos);
}

export function getNextPurchaseOrderId(pos?: PurchaseOrder[]): { id: string; poNumber: string } {
  const list = pos || getStoredPurchaseOrders() || [];
  let maxNum = 1000;
  (list || []).forEach(p => {
    const numMatch = p.id?.match(/\d+/) || p.poNumber?.match(/\d+/);
    if (numMatch) {
      const parsed = parseInt(numMatch[0], 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  });
  const nextNum = maxNum + 1;
  return {
    id: `PO-${nextNum}`,
    poNumber: `PO-${nextNum}`
  };
}

/**
 * Calculates Landed Cost Distribution:
 * Distributes cargo/freight cost proportionally among all received items based on total received quantity.
 * Example: 10 pcs Item A + 10 pcs Item B = 20 pcs total. Cargo = ₨ 1,000.
 * Cargo per piece = ₨ 1,000 / 20 = ₨ 50 / pc.
 * Landed Unit Cost = Base Cost + Cargo per piece.
 */
export function calculatePOCargoDistribution(
  items: PurchaseOrderItem[],
  cargoCost: number
): {
  itemsWithLandedCost: PurchaseOrderItem[];
  cargoCostPerUnit: number;
  totalOrderedQty: number;
  totalReceivedQty: number;
  subtotalBaseCost: number;
  totalLandedCost: number;
} {
  const safeCargo = Math.max(0, Number(cargoCost) || 0);
  
  const totalOrderedQty = items.reduce((sum, it) => sum + (Number(it.orderedQuantity) || 0), 0);
  const totalReceivedQty = items.reduce((sum, it) => sum + (Number(it.receivedQuantity) || 0), 0);

  // If received qty is 0 (order stage), distribute over ordered qty for estimate
  const effectiveQty = totalReceivedQty > 0 ? totalReceivedQty : totalOrderedQty;
  const cargoCostPerUnit = effectiveQty > 0 ? Math.round((safeCargo / effectiveQty) * 100) / 100 : 0;

  let subtotalBaseCost = 0;
  const itemsWithLandedCost: PurchaseOrderItem[] = items.map(it => {
    const qty = totalReceivedQty > 0 ? (Number(it.receivedQuantity) || 0) : (Number(it.orderedQuantity) || 0);
    const unitPrice = (it.actualUnitPrice !== undefined && it.actualUnitPrice !== null && it.actualUnitPrice > 0)
      ? Number(it.actualUnitPrice)
      : (Number(it.estimatedUnitPrice) || 0);
    
    const lineBase = qty * unitPrice;
    subtotalBaseCost += lineBase;

    const allocatedCargo = cargoCostPerUnit;
    const landedUnitCost = unitPrice + allocatedCargo;
    const totalLineCost = Math.round(qty * landedUnitCost);

    return {
      ...it,
      allocatedCargoCost: allocatedCargo,
      landedUnitCost: landedUnitCost > 0 ? landedUnitCost : unitPrice,
      totalLineCost: totalLineCost > 0 ? totalLineCost : lineBase
    };
  });

  const totalLandedCost = Math.round(subtotalBaseCost + safeCargo);

  return {
    itemsWithLandedCost,
    cargoCostPerUnit,
    totalOrderedQty,
    totalReceivedQty,
    subtotalBaseCost,
    totalLandedCost
  };
}

/**
 * Creates / Records a new Purchase Order in Draft or Ordered status.
 * (Does NOT deduct or increment inventory stock until cargo is received).
 */
export function recordPurchaseOrder(
  po: PurchaseOrder,
  currentPOs: PurchaseOrder[]
): PurchaseOrder[] {
  const updated = [po, ...currentPOs];
  saveStoredPurchaseOrders(updated);
  return updated;
}

/**
 * Updates an existing Purchase Order.
 */
export function updatePurchaseOrder(
  po: PurchaseOrder,
  currentPOs: PurchaseOrder[]
): PurchaseOrder[] {
  const updated = currentPOs.map(p => p.id === po.id ? { ...po, updatedAt: new Date().toISOString() } : p);
  saveStoredPurchaseOrders(updated);
  return updated;
}

/**
 * Automatically synchronizes completed Purchase Orders into the Purchases list
 * so that any completed PO appears seamlessly as a purchase bill in the Purchases tab.
 */
export function syncPurchasesWithCompletedPOs(
  purchases: Purchase[],
  purchaseOrders: PurchaseOrder[]
): Purchase[] {
  let updatedPurchases = [...purchases];

  for (const po of purchaseOrders) {
    if (po.isVoided || po.status !== 'completed' || po.isPendingBill) continue;

    const purchaseId = `PUR-${po.id.replace(/^PO-/, '')}`;
    const existingIndex = updatedPurchases.findIndex(p =>
      p.poId === po.id ||
      p.id === purchaseId ||
      p.id === po.id ||
      (po.billNumber && p.billNumber === po.billNumber && p.vendorId === po.vendorId) ||
      (!po.billNumber && p.billNumber === po.poNumber && p.vendorId === po.vendorId)
    );

    const receivingDate = po.receivingDate || po.createdAt || new Date().toISOString().split('T')[0];
    const distribution = calculatePOCargoDistribution(po.items, po.cargoCost);

    const purchaseItems: PurchaseItem[] = po.items
      .filter(it => (it.receivedQuantity !== undefined ? Number(it.receivedQuantity) : Number(it.orderedQuantity)) > 0)
      .map((it, idx) => {
        const qty = it.receivedQuantity !== undefined ? Number(it.receivedQuantity) : Number(it.orderedQuantity) || 0;
        const rate = Number(it.landedUnitCost) || Number(it.actualUnitPrice) || Number(it.estimatedUnitPrice) || 0;
        return {
          id: it.id || `pi-${po.id}-${idx}`,
          productId: it.productId,
          internalId: it.internalId || '',
          productName: it.productName,
          brandName: it.brandName,
          typeName: it.typeName,
          unit: it.unit || 'Pcs',
          quantity: qty,
          unitPrice: rate,
          totalPrice: Math.round(qty * rate),
          previousCostPrice: it.previousCostPrice
        };
      });

    const billTotal = po.totalLandedCost || distribution.totalLandedCost || purchaseItems.reduce((s, it) => s + it.totalPrice, 0);
    const amountPaid = Number(po.amountPaid) || 0;
    const balanceDue = Math.max(0, billTotal - amountPaid);
    const paymentStatus: 'paid' | 'partial' | 'unpaid' =
      amountPaid >= billTotal && billTotal > 0 ? 'paid' : (amountPaid > 0 ? 'partial' : 'unpaid');

    const poPurchase: Purchase = {
      id: existingIndex >= 0 ? updatedPurchases[existingIndex].id : purchaseId,
      billNumber: po.billNumber || po.poNumber,
      vendorId: po.vendorId,
      vendorName: po.vendorName,
      date: receivingDate,
      items: purchaseItems,
      subtotal: distribution.subtotalBaseCost || billTotal,
      totalAmount: billTotal,
      amountPaid: amountPaid,
      balanceDue: balanceDue,
      paymentStatus: paymentStatus,
      updatePricesInInventory: true,
      notes: po.notes 
        ? `Purchase from PO #${po.poNumber}${po.biltyNumber ? ` (Bilty: ${po.biltyNumber})` : ''} - ${po.notes}`
        : `Purchase generated from completed PO #${po.poNumber}${po.biltyNumber ? ` (Bilty: ${po.biltyNumber})` : ''}`,
      poId: po.id,
      poNumber: po.poNumber,
      biltyNumber: po.biltyNumber,
      transporterName: po.transporterName,
      cargoCost: po.cargoCost,
      cargoCostPerUnit: po.cargoCostPerUnit,
      createdAt: existingIndex >= 0 ? (updatedPurchases[existingIndex].createdAt || receivingDate) : receivingDate,
      updatedAt: new Date().toISOString()
    };

    if (existingIndex >= 0) {
      const existing = updatedPurchases[existingIndex];
      updatedPurchases[existingIndex] = {
        ...existing,
        ...poPurchase,
        hasReturns: existing.hasReturns,
        returnsList: existing.returnsList,
        totalReturnedAmount: existing.totalReturnedAmount,
        netAmount: existing.netAmount,
        netBalanceDue: existing.netBalanceDue,
        returnedItemsCount: existing.returnedItemsCount
      };
    } else {
      updatedPurchases = [poPurchase, ...updatedPurchases];
    }
  }

  return updatedPurchases;
}

/**
 * Processes Cargo Receiving for a Purchase Order:
 * 1. Physical Stock Increment: Increases product stock for received quantities (only once upon receiving).
 * 2. Landed Cost Calculation: Allocates cargo freight across received item quantities.
 * 3. Inventory Cost Update: If costs are known/entered, updates product costPrice & selling prices tiers.
 * 4. Pending Bill Handling: If bill is pending, marks PO as 'pending_bill' (stock adjusted, costs pending).
 * 5. Vendor Ledger Synchronization: When costs are finalized, posts/updates vendor ledger on receiving date!
 * 6. Purchase Record Creation: When PO is completed, records a Purchase in the Purchases tab for full purchase history & invoicing.
 */
export function processPOCargoReceivingAndUpdateAll(
  poData: PurchaseOrder,
  currentPOs: PurchaseOrder[],
  currentProducts: Product[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[],
  isPendingBill: boolean = false,
  currentPurchases?: Purchase[]
): {
  updatedProducts: Product[];
  updatedPOs: PurchaseOrder[];
  updatedVendors: Vendor[];
  updatedLedger: VendorLedgerEntry[];
  updatedLedgerEntries: VendorLedgerEntry[];
  updatedPurchases: Purchase[];
} {
  const pricingSettings = getStoredPricingSettings();
  const existingPO = currentPOs.find(p => p.id === poData.id);
  const wasStockAlreadyReceived = Boolean(existingPO?.isStockReceived);
  const now = new Date().toISOString();
  const receivingDate = poData.receivingDate || now.split('T')[0];

  // 1. Calculate cargo distribution and landed costs
  const distribution = calculatePOCargoDistribution(poData.items, poData.cargoCost);
  
  const finalStatus: PurchaseOrderStatus = isPendingBill ? 'pending_bill' : 'completed';
  const finalPO: PurchaseOrder = {
    ...poData,
    items: distribution.itemsWithLandedCost,
    totalOrderedQty: distribution.totalOrderedQty,
    totalReceivedQty: distribution.totalReceivedQty,
    cargoCost: poData.cargoCost,
    cargoCostPerUnit: distribution.cargoCostPerUnit,
    subtotalBaseCost: distribution.subtotalBaseCost,
    totalLandedCost: distribution.totalLandedCost,
    receivingDate,
    costsFinalizedDate: !isPendingBill ? (poData.costsFinalizedDate || now.split('T')[0]) : undefined,
    status: finalStatus,
    isStockReceived: true,
    isBilled: !isPendingBill,
    updatedAt: now
  };

  // 2. Update Products (Stock & Cost Prices)
  const updatedProducts = currentProducts.map(originalProd => {
    const receivedItem = finalPO.items.find(it => 
      it.productId === originalProd.id ||
      (it.internalId && originalProd.internalId && it.internalId.trim().toLowerCase() === originalProd.internalId.trim().toLowerCase()) ||
      (it.productName && originalProd.name && it.productName.trim().toLowerCase() === originalProd.name.trim().toLowerCase())
    );

    if (!receivedItem) return originalProd;

    const prod = ensureProductBatches(originalProd);
    const previousStock = prod.stockQuantity || 0;
    const qtyReceived = Number(receivedItem.receivedQuantity) || 0;

    // Stock Quantity: Increment ONLY if not previously received!
    const newStock = wasStockAlreadyReceived ? previousStock : previousStock + qtyReceived;

    if (!wasStockAlreadyReceived && qtyReceived > 0) {
      saveStockLog({
        id: `log-${Date.now()}-${prod.id}`,
        productId: prod.id,
        productName: prod.name,
        internalId: prod.internalId,
        brandName: prod.brandName,
        typeName: prod.typeName,
        unit: prod.unit,
        change: qtyReceived,
        previousStock,
        newStock,
        reason: 'Received Stock',
        movementType: 'po_receive',
        referenceId: finalPO.id,
        referenceNumber: finalPO.poNumber,
        entityName: finalPO.vendorName,
        unitRate: Number(receivedItem.landedUnitCost) || Number(receivedItem.actualUnitPrice) || 0,
        totalMovementValue: Math.round(qtyReceived * (Number(receivedItem.landedUnitCost) || Number(receivedItem.actualUnitPrice) || 0)),
        locationName: prod.locationName,
        cabinNumber: prod.cabinNumber,
        timestamp: receivingDate,
        notes: `PO Cargo Received (${finalPO.poNumber}) from ${finalPO.vendorName} (+${qtyReceived} ${prod.unit}${isPendingBill ? ' • Bill Pending' : ''})`,
      });
    }

    // Cost Price & Selling Price Updates (Only if bill costs are known/entered)
    let newCostPrice = prod.costPrice;
    let newSellingPrices = prod.sellingPrices;
    let updatedCostBatches = [...(prod.costBatches || [])];
    const landedUnitCost = Number(receivedItem.landedUnitCost) || Number(receivedItem.actualUnitPrice) || 0;

    if (!isPendingBill && landedUnitCost > 0) {
      newCostPrice = landedUnitCost;
      newSellingPrices = generateProductSellingPrices(landedUnitCost, pricingSettings, prod.sellingPrices);

      // Create or update CostBatch for this PO
      const batchId = `batch-po-${finalPO.id}-${receivedItem.productId}`;
      const existingBatchIndex = updatedCostBatches.findIndex(b => b.id === batchId || (b.purchaseId === finalPO.id && b.billNumber === finalPO.billNumber));

      const newBatch: CostBatch = {
        id: batchId,
        purchaseId: finalPO.id,
        billNumber: finalPO.billNumber || finalPO.poNumber,
        vendorId: finalPO.vendorId,
        vendorName: finalPO.vendorName,
        date: receivingDate,
        quantity: qtyReceived,
        remainingQuantity: qtyReceived,
        unitCost: landedUnitCost,
        notes: `PO ${finalPO.poNumber} Landed Cost (Base: ₨ ${(receivedItem.actualUnitPrice || 0).toLocaleString()} + Cargo: ₨ ${distribution.cargoCostPerUnit}/pc)`
      };

      if (existingBatchIndex >= 0) {
        updatedCostBatches[existingBatchIndex] = newBatch;
      } else {
        updatedCostBatches = [...updatedCostBatches, newBatch];
      }

      if (wasStockAlreadyReceived) {
        // Log the cost update when finalized later
        saveStockLog({
          id: `log-cost-${Date.now()}-${prod.id}`,
          productId: prod.id,
          productName: prod.name,
          internalId: prod.internalId,
          change: 0,
          previousStock: newStock,
          newStock,
          reason: 'Adjustment',
          timestamp: now,
          notes: `PO ${finalPO.poNumber} Landed Cost Confirmed: ₨ ${landedUnitCost.toLocaleString()} (Base: ₨ ${(receivedItem.actualUnitPrice || 0).toLocaleString()} + Cargo: ₨ ${distribution.cargoCostPerUnit}/pc)`,
        });
      }
    }

    return {
      ...prod,
      stockQuantity: newStock,
      costPrice: newCostPrice,
      sellingPrices: newSellingPrices,
      lastPurchasePrice: landedUnitCost > 0 ? landedUnitCost : prod.lastPurchasePrice,
      lastPurchaseDate: receivingDate,
      costBatches: updatedCostBatches,
      vendorId: finalPO.vendorId || prod.vendorId,
      vendorName: finalPO.vendorName || prod.vendorName,
      updatedAt: now
    };
  });

  // 3. Update Purchase Orders List
  const updatedPOs = currentPOs.some(p => p.id === finalPO.id)
    ? currentPOs.map(p => p.id === finalPO.id ? finalPO : p)
    : [finalPO, ...currentPOs];

  // 4. Update Vendor Ledger
  let updatedLedger = [...currentLedger];
  const ledgerEntryId = `PUR-${finalPO.id}`;
  const existingLedgerIndex = updatedLedger.findIndex(e => e.referenceId === finalPO.id || e.id === ledgerEntryId);

  if (isPendingBill) {
    // When PO is received without cost, record entry in vendor ledger on receiving date with 0 balance (0 debit, 0 credit) until cost is finalized
    const poPendingLedgerEntry: VendorLedgerEntry = {
      id: ledgerEntryId,
      vendorId: finalPO.vendorId,
      vendorName: finalPO.vendorName,
      date: receivingDate, // Explicitly recorded on receiving date
      type: 'purchase',
      entryCode: finalPO.billNumber ? `Bill #${finalPO.billNumber}` : `PO #${finalPO.poNumber}`,
      billNumber: finalPO.billNumber || finalPO.poNumber,
      referenceId: finalPO.id,
      description: `PO ${finalPO.poNumber} Cargo Received (${finalPO.totalReceivedQty} items received • Cost Pending - ₨ 0 Balance until finalized)${finalPO.biltyNumber ? ` • Bilty: ${finalPO.biltyNumber}` : ''}${finalPO.transporterName ? ` • via ${finalPO.transporterName}` : ''}${finalPO.notes ? ` • ${finalPO.notes}` : ''}`,
      debit: 0,
      credit: 0,
      amount: 0,
      createdAt: existingLedgerIndex >= 0 ? (updatedLedger[existingLedgerIndex].createdAt || receivingDate) : receivingDate,
      updatedAt: now
    };

    if (existingLedgerIndex >= 0) {
      updatedLedger[existingLedgerIndex] = poPendingLedgerEntry;
    } else {
      updatedLedger = [poPendingLedgerEntry, ...updatedLedger];
    }
  } else if (finalPO.totalLandedCost > 0) {
    // When cost is finalized, record / update the entry on receiving date with finalized landed total
    const poFinalLedgerEntry: VendorLedgerEntry = {
      id: ledgerEntryId,
      vendorId: finalPO.vendorId,
      vendorName: finalPO.vendorName,
      date: receivingDate, // Anchored on receiving date
      type: 'purchase',
      entryCode: finalPO.billNumber ? `Bill #${finalPO.billNumber}` : `PO #${finalPO.poNumber}`,
      billNumber: finalPO.billNumber || finalPO.poNumber,
      referenceId: finalPO.id,
      description: `PO ${finalPO.poNumber} Cargo Received (${finalPO.totalReceivedQty} items • Landed Total: ₨ ${finalPO.totalLandedCost.toLocaleString()} incl. Cargo ₨ ${finalPO.cargoCost.toLocaleString()})${finalPO.notes ? ` - ${finalPO.notes}` : ''}`,
      debit: 0,
      credit: finalPO.totalLandedCost,
      amount: finalPO.totalLandedCost,
      createdAt: existingLedgerIndex >= 0 ? (updatedLedger[existingLedgerIndex].createdAt || receivingDate) : receivingDate,
      updatedAt: now
    };

    if (existingLedgerIndex >= 0) {
      updatedLedger[existingLedgerIndex] = poFinalLedgerEntry;
    } else {
      updatedLedger = [poFinalLedgerEntry, ...updatedLedger];
    }
  }

  // Also record cash sent if paid on spot (whether pending bill or finalized)
  if (finalPO.amountPaid && finalPO.amountPaid > 0) {
    const cashEntryId = `CSH-PO-${finalPO.id}`;
    const existingCashIndex = updatedLedger.findIndex(e => e.id === cashEntryId || (e.referenceId === finalPO.id && e.type === 'cash_sent'));
    const cashEntry: VendorLedgerEntry = {
      id: cashEntryId,
      vendorId: finalPO.vendorId,
      vendorName: finalPO.vendorName,
      date: receivingDate,
      type: 'cash_sent',
      entryCode: 'Cash',
      billNumber: finalPO.billNumber || finalPO.poNumber,
      referenceId: finalPO.id,
      description: `Payment made for PO ${finalPO.poNumber}`,
      debit: finalPO.amountPaid,
      credit: 0,
      amount: finalPO.amountPaid,
      paymentMethod: 'Cash',
      createdAt: receivingDate,
      updatedAt: now
    };

    if (existingCashIndex >= 0) {
      updatedLedger[existingCashIndex] = cashEntry;
    } else {
      updatedLedger = [cashEntry, ...updatedLedger];
    }
  }

  // 5. Update Vendor linked products
  const poProdIds = finalPO.items.map(it => it.productId).filter(Boolean);
  const updatedVendors = currentVendors.map(v => {
    if (v.id === finalPO.vendorId) {
      const merged = Array.from(new Set([...(v.linkedProductIds || []), ...poProdIds]));
      return {
        ...v,
        linkedProductIds: merged,
        updatedAt: now
      };
    }
    return v;
  });

  // 6. RECORD / SYNC PURCHASE IN PURCHASES LIST
  const allPurchases = currentPurchases && currentPurchases.length > 0 ? currentPurchases : getStoredPurchases();
  let updatedPurchases = [...allPurchases];

  if (!isPendingBill && (finalStatus === 'completed' || finalPO.status === 'completed')) {
    const purchaseId = `PUR-${finalPO.id.replace(/^PO-/, '')}`;
    const existingPurchaseIndex = updatedPurchases.findIndex(p => 
      p.poId === finalPO.id ||
      p.id === purchaseId ||
      p.id === finalPO.id ||
      (finalPO.billNumber && p.billNumber === finalPO.billNumber && p.vendorId === finalPO.vendorId) ||
      (!finalPO.billNumber && p.billNumber === finalPO.poNumber && p.vendorId === finalPO.vendorId)
    );

    const purchaseItems: PurchaseItem[] = finalPO.items
      .filter(it => (it.receivedQuantity !== undefined ? Number(it.receivedQuantity) : Number(it.orderedQuantity)) > 0)
      .map((it, idx) => {
        const qty = it.receivedQuantity !== undefined ? Number(it.receivedQuantity) : Number(it.orderedQuantity) || 0;
        const rate = Number(it.landedUnitCost) || Number(it.actualUnitPrice) || Number(it.estimatedUnitPrice) || 0;
        return {
          id: it.id || `pi-${finalPO.id}-${idx}`,
          productId: it.productId,
          internalId: it.internalId || '',
          productName: it.productName,
          brandName: it.brandName,
          typeName: it.typeName,
          unit: it.unit || 'Pcs',
          quantity: qty,
          unitPrice: rate,
          totalPrice: Math.round(qty * rate),
          previousCostPrice: it.previousCostPrice
        };
      });

    const billTotal = finalPO.totalLandedCost || distribution.totalLandedCost || purchaseItems.reduce((s, it) => s + it.totalPrice, 0);
    const amountPaid = Number(finalPO.amountPaid) || 0;
    const balanceDue = Math.max(0, billTotal - amountPaid);
    const paymentStatus: 'paid' | 'partial' | 'unpaid' = 
      amountPaid >= billTotal && billTotal > 0 ? 'paid' : (amountPaid > 0 ? 'partial' : 'unpaid');

    const poPurchase: Purchase = {
      id: existingPurchaseIndex >= 0 ? updatedPurchases[existingPurchaseIndex].id : purchaseId,
      billNumber: finalPO.billNumber || finalPO.poNumber,
      vendorId: finalPO.vendorId,
      vendorName: finalPO.vendorName,
      date: receivingDate,
      items: purchaseItems,
      subtotal: distribution.subtotalBaseCost || billTotal,
      totalAmount: billTotal,
      amountPaid: amountPaid,
      balanceDue: balanceDue,
      paymentStatus: paymentStatus,
      updatePricesInInventory: true,
      notes: finalPO.notes 
        ? `Purchase from PO #${finalPO.poNumber}${finalPO.biltyNumber ? ` (Bilty: ${finalPO.biltyNumber})` : ''} - ${finalPO.notes}`
        : `Purchase generated from completed PO #${finalPO.poNumber}${finalPO.biltyNumber ? ` (Bilty: ${finalPO.biltyNumber})` : ''}`,
      poId: finalPO.id,
      poNumber: finalPO.poNumber,
      biltyNumber: finalPO.biltyNumber,
      transporterName: finalPO.transporterName,
      cargoCost: finalPO.cargoCost,
      cargoCostPerUnit: finalPO.cargoCostPerUnit,
      createdAt: existingPurchaseIndex >= 0 ? (updatedPurchases[existingPurchaseIndex].createdAt || receivingDate) : receivingDate,
      updatedAt: now
    };

    if (existingPurchaseIndex >= 0) {
      const existing = updatedPurchases[existingPurchaseIndex];
      updatedPurchases[existingPurchaseIndex] = {
        ...existing,
        ...poPurchase,
        hasReturns: existing.hasReturns,
        returnsList: existing.returnsList,
        totalReturnedAmount: existing.totalReturnedAmount,
        netAmount: existing.netAmount,
        netBalanceDue: existing.netBalanceDue,
        returnedItemsCount: existing.returnedItemsCount
      };
    } else {
      updatedPurchases = [poPurchase, ...updatedPurchases];
    }
  }

  // Persist all updates
  saveStoredProducts(updatedProducts);
  saveStoredPurchaseOrders(updatedPOs);
  saveStoredVendors(updatedVendors);
  saveStoredVendorLedger(updatedLedger);
  saveStoredPurchases(updatedPurchases);

  return {
    updatedProducts,
    updatedPOs,
    updatedVendors,
    updatedLedger,
    updatedLedgerEntries: updatedLedger,
    updatedPurchases
  };
}

/**
 * Deletes a Purchase Order and optionally rolls back physical stock if received.
 */
export function voidPurchaseOrderAndUpdateAll(
  poId: string,
  voidReason: string = 'Voided purchase order',
  voidedBy: string = 'Admin',
  currentPOs: PurchaseOrder[],
  currentProducts: Product[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[],
  rollbackStock: boolean = true,
  currentPurchases?: Purchase[],
  currentCashBook?: CashBookEntry[]
): {
  updatedProducts: Product[];
  updatedPOs: PurchaseOrder[];
  updatedVendors: Vendor[];
  updatedLedger: VendorLedgerEntry[];
  updatedLedgerEntries: VendorLedgerEntry[];
  updatedPurchases: Purchase[];
  updatedCashBook: CashBookEntry[];
  createdCashReversal?: CashBookEntry;
  auditLogEntry?: SystemAuditLog;
} {
  const poToVoid = currentPOs.find(p => p.id === poId);
  const allPurchases = currentPurchases && currentPurchases.length > 0 ? currentPurchases : getStoredPurchases();
  const cashBookList = currentCashBook || getStoredCashBookEntries();

  if (!poToVoid || poToVoid.isVoided) {
    return {
      updatedProducts: currentProducts,
      updatedPOs: currentPOs,
      updatedVendors: currentVendors,
      updatedLedger: currentLedger,
      updatedLedgerEntries: currentLedger,
      updatedPurchases: allPurchases,
      updatedCashBook: cashBookList,
    };
  }

  const now = new Date().toISOString();
  let updatedProducts = [...currentProducts];

  // Rollback stock if stock was physically received
  if (rollbackStock && poToVoid.isStockReceived) {
    updatedProducts = currentProducts.map(prod => {
      const item = poToVoid.items.find(it => it.productId === prod.id);
      if (!item) return prod;

      const recQty = Number(item.receivedQuantity) || 0;
      if (recQty <= 0) return prod;

      const currentStock = prod.stockQuantity || 0;
      const newStock = Math.max(0, currentStock - recQty);

      saveStockLog({
        id: `log-void-po-${Date.now()}-${prod.id}`,
        productId: prod.id,
        productName: prod.name,
        internalId: prod.internalId,
        brandName: prod.brandName,
        typeName: prod.typeName,
        unit: prod.unit,
        change: -recQty,
        previousStock: currentStock,
        newStock,
        reason: 'Adjustment',
        movementType: 'void_reversal',
        referenceId: poToVoid.id,
        referenceNumber: poToVoid.poNumber,
        entityName: poToVoid.vendorName,
        unitRate: Number(item.landedUnitCost || item.actualUnitPrice || item.estimatedUnitPrice || 0),
        totalMovementValue: Math.round(recQty * Number(item.landedUnitCost || item.actualUnitPrice || item.estimatedUnitPrice || 0)),
        locationName: prod.locationName,
        cabinNumber: prod.cabinNumber,
        timestamp: now,
        notes: `VOIDED PO ${poToVoid.poNumber} (-${recQty} ${prod.unit}) • Reason: ${voidReason}`,
      });

      return {
        ...prod,
        stockQuantity: newStock,
        updatedAt: now,
      };
    });
  }

  // Mark PO as voided
  const updatedPOs = currentPOs.map(p =>
    p.id === poId
      ? { ...p, isVoided: true, voidedAt: now, voidedBy, voidReason, status: 'cancelled' as PurchaseOrderStatus, updatedAt: now }
      : p
  );

  const poNumLower = poToVoid.poNumber?.trim().toLowerCase();
  const poIdLower = poId.trim().toLowerCase();

  // Void linked Purchases
  const updatedPurchases = allPurchases.map(p => {
    const matches =
      p.poId === poId ||
      p.id === `PUR-${poId}` ||
      p.id === `PUR-${poId.replace(/^PO-/, '')}` ||
      p.id === poId ||
      Boolean(poNumLower && p.poNumber && p.poNumber.trim().toLowerCase() === poNumLower);
    return matches && !p.isVoided
      ? { ...p, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : p;
  });

  // Void linked Vendor Ledger entries
  let linkedCashPaid = 0;
  const updatedLedger = deduplicateVendorLedger(currentLedger).map(e => {
    const matchesRef = Boolean(e.referenceId && (
      e.referenceId === poId ||
      e.referenceId === `PUR-${poId}` ||
      e.referenceId === `PUR-${poId.replace(/^PO-/, '')}` ||
      e.referenceId.trim().toLowerCase() === poIdLower
    ));
    const matchesId = e.id === `PUR-${poId}` || e.id === `CSH-PO-${poId}` || e.id === `CSH-PUR-${poId}` || e.id.toLowerCase().includes(poIdLower);
    const matchesBill = Boolean(poNumLower && ((e.billNumber && e.billNumber.trim().toLowerCase() === poNumLower) || (e.entryCode && e.entryCode.toLowerCase().includes(poNumLower))) && e.vendorId === poToVoid.vendorId);
    if ((matchesRef || matchesId || matchesBill) && !e.isVoided) {
      if (e.type === 'cash_sent' || (e.type as string) === 'debit') {
        linkedCashPaid = addFinancial(linkedCashPaid, Number(e.debit ?? e.amount ?? 0));
      }
      return { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now };
    }
    return e;
  });

  // Reverse cash paid if any spot payment was made
  const cashPaidToReverse = Math.max(Number(poToVoid.amountPaid) || 0, linkedCashPaid);
  let updatedCashBook = [...cashBookList];
  let createdCashReversal: CashBookEntry | undefined;
  if (cashPaidToReverse > 0) {
    createdCashReversal = {
      id: `CBR-REV-PO-${Date.now()}`,
      entryNumber: getNextCashBookNumber(updatedCashBook),
      date: now,
      entryType: 'void_reversal',
      classification: 'void_reversal',
      affectsProfit: false,
      direction: 'in',
      amount: cashPaidToReverse,
      channel: 'cash_drawer',
      paymentMethod: 'Cash',
      partyName: poToVoid.vendorName || 'Supplier',
      sourceEntityType: 'purchase_order',
      sourceEntityId: poToVoid.id,
      reversesId: poToVoid.id,
      isReversal: true,
      voidReason,
      title: `Void Purchase Order ${poToVoid.poNumber}`,
      notes: `Reversed PO spot payment • Reason: ${voidReason}`,
      createdBy: voidedBy,
      createdAt: now,
      updatedAt: now,
    };
    updatedCashBook = [createdCashReversal, ...updatedCashBook];
    saveStoredCashBookEntries(updatedCashBook);
  }

  // Recalculate vendor balance and active totalPurchases
  const updatedVendors = currentVendors.map(v => {
    if (v.id === poToVoid.vendorId) {
      const newBalance = calculateVendorBalance(v.id, currentVendors, updatedPurchases, [], updatedLedger);
      const newTotalPurchases = updatedPurchases
        .filter(p => !p.isVoided && !p.isReversal && p.vendorId === v.id)
        .reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
      return {
        ...v,
        currentBalance: newBalance,
        totalPurchases: newTotalPurchases,
        updatedAt: now,
      };
    }
    return v;
  });

  saveStoredProducts(updatedProducts);
  saveStoredPurchaseOrders(updatedPOs);
  saveStoredVendors(updatedVendors);
  saveStoredVendorLedger(updatedLedger);
  saveStoredPurchases(updatedPurchases);

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'purchase_order',
    entityId: poToVoid.id,
    referenceNumber: poToVoid.poNumber,
    partyName: poToVoid.vendorName,
    amount: Number(poToVoid.totalLandedCost) || 0,
    cashImpact: createdCashReversal ? cashPaidToReverse : 0,
    drawerImpact: createdCashReversal ? cashPaidToReverse : 0,
    bankImpact: 0,
    reason: voidReason,
    reversalId: createdCashReversal?.id,
    performedBy: voidedBy,
    summary: `Voided Purchase Order ${poToVoid.poNumber} (₨ ${(poToVoid.totalLandedCost || 0).toLocaleString()})`,
  });

  return {
    updatedProducts,
    updatedPOs,
    updatedVendors,
    updatedLedger,
    updatedLedgerEntries: updatedLedger,
    updatedPurchases,
    updatedCashBook,
    createdCashReversal,
    auditLogEntry,
  };
}

/**
 * Legacy wrapper: performs Void-and-Reverse instead of hard delete.
 */
export function deletePurchaseOrderAndUpdateAll(
  poId: string,
  currentPOs: PurchaseOrder[],
  currentProducts: Product[],
  currentVendors: Vendor[],
  currentLedger: VendorLedgerEntry[],
  rollbackStock: boolean = true,
  currentPurchases?: Purchase[],
  voidReason: string = 'Voided purchase order',
  voidedBy: string = 'Admin'
) {
  return voidPurchaseOrderAndUpdateAll(poId, voidReason, voidedBy, currentPOs, currentProducts, currentVendors, currentLedger, rollbackStock, currentPurchases);
}

// ----------------------------------------------------
// Customer Demands & Backorders
// ----------------------------------------------------

export function getInitialDemandsSeed(): Demand[] {
  return [];
}

export function getStoredDemands(): Demand[] {
  try {
    const raw = localStorage.getItem(DEMANDS_KEY);
    if (!raw) {
      const initial = getInitialDemandsSeed();
      saveStoredDemands(initial);
      return initial;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      const initial = getInitialDemandsSeed();
      saveStoredDemands(initial);
      return initial;
    }
    return parsed;
  } catch (error) {
    console.error('Error reading demands from localStorage:', error);
    return getInitialDemandsSeed();
  }
}

export function saveStoredDemands(demands: Demand[]): void {
  debouncedLocalStorageSet(DEMANDS_KEY, demands);
}

export function getNextDemandId(demands?: Demand[]): { id: string; demandNumber: string } {
  const list = demands || getStoredDemands() || [];
  let maxNum = 1000;
  (list || []).forEach(d => {
    const numMatch = d.id?.match(/\d+/) || d.demandNumber?.match(/\d+/);
    if (numMatch) {
      const parsed = parseInt(numMatch[0], 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  });
  const nextNum = maxNum + 1;
  const numStr = `DMD-${nextNum}`;
  return { id: numStr, demandNumber: numStr };
}

export function saveDemand(
  demandData: Partial<Demand>,
  existingDemands?: Demand[]
): { updatedDemands: Demand[]; savedDemand: Demand } {
  const currentDemands = existingDemands || getStoredDemands();
  const now = new Date().toISOString();

  let savedDemand: Demand;

  if (demandData.id) {
    // Edit existing demand
    const idx = currentDemands.findIndex(d => d.id === demandData.id);
    if (idx >= 0) {
      savedDemand = {
        ...currentDemands[idx],
        ...demandData,
        updatedAt: now
      } as Demand;
      const updated = [...currentDemands];
      updated[idx] = savedDemand;
      saveStoredDemands(updated);
      return { updatedDemands: updated, savedDemand };
    }
  }

  // Create new demand
  const { id, demandNumber } = getNextDemandId(currentDemands);
  savedDemand = {
    id: demandData.id || id,
    demandNumber: demandData.demandNumber || demandNumber,
    customerName: demandData.customerName?.trim() || 'Valued Customer',
    customerPhone: demandData.customerPhone?.trim() || undefined,
    location: demandData.location?.trim() || undefined,
    customerId: demandData.customerId,
    itemName: demandData.itemName?.trim() || 'Item Demand',
    productId: demandData.productId,
    itemDetails: demandData.itemDetails?.trim() || undefined,
    notes: demandData.notes?.trim() || undefined,
    quantity: Math.max(1, Number(demandData.quantity) || 1),
    unit: demandData.unit || 'Pcs',
    targetPrice: demandData.targetPrice !== undefined && Number(demandData.targetPrice) > 0 ? Number(demandData.targetPrice) : undefined,
    requiredDate: demandData.requiredDate || undefined,
    status: demandData.status || 'pending',
    unfulfillableReason: demandData.unfulfillableReason?.trim() || undefined,
    cancellationReason: demandData.cancellationReason?.trim() || undefined,
    fulfilledSaleId: demandData.fulfilledSaleId,
    fulfilledAt: demandData.fulfilledAt,
    createdAt: demandData.createdAt || now,
    updatedAt: now
  };

  const updatedDemands = [savedDemand, ...currentDemands];
  saveStoredDemands(updatedDemands);
  return { updatedDemands, savedDemand };
}

export function voidDemand(
  demandId: string,
  voidReason: string = 'Voided customer demand',
  voidedBy: string = 'Admin',
  existingDemands?: Demand[]
): { updatedDemands: Demand[] } {
  const currentDemands = existingDemands || getStoredDemands();
  const now = new Date().toISOString();
  const target = currentDemands.find(d => d.id === demandId);
  const updatedDemands = currentDemands.map(d =>
    d.id === demandId && !d.isVoided
      ? { ...d, isVoided: true, voidedAt: now, voidedBy, voidReason, status: 'cancelled' as DemandStatus, cancellationReason: voidReason, updatedAt: now }
      : d
  );
  saveStoredDemands(updatedDemands);
  if (target && !target.isVoided) {
    appendSystemAuditLog({
      action: 'void',
      entityType: 'demand',
      entityId: target.id,
      referenceNumber: target.demandNumber || target.id,
      partyName: target.customerName,
      amount: (Number(target.targetPrice) || 0) * (Number(target.quantity) || 1),
      cashImpact: 0,
      reason: voidReason,
      performedBy: voidedBy,
      summary: `Voided Customer Demand ${target.demandNumber || target.id} (${target.itemName})`,
    });
  }
  return { updatedDemands };
}

export function deleteDemand(
  demandId: string,
  existingDemands?: Demand[],
  voidReason: string = 'Voided customer demand',
  voidedBy: string = 'Admin'
): { updatedDemands: Demand[] } {
  return voidDemand(demandId, voidReason, voidedBy, existingDemands);
}

export function updateDemandStatus(
  demandId: string,
  status: DemandStatus,
  extra?: {
    unfulfillableReason?: string;
    cancellationReason?: string;
    fulfilledSaleId?: string;
    fulfilledAt?: string;
  },
  existingDemands?: Demand[]
): { updatedDemands: Demand[]; updatedDemand?: Demand } {
  const currentDemands = existingDemands || getStoredDemands();
  const now = new Date().toISOString();

  let targetDemand: Demand | undefined;

  const updatedDemands = currentDemands.map(d => {
    if (d.id !== demandId) return d;
    
    targetDemand = {
      ...d,
      status,
      unfulfillableReason: status === 'unfulfillable' ? (extra?.unfulfillableReason || d.unfulfillableReason || 'Item unavailable / not found in market') : (status === 'pending' ? undefined : d.unfulfillableReason),
      cancellationReason: status === 'cancelled' ? (extra?.cancellationReason || d.cancellationReason || 'Cancelled by customer') : (status === 'pending' ? undefined : d.cancellationReason),
      fulfilledSaleId: status === 'fulfilled' ? (extra?.fulfilledSaleId || d.fulfilledSaleId) : (status === 'pending' ? undefined : d.fulfilledSaleId),
      fulfilledAt: status === 'fulfilled' ? (extra?.fulfilledAt || now) : (status === 'pending' ? undefined : d.fulfilledAt),
      updatedAt: now
    };
    return targetDemand;
  });

  saveStoredDemands(updatedDemands);
  return { updatedDemands, updatedDemand: targetDemand };
}

// ----------------------------------------------------------------------------
// OPERATING EXPENSES STORAGE & LEDGER HELPERS
// ----------------------------------------------------------------------------

export const INITIAL_EXPENSES: Expense[] = [];

export function getStoredExpenses(): Expense[] {
  try {
    const raw = localStorage.getItem(EXPENSES_KEY);
    if (!raw) {
      saveStoredExpenses(INITIAL_EXPENSES);
      return INITIAL_EXPENSES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : INITIAL_EXPENSES;
  } catch (error) {
    console.error('Failed to parse stored expenses:', error);
    return INITIAL_EXPENSES;
  }
}

export function saveStoredExpenses(expenses: Expense[]): void {
  debouncedLocalStorageSet(EXPENSES_KEY, expenses);
}

export function getNextExpenseNumber(existingExpenses?: Expense[]): string {
  const list = existingExpenses || getStoredExpenses();
  if (list.length === 0) return 'EXP-1001';
  
  const numbers = list.map(e => {
    const match = e.expenseNumber?.match(/EXP-(\d+)/i) || e.id?.match(/exp-(\d+)/i);
    return match ? parseInt(match[1], 10) : 0;
  }).filter(n => !isNaN(n) && n > 0);
  
  const maxNumber = numbers.length > 0 ? Math.max(...numbers) : 1000;
  return `EXP-${maxNumber + 1}`;
}

export function saveExpense(
  expenseData: Partial<Expense>,
  existingExpenses?: Expense[]
): { updatedExpenses: Expense[]; savedExpense: Expense } {
  const currentExpenses = existingExpenses || getStoredExpenses();
  const now = new Date().toISOString();

  if (expenseData.id) {
    const index = currentExpenses.findIndex(e => e.id === expenseData.id);
    if (index !== -1) {
      const updatedExpense: Expense = {
        ...currentExpenses[index],
        ...expenseData,
        amount: Math.max(0, Number(expenseData.amount) || 0),
        updatedAt: now
      };
      const updatedExpenses = [...currentExpenses];
      updatedExpenses[index] = updatedExpense;
      saveStoredExpenses(updatedExpenses);
      return { updatedExpenses, savedExpense: updatedExpense };
    }
  }

  const expenseNumber = getNextExpenseNumber(currentExpenses);
  const newId = `exp-${Date.now()}`;
  const savedExpense: Expense = {
    id: newId,
    expenseNumber: expenseData.expenseNumber || expenseNumber,
    title: expenseData.title?.trim() || 'General Expense',
    category: (expenseData.category as ExpenseCategory) || 'Miscellaneous',
    amount: Math.max(0, Number(expenseData.amount) || 0),
    date: expenseData.date || now.split('T')[0],
    paymentMethod: expenseData.paymentMethod || 'Cash',
    paidTo: expenseData.paidTo?.trim() || undefined,
    receiptNumber: expenseData.receiptNumber?.trim() || undefined,
    notes: expenseData.notes?.trim() || undefined,
    createdAt: expenseData.createdAt || now,
    updatedAt: now
  };

  const updatedExpenses = [savedExpense, ...currentExpenses];
  saveStoredExpenses(updatedExpenses);
  return { updatedExpenses, savedExpense };
}

export function voidExpense(
  expenseId: string,
  voidReason: string = 'Voided operating expense',
  voidedBy: string = 'Admin',
  existingExpenses?: Expense[],
  currentCashBook?: CashBookEntry[]
): {
  updatedExpenses: Expense[];
  updatedCashBook: CashBookEntry[];
  createdCashReversal?: CashBookEntry;
  auditLogEntry?: SystemAuditLog;
} {
  const currentExpenses = existingExpenses || getStoredExpenses();
  const cashBookList = currentCashBook || getStoredCashBookEntries();
  const target = currentExpenses.find(e => e.id === expenseId);
  if (!target || target.isVoided) {
    return { updatedExpenses: currentExpenses, updatedCashBook: cashBookList };
  }

  const now = new Date().toISOString();
  const updatedExpenses = currentExpenses.map(e =>
    e.id === expenseId
      ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : e
  );
  saveStoredExpenses(updatedExpenses);

  const expAmount = Number(target.amount) || 0;
  let updatedCashBook = [...cashBookList];
  let createdCashReversal: CashBookEntry | undefined;

  if (expAmount > 0) {
    const ch = resolveChannelFromMethodLocal(target.paymentMethod);
    createdCashReversal = {
      id: `CBR-REV-EXP-${Date.now()}`,
      entryNumber: getNextCashBookNumber(updatedCashBook),
      date: now,
      entryType: 'void_reversal',
      classification: 'void_reversal',
      affectsProfit: false,
      direction: 'in',
      amount: expAmount,
      channel: ch,
      paymentMethod: target.paymentMethod || 'Cash',
      partyName: target.paidTo || target.category,
      sourceEntityType: 'expense',
      sourceEntityId: target.id,
      reversesId: target.id,
      isReversal: true,
      voidReason,
      title: `Void Expense ${target.expenseNumber || target.id}: ${target.title}`,
      notes: `Reversed operating expense • Reason: ${voidReason}`,
      createdBy: voidedBy,
      createdAt: now,
      updatedAt: now,
    };
    updatedCashBook = [createdCashReversal, ...updatedCashBook];
    saveStoredCashBookEntries(updatedCashBook);
  }

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'expense',
    entityId: target.id,
    referenceNumber: target.expenseNumber || target.id,
    partyName: target.paidTo || target.title,
    amount: expAmount,
    cashImpact: createdCashReversal ? expAmount : 0,
    drawerImpact: createdCashReversal && createdCashReversal.channel === 'cash_drawer' ? expAmount : 0,
    bankImpact: createdCashReversal && createdCashReversal.channel === 'bank' ? expAmount : 0,
    reason: voidReason,
    reversalId: createdCashReversal?.id,
    performedBy: voidedBy,
    summary: `Voided Expense ${target.expenseNumber || target.id} (${target.title} - ₨ ${expAmount.toLocaleString()})`,
  });

  return {
    updatedExpenses,
    updatedCashBook,
    createdCashReversal,
    auditLogEntry,
  };
}

export function deleteExpense(
  expenseId: string,
  existingExpenses?: Expense[],
  voidReason: string = 'Voided operating expense',
  voidedBy: string = 'Admin'
) {
  return voidExpense(expenseId, voidReason, voidedBy, existingExpenses);
}

// ============================================================================
// ROZNAMCHA (SINGLE-SOURCE CASH BOOK), DAILY CLOSING & SYSTEM AUDIT LOG
// ============================================================================

export function resolveChannelFromMethodLocal(paymentMethod?: string): CashChannel {
  const m = (paymentMethod || '').trim().toLowerCase();
  if (
    m.includes('bank') ||
    m.includes('transfer') ||
    m.includes('cheque') ||
    m.includes('check') ||
    m.includes('online') ||
    m.includes('card') ||
    m.includes('jazzcash') ||
    m.includes('easypaisa') ||
    m.includes('sadapay') ||
    m.includes('nayapay')
  ) {
    return 'bank';
  }
  return 'cash_drawer';
}

export function getStoredCashBookEntries(): CashBookEntry[] {
  try {
    const raw = localStorage.getItem(CASH_BOOK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Error reading cash book entries:', err);
    return [];
  }
}

export function saveStoredCashBookEntries(entries: CashBookEntry[]): void {
  debouncedLocalStorageSet(CASH_BOOK_KEY, entries);
}

export function getNextCashBookNumber(entries?: CashBookEntry[]): string {
  const list = entries || getStoredCashBookEntries();
  let maxNum = 1000;
  for (const e of list) {
    const match = (e.entryNumber || '').match(/CBR-(\d+)/i);
    if (match && match[1]) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `CBR-${maxNum + 1}`;
}

export function getStoredDailyClosings(): DailyClosing[] {
  try {
    const raw = localStorage.getItem(DAILY_CLOSINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Error reading daily closings:', err);
    return [];
  }
}

export function saveStoredDailyClosings(closings: DailyClosing[]): void {
  debouncedLocalStorageSet(DAILY_CLOSINGS_KEY, closings);
}

export function getNextDailyClosingNumber(closings?: DailyClosing[]): string {
  const list = closings || getStoredDailyClosings();
  let maxNum = 1000;
  for (const c of list) {
    const match = (c.closingNumber || '').match(/CLS-(\d+)/i);
    if (match && match[1]) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `CLS-${maxNum + 1}`;
}

export function getStoredSystemAuditLogs(): SystemAuditLog[] {
  try {
    const raw = localStorage.getItem(SYSTEM_AUDIT_LOGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('Error reading system audit logs:', err);
    return [];
  }
}

export function saveStoredSystemAuditLogs(logs: SystemAuditLog[]): void {
  debouncedLocalStorageSet(SYSTEM_AUDIT_LOGS_KEY, logs);
}

export function appendSystemAuditLog(
  entry: Omit<SystemAuditLog, 'id' | 'timestamp'> & { id?: string; timestamp?: string },
  currentLogs?: SystemAuditLog[]
): SystemAuditLog {
  const existing = currentLogs || getStoredSystemAuditLogs();
  const created: SystemAuditLog = {
    ...entry,
    id: entry.id || `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: entry.timestamp || new Date().toISOString(),
  };
  const updated = [created, ...existing];
  saveStoredSystemAuditLogs(updated);
  return created;
}

export function recordCashBookEntryAndAudit(
  entryData: Omit<CashBookEntry, 'id' | 'entryNumber' | 'createdAt' | 'updatedAt'> & { id?: string; entryNumber?: string },
  currentEntries?: CashBookEntry[],
  performedBy: string = 'Admin'
): {
  savedEntry: CashBookEntry;
  updatedEntries: CashBookEntry[];
  auditLogEntry: SystemAuditLog;
} {
  const list = currentEntries || getStoredCashBookEntries();
  const now = new Date().toISOString();
  const isUpdate = Boolean(entryData.id && list.some(e => e.id === entryData.id));

  let savedEntry: CashBookEntry;
  let updatedEntries: CashBookEntry[];

  if (isUpdate) {
    const existing = list.find(e => e.id === entryData.id)!;
    savedEntry = {
      ...existing,
      ...entryData,
      id: existing.id,
      entryNumber: existing.entryNumber,
      amount: Math.max(0, Number(entryData.amount) || 0),
      updatedAt: now,
    };
    updatedEntries = list.map(e => (e.id === existing.id ? savedEntry : e));
  } else {
    savedEntry = {
      ...entryData,
      id: entryData.id || `CB-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      entryNumber: entryData.entryNumber || getNextCashBookNumber(list),
      amount: Math.max(0, Number(entryData.amount) || 0),
      createdAt: (entryData as any).createdAt || now,
      updatedAt: now,
    } as CashBookEntry;
    updatedEntries = [savedEntry, ...list];
  }

  saveStoredCashBookEntries(updatedEntries);

  const isContra = savedEntry.entryType === 'transfer_drawer_to_bank' || savedEntry.entryType === 'transfer_bank_to_drawer';
  const drawerDelta = isContra
    ? (savedEntry.entryType === 'transfer_bank_to_drawer' ? savedEntry.amount : -savedEntry.amount)
    : savedEntry.channel === 'cash_drawer'
      ? (savedEntry.direction === 'in' ? savedEntry.amount : -savedEntry.amount)
      : 0;
  const bankDelta = isContra
    ? (savedEntry.entryType === 'transfer_drawer_to_bank' ? savedEntry.amount : -savedEntry.amount)
    : savedEntry.channel === 'bank'
      ? (savedEntry.direction === 'in' ? savedEntry.amount : -savedEntry.amount)
      : 0;

  const auditLogEntry = appendSystemAuditLog({
    action: isUpdate ? 'update' : 'create',
    entityType: 'cash_book',
    entityId: savedEntry.id,
    referenceNumber: savedEntry.entryNumber,
    partyName: savedEntry.partyName || savedEntry.title,
    amount: savedEntry.amount,
    cashImpact: drawerDelta + bankDelta,
    drawerImpact: drawerDelta,
    bankImpact: bankDelta,
    reason: savedEntry.notes,
    performedBy,
    summary: `${isUpdate ? 'Updated' : 'Recorded'} Roznamcha entry ${savedEntry.entryNumber}: ${savedEntry.title} (₨ ${savedEntry.amount.toLocaleString()})`,
  });

  return { savedEntry, updatedEntries, auditLogEntry };
}

export function voidCashBookEntryAndReverse(
  entryId: string,
  voidReason: string = 'Voided Roznamcha cash entry',
  voidedBy: string = 'Admin',
  currentEntries?: CashBookEntry[]
): {
  updatedEntries: CashBookEntry[];
  reversalEntry?: CashBookEntry;
  auditLogEntry?: SystemAuditLog;
} {
  const list = currentEntries || getStoredCashBookEntries();
  const target = list.find(e => e.id === entryId);
  if (!target || target.isVoided || target.isReversal) {
    return { updatedEntries: list };
  }

  const now = new Date().toISOString();
  const isContra = target.entryType === 'transfer_drawer_to_bank' || target.entryType === 'transfer_bank_to_drawer';
  const revType: CashBookEntry['entryType'] = isContra
    ? (target.entryType === 'transfer_drawer_to_bank' ? 'transfer_bank_to_drawer' : 'transfer_drawer_to_bank')
    : 'void_reversal';

  const reversalEntry: CashBookEntry = {
    id: `CB-REV-${target.id}-${Date.now()}`,
    entryNumber: getNextCashBookNumber(list),
    date: now,
    entryType: revType,
    classification: 'void_reversal',
    affectsProfit: false,
    direction: target.direction === 'in' ? 'out' : 'in',
    amount: target.amount,
    channel: target.channel,
    fromChannel: target.toChannel,
    toChannel: target.fromChannel,
    paymentMethod: target.paymentMethod,
    category: target.category,
    partyName: target.partyName,
    partyPhone: target.partyPhone,
    linkedLoanId: target.linkedLoanId,
    title: `VOID REVERSAL of ${target.entryNumber}: ${target.title}`,
    notes: `Reversed via Void & Reverse • Reason: ${voidReason}`,
    referenceNumber: target.referenceNumber,
    sourceEntityType: 'cash_book',
    sourceEntityId: target.id,
    isReversal: true,
    reversesId: target.id,
    voidReason,
    createdBy: voidedBy,
    createdAt: now,
    updatedAt: now,
  };

  const updatedEntries = [
    reversalEntry,
    ...list.map(e =>
      e.id === target.id
        ? { ...e, isVoided: true, voidedAt: now, voidedBy, voidReason, reversedById: reversalEntry.id, updatedAt: now }
        : e
    ),
  ];
  saveStoredCashBookEntries(updatedEntries);

  const drawerDelta = isContra
    ? (reversalEntry.entryType === 'transfer_bank_to_drawer' ? reversalEntry.amount : -reversalEntry.amount)
    : reversalEntry.channel === 'cash_drawer'
      ? (reversalEntry.direction === 'in' ? reversalEntry.amount : -reversalEntry.amount)
      : 0;
  const bankDelta = isContra
    ? (reversalEntry.entryType === 'transfer_drawer_to_bank' ? reversalEntry.amount : -reversalEntry.amount)
    : reversalEntry.channel === 'bank'
      ? (reversalEntry.direction === 'in' ? reversalEntry.amount : -reversalEntry.amount)
      : 0;

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'cash_book',
    entityId: target.id,
    referenceNumber: target.entryNumber,
    partyName: target.partyName || target.title,
    amount: target.amount,
    cashImpact: drawerDelta + bankDelta,
    drawerImpact: drawerDelta,
    bankImpact: bankDelta,
    reason: voidReason,
    reversalId: reversalEntry.id,
    performedBy: voidedBy,
    summary: `Voided Roznamcha ${target.entryNumber}: ${target.title} (₨ ${target.amount.toLocaleString()})`,
  });

  return { updatedEntries, reversalEntry, auditLogEntry };
}

export function recordDailyClosingAndAdjust(
  closingInput: Omit<DailyClosing, 'id' | 'closingNumber' | 'createdAt' | 'updatedAt'>,
  postVarianceAdjustment: boolean = false,
  currentClosings?: DailyClosing[],
  currentCashBook?: CashBookEntry[]
): {
  savedClosing: DailyClosing;
  updatedClosings: DailyClosing[];
  updatedCashBook: CashBookEntry[];
  adjustmentEntry?: CashBookEntry;
  auditLogEntry: SystemAuditLog;
} {
  const closingsList = currentClosings || getStoredDailyClosings();
  let cashBookList = currentCashBook || getStoredCashBookEntries();
  const now = new Date().toISOString();

  const closingId = `CLS-${Date.now()}`;
  const closingNumber = getNextDailyClosingNumber(closingsList);
  let adjustmentEntry: CashBookEntry | undefined;

  if (postVarianceAdjustment && Math.abs(closingInput.variance) > 0.01) {
    const absVar = Math.round(Math.abs(closingInput.variance));
    const isExcess = closingInput.variance > 0;
    adjustmentEntry = {
      id: `CB-CLS-ADJ-${Date.now()}`,
      entryNumber: getNextCashBookNumber(cashBookList),
      date: now,
      entryType: 'closing_variance_adjustment',
      classification: 'closing_adjustment',
      affectsProfit: false,
      direction: isExcess ? 'in' : 'out',
      amount: absVar,
      channel: 'cash_drawer',
      paymentMethod: 'Cash',
      title: `Daily Closing ${closingNumber} Cash ${isExcess ? 'Excess' : 'Shortage'} Adjustment`,
      notes: `Auto-adjusted drawer to match physical count (${closingInput.date})${closingInput.notes ? ` • ${closingInput.notes}` : ''}`,
      sourceEntityType: 'daily_closing',
      sourceEntityId: closingId,
      createdBy: closingInput.closedBy || 'Owner',
      createdAt: now,
      updatedAt: now,
    };
    cashBookList = [adjustmentEntry, ...cashBookList];
    saveStoredCashBookEntries(cashBookList);
  }

  const savedClosing: DailyClosing = {
    ...closingInput,
    id: closingId,
    closingNumber,
    variancePosted: Boolean(adjustmentEntry),
    varianceCashBookEntryId: adjustmentEntry?.id,
    createdAt: now,
    updatedAt: now,
  };

  const updatedClosings = [savedClosing, ...closingsList];
  saveStoredDailyClosings(updatedClosings);

  const auditLogEntry = appendSystemAuditLog({
    action: 'closing',
    entityType: 'daily_closing',
    entityId: savedClosing.id,
    referenceNumber: savedClosing.closingNumber,
    partyName: savedClosing.closedBy || 'Owner',
    amount: savedClosing.physicalDrawerCount,
    cashImpact: adjustmentEntry ? (adjustmentEntry.direction === 'in' ? adjustmentEntry.amount : -adjustmentEntry.amount) : 0,
    drawerImpact: adjustmentEntry ? (adjustmentEntry.direction === 'in' ? adjustmentEntry.amount : -adjustmentEntry.amount) : 0,
    bankImpact: 0,
    reason: savedClosing.notes || `Physical Count ₨ ${savedClosing.physicalDrawerCount.toLocaleString()} vs Expected ₨ ${savedClosing.expectedDrawerClosing.toLocaleString()} (Variance: ₨ ${savedClosing.variance.toLocaleString()})`,
    performedBy: savedClosing.closedBy || 'Owner',
    summary: `Closed Day ${savedClosing.date} (${savedClosing.closingNumber}): Physical ₨ ${savedClosing.physicalDrawerCount.toLocaleString()}, Variance ₨ ${savedClosing.variance.toLocaleString()}`,
  });

  return {
    savedClosing,
    updatedClosings,
    updatedCashBook: cashBookList,
    adjustmentEntry,
    auditLogEntry,
  };
}

export function voidDailyClosingAndReverse(
  closingId: string,
  voidReason: string = 'Voided daily closing',
  voidedBy: string = 'Admin',
  currentClosings?: DailyClosing[],
  currentCashBook?: CashBookEntry[]
): {
  updatedClosings: DailyClosing[];
  updatedCashBook: CashBookEntry[];
  auditLogEntry?: SystemAuditLog;
} {
  const list = currentClosings || getStoredDailyClosings();
  let cashBookList = currentCashBook || getStoredCashBookEntries();
  const target = list.find(c => c.id === closingId);
  if (!target || target.isVoided) {
    return { updatedClosings: list, updatedCashBook: cashBookList };
  }

  const now = new Date().toISOString();
  const updatedClosings = list.map(c =>
    c.id === closingId
      ? { ...c, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : c
  );
  saveStoredDailyClosings(updatedClosings);

  if (target.varianceCashBookEntryId) {
    const revRes = voidCashBookEntryAndReverse(
      target.varianceCashBookEntryId,
      `Reversed adjustment from voided closing ${target.closingNumber}: ${voidReason}`,
      voidedBy,
      cashBookList
    );
    cashBookList = revRes.updatedEntries;
  }

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'daily_closing',
    entityId: target.id,
    referenceNumber: target.closingNumber,
    partyName: target.date,
    amount: target.physicalDrawerCount,
    cashImpact: 0,
    reason: voidReason,
    performedBy: voidedBy,
    summary: `Voided Daily Closing ${target.closingNumber} (${target.date})`,
  });

  return { updatedClosings, updatedCashBook: cashBookList, auditLogEntry };
}

export function voidProduct(
  productId: string,
  voidReason: string = 'Archived / Discontinued SKU',
  voidedBy: string = 'Admin',
  currentProducts: Product[]
): { updatedProducts: Product[]; auditLogEntry?: SystemAuditLog } {
  const target = currentProducts.find(p => p.id === productId);
  if (!target || target.isVoided) {
    return { updatedProducts: currentProducts };
  }
  const now = new Date().toISOString();
  const updatedProducts = currentProducts.map(p =>
    p.id === productId
      ? { ...p, isVoided: true, voidedAt: now, voidedBy, voidReason, updatedAt: now }
      : p
  );
  saveStoredProducts(updatedProducts);

  const auditLogEntry = appendSystemAuditLog({
    action: 'void',
    entityType: 'product',
    entityId: target.id,
    referenceNumber: target.internalId || target.id,
    partyName: target.name,
    amount: (Number(target.stockQuantity) || 0) * (Number(target.costPrice) || 0),
    cashImpact: 0,
    reason: voidReason,
    performedBy: voidedBy,
    summary: `Voided / Archived Product ${target.internalId} - ${target.name}`,
  });

  return { updatedProducts, auditLogEntry };
}







