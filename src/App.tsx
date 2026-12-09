import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  AuthState, 
  Brand, 
  Customer,
  CustomerLedgerEntry,
  CustomerReturn,
  DeviceInfo, 
  DimensionUnit, 
  GlobalPricingSettings, 
  LocationItem, 
  Product, 
  ProductType, 
  Sale,
  StockLog, 
  SupabaseConfig,
  Vendor,
  Purchase,
  VendorLedgerEntry,
  VendorReturn,
  Quotation,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseOrderStatus,
  Demand,
  DemandStatus,
  Expense,
  EmployeeAccount
} from './types';
import { 
  getNextInternalId, 
  getStoredBrands, 
  getStoredCustomers,
  getStoredCustomerLedger,
  getStoredCustomerReturns,
  getStoredLocations, 
  getStoredPricingSettings, 
  getStoredProducts, 
  getStoredSales,
  getStoredSupabaseConfig, 
  getStoredTypes, 
  getStoredVendors,
  getStoredPurchases,
  getStoredVendorLedgerEntries,
  getStoredVendorReturns,
  getStoredQuotations,
  getStoredPurchaseOrders,
  getStoredDemands,
  getStoredStockLogs,
  getStoredExpenses,
  saveStoredExpenses,
  saveExpense,
  deleteExpense,
  recordSaleAndUpdateInventory,
  updateSaleAndUpdateAll,
  recordPurchaseAndUpdateInventory,
  updatePurchaseAndUpdateAll,
  deletePurchaseAndUpdateAll,
  recordCashEntryAndUpdateAll,
  updateCashEntryAndUpdateAll,
  deleteCashEntryAndUpdateAll,
  recordCustomerPaymentAndUpdateAll,
  updateCustomerPaymentAndUpdateAll,
  deleteCustomerPaymentAndUpdateAll,
  recordCustomerReturnAndUpdateInventory,
  deleteCustomerReturnAndUpdateAll,
  fixLegacyCreditSaleReturns,
  purgeOrphanedKhataReturnRefundEntries,
  isCustomerReturnCashSettledMethod,
  isCustomerReturnCashRefundLedgerEntry,
  recordVendorReturnAndUpdateInventory,
  deleteVendorReturnAndUpdateAll,
  recordQuotation,
  updateQuotation,
  deleteQuotation,
  renewQuotationValidity,
  recordPurchaseOrder,
  updatePurchaseOrder,
  processPOCargoReceivingAndUpdateAll,
  deletePurchaseOrderAndUpdateAll,
  saveDemand,
  deleteDemand,
  updateDemandStatus,
  linkProductsToVendor,
  saveStockLog, 
  saveStoredBrands, 
  saveStoredCustomers,
  saveStoredCustomerLedger,
  saveStoredCustomerReturns,
  saveStoredSales,
  saveStoredLocations, 
  saveStoredPricingSettings, 
  saveStoredProducts, 
  saveStoredSupabaseConfig, 
  saveStoredTypes,
  saveStoredVendors,
  saveStoredPurchases,
  saveStoredVendorLedgerEntries,
  saveStoredVendorReturns,
  saveStoredQuotations,
  saveStoredPurchaseOrders,
  saveStoredDemands,
  saveStoredStockLogs,
  calculateProductStockValue,
  auditAndDetectStockDiscrepancies,
  getStoredDiscrepancyLogs,
  normalizeEntityName,
  saveVendorAndSyncCounterparty,
  saveCustomerAndSyncCounterparty,
  flushPendingStorageWrites
} from './services/storage';
import { 
  getStoredAuthState, 
  saveAuthState, 
  getStoredEmployees, 
  saveStoredEmployees, 
  getStoredActiveEmployeeId, 
  saveStoredActiveEmployeeId, 
  initializeDefaultEmployees,
  isTabAllowed,
  isActionAllowed
} from './services/auth';
import { detectDeviceInfo, getStoredRegisteredDevices } from './services/device';
import { filterAndSortProducts, normalizeSearchTerm } from './services/search';
import { 
  autoUpdateProductsROP, 
  calculateSmartROP, 
  buildProductSalesMap, 
  calculateAllInventoryVelocity, 
  calculateInventoryVelocitySummary 
} from './services/analytics';
import { ParsedDimensionQuery } from './services/dimensions';
import { formatPKR, formatPKRShort, generateProductSellingPrices, getDefaultRetailPrice } from './services/pricing';
import { exportProductsToCSV, exportProductsToExcel, exportInventoryVelocityToExcel } from './services/excel';
import { 
  getSupabaseClient, 
  syncAllModulesToSupabase, 
  syncProductsToSupabase,
  syncSalesToSupabase, 
  fetchAllFromSupabase, 
  wipeAllSupabaseData,
  executeSaleTransactionSupabase,
  executePurchaseTransactionSupabase,
  executeCustomerReturnTransactionSupabase,
  syncStaffAndDevicesToSupabase,
  syncCustomerPaymentToSupabase,
  syncVendorPaymentToSupabase,
  deleteCustomerPaymentFromSupabase,
  deleteVendorPaymentFromSupabase,
  deleteExpenseFromSupabase,
  syncExpensesToSupabase,
  deletePurchaseFromSupabase,
  deletePurchaseOrderFromSupabase,
  syncVendorsAndPurchasesToSupabase,
  syncVendorLedgerToSupabase,
  syncCustomersToSupabase,
  syncCustomerReturnsToSupabase,
  deleteLedgerEntriesFromSupabase,
  deleteCustomerReturnFromSupabase
} from './services/supabase';
import { SectionErrorBoundary } from './components/ErrorBoundary';

// Components
import { Navbar } from './components/Navbar';
import { DimensionSearchBar } from './components/DimensionSearchBar';
import { ProductCard } from './components/ProductCard';
import { ProductTable } from './components/ProductTable';
import { ProductFormModal } from './components/ProductFormModal';
import { PricingFormulaModal } from './components/PricingFormulaModal';
import { BulkImportModal } from './components/BulkImportModal';
import { CategoriesAndBrandsModal } from './components/CategoriesAndBrandsModal';
import { StockAdjustModal } from './components/StockAdjustModal';
import { LabelPrintModal } from './components/LabelPrintModal';
import { SupabaseConfigModal } from './components/SupabaseConfigModal';
import { AuthModal } from './components/AuthModal';
import { FactoryResetModal } from './components/FactoryResetModal';
import { AnalyticsPage } from './components/AnalyticsPage';
import { DashboardPage } from './components/DashboardPage';
import { IncomeStatementPage } from './components/IncomeStatementPage';
import { SalesPage } from './components/SalesPage';
import { CustomersPage } from './components/CustomersPage';
import { CustomerPaymentModal } from './components/CustomerPaymentModal';
import { PurchasesPage } from './components/PurchasesPage';
import { PurchaseInvoiceModal } from './components/PurchaseInvoiceModal';
import { NewSaleModal, InitialSaleItemPreset } from './components/NewSaleModal';
import { InvoiceModal } from './components/InvoiceModal';
import { VendorsPage } from './components/VendorsPage';
import { VendorDetailsPage } from './components/VendorDetailsPage';
import { VendorFormModal } from './components/VendorFormModal';
import { CashEntryModal } from './components/CashEntryModal';
import { PurchaseFormModal } from './components/PurchaseFormModal';
import { ConfigureLinkedProductsModal } from './components/ConfigureLinkedProductsModal';
import { ReturnsPage } from './components/ReturnsPage';
import { CustomerReturnModal } from './components/CustomerReturnModal';
import { VendorReturnModal } from './components/VendorReturnModal';
import { ReturnVoucherModal } from './components/ReturnVoucherModal';
import { ProductHistoryModal } from './components/ProductHistoryModal';
import { QuotationsPage } from './components/QuotationsPage';
import { QuotationFormModal } from './components/QuotationFormModal';
import { QuotationViewModal } from './components/QuotationViewModal';
import { PurchaseOrdersPage } from './components/PurchaseOrdersPage';
import { PurchaseOrderFormModal } from './components/PurchaseOrderFormModal';
import { PurchaseOrderReceiveModal } from './components/PurchaseOrderReceiveModal';
import { PurchaseOrderViewModal } from './components/PurchaseOrderViewModal';
import { DemandsPage } from './components/DemandsPage';
import { DemandFormModal } from './components/DemandFormModal';
import { InventoryAuditLog } from './components/InventoryAuditLog';
import { LowStockNotificationBanner } from './components/LowStockNotificationBanner';
import { StockBreachToast } from './components/StockBreachToast';
import { StaffManagementModal } from './components/StaffManagementModal';

import { AppWorkspaceView } from './components/Navbar';

import { 
  Search, 
  Filter, 
  LayoutGrid, 
  Table as TableIcon, 
  Box, 
  AlertTriangle, 
  Plus, 
  Layers, 
  MapPin, 
  ArrowUpDown, 
  CheckCircle2, 
  RefreshCw, 
  SlidersHorizontal,
  X,
  Tag,
  DollarSign,
  Keyboard,
  Ruler,
  Receipt,
  ShoppingCart,
  Building2,
  Flame,
  Zap,
  Clock,
  PackageX,
  Sparkles,
  Download
} from 'lucide-react';
import { useOnlineStatus } from './hooks/useOnlineStatus';


export default function App() {
  const isOnline = useOnlineStatus();
  // Global Data State
  const [products, setProducts] = useState<Product[]>(() => getStoredProducts());
  const [brands, setBrands] = useState<Brand[]>(() => getStoredBrands());
  const [types, setTypes] = useState<ProductType[]>(() => getStoredTypes());
  const [locations, setLocations] = useState<LocationItem[]>(() => getStoredLocations());
  const [pricingSettings, setPricingSettings] = useState<GlobalPricingSettings>(() => getStoredPricingSettings());
  const [supabaseConfig, setSupabaseConfig] = useState<SupabaseConfig>(() => getStoredSupabaseConfig());
  const [authState, setAuthState] = useState<AuthState>(() => {
    const stored = getStoredAuthState();
    let shouldLock = Boolean(stored.isLocked);
    
    // Check if within 24 hours
    if (shouldLock && stored.lastUnlockedAt && stored.rememberSession !== false) {
      const lastUnlockTime = new Date(stored.lastUnlockedAt).getTime();
      const ONE_DAY_MS = 24 * 60 * 60 * 1000;
      if (Date.now() - lastUnlockTime < ONE_DAY_MS) {
        shouldLock = false; // still valid for today
      }
    }
    
    return { ...stored, isLocked: shouldLock };
  });
  const [deviceInfo] = useState<DeviceInfo>(() => detectDeviceInfo());

  // Staff & RBAC Permissions State
  const [employees, setEmployees] = useState<EmployeeAccount[]>(() => {
    initializeDefaultEmployees();
    return getStoredEmployees();
  });
  const [activeEmployeeId, setActiveEmployeeId] = useState<string>(() => getStoredActiveEmployeeId());
  const [showStaffModal, setShowStaffModal] = useState<boolean>(false);
  const [showWipeDataModal, setShowWipeDataModal] = useState<boolean>(false);
  

  // Active current operator / employee account
  const currentEmployee = useMemo(() => {
    return employees.find(e => e.id === activeEmployeeId) || employees[0];
  }, [employees, activeEmployeeId]);

  // Sales & Customer Data State
  const [currentView, setCurrentView] = useState<AppWorkspaceView>('inventory');
  const [sales, setSales] = useState<Sale[]>(() => getStoredSales());
  const [customers, setCustomers] = useState<Customer[]>(() => getStoredCustomers());
  const [customerLedger, setCustomerLedger] = useState<CustomerLedgerEntry[]>(() => getStoredCustomerLedger());
  const [showNewSaleModal, setShowNewSaleModal] = useState<boolean>(false);
  const [editingSaleForModal, setEditingSaleForModal] = useState<Sale | null>(null);
  const [initialSaleCustomerId, setInitialSaleCustomerId] = useState<string | undefined>(undefined);
  const [initialSaleCustomerName, setInitialSaleCustomerName] = useState<string | undefined>(undefined);
  const [initialSaleCustomerPhone, setInitialSaleCustomerPhone] = useState<string | undefined>(undefined);
  const [initialSaleNotes, setInitialSaleNotes] = useState<string | undefined>(undefined);
  const [initialSalePresets, setInitialSalePresets] = useState<InitialSaleItemPreset[] | undefined>(undefined);
  const [activeDemandIdForSale, setActiveDemandIdForSale] = useState<string | null>(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState<boolean>(false);
  const [activeSaleForInvoice, setActiveSaleForInvoice] = useState<Sale | null>(null);

  // Customer Demands & Backorders State
  const [demands, setDemands] = useState<Demand[]>(() => getStoredDemands());
  const [showDemandFormModal, setShowDemandFormModal] = useState<boolean>(false);
  const [editingDemand, setEditingDemand] = useState<Demand | null>(null);

  // Vendor & Purchase Data State
  const [vendors, setVendors] = useState<Vendor[]>(() => getStoredVendors());
  const [purchases, setPurchases] = useState<Purchase[]>(() => getStoredPurchases());
  const [ledgerEntries, setLedgerEntries] = useState<VendorLedgerEntry[]>(() => getStoredVendorLedgerEntries());
  const [selectedVendorForDetails, setSelectedVendorForDetails] = useState<Vendor | null>(null);
  const [showPurchaseInvoiceModal, setShowPurchaseInvoiceModal] = useState<boolean>(false);
  const [activePurchaseForInvoice, setActivePurchaseForInvoice] = useState<Purchase | null>(null);

  // Returns & Debit/Credit Notes State
  const [customerReturns, setCustomerReturns] = useState<CustomerReturn[]>(() => getStoredCustomerReturns());
  const [vendorReturns, setVendorReturns] = useState<VendorReturn[]>(() => getStoredVendorReturns());
  const [showCustomerReturnModal, setShowCustomerReturnModal] = useState<boolean>(false);
  const [editingCustomerReturn, setEditingCustomerReturn] = useState<CustomerReturn | null>(null);
  const [initialSaleForReturn, setInitialSaleForReturn] = useState<Sale | null>(null);
  const [showVendorReturnModal, setShowVendorReturnModal] = useState<boolean>(false);
  const [editingVendorReturn, setEditingVendorReturn] = useState<VendorReturn | null>(null);
  const [showReturnVoucherModal, setShowReturnVoucherModal] = useState<boolean>(false);
  const [voucherReturnDoc, setVoucherReturnDoc] = useState<CustomerReturn | VendorReturn | null>(null);
  const [voucherReturnType, setVoucherReturnType] = useState<'customer' | 'vendor'>('customer');

  // Quotations & Estimates State (7-Day Validity, No Stock Deducted)
  const [quotations, setQuotations] = useState<Quotation[]>(() => getStoredQuotations());
  const [showQuotationFormModal, setShowQuotationFormModal] = useState<boolean>(false);
  const [editingQuotation, setEditingQuotation] = useState<Quotation | null>(null);
  const [showQuotationViewModal, setShowQuotationViewModal] = useState<boolean>(false);
  const [viewingQuotation, setViewingQuotation] = useState<Quotation | null>(null);

  // Inventory Audit Logs State
  const [stockLogs, setStockLogs] = useState<StockLog[]>(() => getStoredStockLogs());

  // Operating Overhead Expenses State (for P&L and Income Statement)
  const [expenses, setExpenses] = useState<Expense[]>(() => getStoredExpenses());

  // Purchase Orders & Flexible Cargo Receiving State
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>(() => getStoredPurchaseOrders());
  const [showPOFormModal, setShowPOFormModal] = useState<boolean>(false);
  const [editingPOForModal, setEditingPOForModal] = useState<PurchaseOrder | null>(null);
  const [poModalVendorId, setPoModalVendorId] = useState<string | undefined>(undefined);
  const [initialPOPresets, setInitialPOPresets] = useState<Array<{ productId: string, orderedQuantity: number }> | undefined>(undefined);
  const [showPOReceiveModal, setShowPOReceiveModal] = useState<boolean>(false);
  const [activePOForReceive, setActivePOForReceive] = useState<PurchaseOrder | null>(null);
  const [showPOViewModal, setShowPOViewModal] = useState<boolean>(false);
  const [viewingPO, setViewingPO] = useState<PurchaseOrder | null>(null);

  // Vendor Modals State
  const [showVendorFormModal, setShowVendorFormModal] = useState<boolean>(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [showCashModal, setShowCashModal] = useState<boolean>(false);
  const [cashModalVendorId, setCashModalVendorId] = useState<string | undefined>(undefined);
  const [cashModalPurchaseId, setCashModalPurchaseId] = useState<string | undefined>(undefined);
  const [cashModalSaleId, setCashModalSaleId] = useState<string | undefined>(undefined);
  const [cashModalEntryType, setCashModalEntryType] = useState<any | undefined>(undefined);
  const [editingLedgerEntry, setEditingLedgerEntry] = useState<VendorLedgerEntry | null>(null);

  // Customer Payment Modal State
  const [showCustomerPaymentModal, setShowCustomerPaymentModal] = useState<boolean>(false);
  const [customerPaymentCustomer, setCustomerPaymentCustomer] = useState<Customer | null>(null);
  const [customerPaymentSaleId, setCustomerPaymentSaleId] = useState<string | undefined>(undefined);
  const [editingCustomerPaymentEntry, setEditingCustomerPaymentEntry] = useState<CustomerLedgerEntry | null>(null);
  const [showPurchaseModal, setShowPurchaseModal] = useState<boolean>(false);
  const [purchaseModalVendorId, setPurchaseModalVendorId] = useState<string | undefined>(undefined);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [showConfigureLinksModal, setShowConfigureLinksModal] = useState<boolean>(false);
  const [vendorForLinking, setVendorForLinking] = useState<Vendor | null>(null);

  // Search & Filter State
  const [primarySearch, setPrimarySearch] = useState<string>('');
  const [dimensionQuery, setDimensionQuery] = useState<ParsedDimensionQuery | null>(null);
  const [dimensionSearchUnit, setDimensionSearchUnit] = useState<DimensionUnit>('inch');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [cabinFilter, setCabinFilter] = useState<string>('all');
  const [stockStatusFilter, setStockStatusFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'out_of_stock'>('all');
  const [velocityFilter, setVelocityFilter] = useState<'all' | 'fast' | 'moderate' | 'slow' | 'dead' | 'stockout_risk'>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'name_asc' | 'id_asc' | 'price_low' | 'price_high' | 'stock_low' | 'stock_high' | 'velocity_desc' | 'velocity_asc' | 'dead_capital_desc' | 'days_no_sale_desc'>('recent');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);

  // Keyboard shortcut refs & toast
  const primarySearchInputRef = useRef<HTMLInputElement | null>(null);
  const dimensionSearchInputRef = useRef<HTMLInputElement | null>(null);
  const inventorySectionRef = useRef<HTMLDivElement | null>(null);
  const [shortcutToast, setShortcutToast] = useState<{ title: string; shortcut: string } | null>(null);
  const toastTimeoutRef = useRef<any>(null);

  // Modals Visibility State
  const [showProductModal, setShowProductModal] = useState<boolean>(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showPricingModal, setShowPricingModal] = useState<boolean>(false);
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [showCategoriesModal, setShowCategoriesModal] = useState<boolean>(false);
  const [showStockModal, setShowStockModal] = useState<boolean>(false);
  const [productForStock, setProductForStock] = useState<Product | null>(null);
  const [showLabelModal, setShowLabelModal] = useState<boolean>(false);
  const [productForLabel, setProductForLabel] = useState<Product | null>(null);
  const [showProductHistoryModal, setShowProductHistoryModal] = useState<boolean>(false);
  const [productForHistory, setProductForHistory] = useState<Product | null>(null);
  const [showSupabaseModal, setShowSupabaseModal] = useState<boolean>(false);
  const [showSecurityModal, setShowSecurityModal] = useState<boolean>(false);

  // In-App Low Stock Login Notification Banner State (shown if > 5 low stock products)
  const [stockBreaches, setStockBreaches] = useState<Array<{ product: Product, eoq: number }>>([]);
  const [showLowStockBanner, setShowLowStockBanner] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('kfh_dismissed_low_stock_banner') !== 'true';
    } catch {
      return true;
    }
  });

  const showToast = (title: string, shortcut: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setShortcutToast({ title, shortcut });
    toastTimeoutRef.current = setTimeout(() => {
      setShortcutToast(null);
    }, 1800);
  };

  const handleGoToInventory = () => {
    setCurrentView('inventory');
    setSelectedVendorForDetails(null);
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);

    if (inventorySectionRef.current) {
      inventorySectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    showToast('Inventory Tab', 'Ctrl + I');
  };

  const handleViewLowStockInventory = () => {
    setCurrentView('inventory');
    setStockStatusFilter('low_stock');
    showToast('Low Stock Filter Applied', `${lowStockCount} items`);
    setTimeout(() => {
      if (inventorySectionRef.current) {
        inventorySectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 100);
  };

  const handleDismissLowStockBanner = () => {
    setShowLowStockBanner(false);
    try {
      sessionStorage.setItem('kfh_dismissed_low_stock_banner', 'true');
    } catch {}
  };

  const handleGoToSales = () => {
    setCurrentView('sales');
    setSelectedVendorForDetails(null);
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Sales & Invoices Page', 'Ctrl + K');
  };

  const handleGoToPurchases = () => {
    setSelectedVendorForDetails(null);
    setCurrentView('purchases');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Purchases & Procurement', 'Ctrl + P');
  };

  const handleGoToVendors = () => {
    setSelectedVendorForDetails(null);
    setCurrentView('vendors');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Vendors & Suppliers', 'Ctrl + V');
  };

  const handleGoToCustomers = () => {
    setSelectedVendorForDetails(null);
    setCurrentView('customers');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Customers & Companies', 'Ctrl + U');
  };

  const handleGoToReturns = () => {
    setSelectedVendorForDetails(null);
    setCurrentView('returns');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Returns & Debit/Credit Notes', 'Ctrl + R');
  };

  const handleGoToQuotations = () => {
    setSelectedVendorForDetails(null);
    setCurrentView('quotations');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Quotations & Estimates', 'Ctrl + Q');
  };

  const handleGoToAuditLogs = () => {
    setSelectedVendorForDetails(null);
    setStockLogs(getStoredStockLogs());
    setCurrentView('inventory_audit');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Inventory Audit Trail', 'Ctrl + A');
  };

  const handleGoToDashboard = () => {
    setSelectedVendorForDetails(null);
    setCurrentView('dashboard');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Executive Dashboard', 'Ctrl + B');
  };

  const handleGoToIncomeStatement = () => {
    setSelectedVendorForDetails(null);
    setCurrentView('income_statement');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Income Statement (P&L)', 'Ctrl + M');
  };

  const handleSaveExpense = (expenseData: Partial<Expense>) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.'); return; }
    const res = saveExpense(expenseData, expenses);
    setExpenses(res.updatedExpenses);
    saveStoredExpenses(res.updatedExpenses);
    showToast(`Expense Saved: PKR ${res.savedExpense.amount.toLocaleString()}`, res.savedExpense.title);

    const client = getSupabaseClient(supabaseConfig);
    if (client) {
      syncExpensesToSupabase(client, res.updatedExpenses).catch(err => {
        console.warn('Immediate expense sync error:', err);
      });
    }
  };

  const handleDeleteExpense = async (expenseId: string) => {
    if (!isOnline) { 
      showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.'); 
      return; 
    }
    const expense = expenses.find(e => e.id === expenseId);
    if (!expense) return;
    if (!window.confirm(`Delete expense record "${expense.title}" for PKR ${expense.amount.toLocaleString()}?`)) return;

    // 1. Delete locally and update local storage immediately
    const res = deleteExpense(expenseId, expenses);
    setExpenses(res.updatedExpenses);
    saveStoredExpenses(res.updatedExpenses);
    showToast('Expense Deleted', expense.title);

    // 2. Synchronize deletion with Supabase backend
    const client = getSupabaseClient(supabaseConfig);
    if (client) {
      try {
        const deleteRes = await deleteExpenseFromSupabase(client, expenseId);
        if (deleteRes.success) {
          console.info('Expense deleted successfully from backend:', expenseId);
          // Keep sync cache in sync so background debounce doesn't cause anomalies
          if (prevSyncState.current) {
            prevSyncState.current.expenses = res.updatedExpenses;
          }
        } else {
          console.warn('Failed to delete expense from backend directly, attempting fallback sync:', deleteRes.error);
          // Fallback: sync the whole updated expenses list with allowDeletions = true to guarantee consistency
          const fallbackRes = await syncExpensesToSupabase(client, res.updatedExpenses, true);
          if (fallbackRes.success) {
            console.info('Expense reconciled on backend via syncExpensesToSupabase');
            if (prevSyncState.current) {
              prevSyncState.current.expenses = res.updatedExpenses;
            }
          } else {
            console.warn('Fallback expense reconciliation failed:', fallbackRes.error);
            showToast('Backend Sync Warning', 'Deleted locally; backend sync error.');
          }
        }
      } catch (err) {
        console.warn('Network error while deleting expense from backend:', err);
        // Attempt fallback synchronization to ensure consistent state
        try {
          const fallbackRes = await syncExpensesToSupabase(client, res.updatedExpenses, true);
          if (fallbackRes.success && prevSyncState.current) {
            prevSyncState.current.expenses = res.updatedExpenses;
          }
        } catch (syncErr) {
          console.warn('Network failure fallback sync failed:', syncErr);
          showToast('Offline / Network Issue', 'Expense deleted locally; cloud sync queued.');
        }
      }
    }
  };

  const handleOpenCreateQuotation = () => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingQuotation(null);
    setShowQuotationFormModal(true);
    showToast('New Quotation (7-Day Validity)', 'F6');
  };

  const handleViewQuotation = (quotation: Quotation) => {
    setViewingQuotation(quotation);
    setShowQuotationViewModal(true);
  };

  const handleEditQuotation = (quotation: Quotation) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingQuotation(quotation);
    setShowQuotationFormModal(true);
  };

  const handleSaveQuotation = (quotationData: Quotation) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    if (editingQuotation) {
      const updated = updateQuotation(quotationData, quotations);
      setQuotations(updated);
      showToast(`Quotation ${quotationData.quotationNumber} Updated`, 'Validity: 7 Days');
    } else {
      const updated = recordQuotation(quotationData, quotations);
      setQuotations(updated);
      showToast(`Quotation ${quotationData.quotationNumber} Saved`, 'Valid for 7 Days');
    }
    setShowQuotationFormModal(false);
    setEditingQuotation(null);
  };

  const handleDeleteQuotation = (quotationId: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const updated = deleteQuotation(quotationId, quotations);
    setQuotations(updated);
    showToast('Quotation Deleted', 'Removed from list');
  };

  const handleRenewQuotationValidity = (quotationId: string, days: number = 7) => {
    const updated = renewQuotationValidity(quotationId, days, quotations);
    setQuotations(updated);
    if (viewingQuotation && viewingQuotation.id === quotationId) {
      setViewingQuotation(updated.find(q => q.id === quotationId) || null);
    }
    showToast('Quotation Renewed', `Extended for ${days} days`);
  };

  // Purchase Order Handlers
  const handleGoToPurchaseOrders = () => {
    setSelectedVendorForDetails(null);
    setCurrentView('purchase_orders');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Purchase Orders & Cargo', 'Ctrl + O');
  };

  const handleOpenCreatePO = (vendorId?: string, presets?: Array<{ productId: string, orderedQuantity: number }>) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const validVendorId = typeof vendorId === 'string' ? vendorId : undefined;
    setPoModalVendorId(validVendorId);
    setEditingPOForModal(null);
    setInitialPOPresets(presets);
    setShowPOFormModal(true);
    showToast('Create Purchase Order', 'Draft PO');
  };

  const handleOpenEditPO = (po: PurchaseOrder) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setPoModalVendorId(po.vendorId);
    setEditingPOForModal(po);
    setShowPOFormModal(true);
    showToast(`Edit PO ${po.poNumber}`, 'Purchase Order Editor');
  };

  const handleOpenReceiveCargo = (po: PurchaseOrder) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setActivePOForReceive(po);
    setShowPOReceiveModal(true);
    showToast(`Receive Cargo for ${po.poNumber}`, 'Cargo & Cost Allocation');
  };

  const handleViewPO = (po: PurchaseOrder) => {
    setViewingPO(po);
    setShowPOViewModal(true);
  };

  const handleSavePO = (poData: PurchaseOrder) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    if (editingPOForModal) {
      const updated = updatePurchaseOrder(poData, purchaseOrders);
      setPurchaseOrders(updated);
      showToast(`PO ${poData.poNumber} Updated`, `${poData.items.length} items`);
    } else {
      const updated = recordPurchaseOrder(poData, purchaseOrders);
      setPurchaseOrders(updated);
      showToast(`PO ${poData.poNumber} Created`, `${poData.items.length} items`);
    }
    setShowPOFormModal(false);
    setEditingPOForModal(null);
  };

  const handleProcessPOCargoReceiving = (poData: PurchaseOrder, isPendingBill: boolean) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const res = processPOCargoReceivingAndUpdateAll(
      poData,
      purchaseOrders,
      products,
      vendors,
      ledgerEntries,
      isPendingBill,
      purchases
    );

    setProducts(res.updatedProducts);
    setPurchaseOrders(res.updatedPOs);
    setVendors(res.updatedVendors);
    setLedgerEntries(res.updatedLedgerEntries);
    setPurchases(res.updatedPurchases);

    setShowPOReceiveModal(false);
    setActivePOForReceive(null);

    // Open printable GRN / PO View modal
    const updatedPO = res.updatedPOs.find(p => p.id === poData.id) || poData;
    setViewingPO(updatedPO);
    setShowPOViewModal(true);

    if (isPendingBill) {
      showToast(`Cargo Received (Cost Pending)`, `Stock added for ${poData.poNumber} • Recorded in Vendor Ledger on ${poData.receivingDate || 'today'} with ₨ 0 balance`);
    } else {
      showToast(`Cargo Received & Finalized`, `Stock & Landed Cost posted to Vendor Ledger on ${poData.receivingDate || 'today'} for ${poData.poNumber}`);
    }
  };

  const handleDeletePO = (poId: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const po = purchaseOrders.find(p => p.id === poId);
    if (!po) return;
    if (!window.confirm(`Are you sure you want to delete Purchase Order "${po.poNumber}"?`)) return;

    const res = deletePurchaseOrderAndUpdateAll(
      poId,
      purchaseOrders,
      products,
      vendors,
      ledgerEntries,
      true,
      purchases
    );

    setProducts(res.updatedProducts);
    setPurchaseOrders(res.updatedPOs);
    setVendors(res.updatedVendors);
    setLedgerEntries(res.updatedLedgerEntries);
    setPurchases(res.updatedPurchases);

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        deletePurchaseOrderFromSupabase(client, poId, po, res.updatedProducts, res.updatedVendors, res.updatedLedgerEntries)
          .then(delRes => {
            if (delRes.success) {
              console.info('Purchase order and related records successfully deleted from Supabase backend:', poId);
              if (prevSyncState.current) {
                prevSyncState.current.purchaseOrders = res.updatedPOs;
                prevSyncState.current.purchases = res.updatedPurchases;
                prevSyncState.current.products = res.updatedProducts;
                prevSyncState.current.vendors = res.updatedVendors;
                prevSyncState.current.vendorLedger = res.updatedLedgerEntries;
              }
            } else {
              console.warn('Failed to delete purchase order from Supabase:', delRes.error);
            }
          })
          .catch(err => console.warn('Network error deleting purchase order from Supabase:', err));
      }
    }

    showToast('Purchase Order Deleted', po.poNumber);
  };

  // Customer Demands & Backorders Handlers
  const handleGoToDemands = () => {
    setSelectedVendorForDetails(null);
    setCurrentView('demands');
    setShowProductModal(false);
    setShowPricingModal(false);
    setShowImportModal(false);
    setShowCategoriesModal(false);
    setShowStockModal(false);
    setShowLabelModal(false);
    setShowSupabaseModal(false);
    setShowSecurityModal(false);
    showToast('Customer Demands & Backorders', 'Ctrl + D');
  };

  const handleOpenCreateDemand = () => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingDemand(null);
    setShowDemandFormModal(true);
    showToast('New Demand Request', 'Demand Entry');
  };

  const handleOpenEditDemand = (demand: Demand) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingDemand(demand);
    setShowDemandFormModal(true);
  };

  const handleSaveDemand = (demandData: Demand) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const res = saveDemand(demandData, demands);
    setDemands(res.updatedDemands);
    setShowDemandFormModal(false);
    setEditingDemand(null);
    showToast('Demand Saved', demandData.customerName);
  };

  const handleDeleteDemand = (demandId: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const demand = demands.find(d => d.id === demandId);
    if (demand && !window.confirm(`Are you sure you want to delete demand for "${demand.customerName} - ${demand.itemName}"?`)) {
      return;
    }
    const res = deleteDemand(demandId, demands);
    setDemands(res.updatedDemands);
    showToast('Demand Deleted', 'Removed from list');
  };

  const handleUpdateDemandStatus = (demandId: string, status: DemandStatus) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const res = updateDemandStatus(demandId, status, undefined, demands);
    setDemands(res.updatedDemands);
    showToast(`Demand Marked ${status.toUpperCase()}`, 'Status Updated');
  };

  const handleFulfillDemand = (demand: Demand) => {
    // 1. Check if product exists in inventory by name or productId
    const matchedProd = products.find(p => 
      (demand.productId && p.id === demand.productId) ||
      (p.name && demand.itemName && p.name.toLowerCase() === demand.itemName.toLowerCase())
    );

    const defaultRetail = matchedProd ? getDefaultRetailPrice(matchedProd) : undefined;
    const unitPrice = demand.targetPrice && demand.targetPrice > 0 ? demand.targetPrice : defaultRetail;

    const presetItem: InitialSaleItemPreset = {
      productId: matchedProd?.id || demand.productId,
      internalId: matchedProd?.internalId,
      productName: demand.itemName,
      brandName: matchedProd?.brandName,
      typeName: matchedProd?.typeName,
      unit: demand.unit || matchedProd?.unit || 'Pcs',
      quantity: demand.quantity || 1,
      unitPrice: unitPrice,
      customerItemNumber: demand.itemDetails ? `Details: ${demand.itemDetails}` : undefined,
      notes: demand.notes ? `Demand notes: ${demand.notes}` : undefined
    };

    setActiveDemandIdForSale(demand.id);
    setEditingSaleForModal(null);
    setInitialSaleCustomerId(demand.customerId);
    setInitialSaleCustomerName(demand.customerName);
    setInitialSaleCustomerPhone(demand.customerPhone);
    setInitialSaleNotes(
      [
        demand.location ? `Delivery location: ${demand.location}` : '',
        demand.itemDetails ? `Item specs: ${demand.itemDetails}` : '',
        demand.notes ? `Demand note: ${demand.notes}` : '',
        `Fulfilling Demand #${demand.id.slice(-6)}`
      ].filter(Boolean).join(' | ')
    );
    setInitialSalePresets([presetItem]);
    setShowNewSaleModal(true);
    showToast(`Fulfilling Demand for ${demand.customerName}`, 'Creating Sale Invoice');
  };

  const handleConvertToSaleFromQuotation = (quotation: Quotation) => {
    const presets: InitialSaleItemPreset[] = quotation.items.map(it => ({
      productId: it.productId,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      discountPercent: it.discountPercent,
      productName: it.productName,
      internalId: it.internalId,
      notes: it.notes
    }));

    handleOpenNewSale(quotation.customerId, presets);
    showToast(`Converting Quotation ${quotation.quotationNumber}`, 'Creating Sale Invoice (Stock will deduct on sale save)');
  };

  const handleOpenNewSale = (customerId?: string, presetItems?: InitialSaleItemPreset[]) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingSaleForModal(null);
    setActiveDemandIdForSale(null);
    setInitialSaleCustomerPhone(undefined);
    setInitialSaleNotes(undefined);
    const validCustId = typeof customerId === 'string' ? customerId : undefined;
    if (validCustId) {
      const foundCust = customers.find(c => c.id === validCustId);
      setInitialSaleCustomerId(validCustId);
      setInitialSaleCustomerName(foundCust ? foundCust.name : undefined);
      setInitialSaleCustomerPhone(foundCust ? foundCust.phone : undefined);
    } else {
      setInitialSaleCustomerId(undefined);
      setInitialSaleCustomerName(undefined);
    }
    const validPresets = Array.isArray(presetItems) && presetItems.length > 0 ? presetItems : undefined;
    setInitialSalePresets(validPresets);
    setShowNewSaleModal(true);
    showToast('Make a Sale', 'F5');
  };

  const handleEditSale = (sale: Sale) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setActiveDemandIdForSale(null);
    setEditingSaleForModal(sale);
    setShowNewSaleModal(true);
    showToast(`Edit Sale ${sale.id}`, 'Sale Editor');
  };

  const handleCompleteSale = (newSale: Sale, originalSale?: Sale | null) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    if (originalSale) {
      const res = updateSaleAndUpdateAll(newSale, originalSale, products, sales, customers, vendors, ledgerEntries);
      setProducts(res.updatedProducts);
      setSales(res.updatedSales);
      setCustomers(res.updatedCustomers);
      setVendors(res.updatedVendors);
      setLedgerEntries(res.updatedLedgerEntries);
      setShowNewSaleModal(false);
      setEditingSaleForModal(null);
      setActiveSaleForInvoice(newSale);
      setShowInvoiceModal(true);
      showToast(`Sale ${newSale.id} Updated`, formatPKR(newSale.totalAmount));
    } else {
      const res = recordSaleAndUpdateInventory(newSale, products, sales, customers);
      const finalizedSale = res.updatedSales[0] || newSale;
      setProducts(res.updatedProducts);
      setSales(res.updatedSales);
      setVendors(res.updatedVendors);
      
      // BACKGROUND CHECK: Detect newly breached thresholds
      const newBreaches: {product: Product, eoq: number}[] = [];
      finalizedSale.items.forEach(saleItem => {
        const oldProd = products.find(p => p.id === saleItem.productId);
        const newProd = res.updatedProducts.find(p => p.id === saleItem.productId);
        if (oldProd && newProd) {
          const threshold = typeof newProd.minStockAlert === 'number' && !isNaN(newProd.minStockAlert) ? newProd.minStockAlert : 5;
          const oldStock = oldProd.stockQuantity || 0;
          const newStock = newProd.stockQuantity || 0;
          // If it just crossed the threshold
          if (oldStock > threshold && newStock <= threshold) {
             // Calculate EOQ for quick action
             
             const insight = calculateSmartROP(newProd, buildProductSalesMap(res.updatedSales));
             newBreaches.push({ product: newProd, eoq: insight ? insight.eoq : 10 });
          }
        }
      });
      if (newBreaches.length > 0) {
        setStockBreaches(prev => {
           const existingIds = new Set(prev.map(b => b.product.id));
           const toAdd = newBreaches.filter(b => !existingIds.has(b.product.id));
           return [...prev, ...toAdd];
        });
      }

      setCustomers(res.updatedCustomers);

      // Trigger server-side ACID stored procedure on Supabase if connected
      if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
        try {
          const client = getSupabaseClient(supabaseConfig);
          if (client) {
            executeSaleTransactionSupabase(client, finalizedSale)
              .then(rpcRes => {
                if (rpcRes.success) {
                  console.info('Supabase ACID Sale Transaction committed:', rpcRes.saleId);
                } else {
                  console.warn('Supabase ACID Sale RPC warning (local state intact):', rpcRes.error);
                }
              })
              .catch(err => {
                console.warn('Supabase Sale RPC network drop (local fallback active):', err);
              });
          }
        } catch (err) {
          console.warn('Error initiating Supabase sale RPC:', err);
        }
      }

      // If this sale fulfilled an active demand, update demand status to fulfilled and link sale ID
      if (activeDemandIdForSale) {
        const demandRes = updateDemandStatus(
          activeDemandIdForSale, 
          'fulfilled', 
          { fulfilledSaleId: finalizedSale.id, fulfilledAt: new Date().toISOString() }, 
          demands
        );
        setDemands(demandRes.updatedDemands);
        setActiveDemandIdForSale(null);
      }

      setShowNewSaleModal(false);
      setEditingSaleForModal(null);
      setActiveSaleForInvoice(finalizedSale);
      setShowInvoiceModal(true);
      showToast(`Invoice ${finalizedSale.id} Generated`, formatPKR(finalizedSale.totalAmount));
    }
  };

  const handleViewInvoice = (sale: Sale) => {
    setActiveSaleForInvoice(sale);
    setShowInvoiceModal(true);
  };

  // Vendor Action Handlers
  const handleSelectVendor = (vendor: Vendor) => {
    setSelectedVendorForDetails(vendor);
  };

  const handleBackFromVendorDetails = () => {
    setSelectedVendorForDetails(null);
  };

  const handleOpenAddVendorModal = () => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingVendor(null);
    setShowVendorFormModal(true);
  };

  const handleOpenEditVendorModal = (vendor: Vendor) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingVendor(vendor);
    setShowVendorFormModal(true);
  };

  const handleSaveVendor = (savedVendor: Vendor) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const exists = vendors.some(v => v.id === savedVendor.id);
    const res = saveVendorAndSyncCounterparty(
      savedVendor,
      vendors,
      ledgerEntries,
      customers,
      customerLedger
    );

    setVendors(res.updatedVendors);
    setLedgerEntries(res.updatedVendorLedger);
    setCustomers(res.updatedCustomers);
    setCustomerLedger(res.updatedCustomerLedger);

    if (exists) {
      showToast(`Vendor ${res.savedVendor.businessName} Updated`, 'Saved');
    } else {
      showToast(`Vendor ${res.savedVendor.businessName} Registered`, 'Added');
    }

    if (selectedVendorForDetails && selectedVendorForDetails.id === res.savedVendor.id) {
      setSelectedVendorForDetails(res.savedVendor);
    }

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        Promise.all([
          deleteLedgerEntriesFromSupabase(client, res.deletedVendorLedgerIds, res.deletedCustomerLedgerIds),
          syncVendorsAndPurchasesToSupabase(client, res.updatedVendors, [], []),
          syncVendorLedgerToSupabase(client, res.updatedVendorLedger),
          syncCustomersToSupabase(client, res.updatedCustomers, res.updatedCustomerLedger),
        ])
          .then(() => {
            if (prevSyncState.current) {
              prevSyncState.current.vendors = res.updatedVendors;
              prevSyncState.current.vendorLedger = res.updatedVendorLedger;
              prevSyncState.current.customers = res.updatedCustomers;
              prevSyncState.current.customerLedger = res.updatedCustomerLedger;
            }
          })
          .catch(err => console.warn('Immediate vendor opening balance sync warning:', err));
      }
    }

    setShowVendorFormModal(false);
    setEditingVendor(null);
  };

  const handleSaveCustomerProfile = (customerData: Partial<Customer>) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const isEdit = Boolean(customerData.id);
    const res = saveCustomerAndSyncCounterparty(
      customerData,
      customers,
      customerLedger,
      vendors,
      ledgerEntries
    );

    setCustomers(res.updatedCustomers);
    setCustomerLedger(res.updatedCustomerLedger);
    setVendors(res.updatedVendors);
    setLedgerEntries(res.updatedVendorLedger);

    if (selectedVendorForDetails && res.syncedVendor && selectedVendorForDetails.id === res.syncedVendor.id) {
      setSelectedVendorForDetails(res.syncedVendor);
    }

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        const tasks: Promise<any>[] = [
          deleteLedgerEntriesFromSupabase(client, res.deletedVendorLedgerIds, res.deletedCustomerLedgerIds),
          syncCustomersToSupabase(client, res.updatedCustomers, res.updatedCustomerLedger),
        ];
        if (res.syncedVendor || res.deletedVendorLedgerIds.length > 0) {
          tasks.push(syncVendorsAndPurchasesToSupabase(client, res.updatedVendors, [], []));
          tasks.push(syncVendorLedgerToSupabase(client, res.updatedVendorLedger));
        }
        Promise.all(tasks)
          .then(() => {
            if (prevSyncState.current) {
              prevSyncState.current.customers = res.updatedCustomers;
              prevSyncState.current.customerLedger = res.updatedCustomerLedger;
              prevSyncState.current.vendors = res.updatedVendors;
              prevSyncState.current.vendorLedger = res.updatedVendorLedger;
            }
          })
          .catch(err => console.warn('Immediate customer opening balance sync warning:', err));
      }
    }

    showToast(
      isEdit ? `Customer ${res.savedCustomer.name} Updated` : `Customer ${res.savedCustomer.name} Saved`,
      'Saved'
    );
  };

  const handleDeleteVendor = (vendorId: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const vendor = vendors.find(v => v.id === vendorId);
    if (!vendor) return;
    if (!window.confirm(`Are you sure you want to delete vendor "${vendor.businessName}"? This will also remove their purchases and ledger history.`)) {
      return;
    }
    const updatedVendors = vendors.filter(v => v.id !== vendorId);
    const updatedPurchases = purchases.filter(p => p.vendorId !== vendorId);
    const updatedLedger = ledgerEntries.filter(e => e.vendorId !== vendorId);

    setVendors(updatedVendors);
    setPurchases(updatedPurchases);
    setLedgerEntries(updatedLedger);

    saveStoredVendors(updatedVendors);
    saveStoredPurchases(updatedPurchases);
    saveStoredVendorLedgerEntries(updatedLedger);

    if (selectedVendorForDetails?.id === vendorId) {
      setSelectedVendorForDetails(null);
    }
    showToast(`Vendor Deleted`, vendor.businessName);
  };

  // Cash / Vendor Payment Entry Handlers
  const handleOpenCashModal = (
    vendorId?: string, 
    editingEntry?: VendorLedgerEntry | null, 
    initialPurchaseId?: string,
    initialEntryType?: any,
    initialSaleId?: string
  ) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.'); return; }
    const validVendorId = typeof vendorId === 'string' ? vendorId : undefined;
    setCashModalVendorId(validVendorId);
    setCashModalPurchaseId(initialPurchaseId);
    setCashModalSaleId(initialSaleId);
    setCashModalEntryType(initialEntryType);
    setEditingLedgerEntry(editingEntry && typeof editingEntry === 'object' && 'amount' in editingEntry ? editingEntry : null);
    setShowCashModal(true);
  };

  const handleSaveCashEntry = (entryData: Omit<VendorLedgerEntry, 'id' | 'createdAt'>, entryId?: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.'); return; }
    
    let updatedPurObj: Purchase | undefined;
    let updatedSaleObj: Sale | undefined;

    // Check if this payment is being applied to a specific Sale
    let saleUpdated = false;
    if (entryId) {
      const existingEntry = ledgerEntries.find(e => e.id === entryId);
      const oldAmt = existingEntry && existingEntry.type === 'cash_received' ? Number(existingEntry.credit ?? existingEntry.amount ?? 0) : 0;
      const newAmt = entryData.type === 'cash_received' ? Number(entryData.credit ?? entryData.amount ?? 0) : 0;
      const oldRef = existingEntry?.referenceId;
      const newRef = entryData.referenceId;
      if ((oldAmt > 0 && oldRef) || (newAmt > 0 && newRef)) {
        const updatedSalesList = sales.map(s => {
          let nextReceived = s.amountReceived || 0;
          let touched = false;
          if (oldAmt > 0 && oldRef && s.id === oldRef) {
            nextReceived = Math.max(0, nextReceived - oldAmt);
            touched = true;
          }
          if (newAmt > 0 && newRef && s.id === newRef) {
            nextReceived = nextReceived + newAmt;
            touched = true;
          }
          if (!touched) return s;
          saleUpdated = true;
          const totalToPay = s.netAmount !== undefined ? s.netAmount : s.totalAmount;
          const newBalance = Math.max(0, totalToPay - nextReceived);
          return {
            ...s,
            amountReceived: nextReceived,
            balanceDue: newBalance,
            netBalanceDue: newBalance,
            paymentStatus: newBalance <= 0 ? ('paid' as const) : (nextReceived > 0 ? ('partial' as const) : ('credit' as const)),
            paymentType: newBalance <= 0 ? ('cash' as const) : (nextReceived > 0 ? ('partial' as const) : ('credit' as const)),
            paymentMethod: nextReceived > 0 ? (s.paymentMethod && s.paymentMethod.toLowerCase() !== 'credit' ? s.paymentMethod : (entryData.paymentMethod || 'Cash')) : 'Credit',
            updatedAt: new Date().toISOString()
          };
        });
        if (saleUpdated) {
          setSales(updatedSalesList);
          saveStoredSales(updatedSalesList);
          updatedSaleObj = updatedSalesList.find(s => s.id === (newRef || oldRef));
        }
      }
    } else if (entryData.type === 'cash_received' && entryData.referenceId) {
      const updatedSalesList = sales.map(s => {
        if (s.id === entryData.referenceId) {
          saleUpdated = true;
          const newReceived = (s.amountReceived || 0) + Number(entryData.credit || entryData.amount || 0);
          const totalToPay = s.netAmount !== undefined ? s.netAmount : s.totalAmount;
          const newBalance = Math.max(0, totalToPay - newReceived);
          return {
            ...s,
            amountReceived: newReceived,
            balanceDue: newBalance,
            netBalanceDue: newBalance,
            paymentStatus: newBalance <= 0 ? ('paid' as const) : (newReceived > 0 ? ('partial' as const) : ('credit' as const)),
            paymentType: newBalance <= 0 ? ('cash' as const) : (newReceived > 0 ? ('partial' as const) : ('credit' as const)),
            paymentMethod: newReceived > 0 ? (s.paymentMethod && s.paymentMethod.toLowerCase() !== 'credit' ? s.paymentMethod : (entryData.paymentMethod || 'Cash')) : 'Credit',
            updatedAt: new Date().toISOString()
          };
        }
        return s;
      });
      if (saleUpdated) {
        setSales(updatedSalesList);
        saveStoredSales(updatedSalesList);
        updatedSaleObj = updatedSalesList.find(s => s.id === entryData.referenceId);
      }
    }

    // Check if this cash sent is being applied to a specific Purchase Bill
    let purchaseUpdated = false;
    if (!entryId && entryData.type === 'cash_sent' && entryData.referenceId) {
      const updatedPurchasesList = purchases.map(p => {
        if (p.id === entryData.referenceId) {
          purchaseUpdated = true;
          const newPaid = (p.amountPaid || 0) + Number(entryData.debit || entryData.amount || 0);
          const totalToPay = p.netAmount !== undefined ? p.netAmount : p.totalAmount;
          const newBalance = Math.max(0, totalToPay - newPaid);
          return {
            ...p,
            amountPaid: newPaid,
            balanceDue: newBalance,
            netBalanceDue: newBalance,
            paymentStatus: newBalance <= 0 ? ('paid' as const) : (newPaid > 0 ? ('partial' as const) : ('credit' as const)),
            updatedAt: new Date().toISOString()
          };
        }
        return p;
      });
      if (purchaseUpdated) {
        setPurchases(updatedPurchasesList);
        saveStoredPurchases(updatedPurchasesList);
        updatedPurObj = updatedPurchasesList.find(p => p.id === entryData.referenceId);
        if (updatedPurObj && activePurchaseForInvoice && activePurchaseForInvoice.id === updatedPurObj.id) {
          setActivePurchaseForInvoice(updatedPurObj);
        }
      }
    }

    let finalEntry: VendorLedgerEntry | undefined;
    let affectedVendor: Vendor | undefined;

    if (entryId) {
      const res = updateCashEntryAndUpdateAll(entryId, entryData, ledgerEntries, vendors);
      setLedgerEntries(res.updatedLedgerEntries);
      saveStoredVendorLedgerEntries(res.updatedLedgerEntries);
      setVendors(res.updatedVendors);
      saveStoredVendors(res.updatedVendors);
      finalEntry = res.updatedLedgerEntries.find(e => e.id === entryId);
      affectedVendor = res.updatedVendors.find(v => v.id === entryData.vendorId);
      showToast('Payment Entry Updated', `${entryData.type === 'cash_sent' ? 'Cash Sent' : 'Payment Received'}: ${formatPKR(Number(entryData.amount))}`);
    } else {
      const res = recordCashEntryAndUpdateAll(entryData, ledgerEntries, vendors);
      setLedgerEntries(res.updatedLedgerEntries);
      saveStoredVendorLedgerEntries(res.updatedLedgerEntries);
      setVendors(res.updatedVendors);
      saveStoredVendors(res.updatedVendors);
      finalEntry = res.createdEntry || res.updatedLedgerEntries.find(e => e.vendorId === entryData.vendorId) || res.updatedLedgerEntries[0];
      affectedVendor = res.updatedVendors.find(v => v.id === entryData.vendorId);
      const tag = purchaseUpdated ? ' (Purchase Bill Updated)' : saleUpdated ? ' (Invoice Updated)' : '';
      showToast('Payment Entry Recorded', `${entryData.type === 'cash_sent' ? 'Cash Sent' : 'Payment Received'}: ${formatPKR(Number(entryData.amount))}${tag}`);
    }

    // Immediately sync to Supabase backend if connected
    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey && finalEntry) {
      try {
        const client = getSupabaseClient(supabaseConfig);
        if (client) {
          syncVendorPaymentToSupabase(client, finalEntry, updatedPurObj, updatedSaleObj)
            .then(res => {
              if (res.success) {
                console.info('Vendor payment synced to Supabase backend');
              } else {
                console.warn('Vendor payment backend sync warning:', res.error);
              }
            })
            .catch(err => {
              console.warn('Network issue syncing vendor payment to backend:', err);
            });
        }
      } catch (err) {
        console.warn('Failed to initiate vendor payment sync to Supabase:', err);
      }
    }

    setShowCashModal(false);
    setEditingLedgerEntry(null);
    setCashModalPurchaseId(undefined);
  };

  const handleDeleteLedgerEntry = (entryId: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.'); return; }
    if (!window.confirm('Are you sure you want to delete this payment record?')) return;

    const existing = ledgerEntries.find(e => e.id === entryId);
    const res = deleteCashEntryAndUpdateAll(entryId, ledgerEntries, vendors, purchases, sales);
    setLedgerEntries(res.updatedLedgerEntries);
    saveStoredVendorLedgerEntries(res.updatedLedgerEntries);
    setVendors(res.updatedVendors);
    saveStoredVendors(res.updatedVendors);

    let updatedPurObj: Purchase | undefined;
    if (res.updatedPurchases) {
      setPurchases(res.updatedPurchases);
      saveStoredPurchases(res.updatedPurchases);
      if (existing && existing.referenceId) {
        updatedPurObj = res.updatedPurchases.find(p => p.id === existing.referenceId);
        if (updatedPurObj && activePurchaseForInvoice && activePurchaseForInvoice.id === updatedPurObj.id) {
          setActivePurchaseForInvoice(updatedPurObj);
        }
      }
    }
    if (res.updatedSales) {
      setSales(res.updatedSales);
      saveStoredSales(res.updatedSales);
    }

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      try {
        const client = getSupabaseClient(supabaseConfig);
        if (client) {
          deleteVendorPaymentFromSupabase(client, entryId, updatedPurObj)
            .then(res => {
              if (res.success) console.info('Vendor payment deleted from backend');
            })
            .catch(console.warn);
        }
      } catch (err) {
        console.warn('Error deleting vendor payment from Supabase:', err);
      }
    }

    showToast('Payment Record Deleted', 'Ledger Adjusted');
  };

  // Customer Payment Handlers (Immediate backend sync & ledger update)
  const handleOpenCustomerPaymentModal = (
    customer?: Customer | null,
    saleId?: string,
    editingEntry?: CustomerLedgerEntry | null
  ) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.'); return; }
    setCustomerPaymentCustomer(customer || null);
    setCustomerPaymentSaleId(saleId);
    setEditingCustomerPaymentEntry(editingEntry || null);
    setShowCustomerPaymentModal(true);
  };

  const handleSaveCustomerPayment = (
    entryData: Omit<CustomerLedgerEntry, 'id' | 'createdAt'>,
    entryId?: string
  ) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.'); return; }

    let updatedSaleObj: Sale | undefined;
    const result = entryId
      ? updateCustomerPaymentAndUpdateAll(entryId, entryData, customerLedger, customers, sales)
      : recordCustomerPaymentAndUpdateAll(entryData, customerLedger, customers, sales);

    setCustomerLedger(result.updatedLedgerEntries);
    saveStoredCustomerLedger(result.updatedLedgerEntries);

    setCustomers(result.updatedCustomers);
    saveStoredCustomers(result.updatedCustomers);

    if (result.updatedSales) {
      setSales(result.updatedSales);
      saveStoredSales(result.updatedSales);
      if (entryData.referenceId) {
        updatedSaleObj = result.updatedSales.find(s => s.id === entryData.referenceId);
        if (updatedSaleObj && activeSaleForInvoice && activeSaleForInvoice.id === updatedSaleObj.id) {
          setActiveSaleForInvoice(updatedSaleObj);
        }
      }
    }

    const affectedCustomer = result.updatedCustomers.find(c => c.id === entryData.customerId);
    const createdOrUpdatedEntry = entryId
      ? result.updatedLedgerEntries.find(e => e.id === entryId)
      : (result.createdEntry || result.updatedLedgerEntries.find(e => e.customerId === entryData.customerId) || result.updatedLedgerEntries[result.updatedLedgerEntries.length - 1]);

    // Immediately sync to Supabase backend if connected
    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey && createdOrUpdatedEntry) {
      try {
        const client = getSupabaseClient(supabaseConfig);
        if (client) {
          syncCustomerPaymentToSupabase(client, createdOrUpdatedEntry, updatedSaleObj)
            .then(res => {
              if (res.success) {
                console.info('Customer payment synced to Supabase backend');
              } else {
                console.warn('Customer payment backend sync warning:', res.error);
              }
            })
            .catch(err => {
              console.warn('Network issue syncing customer payment to backend:', err);
            });
        }
      } catch (err) {
        console.warn('Failed to initiate customer payment sync to Supabase:', err);
      }
    }

    showToast(
      entryId ? 'Customer Payment Updated' : 'Customer Payment Recorded',
      `${entryData.type === 'payment_received' ? 'Payment Received' : 'Cash Refund'}: ${formatPKR(Number(entryData.amount))}`
    );

    setShowCustomerPaymentModal(false);
    setEditingCustomerPaymentEntry(null);
    setCustomerPaymentCustomer(null);
    setCustomerPaymentSaleId(undefined);
  };

  const handleDeleteCustomerPayment = (entryId: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.'); return; }
    if (!window.confirm('Are you sure you want to remove this ledger entry?')) return;

    const existing = customerLedger.find(e => e.id === entryId);
    const result = deleteCustomerPaymentAndUpdateAll(entryId, customerLedger, customers, sales);
    setCustomerLedger(result.updatedLedgerEntries);
    saveStoredCustomerLedger(result.updatedLedgerEntries);

    setCustomers(result.updatedCustomers);
    saveStoredCustomers(result.updatedCustomers);

    let updatedSaleObj: Sale | undefined;
    if (result.updatedSales) {
      setSales(result.updatedSales);
      saveStoredSales(result.updatedSales);
      if (existing && existing.referenceId) {
        updatedSaleObj = result.updatedSales.find(s => s.id === existing.referenceId);
        if (updatedSaleObj && activeSaleForInvoice && activeSaleForInvoice.id === updatedSaleObj.id) {
          setActiveSaleForInvoice(updatedSaleObj);
        }
      }
    }

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      try {
        const client = getSupabaseClient(supabaseConfig);
        if (client) {
          deleteCustomerPaymentFromSupabase(client, entryId, updatedSaleObj)
            .then(res => {
              if (res.success) console.info('Customer payment deleted from backend');
            })
            .catch(console.warn);
        }
      } catch (err) {
        console.warn('Error deleting customer payment from Supabase:', err);
      }
    }

    showToast('Payment Record Deleted', 'Ledger Adjusted');
  };

  // Purchase Handlers (Atomic updates across inventory, purchases, vendors, ledger)
  const handleOpenPurchaseModal = (vendorId?: string, editingPurch?: Purchase | null) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const validVendorId = typeof vendorId === 'string' ? vendorId : undefined;
    setPurchaseModalVendorId(validVendorId);
    setEditingPurchase(editingPurch && typeof editingPurch === 'object' && 'totalAmount' in editingPurch ? editingPurch : null);
    setShowPurchaseModal(true);
  };

  const handleSavePurchase = (purchase: Purchase, originalPurchase?: Purchase | null) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    if (originalPurchase) {
      const res = updatePurchaseAndUpdateAll(purchase, originalPurchase, products, purchases, vendors, ledgerEntries);
      setProducts(res.updatedProducts);
      setPurchases(res.updatedPurchases);
      setVendors(res.updatedVendors);
      setLedgerEntries(res.updatedLedgerEntries);
      showToast(`Purchase ${purchase.billNumber || purchase.id} Updated`, formatPKR(purchase.totalAmount));
    } else {
      const res = recordPurchaseAndUpdateInventory(purchase, products, purchases, vendors, ledgerEntries);
      setProducts(res.updatedProducts);
      setPurchases(res.updatedPurchases);
      setVendors(res.updatedVendors);
      setLedgerEntries(res.updatedLedgerEntries);
      showToast(`Purchase ${purchase.billNumber || purchase.id} Recorded`, `Stock & Ledger updated: ${formatPKR(purchase.totalAmount)}`);

      // Trigger server-side ACID stored procedure on Supabase if connected
      if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
        try {
          const client = getSupabaseClient(supabaseConfig);
          if (client) {
            executePurchaseTransactionSupabase(client, purchase)
              .then(rpcRes => {
                if (rpcRes.success) {
                  console.info('Supabase ACID Purchase Transaction committed:', rpcRes.purchaseId);
                } else {
                  console.warn('Supabase ACID Purchase RPC warning (local state intact):', rpcRes.error);
                }
              })
              .catch(err => {
                console.warn('Supabase Purchase RPC network drop (local fallback active):', err);
              });
          }
        } catch (err) {
          console.warn('Error initiating Supabase purchase RPC:', err);
        }
      }
    }
    setShowPurchaseModal(false);
    setEditingPurchase(null);
  };

  const handleDeletePurchase = (purchaseId: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    if (!window.confirm('Are you sure you want to delete this purchase bill? Stock items will be subtracted back and ledger reversed.')) {
      return;
    }
    const purchaseToDelete = purchases.find(p => p.id === purchaseId);
    const res = deletePurchaseAndUpdateAll(purchaseId, products, purchases, vendors, ledgerEntries);
    setProducts(res.updatedProducts);
    setPurchases(res.updatedPurchases);
    setVendors(res.updatedVendors);
    setLedgerEntries(res.updatedLedgerEntries);

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        deletePurchaseFromSupabase(client, purchaseId, purchaseToDelete, res.updatedProducts, res.updatedVendors, res.updatedLedgerEntries)
          .then(delRes => {
            if (delRes.success) {
              console.info('Purchase bill and associated ledger deleted from Supabase backend:', purchaseId);
              if (prevSyncState.current) {
                prevSyncState.current.purchases = res.updatedPurchases;
                prevSyncState.current.products = res.updatedProducts;
                prevSyncState.current.vendors = res.updatedVendors;
                prevSyncState.current.vendorLedger = res.updatedLedgerEntries;
              }
            } else {
              console.warn('Failed to delete purchase from Supabase:', delRes.error);
            }
          })
          .catch(err => console.warn('Network error deleting purchase from Supabase:', err));
      }
    }

    showToast('Purchase Deleted', 'Stock & Ledger rolled back');
  };

  // Linked Products Configuration Handlers
  const handleOpenConfigureLinksModal = (vendor: Vendor) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setVendorForLinking(vendor);
    setShowConfigureLinksModal(true);
  };

  const handleSaveLinkedProducts = (vendorId: string, linkedProductIds: string[]) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const res = linkProductsToVendor(vendorId, linkedProductIds, vendors, products);
    setVendors(res.updatedVendors);
    setProducts(res.updatedProducts);
    if (selectedVendorForDetails && selectedVendorForDetails.id === vendorId) {
      setSelectedVendorForDetails(res.updatedVendors.find(v => v.id === vendorId) || null);
    }
    setShowConfigureLinksModal(false);
    setVendorForLinking(null);
    showToast('Products Linked to Vendor', `${linkedProductIds.length} items configured`);
  };

  // Customer & Vendor Returns Handlers
  const handleOpenCustomerReturnModal = (docOrSale?: CustomerReturn | Sale) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    if (docOrSale && 'returnNumber' in docOrSale) {
      setEditingCustomerReturn(docOrSale as CustomerReturn);
      setInitialSaleForReturn(null);
    } else if (docOrSale && ('invoiceNumber' in docOrSale || 'paymentType' in docOrSale || 'customerId' in docOrSale)) {
      setEditingCustomerReturn(null);
      setInitialSaleForReturn(docOrSale as Sale);
    } else {
      setEditingCustomerReturn(null);
      setInitialSaleForReturn(null);
    }
    setShowCustomerReturnModal(true);
  };

  const handleOpenVendorReturnModal = (returnDoc?: VendorReturn) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingVendorReturn(returnDoc || null);
    setShowVendorReturnModal(true);
  };

  const handleSaveCustomerReturn = (returnDoc: CustomerReturn) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    if (editingCustomerReturn) {
      const rolledBack = deleteCustomerReturnAndUpdateAll(
        editingCustomerReturn.id,
        products,
        customerReturns,
        customers,
        customerLedger,
        sales
      );
      const recorded = recordCustomerReturnAndUpdateInventory(
        returnDoc,
        rolledBack.updatedProducts,
        rolledBack.updatedReturns,
        rolledBack.updatedCustomers,
        rolledBack.updatedLedger,
        rolledBack.updatedSales
      );
      setProducts(recorded.updatedProducts);
      setCustomerReturns(recorded.updatedReturns);
      setCustomers(recorded.updatedCustomers);
      setCustomerLedger(recorded.updatedLedger);
      setSales(recorded.updatedSales);
      setLedgerEntries(recorded.updatedVendorLedger || rolledBack.updatedVendorLedger || ledgerEntries);

      // Persist edited return & clean up any stale cash_refund rows in Supabase if switched to Khata Credit
      if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
        const client = getSupabaseClient(supabaseConfig);
        if (client) {
          const nextVendorLedger = recorded.updatedVendorLedger || rolledBack.updatedVendorLedger || ledgerEntries;
          const deletedCustIds: string[] = [];
          const deletedVendIds: string[] = [];
          if (!isCustomerReturnCashSettledMethod(returnDoc.refundMethod)) {
            customerLedger.forEach(e => {
              if (isCustomerReturnCashRefundLedgerEntry(e, returnDoc) && e.id) {
                deletedCustIds.push(e.id);
              }
            });
            ledgerEntries.forEach(e => {
              if (isCustomerReturnCashRefundLedgerEntry(e, returnDoc) && e.id) {
                deletedVendIds.push(e.id);
              }
            });
            if (!deletedCustIds.includes(`CLE-CR-PAY-${returnDoc.id}`)) {
              deletedCustIds.push(`CLE-CR-PAY-${returnDoc.id}`);
            }
            if (!deletedVendIds.includes(`VLE-CR-PAY-${returnDoc.id}`)) {
              deletedVendIds.push(`VLE-CR-PAY-${returnDoc.id}`);
            }
          }
          Promise.all([
            deleteLedgerEntriesFromSupabase(client, deletedVendIds, deletedCustIds),
            syncCustomerReturnsToSupabase(client, recorded.updatedReturns),
            syncCustomersToSupabase(client, recorded.updatedCustomers, recorded.updatedLedger),
            syncVendorLedgerToSupabase(client, nextVendorLedger),
            syncSalesToSupabase(client, recorded.updatedSales),
          ])
            .then(() => {
              if (prevSyncState.current) {
                prevSyncState.current.customerReturns = recorded.updatedReturns;
                prevSyncState.current.customers = recorded.updatedCustomers;
                prevSyncState.current.customerLedger = recorded.updatedLedger;
                prevSyncState.current.vendorLedger = nextVendorLedger;
                prevSyncState.current.sales = recorded.updatedSales;
              }
            })
            .catch(err => {
              console.warn('Immediate customer return edit sync warning:', err);
            });
        }
      }

      showToast(`Customer Return ${returnDoc.returnNumber} Updated`, `Credit Note: Rs. ${returnDoc.totalRefundAmount.toLocaleString()}`);
    } else {
      const res = recordCustomerReturnAndUpdateInventory(
        returnDoc,
        products,
        customerReturns,
        customers,
        customerLedger,
        sales
      );
      setProducts(res.updatedProducts);
      setCustomerReturns(res.updatedReturns);
      setCustomers(res.updatedCustomers);
      setCustomerLedger(res.updatedLedger);
      setSales(res.updatedSales);
      if (res.updatedVendorLedger) {
        setLedgerEntries(res.updatedVendorLedger);
      }
      showToast(`Customer Return ${returnDoc.returnNumber} Recorded`, `Credit Note: Rs. ${returnDoc.totalRefundAmount.toLocaleString()}`);

      // Trigger server-side ACID stored procedure on Supabase if connected
      if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
        try {
          const client = getSupabaseClient(supabaseConfig);
          if (client) {
            executeCustomerReturnTransactionSupabase(client, returnDoc)
              .then(rpcRes => {
                if (rpcRes.success) {
                  console.info('Supabase ACID Customer Return Transaction committed:', rpcRes.returnId);
                } else {
                  console.warn('Supabase ACID Customer Return RPC warning (local state intact):', rpcRes.error);
                }
              })
              .catch(err => {
                console.warn('Supabase Return RPC network drop (local fallback active):', err);
              });
          }
        } catch (err) {
          console.warn('Error initiating Supabase return RPC:', err);
        }
      }
    }

    setShowCustomerReturnModal(false);
    setEditingCustomerReturn(null);
    setVoucherReturnDoc(returnDoc);
    setVoucherReturnType('customer');
    setShowReturnVoucherModal(true);
  };

  const handleDeleteCustomerReturn = (returnId: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const targetReturn = customerReturns.find(r => r.id === returnId);
    const res = deleteCustomerReturnAndUpdateAll(
      returnId,
      products,
      customerReturns,
      customers,
      customerLedger,
      sales
    );
    setProducts(res.updatedProducts);
    setCustomerReturns(res.updatedReturns);
    setCustomers(res.updatedCustomers);
    setCustomerLedger(res.updatedLedger);
    setSales(res.updatedSales);
    if (res.updatedVendorLedger) {
      setLedgerEntries(res.updatedVendorLedger);
    }

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        const delCustIds = customerLedger
          .filter(e =>
            e.referenceId === returnId ||
            e.id === `CLE-CR-${returnId}` ||
            e.id === `CLE-CR-PAY-${returnId}` ||
            (targetReturn && isCustomerReturnCashRefundLedgerEntry(e, targetReturn))
          )
          .map(e => e.id)
          .filter(Boolean);
        const delVendIds = ledgerEntries
          .filter(e =>
            e.referenceId === returnId ||
            e.id === `VLE-CR-${returnId}` ||
            e.id === `VLE-CR-PAY-${returnId}` ||
            (targetReturn && isCustomerReturnCashRefundLedgerEntry(e, targetReturn))
          )
          .map(e => e.id)
          .filter(Boolean);
        deleteCustomerReturnFromSupabase(client, returnId, delVendIds, delCustIds)
          .then(() => {
            if (prevSyncState.current) {
              prevSyncState.current.customerReturns = res.updatedReturns;
              prevSyncState.current.customerLedger = res.updatedLedger;
              prevSyncState.current.vendorLedger = res.updatedVendorLedger || ledgerEntries;
            }
          })
          .catch(err => {
            console.warn('Immediate delete customer return sync warning:', err);
          });
      }
    }

    showToast('Customer Return Deleted', 'Inventory & Ledger Restored');
  };

  const handleFixLegacyCreditReturns = async () => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.'); return; }
    const res = fixLegacyCreditSaleReturns(
      customerReturns,
      sales,
      customerLedger,
      ledgerEntries
    );
    if (res.fixedCount === 0) {
      showToast('No Legacy Credit Returns Found', 'All credit-sale returns are already settled cleanly.');
      return;
    }
    setCustomerReturns(res.updatedReturns);
    setCustomerLedger(res.updatedCustomerLedger);
    setLedgerEntries(res.updatedVendorLedger);
    setSales(res.updatedSales);

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        try {
          await deleteLedgerEntriesFromSupabase(
            client,
            res.deletedVendorLedgerIds,
            res.deletedCustomerLedgerIds
          );
          const [crSync, custSync, vlSync, salesSync] = await Promise.all([
            syncCustomerReturnsToSupabase(client, res.updatedReturns),
            syncCustomersToSupabase(client, customers, res.updatedCustomerLedger),
            syncVendorLedgerToSupabase(client, res.updatedVendorLedger),
            syncSalesToSupabase(client, res.updatedSales),
          ]);
          const allOk = crSync.success && custSync.success && vlSync.success && salesSync.success;
          if (allOk) {
            if (prevSyncState.current) {
              prevSyncState.current.customerReturns = res.updatedReturns;
              prevSyncState.current.customerLedger = res.updatedCustomerLedger;
              prevSyncState.current.vendorLedger = res.updatedVendorLedger;
              prevSyncState.current.sales = res.updatedSales;
            }
          } else {
            const firstErr = crSync.error || custSync.error || vlSync.error || salesSync.error;
            console.warn('Legacy credit return backend sync partial error:', firstErr);
            showToast('Backend Sync Warning', firstErr || 'Could not confirm all return updates in backend');
            return;
          }
        } catch (err) {
          console.warn('Immediate legacy credit return backend sync warning:', err);
          showToast('Backend Sync Warning', 'Saved locally, but backend sync encountered an error');
          return;
        }
      }
    }

    showToast(
      `Fixed ${res.fixedCount} Legacy Credit Return${res.fixedCount === 1 ? '' : 's'}`,
      'Converted to Khata Credit and saved to backend'
    );
  };

  const handleSaveVendorReturn = (returnDoc: VendorReturn) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    if (editingVendorReturn) {
      const rolledBack = deleteVendorReturnAndUpdateAll(
        editingVendorReturn.id,
        products,
        vendorReturns,
        vendors,
        ledgerEntries,
        purchases
      );
      const recorded = recordVendorReturnAndUpdateInventory(
        returnDoc,
        rolledBack.updatedProducts,
        rolledBack.updatedReturns,
        rolledBack.updatedVendors,
        rolledBack.updatedLedger,
        rolledBack.updatedPurchases
      );
      setProducts(recorded.updatedProducts);
      setVendorReturns(recorded.updatedReturns);
      setVendors(recorded.updatedVendors);
      setLedgerEntries(recorded.updatedLedger);
      setPurchases(recorded.updatedPurchases);
      if (recorded.updatedCustomerLedger) {
        setCustomerLedger(recorded.updatedCustomerLedger);
      } else if (rolledBack.updatedCustomerLedger) {
        setCustomerLedger(rolledBack.updatedCustomerLedger);
      }
      showToast(`Vendor Return ${returnDoc.returnNumber} Updated`, `Debit Note: Rs. ${returnDoc.totalAmount.toLocaleString()}`);
    } else {
      const res = recordVendorReturnAndUpdateInventory(
        returnDoc,
        products,
        vendorReturns,
        vendors,
        ledgerEntries,
        purchases
      );
      setProducts(res.updatedProducts);
      setVendorReturns(res.updatedReturns);
      setVendors(res.updatedVendors);
      setLedgerEntries(res.updatedLedger);
      setPurchases(res.updatedPurchases);
      if (res.updatedCustomerLedger) {
        setCustomerLedger(res.updatedCustomerLedger);
      }
      showToast(`Vendor Return ${returnDoc.returnNumber} Recorded`, `Debit Note: Rs. ${returnDoc.totalAmount.toLocaleString()}`);
    }

    setShowVendorReturnModal(false);
    setEditingVendorReturn(null);
    setVoucherReturnDoc(returnDoc);
    setVoucherReturnType('vendor');
    setShowReturnVoucherModal(true);
  };

  const handleDeleteVendorReturn = (returnId: string) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    const res = deleteVendorReturnAndUpdateAll(
      returnId,
      products,
      vendorReturns,
      vendors,
      ledgerEntries,
      purchases
    );
    setProducts(res.updatedProducts);
    setVendorReturns(res.updatedReturns);
    setVendors(res.updatedVendors);
    setLedgerEntries(res.updatedLedger);
    setPurchases(res.updatedPurchases);
    if (res.updatedCustomerLedger) {
      setCustomerLedger(res.updatedCustomerLedger);
    }
    showToast('Vendor Return Deleted', 'Inventory & Ledger Restored');
  };

  const handleViewReturnVoucher = (returnDoc: CustomerReturn | VendorReturn, type: 'customer' | 'vendor') => {
    setVoucherReturnDoc(returnDoc);
    setVoucherReturnType(type);
    setShowReturnVoucherModal(true);
  };

  // Global Keyboard Shortcuts (Windows / PC / Mac)
  // Ctrl + K -> Open Sales & Invoicing Page
  // Ctrl + P -> Go to Purchases Page
  // Ctrl + R -> Go to Returns & Credit/Debit Notes Page
  // Ctrl + I -> Go to Inventory Tab / Section
  // Ctrl + U -> Go to Customers & Companies Tab
  // Ctrl + V -> Go to Vendors & Suppliers Tab
  // F5 -> Open POS Make a Sale modal from anywhere
  // Ctrl + F -> Focus Main Search
  // Ctrl + E -> Focus Size / Dimension Search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // 1. F5 Global Shortcut: Open Sales System from anywhere
      if (e.key === 'F5') { e.preventDefault(); if (isActionAllowed(currentEmployee, 'canCreateSales')) handleOpenNewSale(); return; }

      // 2. F6 Global Shortcut: Create New Quotation
      if (e.key === 'F6') { e.preventDefault(); if (isActionAllowed(currentEmployee, 'canManageQuotations')) handleOpenCreateQuotation(); return; }

      // Support Windows/PC Ctrl and macOS Command
      const isCtrl = e.ctrlKey || e.metaKey;
      if (!isCtrl) return;

      const key = e.key.toLowerCase();

      if (key === 'k') {
        e.preventDefault();
        handleGoToSales();
      } else if (key === 'b') {
        e.preventDefault();
        handleGoToDashboard();
      } else if (key === 'm') {
        e.preventDefault();
        handleGoToIncomeStatement();
      } else if (key === 'a') {
        e.preventDefault();
        handleGoToAuditLogs();
      } else if (key === 'q') {
        e.preventDefault();
        handleGoToQuotations();
      } else if (key === 'd') {
        e.preventDefault();
        handleGoToDemands();
      } else if (key === 'p') {
        e.preventDefault();
        handleGoToPurchases();
      } else if (key === 'o') {
        e.preventDefault();
        handleGoToPurchaseOrders();
      } else if (key === 'r') {
        e.preventDefault();
        handleGoToReturns();
      } else if (key === 'u') {
        e.preventDefault();
        handleGoToCustomers();
      } else if (key === 'v') {
        e.preventDefault();
        handleGoToVendors();
      } else if (key === 'i') {
        e.preventDefault();
        handleGoToInventory();
      } else if (key === 'f') {
        e.preventDefault();
        if (currentView !== 'inventory') {
          setCurrentView('inventory');
        }
        setTimeout(() => {
          if (primarySearchInputRef.current) {
            primarySearchInputRef.current.focus();
            primarySearchInputRef.current.select();
            primarySearchInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 50);
        showToast('Primary Search', 'Ctrl + F');
      } else if (key === 'e') {
        e.preventDefault();
        if (currentView !== 'inventory') {
          setCurrentView('inventory');
        }
        setTimeout(() => {
          if (dimensionSearchInputRef.current) {
            dimensionSearchInputRef.current.focus();
            dimensionSearchInputRef.current.select();
            dimensionSearchInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 50);
        showToast('Size Search', 'Ctrl + E');
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [currentView, customers]);

  // Synchronize state changes to localStorage
  useEffect(() => {
    saveStoredProducts(products);
  }, [products]);

  useEffect(() => {
    saveStoredCustomers(customers);
  }, [customers]);

  useEffect(() => {
    saveStoredSales(sales);
  }, [sales]);

  useEffect(() => {
    saveStoredCustomerLedger(customerLedger);
  }, [customerLedger]);

  useEffect(() => {
    saveStoredCustomerReturns(customerReturns);
  }, [customerReturns]);

  useEffect(() => {
    saveStoredPurchases(purchases);
  }, [purchases]);

  useEffect(() => {
    saveStoredVendors(vendors);
  }, [vendors]);

  useEffect(() => {
    saveStoredVendorLedgerEntries(ledgerEntries);
  }, [ledgerEntries]);

  useEffect(() => {
    saveStoredVendorReturns(vendorReturns);
  }, [vendorReturns]);

  useEffect(() => {
    saveStoredQuotations(quotations);
  }, [quotations]);

  useEffect(() => {
    saveStoredPurchaseOrders(purchaseOrders);
  }, [purchaseOrders]);

  useEffect(() => {
    saveStoredDemands(demands);
  }, [demands]);

  useEffect(() => {
    saveStoredExpenses(expenses);
  }, [expenses]);

  useEffect(() => {
    saveStoredBrands(brands);
  }, [brands]);

  useEffect(() => {
    saveStoredTypes(types);
  }, [types]);

  useEffect(() => {
    saveStoredLocations(locations);
  }, [locations]);

  useEffect(() => {
    saveStoredPricingSettings(pricingSettings);
  }, [pricingSettings]);

  useEffect(() => {
    saveStoredSupabaseConfig(supabaseConfig);
  }, [supabaseConfig]);

  useEffect(() => {
    saveAuthState(authState);
  }, [authState]);

  useEffect(() => {
    saveStoredEmployees(employees);
  }, [employees]);


  useEffect(() => {
    if (authState.currentUserId && authState.currentUserId !== activeEmployeeId) {
      setActiveEmployeeId(authState.currentUserId);
    }
  }, [authState.currentUserId]);

  useEffect(() => {
    saveStoredActiveEmployeeId(activeEmployeeId);
  }, [activeEmployeeId]);

  // Tab Permission Enforcement: If switching to restricted user, ensure they are on an allowed tab
  useEffect(() => {
    if (currentEmployee && currentEmployee.role !== 'admin') {
      if (!isTabAllowed(currentEmployee, currentView)) {
        const allowedTabs = currentEmployee.permissions?.allowedTabs || ['sales', 'inventory'];
        const allowedFallback = (allowedTabs[0] || 'sales') as AppWorkspaceView;
        setCurrentView(allowedFallback);
      }
    }
  }, [currentEmployee, currentView]);


  const mergeArraysById = <T extends { id: string }>(localArr: T[], incomingArr: T[], isCloudPull?: boolean): T[] => {
    if (!Array.isArray(incomingArr)) return localArr || [];
    if (isCloudPull) return incomingArr;
    return incomingArr;
  };

  const handleImportFullBackup = (data: any, isCloudPull: boolean = false) => {
    if (!data) return;
    if (data.products && Array.isArray(data.products)) {
      const next = mergeArraysById(getStoredProducts(), data.products, isCloudPull);
      saveStoredProducts(next);
      setProducts(next);
    }
    if (data.brands && Array.isArray(data.brands)) {
      const next = mergeArraysById(getStoredBrands(), data.brands, isCloudPull);
      saveStoredBrands(next);
      setBrands(next);
    }
    if (data.types && Array.isArray(data.types)) {
      const next = mergeArraysById(getStoredTypes(), data.types, isCloudPull);
      saveStoredTypes(next);
      setTypes(next);
    }
    if (data.locations && Array.isArray(data.locations)) {
      const next = mergeArraysById(getStoredLocations(), data.locations, isCloudPull);
      saveStoredLocations(next);
      setLocations(next);
    }
    if (data.customers && Array.isArray(data.customers)) {
      const next = mergeArraysById(getStoredCustomers(), data.customers, isCloudPull);
      saveStoredCustomers(next);
      setCustomers(next);
    }
    if (data.customerLedger && Array.isArray(data.customerLedger)) {
      const next = mergeArraysById(getStoredCustomerLedger(), data.customerLedger, isCloudPull);
      saveStoredCustomerLedger(next);
      setCustomerLedger(next);
    }
    if (data.sales && Array.isArray(data.sales)) {
      const next = mergeArraysById(getStoredSales(), data.sales, isCloudPull);
      saveStoredSales(next);
      setSales(next);
    }
    if (data.customerReturns && Array.isArray(data.customerReturns)) {
      const next = mergeArraysById(getStoredCustomerReturns(), data.customerReturns, isCloudPull);
      saveStoredCustomerReturns(next);
      setCustomerReturns(next);
    }
    if (data.vendors && Array.isArray(data.vendors)) {
      const next = mergeArraysById(getStoredVendors(), data.vendors, isCloudPull);
      saveStoredVendors(next);
      setVendors(next);
    }
    if (data.vendorLedger && Array.isArray(data.vendorLedger)) {
      const next = mergeArraysById(getStoredVendorLedgerEntries(), data.vendorLedger, isCloudPull);
      saveStoredVendorLedgerEntries(next);
      setLedgerEntries(next);
    }
    if (data.vendorReturns && Array.isArray(data.vendorReturns)) {
      const next = mergeArraysById(getStoredVendorReturns(), data.vendorReturns, isCloudPull);
      saveStoredVendorReturns(next);
      setVendorReturns(next);
    }
    if (data.purchases && Array.isArray(data.purchases)) {
      const next = mergeArraysById(getStoredPurchases(), data.purchases, isCloudPull);
      saveStoredPurchases(next);
      setPurchases(next);
    }
    if (data.purchaseOrders && Array.isArray(data.purchaseOrders)) {
      const next = mergeArraysById(getStoredPurchaseOrders(), data.purchaseOrders, isCloudPull);
      saveStoredPurchaseOrders(next);
      setPurchaseOrders(next);
    }
    if (data.quotations && Array.isArray(data.quotations)) {
      const next = mergeArraysById(getStoredQuotations(), data.quotations, isCloudPull);
      saveStoredQuotations(next);
      setQuotations(next);
    }
    if (data.demands && Array.isArray(data.demands)) {
      const next = mergeArraysById(getStoredDemands(), data.demands, isCloudPull);
      saveStoredDemands(next);
      setDemands(next);
    }
    if (data.expenses && Array.isArray(data.expenses)) {
      const next = mergeArraysById(getStoredExpenses(), data.expenses, isCloudPull);
      saveStoredExpenses(next);
      setExpenses(next);
    }
    if (data.employees && Array.isArray(data.employees)) {
      const localEmployees = getStoredEmployees();
      const mergedEmployees: EmployeeAccount[] = data.employees.map((incoming: EmployeeAccount) => {
        const local = localEmployees.find(e => e.id === incoming.id || (incoming.email && e.email?.toLowerCase() === incoming.email.toLowerCase()));
        return {
          ...incoming,
          pin: incoming.pin || local?.pin,
          password: incoming.password || local?.password,
          pinHash: incoming.pinHash || local?.pinHash,
          passwordHash: incoming.passwordHash || local?.passwordHash,
        };
      });

      // Preserve any local employee accounts that haven't been pushed to the incoming list yet
      localEmployees.forEach(local => {
        if (!mergedEmployees.some(e => e.id === local.id)) {
          mergedEmployees.push(local);
        }
      });

      saveStoredEmployees(mergedEmployees);
      setEmployees(mergedEmployees);
    }
    if (data.stockLogs && Array.isArray(data.stockLogs)) {
      const next = mergeArraysById(getStoredStockLogs(), data.stockLogs, isCloudPull);
      saveStoredStockLogs(next);
      setStockLogs(next);
    }
    if (data.pricingSettings) {
      saveStoredPricingSettings(data.pricingSettings);
      setPricingSettings(data.pricingSettings);
    }
  };

  const hasInitialPulled = useRef(false);
  const [isInitialPullComplete, setIsInitialPullComplete] = useState(false);

  // Initial pull from cloud on mount
  useEffect(() => {
    if (!supabaseConfig.enabled || !supabaseConfig.url || !supabaseConfig.anonKey) {
      const localPurge = purgeOrphanedKhataReturnRefundEntries(
        getStoredCustomerReturns(),
        getStoredCustomerLedger(),
        getStoredVendorLedgerEntries()
      );
      if (localPurge.purgedCount > 0) {
        setCustomerLedger(localPurge.updatedCustomerLedger);
        setLedgerEntries(localPurge.updatedVendorLedger);
      }
      setIsInitialPullComplete(true);
      return;
    }
    if (!hasInitialPulled.current) {
      hasInitialPulled.current = true;
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        fetchAllFromSupabase(client)
          .then(async res => {
            if (res.success && res.data) {
              handleImportFullBackup(res.data, true);
              const pulledPurge = purgeOrphanedKhataReturnRefundEntries(
                getStoredCustomerReturns(),
                getStoredCustomerLedger(),
                getStoredVendorLedgerEntries()
              );
              if (pulledPurge.purgedCount > 0) {
                setCustomerLedger(pulledPurge.updatedCustomerLedger);
                setLedgerEntries(pulledPurge.updatedVendorLedger);
                await deleteLedgerEntriesFromSupabase(
                  client,
                  pulledPurge.deletedVendorLedgerIds,
                  pulledPurge.deletedCustomerLedgerIds
                );
              }
              const currentDevices = getStoredRegisteredDevices();
              prevSyncState.current = {
                products: getStoredProducts(),
                brands: getStoredBrands(),
                types: getStoredTypes(),
                locations: getStoredLocations(),
                customers: getStoredCustomers(),
                customerLedger: getStoredCustomerLedger(),
                sales: getStoredSales(),
                customerReturns: getStoredCustomerReturns(),
                vendors: getStoredVendors(),
                vendorLedger: getStoredVendorLedgerEntries(),
                vendorReturns: getStoredVendorReturns(),
                purchases: getStoredPurchases(),
                purchaseOrders: getStoredPurchaseOrders(),
                quotations: getStoredQuotations(),
                demands: getStoredDemands(),
                expenses: getStoredExpenses(),
                employees: getStoredEmployees(),
                registeredDevices: currentDevices,
                stockLogs: getStoredStockLogs(),
                pricingSettings: getStoredPricingSettings(),
              };
            }
          })
          .catch(err => {
            console.warn('Initial cloud pull warning:', err);
          })
          .finally(() => {
            setIsInitialPullComplete(true);
          });
      } else {
        setIsInitialPullComplete(true);
      }
    }
  }, [supabaseConfig.enabled, supabaseConfig.url, supabaseConfig.anonKey]);

  // Background cloud sync with debounce if Supabase is enabled
  const prevSyncState = useRef<any>({});

  useEffect(() => {
    if (!isInitialPullComplete || !supabaseConfig.enabled || !supabaseConfig.url || !supabaseConfig.anonKey) {
      return;
    }

    const currentDevices = getStoredRegisteredDevices();

    const currentBundle: any = {
      products, brands, types, locations, customers, customerLedger, sales,
      customerReturns, vendors, vendorLedger: ledgerEntries, vendorReturns, purchases, purchaseOrders,
      quotations, demands, expenses, employees, registeredDevices: currentDevices, stockLogs, pricingSettings
    };

    const changedBundle: any = {};
    let hasChanges = false;

    for (const key in currentBundle) {
      if (key === 'registeredDevices') {
        if (JSON.stringify(currentBundle[key]) !== JSON.stringify(prevSyncState.current[key])) {
          changedBundle[key] = currentBundle[key];
          hasChanges = true;
        }
      } else {
        if (currentBundle[key] !== prevSyncState.current[key]) {
          changedBundle[key] = currentBundle[key];
          hasChanges = true;
        }
      }
    }

    if (!hasChanges) {
      return;
    }

    const timer = setTimeout(() => {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        syncAllModulesToSupabase(client, changedBundle).then((res) => {
          if (res.success) {
            for (const key in changedBundle) {
              prevSyncState.current[key] = changedBundle[key];
            }
            setSupabaseConfig(prev => ({
              ...prev,
              lastSyncedAt: new Date().toISOString(),
              syncStatus: 'connected',
            }));
          }
        });
      }
    }, 5000);

    return () => clearTimeout(timer);
  }, [
    products, brands, types, locations, customers, customerLedger, sales,
    customerReturns, vendors, ledgerEntries, vendorReturns, purchases, purchaseOrders,
    quotations, demands, expenses, employees, stockLogs, pricingSettings,
    supabaseConfig.enabled, supabaseConfig.url, supabaseConfig.anonKey, isInitialPullComplete
  ]);

  // Precompute inventory sales velocity metrics & executive summary
  const velocityMap = useMemo(() => {
    return calculateAllInventoryVelocity(products, sales);
  }, [products, sales]);

  const velocitySummary = useMemo(() => {
    return calculateInventoryVelocitySummary(products, velocityMap);
  }, [products, velocityMap]);

  // Filtered and Sorted Products
  const filteredProducts = useMemo(() => {
    return filterAndSortProducts(products, {
      primarySearch,
      dimensionQuery,
      brandFilter,
      typeFilter,
      locationFilter,
      cabinFilter,
      stockStatus: stockStatusFilter,
      velocityFilter,
      sortBy,
    }, velocityMap);
  }, [products, primarySearch, dimensionQuery, brandFilter, typeFilter, locationFilter, cabinFilter, stockStatusFilter, velocityFilter, sortBy, velocityMap]);

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 24;

  const paginatedProducts = useMemo(() => {
    return filteredProducts.slice(0, currentPage * itemsPerPage);
  }, [filteredProducts, currentPage]);

  const hasMoreProducts = paginatedProducts.length < filteredProducts.length;

  // Reset pagination when search/filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [primarySearch, dimensionQuery, brandFilter, typeFilter, locationFilter, cabinFilter, stockStatusFilter, velocityFilter, sortBy]);


  // Statistics calculation
  const totalValuation = useMemo(() => {
    return products.reduce((acc, p) => acc + calculateProductStockValue(p), 0);
  }, [products]);

  const totalStockUnits = useMemo(() => {
    return products.reduce((acc, p) => acc + (p.stockQuantity || 0), 0);
  }, [products]);

  const lowStockCount = useMemo(() => {
    return products.filter(p => {
      const stock = typeof p.stockQuantity === 'number' && !isNaN(p.stockQuantity) ? p.stockQuantity : 0;
      const minAlert = typeof p.minStockAlert === 'number' && !isNaN(p.minStockAlert) ? p.minStockAlert : 5;
      return stock <= minAlert;
    }).length;
  }, [products]);

  // Handlers for Product Management
  const handleOpenAddProduct = useCallback(() => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingProduct(null);
    setShowProductModal(true);
  }, [isOnline]);

  const handleEditProduct = useCallback((prod: Product) => {
    if (!isOnline) { showToast('Offline Mode (Read-Only)', 'Cannot perform write/edit actions while offline.', ); return; }
    setEditingProduct(prod);
    setShowProductModal(true);
  }, [isOnline]);

  const handleSaveProduct = (data: Partial<Product>) => {
    let updatedProducts: Product[];
    if (editingProduct) {
      // Update existing
      updatedProducts = products.map(p => {
        if (p.id === editingProduct.id) {
          return {
            ...p,
            ...data,
            updatedAt: new Date().toISOString(),
          } as Product;
        }
        return p;
      });
      showToast('Product Updated', data.name || editingProduct.name);
    } else {
      // Create new
      const newProduct: Product = {
        id: `prod-${Date.now()}`,
        internalId: data.internalId || getNextInternalId(products),
        name: data.name || 'New Item',
        image: data.image,
        typeId: data.typeId || types[0]?.id || 't-1',
        typeName: data.typeName || types[0]?.name || 'General Part',
        brandId: data.brandId || brands[0]?.id || 'b-1',
        brandName: data.brandName || brands[0]?.name || 'Standard',
        locationId: data.locationId || locations[0]?.id || 'loc-1',
        locationName: data.locationName || locations[0]?.name || 'Main Shop',
        cabinNumber: data.cabinNumber || 'C-01',
        stockQuantity: data.stockQuantity || 0,
        minStockAlert: data.minStockAlert || 5,
        unit: data.unit || 'Pcs',
        costPrice: data.costPrice || 0,
        sellingPrices: data.sellingPrices || generateProductSellingPrices(data.costPrice || 0, pricingSettings),
        dimensions: data.dimensions,
        dimensionLabels: data.dimensionLabels,
        machineNames: data.machineNames,
        crossReferences: data.crossReferences,
        notes: data.notes,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      updatedProducts = [newProduct, ...products];
      showToast('Product Added', newProduct.name);
    }
    setProducts(updatedProducts);
    saveStoredProducts(updatedProducts);

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        syncProductsToSupabase(client, updatedProducts).catch(err => {
          console.warn('Immediate Supabase product sync failed:', err);
        });
      }
    }
  };

  const handleDeleteProduct = useCallback((id: string) => {
    if (window.confirm('Are you sure you want to delete this product from inventory?')) {
      const updated = products.filter(p => p.id !== id);
      setProducts(updated);
      saveStoredProducts(updated);
      if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
        const client = getSupabaseClient(supabaseConfig);
        if (client) {
          syncProductsToSupabase(client, updated).catch(err => {
            console.warn('Failed to sync products after deletion:', err);
          });
        }
      }
    }
  }, [products, supabaseConfig]);

  const handleDuplicateProduct = useCallback((prod: Product) => {
    setProducts(prev => {
      const nextId = getNextInternalId(prev);
      const duplicated: Product = {
        ...prod,
        id: `prod-${Date.now()}`,
        internalId: nextId,
        name: `${prod.name} (Copy)`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const updated = [duplicated, ...prev];
      saveStoredProducts(updated);
      if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
        const client = getSupabaseClient(supabaseConfig);
        if (client) {
          syncProductsToSupabase(client, updated).catch(err => {});
        }
      }
      return updated;
    });
  }, [supabaseConfig]);

  const handleQuickUpdateCost = useCallback((productId: string, newCost: number) => {
    setProducts(prev => {
      const updated = prev.map(p => {
        if (p.id === productId) {
          const nextPrices = generateProductSellingPrices(newCost, pricingSettings, p.sellingPrices);
          return {
            ...p,
            costPrice: newCost,
            sellingPrices: nextPrices,
            updatedAt: new Date().toISOString(),
          };
        }
        return p;
      });
      saveStoredProducts(updated);
      if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
        const client = getSupabaseClient(supabaseConfig);
        if (client) {
          syncProductsToSupabase(client, updated).catch(err => {});
        }
      }
      return updated;
    });
  }, [pricingSettings, supabaseConfig]);

  // Stock Adjustment Handler
  const handleOpenStockAdjust = useCallback((prod: Product) => {
    setProductForStock(prod);
    setShowStockModal(true);
  }, []);

  const handleSaveStock = (productId: string, newStock: number, log: StockLog) => {
    saveStockLog(log);
    setStockLogs(getStoredStockLogs());
    const updated = products.map(p => {
      if (p.id === productId) {
        return {
          ...p,
          stockQuantity: newStock,
          updatedAt: new Date().toISOString(),
        };
      }
      return p;
    });
    setProducts(updated);
    saveStoredProducts(updated);

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        syncProductsToSupabase(client, updated).catch(err => {
          console.warn('Immediate Supabase stock sync failed:', err);
        });
      }
    }
  };

  // Label Printing Handler
  const handleOpenLabelPrint = useCallback((prod: Product) => {
    setProductForLabel(prod);
    setShowLabelModal(true);
  }, []);

  // Product History Handler
  const handleOpenProductHistory = useCallback((prod: Product) => {
    setProductForHistory(prod);
    setShowProductHistoryModal(true);
  }, []);

  // Pricing Formulas Save & Recalculate
  const handleSavePricingSettings = (newSettings: GlobalPricingSettings, recalculateAll: boolean) => {
    setPricingSettings(newSettings);
    if (recalculateAll) {
      const updated = products.map(p => ({
        ...p,
        sellingPrices: generateProductSellingPrices(p.costPrice, newSettings),
        updatedAt: new Date().toISOString(),
      }));
      setProducts(updated);
      saveStoredProducts(updated);
    }
  };

  // Bulk Import Handler
  const handleImportSuccess = (importedProducts: Product[], mode: 'append' | 'overwrite', newBrands?: Brand[], newTypes?: ProductType[], newLocations?: LocationItem[]) => {
    if (newBrands) setBrands(newBrands);
    if (newTypes) setTypes(newTypes);
    if (newLocations) setLocations(newLocations);
    
    let updatedProducts: Product[];
    const existingMap = new Map<string, Product>(products.map(p => [p.internalId ? p.internalId.toLowerCase() : p.id, p]));
    
    importedProducts.forEach(imp => {
      const key = imp.internalId ? imp.internalId.toLowerCase() : imp.id;
      if (existingMap.has(key)) {
        const existing = existingMap.get(key)!;
        existingMap.set(key, { ...existing, ...imp, id: existing.id, createdAt: existing.createdAt, updatedAt: new Date().toISOString() });
      } else {
        existingMap.set(key, imp);
      }
    });
    updatedProducts = Array.from(existingMap.values());

    setProducts(updatedProducts);
    saveStoredProducts(updatedProducts);
    showToast('Bulk Import Success', `${importedProducts.length} items imported & synchronized to backend.`);

    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        syncProductsToSupabase(client, updatedProducts).catch(err => {
          console.warn('Immediate Supabase bulk import sync failed:', err);
        });
      }
    }
  };

  // Inline Category Helpers
  const handleAddNewBrand = (name: string): Brand => {
    const newB: Brand = { id: `b-${Date.now()}`, name };
    setBrands(prev => [...prev, newB]);
    return newB;
  };

  const handleAddNewType = (name: string): ProductType => {
    const newT: ProductType = { id: `t-${Date.now()}`, name };
    setTypes(prev => [...prev, newT]);
    return newT;
  };

  const handleAddNewLocation = (name: string, cabin: string): LocationItem => {
    const newL: LocationItem = { id: `loc-${Date.now()}`, name, cabins: [cabin || 'C-01'] };
    setLocations(prev => [...prev, newL]);
    return newL;
  };

  // Active Cabins for Location Filter
  const activeLocationObj = locations.find(l => l.id === locationFilter || l.name === locationFilter);
  const availableCabins = activeLocationObj ? activeLocationObj.cabins : [];

  const nextInternalId = getNextInternalId(products);

  const handleExportFullBackup = useCallback(() => {
    const backupData = {
      products, brands, types, locations, customers, customerLedger, sales,
      customerReturns, vendors, vendorLedger: ledgerEntries, vendorReturns, purchases, purchaseOrders,
      quotations, demands, expenses, employees, registeredDevices: getStoredRegisteredDevices(), stockLogs, pricingSettings
    };
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backupData, null, 2));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", "inventory_full_backup_" + new Date().toISOString() + ".json");
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    showToast('Backup Exported', 'JSON File Saved');
  }, [
    products, brands, types, locations, customers, customerLedger, sales,
    customerReturns, vendors, ledgerEntries, vendorReturns, purchases, purchaseOrders,
    quotations, demands, expenses, employees, stockLogs, pricingSettings
  ]);

  // Recurring 24-Hours of Active Use Background Backup Timer (Data Loss Prevention)
  useEffect(() => {
    const ACTIVE_USE_TARGET_SECONDS = 24 * 60 * 60; // 24 hours of active use
    const STORAGE_ACTIVE_SEC_KEY = 'kfh_active_use_seconds_v1';
    const STORAGE_LAST_BACKUP_KEY = 'kfh_last_auto_backup_v1';

    let activeSeconds = Number(localStorage.getItem(STORAGE_ACTIVE_SEC_KEY)) || 0;

    const interval = setInterval(() => {
      // Only count active use when the app document has focus and is visible
      if (typeof document !== 'undefined' && !document.hidden) {
        activeSeconds += 1;
        localStorage.setItem(STORAGE_ACTIVE_SEC_KEY, String(activeSeconds));

        if (activeSeconds >= ACTIVE_USE_TARGET_SECONDS) {
          try {
            handleExportFullBackup();
            localStorage.setItem(STORAGE_LAST_BACKUP_KEY, new Date().toISOString());
            localStorage.setItem(STORAGE_ACTIVE_SEC_KEY, '0');
            activeSeconds = 0;
            showToast('Data Loss Prevention', 'Automated 24-hour active use JSON backup downloaded successfully.');
          } catch (err) {
            console.warn('Automated backup download failed:', err);
          }
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [handleExportFullBackup]);

  // Recurring background stock discrepancy audit process
  useEffect(() => {
    const auditRun = () => {
      try {
        const existing = getStoredDiscrepancyLogs();
        const { newDiscrepanciesCount } = auditAndDetectStockDiscrepancies(products, stockLogs, existing);
        if (newDiscrepanciesCount > 0) {
          console.warn(`Detected ${newDiscrepanciesCount} new stock discrepancies. Logged to discrepancy_logs.`);
        }
      } catch (err) {
        console.warn('Stock discrepancy audit failed:', err);
      }
    };

    auditRun();
    const interval = setInterval(auditRun, 30000);
    return () => clearInterval(interval);
  }, [products, stockLogs]);

  const handleWipeData = async (downloadBackup: boolean) => {
    if (downloadBackup) {
      handleExportFullBackup();
    }
    
    // Clear Supabase Data first if configured
    if (supabaseConfig.enabled && supabaseConfig.url && supabaseConfig.anonKey) {
      const client = getSupabaseClient(supabaseConfig);
      if (client) {
        await wipeAllSupabaseData(client);
      }
    }
    
    setProducts([]);
    setBrands([]);
    setTypes([]);
    setLocations([]);
    setSales([]);
    setCustomers([]);
    setCustomerLedger([]);
    setCustomerReturns([]);
    setVendors([]);
    setLedgerEntries([]);
    setVendorReturns([]);
    setPurchases([]);
    setPurchaseOrders([]);
    setQuotations([]);
    setDemands([]);
    setExpenses([]);
    setStockLogs([]);
    
    // Clear the sync cache to ensure the empty state syncs properly or avoids ghost syncs
    prevSyncState.current = {};
    
    setShowWipeDataModal(false);
    showToast('Factory Reset', 'All Data Erased');
  };

  

  return (
    <div className="min-h-screen bg-slate-300 flex flex-col font-sans text-slate-900 selection:bg-red-500 selection:text-white">
      {/* Top Main Navbar */}
      <Navbar
        onOpenAddProduct={isActionAllowed(currentEmployee, 'canAddProducts') ? handleOpenAddProduct : undefined}
        onOpenNewSale={isActionAllowed(currentEmployee, 'canCreateSales') ? () => handleOpenNewSale() : undefined}
        onOpenPricingFormulas={() => setShowPricingModal(true)}
        onOpenSupabaseConfig={() => setShowSupabaseModal(true)}
        onOpenCategories={() => setShowCategoriesModal(true)}
        onOpenBulkImport={() => setShowImportModal(true)}
        onExportExcel={() => exportProductsToExcel(filteredProducts)}
        onExportCSV={() => exportProductsToCSV(filteredProducts)}
        onLockApp={() => {
          setAuthState(prev => ({ ...prev, isLocked: true }));
          try {
            sessionStorage.removeItem('kfh_dismissed_low_stock_banner');
          } catch {}
        }}
        onOpenSecuritySettings={() => setShowStaffModal(true)}
        onOpenWipeData={() => setShowWipeDataModal(true)}
        onOpenStaffManagement={() => setShowStaffModal(true)}
        onOpenSwitchUser={() => { setAuthState(prev => ({ ...prev, isLocked: true })); }}
        currentEmployee={currentEmployee}
        onGoToInventory={handleGoToInventory}
        currentView={currentView}
        onChangeView={setCurrentView}
        supabaseConfig={supabaseConfig}
        authState={authState}
        deviceInfo={deviceInfo}
        pricingSettings={pricingSettings}
        totalProductsCount={products.length}
        totalSalesCount={sales.length}
        totalPurchasesCount={purchases.length}
        totalPurchaseOrdersCount={purchaseOrders.length}
        pendingPurchaseOrdersCount={purchaseOrders.filter(p => p.status === 'pending_bill').length}
        totalVendorsCount={vendors.length}
        totalCustomersCount={customers.length}
        totalReturnsCount={customerReturns.length + vendorReturns.length}
        totalQuotationsCount={quotations.length}
        totalDemandsCount={demands.length}
        pendingDemandsCount={demands.filter(d => d.status === 'pending').length}
        totalAuditLogsCount={stockLogs.length}
        lowStockCount={lowStockCount}
        showLowStockBanner={showLowStockBanner}
        onToggleLowStockBanner={() => setShowLowStockBanner(prev => !prev)}
      />

      {/* Main Content Dashboard */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-4 sm:space-y-6">
        {/* In-App Visual Notification Banner (Alerts upon login when products with low stock) */}
        {showLowStockBanner && lowStockCount > 0 && (
          <LowStockNotificationBanner
            products={products}
            onViewLowStockInventory={handleViewLowStockInventory}
            onOpenPurchaseOrders={() => {
              setCurrentView('purchase_orders');
              showToast('Purchase Orders & Cargo', 'Ctrl + O');
            }}
            onDismiss={handleDismissLowStockBanner}
          />
        )}

        <SectionErrorBoundary key={currentView} fallbackTitle={`Unable to display ${currentView} view`}>
        {currentView === 'dashboard' ? (
          <DashboardPage
            products={products}
            sales={sales}
            purchases={purchases}
            purchaseOrders={purchaseOrders}
            customers={customers}
            vendors={vendors}
            customerReturns={customerReturns}
            vendorReturns={vendorReturns}
            demands={demands}
            customerLedger={customerLedger}
            vendorLedger={ledgerEntries}
            expenses={expenses}
            onOpenNewSale={isActionAllowed(currentEmployee, 'canCreateSales') ? () => handleOpenNewSale() : undefined}
            onOpenNewPurchase={isActionAllowed(currentEmployee, 'canCreatePurchases') ? (vendorId) => handleOpenPurchaseModal(vendorId) : undefined}
            onOpenCreatePO={isActionAllowed(currentEmployee, 'canCreatePurchaseOrders') ? () => handleOpenCreatePO() : undefined}
            onOpenCreateDemand={isActionAllowed(currentEmployee, 'canManageDemands') ? handleOpenCreateDemand : undefined}
            onOpenAddProduct={isActionAllowed(currentEmployee, 'canAddProducts') ? handleOpenAddProduct : undefined}
            onGoToView={(view) => setCurrentView(view)}
            onViewInvoice={handleViewInvoice}
            onViewPurchase={(purchase) => {
              setActivePurchaseForInvoice(purchase);
              setShowPurchaseInvoiceModal(true);
            }}
            onViewCustomerReturn={(ret) => handleViewReturnVoucher(ret, 'customer')}
            onViewVendorReturn={(ret) => handleViewReturnVoucher(ret, 'vendor')}
            onSelectCustomer={() => {
              setCurrentView('customers');
            }}
          />
        ) : currentView === 'analytics' ? (
          <AnalyticsPage
            products={products}
            sales={sales}
            purchases={purchases}
            customers={customers}
            velocityMap={velocityMap}
            velocitySummary={velocitySummary}
            onOpenProductHistory={(product) => {
              handleOpenProductHistory(product);
            }}
            onOpenCreatePO={(presets) => {
              handleOpenCreatePO(undefined, presets);
              setCurrentView('purchase_orders');
            }}
          />
        ) : currentView === 'income_statement' ? (
          <IncomeStatementPage
            sales={sales}
            purchases={purchases}
            customerReturns={customerReturns}
            vendorReturns={vendorReturns}
            products={products}
            expenses={expenses}
            vendors={vendors}
            vendorLedger={ledgerEntries}
            customerLedger={customerLedger}
            customers={customers}
            onSaveExpense={handleSaveExpense}
            onDeleteExpense={isActionAllowed(currentEmployee, 'canManageExpenses') ? handleDeleteExpense : undefined}
            onGoToView={(view) => setCurrentView(view)}
            onViewInvoice={handleViewInvoice}
            onViewPurchase={(purchase) => {
              setActivePurchaseForInvoice(purchase);
              setShowPurchaseInvoiceModal(true);
            }}
            onOpenCashModal={isActionAllowed(currentEmployee, 'canRecordVendorPayments') ? handleOpenCashModal : undefined}
          />
        ) : currentView === 'sales' ? (
          <SalesPage
            sales={sales}
            products={products}
            customers={customers}
            customerReturns={customerReturns}
            onOpenNewSale={isActionAllowed(currentEmployee, 'canCreateSales') ? () => handleOpenNewSale() : undefined}
            onViewInvoice={handleViewInvoice}
            onEditSale={isActionAllowed(currentEmployee, 'canEditSales') ? handleEditSale : undefined}
            onOpenCustomerReturn={isActionAllowed(currentEmployee, 'canProcessReturns') ? (sale) => handleOpenCustomerReturnModal(sale) : undefined}
            onRecordPayment={isActionAllowed(currentEmployee, 'canCreateSales') ? (sale) => {
              if (sale.isVendorSale && sale.vendorId) {
                handleOpenCashModal(sale.vendorId, null, undefined, 'cash_received', sale.id);
              } else {
                const sNameNorm = normalizeEntityName(sale.customerName);
                const cust = customers.find(c =>
                  c.id === sale.customerId ||
                  (sale.vendorId && c.linkedVendorId === sale.vendorId) ||
                  (sNameNorm && normalizeEntityName(c.name) === sNameNorm)
                ) || (sale.customerId ? { id: sale.customerId, name: sale.customerName || 'Customer', totalPurchases: sale.totalAmount } as Customer : null);
                handleOpenCustomerPaymentModal(cust, sale.id);
              }
            } : undefined}
          />
        ) : currentView === 'inventory_audit' ? (
          <InventoryAuditLog
            logs={stockLogs}
            products={products}
            onRefresh={() => setStockLogs(getStoredStockLogs())}
            onOpenAdjustModal={isActionAllowed(currentEmployee, 'canAdjustStock') ? (product) => handleOpenStockAdjust(product) : undefined}
          />
        ) : currentView === 'demands' ? (
          <DemandsPage
            demands={demands}
            products={products}
            customers={customers}
            sales={sales}
            onOpenAddDemand={isActionAllowed(currentEmployee, 'canManageDemands') ? handleOpenCreateDemand : undefined}
            onEditDemand={isActionAllowed(currentEmployee, 'canManageDemands') ? handleOpenEditDemand : undefined}
            onFulfillWithSale={handleFulfillDemand}
            onDeleteDemand={isActionAllowed(currentEmployee, 'canManageDemands') ? handleDeleteDemand : undefined}
            onUpdateDemandStatus={handleUpdateDemandStatus}
            onViewInvoice={(sale) => {
              setActiveSaleForInvoice(sale);
              setShowInvoiceModal(true);
            }}
          />
        ) : currentView === 'purchases' ? (
          <PurchasesPage
            purchases={purchases}
            vendors={vendors}
        sales={sales}
            products={products}
            onOpenNewPurchase={isActionAllowed(currentEmployee, 'canCreatePurchases') ? (vendorId) => handleOpenPurchaseModal(vendorId) : undefined}
            onViewPurchase={(purchase) => {
              setActivePurchaseForInvoice(purchase);
              setShowPurchaseInvoiceModal(true);
            }}
            onEditPurchase={(purchase) => {
              handleOpenPurchaseModal(purchase.vendorId, purchase);
            }}
            onDeletePurchase={isActionAllowed(currentEmployee, 'canDeletePurchases') ? handleDeletePurchase : undefined}
            onRecordPayment={isActionAllowed(currentEmployee, 'canRecordVendorPayments') ? (purchase) => {
              handleOpenCashModal(purchase.vendorId, null, purchase.id);
            } : undefined}
            onGoToPurchaseOrders={() => {
              setCurrentView('purchase_orders');
              showToast('Purchase Orders & Cargo', 'Ctrl + O');
            }}
            onSelectVendor={(v) => {
              setSelectedVendorForDetails(v);
              setCurrentView('vendors');
            }}
          />
        ) : currentView === 'purchase_orders' ? (
          <PurchaseOrdersPage
            purchaseOrders={purchaseOrders}
            vendors={vendors}
        sales={sales}
            products={products}
            purchases={purchases}
            onOpenCreatePO={isActionAllowed(currentEmployee, 'canCreatePurchaseOrders') ? handleOpenCreatePO : undefined}
            onOpenEditPO={isActionAllowed(currentEmployee, 'canCreatePurchaseOrders') ? handleOpenEditPO : undefined}
            onOpenReceiveCargo={isActionAllowed(currentEmployee, 'canReceivePurchaseOrders') ? handleOpenReceiveCargo : undefined}
            onViewPO={handleViewPO}
            onDeletePO={isActionAllowed(currentEmployee, 'canCreatePurchaseOrders') ? handleDeletePO : undefined}
            onSelectVendor={(v) => {
              setSelectedVendorForDetails(v);
              setCurrentView('vendors');
            }}
          />
        ) : currentView === 'returns' ? (
          <ReturnsPage
            customerReturns={customerReturns}
            vendorReturns={vendorReturns}
            products={products}
            customers={customers}
            vendors={vendors}
            sales={sales}
            purchases={purchases}
            customerLedger={customerLedger}
            vendorLedger={ledgerEntries}
            onFixLegacyCreditReturns={isActionAllowed(currentEmployee, 'canProcessReturns') ? handleFixLegacyCreditReturns : undefined}
            onOpenCustomerReturnModal={isActionAllowed(currentEmployee, 'canProcessReturns') ? handleOpenCustomerReturnModal : undefined}
            onOpenVendorReturnModal={isActionAllowed(currentEmployee, 'canProcessReturns') ? handleOpenVendorReturnModal : undefined}
            onViewVoucher={handleViewReturnVoucher}
            onDeleteCustomerReturn={isActionAllowed(currentEmployee, 'canProcessReturns') ? handleDeleteCustomerReturn : undefined}
            onDeleteVendorReturn={isActionAllowed(currentEmployee, 'canProcessReturns') ? handleDeleteVendorReturn : undefined}
          />
        ) : currentView === 'quotations' ? (
          <QuotationsPage
            quotations={quotations}
            products={products}
            customers={customers}
            onOpenCreateQuotation={isActionAllowed(currentEmployee, 'canManageQuotations') ? handleOpenCreateQuotation : undefined}
            onViewQuotation={handleViewQuotation}
            onEditQuotation={isActionAllowed(currentEmployee, 'canManageQuotations') ? handleEditQuotation : undefined}
            onDeleteQuotation={isActionAllowed(currentEmployee, 'canManageQuotations') ? handleDeleteQuotation : undefined}
            onConvertToSale={handleConvertToSaleFromQuotation}
            onRenewValidity={handleRenewQuotationValidity}
          />
        ) : currentView === 'customers' ? (
          <CustomersPage
            currentEmployee={currentEmployee}
            customers={customers}
            products={products}
            sales={sales}
            customerLedger={customerLedger}
            vendors={vendors}
            purchases={purchases}
            vendorLedger={ledgerEntries}
            onOpenNewSale={isActionAllowed(currentEmployee, 'canCreateSales') ? (cId, items) => handleOpenNewSale(cId, items) : undefined}
            onUpdateCustomers={(updatedCusts) => {
              setCustomers(updatedCusts);
              saveStoredCustomers(updatedCusts);
              flushPendingStorageWrites();
            }}
            onUpdateLedger={(updatedLed) => {
              setCustomerLedger(updatedLed);
              saveStoredCustomerLedger(updatedLed);
              flushPendingStorageWrites();
            }}
            onUpdateProducts={setProducts}
            onUpdateSales={(updatedSales) => {
              setSales(updatedSales);
              saveStoredSales(updatedSales);
            }}
            onViewInvoice={handleViewInvoice}
            onEditSale={isActionAllowed(currentEmployee, 'canEditSales') ? handleEditSale : undefined}
            onSaveCustomerPayment={handleSaveCustomerPayment}
            onDeleteCustomerPayment={handleDeleteCustomerPayment}
            onSaveCustomerProfile={handleSaveCustomerProfile}
          />
        ) : currentView === 'vendors' ? (
          selectedVendorForDetails ? (
            <VendorDetailsPage
              vendor={selectedVendorForDetails}
              vendors={vendors}
              sales={sales}
              purchases={purchases}
              ledgerEntries={ledgerEntries}
              products={products}
              purchaseOrders={purchaseOrders}
              customers={customers}
              customerLedger={customerLedger}
              onBack={handleBackFromVendorDetails}
              onOpenCashModal={isActionAllowed(currentEmployee, 'canRecordVendorPayments') ? handleOpenCashModal : undefined}
              onOpenPurchaseModal={isActionAllowed(currentEmployee, 'canCreatePurchases') ? handleOpenPurchaseModal : undefined}
              onOpenCreatePO={isActionAllowed(currentEmployee, 'canCreatePurchaseOrders') ? handleOpenCreatePO : undefined}
              onOpenReceivePO={isActionAllowed(currentEmployee, 'canReceivePurchaseOrders') ? handleOpenReceiveCargo : undefined}
              onViewPO={handleViewPO}
              onOpenConfigureLinksModal={isActionAllowed(currentEmployee, 'canManageVendors') ? handleOpenConfigureLinksModal : undefined}
              onOpenEditVendorModal={isActionAllowed(currentEmployee, 'canManageVendors') ? handleOpenEditVendorModal : undefined}
              onEditSale={isActionAllowed(currentEmployee, 'canEditSales') ? handleEditSale : undefined}
              onDeleteLedgerEntry={isActionAllowed(currentEmployee, 'canRecordVendorPayments') ? handleDeleteLedgerEntry : undefined}
              onDeletePurchase={isActionAllowed(currentEmployee, 'canDeletePurchases') ? handleDeletePurchase : undefined}
              onViewInvoice={handleViewInvoice}
              onViewPurchase={(purchase) => {
                setActivePurchaseForInvoice(purchase);
                setShowPurchaseInvoiceModal(true);
              }}
            />
          ) : (
            <VendorsPage
              vendors={vendors}
              sales={sales}
              purchases={purchases}
              ledgerEntries={ledgerEntries}
              products={products}
              customers={customers}
              customerLedger={customerLedger}
              onSelectVendor={handleSelectVendor}
              onOpenAddVendorModal={isActionAllowed(currentEmployee, 'canManageVendors') ? handleOpenAddVendorModal : undefined}
              onOpenEditVendorModal={isActionAllowed(currentEmployee, 'canManageVendors') ? handleOpenEditVendorModal : undefined}
              onOpenCashModal={isActionAllowed(currentEmployee, 'canRecordVendorPayments') ? handleOpenCashModal : undefined}
              onOpenConfigureLinksModal={isActionAllowed(currentEmployee, 'canManageVendors') ? handleOpenConfigureLinksModal : undefined}
              onDeleteVendor={isActionAllowed(currentEmployee, 'canManageVendors') ? handleDeleteVendor : undefined}
            />
          )
        ) : (
          <>
            {/* KPI Stats Bar */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
              {/* Stat 1: Total Valuation in PKR */}
              <div className="bg-white p-3 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between min-w-0">
                <div className="min-w-0">
                  <span className="text-[10px] sm:text-[11px] font-bold text-slate-500 uppercase tracking-wider block truncate">
                    Total Valuation
                  </span>
                  <span className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight block truncate">
                    {formatPKRShort(totalValuation)}
                  </span>
                  <span className="text-[9px] sm:text-[10px] text-slate-400 font-mono block truncate">
                    {formatPKR(totalValuation)}
                  </span>
                </div>
                <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-red-50 text-red-600 flex items-center justify-center font-bold text-base sm:text-lg border border-red-100 shrink-0 ml-1">
                  ₨
                </div>
              </div>

              {/* Stat 2: Total Items */}
              <div 
                onClick={handleGoToInventory}
                className="bg-white p-3 sm:p-4 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between cursor-pointer hover:border-red-300 transition-colors group min-w-0"
                title="Click to view Inventory (Ctrl + I)"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs sm:text-sm font-extrabold text-slate-500 uppercase tracking-wider block truncate">
                      Inventory
                    </span>
                    <kbd className="hidden sm:inline-flex text-[10px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded border border-slate-300">
                      Ctrl+I
                    </kbd>
                  </div>
                  <span className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight group-hover:text-red-600 transition-colors block truncate mt-0.5">
                    {products.length} Items
                  </span>
                  <span className="text-xs sm:text-sm text-slate-600 font-bold block truncate mt-0.5">
                    {totalStockUnits.toLocaleString('en-PK')} Units
                  </span>
                </div>
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center border border-slate-200 shrink-0 group-hover:bg-red-50 group-hover:text-red-600 group-hover:border-red-200 transition-colors ml-1">
                  <Box className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
              </div>


          {/* Stat 3: Low Stock Alerts */}
          <div
            onClick={() => setStockStatusFilter(stockStatusFilter === 'low_stock' ? 'all' : 'low_stock')}
            className={`p-3.5 sm:p-4.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between shadow-2xs min-w-0 ${
              lowStockCount > 0
                ? 'bg-amber-50/70 border-amber-200 hover:bg-amber-50 text-amber-950'
                : 'bg-white border-slate-200 hover:border-slate-300'
            }`}
            title="Click to filter low stock items"
          >
            <div className="min-w-0">
              <span className="text-xs sm:text-sm font-extrabold text-slate-500 uppercase tracking-wider block truncate">
                Low Stock
              </span>
              <span className="text-xl sm:text-3xl font-black text-amber-700 tracking-tight block truncate mt-0.5">
                {lowStockCount} Parts
              </span>
              <span className="text-xs sm:text-sm text-amber-900 font-bold block truncate mt-0.5">
                {stockStatusFilter === 'low_stock' ? 'Filter Active' : 'Needs Reorder'}
              </span>
            </div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center border border-amber-200 shrink-0 ml-1">
              <AlertTriangle className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
          </div>

          {/* Stat 4: Brands & Storage Cabins */}
          <div className="bg-white p-3.5 sm:p-4.5 rounded-2xl border border-slate-200 shadow-2xs flex items-center justify-between min-w-0">
            <div className="min-w-0">
              <span className="text-xs sm:text-sm font-extrabold text-slate-500 uppercase tracking-wider block truncate">
                Brands & Locs
              </span>
              <span className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight block truncate mt-0.5">
                {brands.length} Brands
              </span>
              <span className="text-xs sm:text-sm text-slate-600 font-bold block truncate mt-0.5">
                {locations.length} Locations
              </span>
            </div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center border border-red-100 shrink-0 ml-1">
              <MapPin className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
          </div>
        </section>

        {/* SALES VELOCITY & DEAD STOCK EXECUTIVE STRIP */}
        <section className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-3xl p-4 sm:p-5 text-white shadow-md border border-slate-700/60 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3.5 border-b border-slate-700/70">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-emerald-400 fill-emerald-400" />
                  SALES MOVEMENT & VELOCITY INTELLIGENCE
                </span>
                <span className="text-xs text-slate-400 font-medium">
                  Continuous classification based on real customer sales invoices
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-black text-white mt-1 flex items-center gap-2">
                <span>Fast-Moving Revenue Drivers & Dormant Dead Stock Audit</span>
              </h2>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setVelocityFilter('dead');
                  setSortBy('dead_capital_desc');
                  inventorySectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  velocityFilter === 'dead'
                    ? 'bg-purple-500 text-white shadow-sm ring-2 ring-purple-300'
                    : 'bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 border border-purple-500/40'
                }`}
                title="Filter to all dead stock items sorted by highest tied-up idle capital"
              >
                <PackageX className="w-3.5 h-3.5 text-purple-300" />
                <span>Audit Dead Stock ({velocitySummary.deadStockCount})</span>
              </button>

              <button
                type="button"
                onClick={() => exportInventoryVelocityToExcel(products, velocityMap)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition-all shadow-sm cursor-pointer"
                title="Export complete Velocity & Dead Stock report to Excel"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Velocity Excel</span>
              </button>
            </div>
          </div>

          {/* 4 Interactive Velocity Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {/* 1. Fast Movers */}
            <div
              onClick={() => setVelocityFilter(velocityFilter === 'fast' ? 'all' : 'fast')}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                velocityFilter === 'fast'
                  ? 'bg-emerald-950/70 border-emerald-400 ring-2 ring-emerald-500/40'
                  : 'bg-slate-800/80 border-slate-700 hover:border-emerald-500/50 hover:bg-slate-800'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-emerald-400 uppercase tracking-wide flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 fill-emerald-400" /> Fast Selling
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono font-black">
                  {velocitySummary.fastMoversCount} items
                </span>
              </div>
              <div className="mt-2.5">
                <div className="text-xl sm:text-2xl font-black text-white">
                  {velocitySummary.fastMoversUnits30d} <span className="text-xs font-semibold text-slate-400">pcs/30d</span>
                </div>
                <div className="text-xs text-emerald-300/90 font-bold truncate mt-0.5">
                  ₨ {formatPKR(velocitySummary.fastMoversRevenue30d)} (30d rev)
                </div>
                {velocitySummary.stockoutRiskCount > 0 ? (
                  <div className="mt-1.5 text-[10px] font-black text-rose-300 bg-rose-500/20 px-1.5 py-0.5 rounded border border-rose-500/30 truncate flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                    {velocitySummary.stockoutRiskCount} at Stockout Risk!
                  </div>
                ) : (
                  <div className="mt-1.5 text-[10px] font-semibold text-slate-400 truncate">
                    Healthy run rate buffer
                  </div>
                )}
              </div>
            </div>

            {/* 2. Steady Movers */}
            <div
              onClick={() => setVelocityFilter(velocityFilter === 'moderate' ? 'all' : 'moderate')}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                velocityFilter === 'moderate'
                  ? 'bg-blue-950/70 border-blue-400 ring-2 ring-blue-500/40'
                  : 'bg-slate-800/80 border-slate-700 hover:border-blue-500/50 hover:bg-slate-800'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-blue-400 uppercase tracking-wide flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5" /> Steady Stock
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 font-mono font-black">
                  {velocitySummary.moderateCount} items
                </span>
              </div>
              <div className="mt-2.5">
                <div className="text-xl sm:text-2xl font-black text-white">
                  Steady Turnover
                </div>
                <div className="text-xs text-slate-400 font-semibold truncate mt-0.5">
                  Balanced stock days of supply
                </div>
                <div className="mt-1.5 text-[10px] font-semibold text-blue-300 bg-blue-500/15 px-1.5 py-0.5 rounded border border-blue-500/25 truncate">
                  Predictable demand cycle
                </div>
              </div>
            </div>

            {/* 3. Slow Moving */}
            <div
              onClick={() => setVelocityFilter(velocityFilter === 'slow' ? 'all' : 'slow')}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                velocityFilter === 'slow'
                  ? 'bg-amber-950/70 border-amber-400 ring-2 ring-amber-500/40'
                  : 'bg-slate-800/80 border-slate-700 hover:border-amber-500/50 hover:bg-slate-800'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-amber-400 uppercase tracking-wide flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> Slow Moving
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono font-black">
                  {velocitySummary.slowMoversCount} items
                </span>
              </div>
              <div className="mt-2.5">
                <div className="text-xl sm:text-2xl font-black text-amber-200 font-mono truncate">
                  ₨ {formatPKRShort(velocitySummary.slowMoversTiedUpCapital)}
                </div>
                <div className="text-xs text-slate-400 font-semibold truncate mt-0.5">
                  Overstocked / sluggish sales
                </div>
                <div className="mt-1.5 text-[10px] font-semibold text-amber-300 bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-500/25 truncate">
                  High days of cover &gt; 90d
                </div>
              </div>
            </div>

            {/* 4. Dead Stock */}
            <div
              onClick={() => {
                setVelocityFilter(velocityFilter === 'dead' ? 'all' : 'dead');
                if (velocityFilter !== 'dead') setSortBy('dead_capital_desc');
              }}
              className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
                velocityFilter === 'dead'
                  ? 'bg-purple-950/80 border-purple-400 ring-2 ring-purple-500/50'
                  : 'bg-slate-800/80 border-purple-500/40 hover:border-purple-400 hover:bg-slate-800'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black text-purple-300 uppercase tracking-wide flex items-center gap-1">
                  <PackageX className="w-3.5 h-3.5 text-purple-400" /> Dead Stock (60d+)
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-purple-500/30 text-purple-200 font-mono font-black">
                  {velocitySummary.deadStockCount} items
                </span>
              </div>
              <div className="mt-2.5">
                <div className="text-xl sm:text-2xl font-black text-rose-300 font-mono truncate">
                  ₨ {formatPKRShort(velocitySummary.deadStockTiedUpCapital)}
                </div>
                <div className="text-xs text-purple-300 font-bold truncate mt-0.5">
                  Tied-up Idle Capital
                </div>
                <div className="mt-1.5 text-[10px] font-black text-purple-200 bg-purple-500/20 px-1.5 py-0.5 rounded border border-purple-500/30 truncate">
                  Click to inspect idle capital
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SEARCH & FILTERS CONTAINER */}
        <section className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-3.5 sm:space-y-4">
          {/* PRIMARY SEARCH BAR (Ctrl + F) */}
          <div className="relative group">
            <div className="absolute left-3.5 sm:left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-red-600 transition-colors pointer-events-none">
              <Search className="w-5 h-5" />
            </div>
            <input
              ref={primarySearchInputRef}
              type="text"
              value={primarySearch}
              onChange={(e) => setPrimarySearch(e.target.value)}
              placeholder="Search Part Name, ID, Machine (CAT, Komatsu), Size, Thread..."
              className="w-full pl-11 sm:pl-12 pr-20 sm:pr-28 py-3 bg-slate-50 border border-slate-300 rounded-2xl text-sm sm:text-base font-bold text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-red-500/20 focus:border-red-600 transition-all shadow-2xs"
            />
            <div className="absolute right-2.5 sm:right-3.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              {primarySearch && (
                <button
                  type="button"
                  onClick={() => setPrimarySearch('')}
                  className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-200 cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <kbd 
                className="hidden sm:inline-flex items-center px-2 py-0.5 text-xs font-mono font-bold bg-slate-200/90 text-slate-700 border border-slate-300 rounded-md shadow-2xs select-none"
                title="Keyboard shortcut: Ctrl + F"
              >
                Ctrl+F
              </kbd>
            </div>
          </div>

          {/* SECONDARY SIZE SEARCH BAR (Ctrl + E) */}
          <DimensionSearchBar
            inputRef={dimensionSearchInputRef}
            onDimensionQueryChange={setDimensionQuery}
            currentUnit={dimensionSearchUnit}
            onUnitChange={setDimensionSearchUnit}
          />

          {/* Quick Shortcuts Bar */}
          <div className="hidden sm:flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2 bg-slate-50/90 border border-slate-200 rounded-xl text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1 font-bold text-slate-600">
                <Keyboard className="w-4 h-4 text-red-600" /> Shortcuts:
              </span>
              <button
                type="button"
                onClick={() => {
                  primarySearchInputRef.current?.focus();
                  primarySearchInputRef.current?.select();
                  showToast('Primary Search', 'Ctrl + F');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-red-50 text-slate-800 hover:text-red-700 rounded-lg border border-slate-300 transition-colors font-semibold cursor-pointer"
              >
                <kbd className="font-mono font-bold text-red-700">Ctrl+F</kbd> Search Parts
              </button>
              <button
                type="button"
                onClick={() => {
                  dimensionSearchInputRef.current?.focus();
                  dimensionSearchInputRef.current?.select();
                  showToast('Size Search', 'Ctrl + E');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-red-50 text-slate-800 hover:text-red-700 rounded-lg border border-slate-300 transition-colors font-semibold cursor-pointer"
              >
                <kbd className="font-mono font-bold text-red-700">Ctrl+E</kbd> Search Sizes
              </button>
              <button
                type="button"
                onClick={handleGoToInventory}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-red-50 text-slate-800 hover:text-red-700 rounded-lg border border-slate-300 transition-colors font-semibold cursor-pointer"
              >
                <kbd className="font-mono font-bold text-red-700">Ctrl+I</kbd> Inventory Tab
              </button>
            </div>
            <span className="text-xs text-slate-500 font-mono hidden md:inline">
              Windows/PC: Ctrl+Key • Mac: ⌘+Key
            </span>
          </div>

          {/* Quick Filters Row */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-2.5 sm:gap-3.5 pt-2.5 border-t border-slate-200">
            {/* Filter Dropdowns */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              {/* Brand Filter */}
              <select
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-800 focus:outline-hidden focus:border-red-500 cursor-pointer"
              >
                <option value="all">All Brands ({brands.length})</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>

              {/* Type Filter */}
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-800 focus:outline-hidden focus:border-red-500 cursor-pointer"
              >
                <option value="all">All Types ({types.length})</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>

              {/* Location Filter */}
              <select
                value={locationFilter}
                onChange={(e) => {
                  setLocationFilter(e.target.value);
                  setCabinFilter('all');
                }}
                className="w-full sm:w-auto px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-800 focus:outline-hidden focus:border-red-500 cursor-pointer"
              >
                <option value="all">All Locations ({locations.length})</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>{loc.name}</option>
                ))}
              </select>

              {/* Cabin Filter (if location selected) */}
              {availableCabins.length > 0 && (
                <select
                  value={cabinFilter}
                  onChange={(e) => setCabinFilter(e.target.value)}
                  className="w-full sm:w-auto px-3 py-2 bg-red-50 border border-red-300 rounded-xl text-xs sm:text-sm font-mono font-bold text-red-950 focus:outline-hidden cursor-pointer"
                >
                  <option value="all">All Cabins</option>
                  {availableCabins.map((cab) => (
                    <option key={cab} value={cab}>Cabin: {cab}</option>
                  ))}
                </select>
              )}
            </div>

            {/* Stock Health Quick Filter Chips */}
            <div className="flex items-center justify-between sm:justify-start gap-1 bg-slate-100 p-0.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold overflow-x-auto">
              <button
                type="button"
                onClick={() => setStockStatusFilter('all')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg transition-all text-center cursor-pointer ${
                  stockStatusFilter === 'all' ? 'bg-white text-slate-900 shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setStockStatusFilter('in_stock')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg transition-all text-center cursor-pointer ${
                  stockStatusFilter === 'in_stock' ? 'bg-emerald-600 text-white shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                In Stock
              </button>
              <button
                type="button"
                onClick={() => setStockStatusFilter('low_stock')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg transition-all text-center cursor-pointer ${
                  stockStatusFilter === 'low_stock' ? 'bg-amber-600 text-white shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Low ({lowStockCount})
              </button>
              <button
                type="button"
                onClick={() => setStockStatusFilter('out_of_stock')}
                className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg transition-all text-center cursor-pointer ${
                  stockStatusFilter === 'out_of_stock' ? 'bg-rose-600 text-white shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Out
              </button>
            </div>

            {/* Sales Velocity Quick Filter Chips */}
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold overflow-x-auto">
              <button
                type="button"
                onClick={() => setVelocityFilter('all')}
                className={`px-3 py-1.5 rounded-lg transition-all text-center cursor-pointer shrink-0 ${
                  velocityFilter === 'all' ? 'bg-white text-slate-900 shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Movers
              </button>
              <button
                type="button"
                onClick={() => setVelocityFilter('fast')}
                className={`px-2.5 py-1.5 rounded-lg transition-all text-center cursor-pointer shrink-0 flex items-center gap-1 ${
                  velocityFilter === 'fast' ? 'bg-emerald-600 text-white shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Fast Moving (Last sale within 30 days & at least 3 sales in the last 90 days)"
              >
                <Flame className="w-3.5 h-3.5" />
                <span>Fast ({velocitySummary.fastMoversCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setVelocityFilter('moderate')}
                className={`px-2.5 py-1.5 rounded-lg transition-all text-center cursor-pointer shrink-0 flex items-center gap-1 ${
                  velocityFilter === 'moderate' ? 'bg-blue-600 text-white shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Steady Moving (Sold in the last 90 days, doesn't meet Fast rule)"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Steady ({velocitySummary.moderateCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setVelocityFilter('slow')}
                className={`px-2.5 py-1.5 rounded-lg transition-all text-center cursor-pointer shrink-0 flex items-center gap-1 ${
                  velocityFilter === 'slow' ? 'bg-amber-600 text-white shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Slow Moving (Last sale 91–180 days ago)"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Slow ({velocitySummary.slowMoversCount})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setVelocityFilter('dead');
                  setSortBy('dead_capital_desc');
                }}
                className={`px-2.5 py-1.5 rounded-lg transition-all text-center cursor-pointer shrink-0 flex items-center gap-1 ${
                  velocityFilter === 'dead' ? 'bg-purple-600 text-white shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
                title="Dead Stock (No sale in 180+ days, or never sold since stocked)"
              >
                <PackageX className="w-3.5 h-3.5" />
                <span>Dead ({velocitySummary.deadStockCount})</span>
              </button>
              {velocitySummary.stockoutRiskCount > 0 && (
                <button
                  type="button"
                  onClick={() => setVelocityFilter('stockout_risk')}
                  className={`px-2.5 py-1.5 rounded-lg transition-all text-center cursor-pointer shrink-0 flex items-center gap-1 ${
                    velocityFilter === 'stockout_risk' ? 'bg-rose-600 text-white shadow-xs font-black' : 'text-rose-700 hover:text-rose-900 bg-rose-50'
                  }`}
                  title="Items with high sales velocity but stockout risk in <14 days"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Stockout Risk ({velocitySummary.stockoutRiskCount})</span>
                </button>
              )}
            </div>

            {/* Sort By & View Mode Toggle */}
            <div className="flex items-center justify-between sm:justify-end gap-2.5 pt-1 sm:pt-0">
              <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-700 flex-1 sm:flex-initial">
                <ArrowUpDown className="w-4 h-4 text-slate-500 shrink-0" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  className="w-full sm:w-auto px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-800 cursor-pointer"
                >
                  <option value="recent">Recently Added</option>
                  <option value="velocity_desc">🔥 Fastest Selling First (Top Velocity)</option>
                  <option value="velocity_asc">🐢 Slowest / Non-Moving First</option>
                  <option value="dead_capital_desc">💀 Dead Stock: Highest Idle Capital (₨)</option>
                  <option value="days_no_sale_desc">Longest Time Without Sale</option>
                  <option value="name_asc">Name (A to Z)</option>
                  <option value="id_asc">ID (KFH-2501)</option>
                  <option value="price_low">Cost: Low to High</option>
                  <option value="price_high">Cost: High to Low</option>
                  <option value="stock_low">Stock: Low to High</option>
                  <option value="stock_high">Stock: High to Low</option>
                </select>
              </div>

              {/* Grid / Table View toggle */}
              <div className="flex bg-slate-100 p-0.5 rounded-xl border border-slate-300 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-2 rounded-lg transition-all cursor-pointer ${
                    viewMode === 'grid' ? 'bg-white text-red-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="Card Grid View"
                >
                  <LayoutGrid className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`p-2 rounded-lg transition-all cursor-pointer ${
                    viewMode === 'table' ? 'bg-white text-red-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="Compact Table View"
                >
                  <TableIcon className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* INVENTORY SECTION CONTAINER (Ctrl + I Target) */}
        <section id="inventory-section" ref={inventorySectionRef} className="scroll-mt-24 space-y-4">
          {/* RESULTS HEADER & INVENTORY TAB BADGE */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs sm:text-sm font-bold text-slate-600 px-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-100 text-red-900 rounded-lg text-xs sm:text-sm font-black border border-red-200">
                <Box className="w-4 h-4 text-red-600" />
                Inventory List
              </span>
              <kbd 
                className="hidden sm:inline-flex items-center px-2 py-0.5 text-xs font-mono font-bold bg-slate-200 text-slate-700 border border-slate-300 rounded shadow-xs"
                title="Keyboard shortcut: Ctrl + I"
              >
                Ctrl+I
              </kbd>
              <span className="text-xs sm:text-sm">
                Showing <strong className="text-slate-950 font-black">{filteredProducts.length}</strong> of{' '}
                <strong className="text-slate-950 font-black">{products.length}</strong> products
                {(primarySearch || dimensionQuery || brandFilter !== 'all' || typeFilter !== 'all' || stockStatusFilter !== 'all' || velocityFilter !== 'all') && (
                  <span className="text-red-600 ml-1.5 font-bold">(Filtered)</span>
                )}
              </span>
            </div>

            {(primarySearch || dimensionQuery || brandFilter !== 'all' || typeFilter !== 'all' || locationFilter !== 'all' || stockStatusFilter !== 'all' || velocityFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setPrimarySearch('');
                  setDimensionQuery(null);
                  setBrandFilter('all');
                  setTypeFilter('all');
                  setLocationFilter('all');
                  setCabinFilter('all');
                  setStockStatusFilter('all');
                  setVelocityFilter('all');
                }}
                className="text-xs sm:text-sm font-bold text-red-600 hover:text-red-700 underline cursor-pointer"
              >
                Reset All Filters
              </button>
            )}
          </div>

          {/* PRODUCT LISTING (GRID OR TABLE) */}
          {filteredProducts.length === 0 ? (
            <div className="bg-white rounded-3xl p-12 text-center border border-slate-200 shadow-xs space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-red-50 text-red-600 mx-auto flex items-center justify-center border border-red-100">
                <Box className="w-8 h-8" />
              </div>
              <div className="max-w-md mx-auto">
                <h3 className="text-lg font-bold text-slate-900">No matching products found</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Try searching for a different part number, clearing your dimension size query, or adjusting sales velocity filters.
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setPrimarySearch('');
                    setDimensionQuery(null);
                    setBrandFilter('all');
                    setTypeFilter('all');
                    setLocationFilter('all');
                    setCabinFilter('all');
                    setStockStatusFilter('all');
                    setVelocityFilter('all');
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors"
                >
                  Clear Search & Filters
                </button>
                {isActionAllowed(currentEmployee, 'canAddProducts') && (<button
                  type="button"
                  onClick={handleOpenAddProduct}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow transition-colors flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Add Product ({nextInternalId})
                </button>)}
              </div>
            </div>
                    ) : viewMode === 'grid' ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {paginatedProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    pricingSettings={pricingSettings}
                    velocityMap={velocityMap}
                    onEdit={isActionAllowed(currentEmployee, 'canEditProducts') ? handleEditProduct : undefined}
                    onDelete={isActionAllowed(currentEmployee, 'canDeleteProducts') ? handleDeleteProduct : undefined}
                    onDuplicate={isActionAllowed(currentEmployee, 'canAddProducts') ? handleDuplicateProduct : undefined}
                    onPrintLabel={isActionAllowed(currentEmployee, 'canPrintLabels') ? handleOpenLabelPrint : undefined}
                    onAdjustStock={isActionAllowed(currentEmployee, 'canAdjustStock') ? handleOpenStockAdjust : undefined}
                    onQuickUpdateCost={handleQuickUpdateCost}
                    onViewHistory={handleOpenProductHistory}
                  />
                ))}
              </div>
              
              {hasMoreProducts && (
                <div className="flex justify-center mt-6 mb-4">
                  <button
                    type="button"
                    onClick={() => setCurrentPage(p => p + 1)}
                    className="px-6 py-2.5 bg-white border border-slate-200 hover:border-red-300 hover:bg-red-50 text-slate-700 hover:text-red-700 font-bold rounded-xl shadow-sm transition-all"
                  >
                    Load More ({filteredProducts.length - paginatedProducts.length} remaining)
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <ProductTable
                products={paginatedProducts}
                pricingSettings={pricingSettings}
                velocityMap={velocityMap}
                onEdit={isActionAllowed(currentEmployee, 'canEditProducts') ? handleEditProduct : undefined}
                onDelete={isActionAllowed(currentEmployee, 'canDeleteProducts') ? handleDeleteProduct : undefined}
                onDuplicate={isActionAllowed(currentEmployee, 'canAddProducts') ? handleDuplicateProduct : undefined}
                onPrintLabel={isActionAllowed(currentEmployee, 'canPrintLabels') ? handleOpenLabelPrint : undefined}
                onAdjustStock={isActionAllowed(currentEmployee, 'canAdjustStock') ? handleOpenStockAdjust : undefined}
                onQuickUpdateCost={handleQuickUpdateCost}
                onViewHistory={handleOpenProductHistory}
              />
              
              {hasMoreProducts && (
                <div className="flex justify-center mt-6 mb-4">
                  <button
                    type="button"
                    onClick={() => setCurrentPage(p => p + 1)}
                    className="px-6 py-2.5 bg-white border border-slate-200 hover:border-red-300 hover:bg-red-50 text-slate-700 hover:text-red-700 font-bold rounded-xl shadow-sm transition-all"
                  >
                    Load More ({filteredProducts.length - paginatedProducts.length} remaining)
                  </button>
                </div>
              )}
            </>
          )}

          
        </section>
        </>
        )}
        </SectionErrorBoundary>
      </main>

      {/* FOOTER */}
      <footer className="bg-white border-t border-slate-200 py-4 mt-auto text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-800">KFH Inventory & Sales Management</span>
            <span>•</span>
            <span>Pakistan PKR Edition (₨)</span>
            <span>•</span>
            <span className="font-mono text-red-600 font-bold">ID Base: KFH-2501</span>
          </div>

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
              <CheckCircle2 className="w-3 h-3" /> Offline Ready
            </span>
            <span>Device: {deviceInfo.os}</span>
          </div>
        </div>
      </footer>

      {/* ALL MODALS */}

      {/* 1. Add / Edit Product Modal */}
      <ProductFormModal
        isOpen={showProductModal}
        onClose={() => setShowProductModal(false)}
        productToEdit={editingProduct}
        onSave={handleSaveProduct}
        nextInternalId={nextInternalId}
        brands={brands}
        types={types}
        locations={locations}
        pricingSettings={pricingSettings}
        onAddNewBrand={handleAddNewBrand}
        onAddNewType={handleAddNewType}
        onAddNewLocation={handleAddNewLocation}
      />

      {/* 2. Global PKR Pricing Formulas Modal */}
      <PricingFormulaModal
        isOpen={showPricingModal}
        onClose={() => setShowPricingModal(false)}
        settings={pricingSettings}
        onSave={handleSavePricingSettings}
      />

      {/* 3. Bulk Import Modal (Excel & CSV) */}
      <BulkImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        existingProducts={products}
        brands={brands}
        types={types}
        locations={locations}
        pricingSettings={pricingSettings}
        onImportSuccess={handleImportSuccess}
      />

      {/* 4. Categories, Brands & Cabins Modal */}
      <CategoriesAndBrandsModal
        isOpen={showCategoriesModal}
        onClose={() => setShowCategoriesModal(false)}
        brands={brands}
        types={types}
        locations={locations}
        onUpdateBrands={setBrands}
        onUpdateTypes={setTypes}
        onUpdateLocations={setLocations}
      />

      {/* 5. Stock Adjust Modal */}
      <StockAdjustModal
        isOpen={showStockModal}
        onClose={() => setShowStockModal(false)}
        product={productForStock}
        onSaveStock={handleSaveStock}
      />

      {/* 6. Label Printing Modal */}
      <LabelPrintModal
        isOpen={showLabelModal}
        onClose={() => setShowLabelModal(false)}
        product={productForLabel}
      />

      {/* 7. Supabase Cloud Sync Modal */}
      <SupabaseConfigModal
        isOpen={showSupabaseModal}
        onClose={() => setShowSupabaseModal(false)}
        config={supabaseConfig}
        onSaveConfig={setSupabaseConfig}
        products={products}
        onImportBackup={setProducts}
        brands={brands}
        types={types}
        locations={locations}
        customers={customers}
        customerLedger={customerLedger}
        sales={sales}
        customerReturns={customerReturns}
        vendors={vendors}
        vendorLedger={ledgerEntries}
        vendorReturns={vendorReturns}
        purchases={purchases}
        purchaseOrders={purchaseOrders}
        quotations={quotations}
        demands={demands}
        expenses={expenses}
        employees={employees}
        registeredDevices={getStoredRegisteredDevices()}
        stockLogs={stockLogs}
        pricingSettings={pricingSettings}
        onImportFullBackup={handleImportFullBackup}
      />

      {/* 8. Auth & Lock Screen Modal */}

      <FactoryResetModal
        isOpen={showWipeDataModal}
        onClose={() => setShowWipeDataModal(false)}
        onConfirmWipe={handleWipeData}
      />
      <AuthModal
        isOpen={authState.isLocked || showSecurityModal}
        isLockScreenMode={authState.isLocked}
        onClose={() => {
          if (!authState.isLocked) {
            setShowSecurityModal(false);
          }
        }}
        authState={authState}
        onAuthSuccess={(authenticatedEmp) => {
          const empId = authenticatedEmp?.id || authState.currentUserId || 'admin-master';
          setActiveEmployeeId(empId);
          saveStoredActiveEmployeeId(empId);
          if (authenticatedEmp) {
            setEmployees(prev => {
              const idx = prev.findIndex(e => e.id === authenticatedEmp.id);
              if (idx >= 0) {
                const updated = [...prev];
                updated[idx] = authenticatedEmp;
                return updated;
              }
              return [authenticatedEmp, ...prev];
            });
          }
          setAuthState(prev => ({ 
            ...prev, 
            isLocked: false, 
            currentUserId: empId,
            lastUnlockedAt: new Date().toISOString() 
          }));
          setShowSecurityModal(false);
          try {
            sessionStorage.removeItem('kfh_dismissed_low_stock_banner');
          } catch {}
          setShowLowStockBanner(true);
        }}
        deviceInfo={deviceInfo}
        onUpdateAuthState={setAuthState}
      />

      {/* 9. POS / New Sale Modal (F5 shortcut triggerable from anywhere) */}
      <NewSaleModal
        isOpen={showNewSaleModal}
        vendors={vendors}
        sales={sales}
        onClose={() => {
          setShowNewSaleModal(false);
          setEditingSaleForModal(null);
          setInitialSaleCustomerId(undefined);
          setInitialSaleCustomerName(undefined);
          setInitialSaleCustomerPhone(undefined);
          setInitialSaleNotes(undefined);
          setInitialSalePresets(undefined);
          setActiveDemandIdForSale(null);
        }}
        products={products}
        customers={customers}
        locations={locations}
        pricingSettings={pricingSettings}
        editingSale={editingSaleForModal}
        initialCustomerId={initialSaleCustomerId}
        initialCustomerName={initialSaleCustomerName}
        initialCustomerPhone={initialSaleCustomerPhone}
        initialNotes={initialSaleNotes}
        initialItems={initialSalePresets}
        onCompleteSale={handleCompleteSale}
      />

      {/* 10. Invoice Modal (View & Print) */}
      <InvoiceModal
        isOpen={showInvoiceModal}
        onClose={() => setShowInvoiceModal(false)}
        sale={activeSaleForInvoice}
        pricingSettings={pricingSettings}
        customers={customers}
        customerLedger={customerLedger}
        onRecordPayment={isActionAllowed(currentEmployee, 'canCreateSales') ? (sale) => {
          if (sale.isVendorSale && sale.vendorId) {
            handleOpenCashModal(sale.vendorId, null, undefined, 'cash_received', sale.id);
          } else {
            const sNameNorm = normalizeEntityName(sale.customerName);
            const cust = customers.find(c =>
              c.id === sale.customerId ||
              (sale.vendorId && c.linkedVendorId === sale.vendorId) ||
              (sNameNorm && normalizeEntityName(c.name) === sNameNorm)
            ) || (sale.customerId ? { id: sale.customerId, name: sale.customerName || 'Customer', totalPurchases: sale.totalAmount } as Customer : null);
            handleOpenCustomerPaymentModal(cust, sale.id);
          }
        } : undefined}
        onSavePdfEdits={(saleId, edits) => {
          const updatedSales = sales.map(s => s.id === saleId ? { ...s, pdfEdits: edits } : s);
          setSales(updatedSales);
          saveStoredSales(updatedSales);
          const client = getSupabaseClient();
          if (client) {
            syncSalesToSupabase(client, updatedSales).catch(console.error);
          }
          setActiveSaleForInvoice(updatedSales.find(s => s.id === saleId) || null);
        }}
      />

      {/* 11. Vendor Create / Edit Modal */}
      <VendorFormModal
        isOpen={showVendorFormModal}
        onClose={() => {
          setShowVendorFormModal(false);
          setEditingVendor(null);
        }}
        editingVendor={editingVendor}
        onSaveVendor={handleSaveVendor}
      />

      {/* 12. Cash / Payment Ledger Entry Modal */}
      <CashEntryModal
        isOpen={showCashModal}
        onClose={() => {
          setShowCashModal(false);
          setEditingLedgerEntry(null);
          setCashModalVendorId(undefined);
          setCashModalPurchaseId(undefined);
          setCashModalSaleId(undefined);
          setCashModalEntryType(undefined);
        }}
        vendors={vendors}
        sales={sales}
        purchases={purchases}
        selectedVendorId={cashModalVendorId}
        initialPurchaseId={cashModalPurchaseId}
        initialSaleId={cashModalSaleId}
        initialEntryType={cashModalEntryType}
        editingEntry={editingLedgerEntry}
        onSaveEntry={handleSaveCashEntry}
      />

      {/* 12b. Customer Payment / Khata Entry Modal */}
      <CustomerPaymentModal
        isOpen={showCustomerPaymentModal}
        onClose={() => {
          setShowCustomerPaymentModal(false);
          setEditingCustomerPaymentEntry(null);
          setCustomerPaymentCustomer(null);
          setCustomerPaymentSaleId(undefined);
        }}
        customers={customers}
        sales={sales}
        preselectedCustomer={customerPaymentCustomer}
        preselectedSaleId={customerPaymentSaleId}
        editingEntry={editingCustomerPaymentEntry}
        onSavePayment={handleSaveCustomerPayment}
      />

      {/* 13. Purchase Bill Modal */}
      <PurchaseFormModal
        isOpen={showPurchaseModal}
        onClose={() => {
          setShowPurchaseModal(false);
          setEditingPurchase(null);
          setPurchaseModalVendorId(undefined);
        }}
        vendors={vendors}
        sales={sales}
        selectedVendorId={purchaseModalVendorId}
        products={products}
        editingPurchase={editingPurchase}
        onSavePurchase={handleSavePurchase}
      />

      {/* 13b. Purchase Invoice / Bill View & Print Modal */}
      <PurchaseInvoiceModal
        isOpen={showPurchaseInvoiceModal}
        onClose={() => {
          setShowPurchaseInvoiceModal(false);
          setActivePurchaseForInvoice(null);
        }}
        purchase={activePurchaseForInvoice}
        vendor={vendors.find(v => v.id === activePurchaseForInvoice?.vendorId)}
        vendorReturns={vendorReturns}
        onRecordPayment={isActionAllowed(currentEmployee, 'canRecordVendorPayments') ? (purchase) => {
          handleOpenCashModal(purchase.vendorId, null, purchase.id);
        } : undefined}
      />

      {/* 14. Configure Linked Products to Vendor Modal */}
      {vendorForLinking && (
        <ConfigureLinkedProductsModal
          isOpen={showConfigureLinksModal}
          onClose={() => {
            setShowConfigureLinksModal(false);
            setVendorForLinking(null);
          }}
          vendor={vendorForLinking}
          allProducts={products}
          onSaveLinks={handleSaveLinkedProducts}
        />
      )}

      {/* 15. Customer Return Modal */}
      <CustomerReturnModal
        isOpen={showCustomerReturnModal}
        onClose={() => {
          setShowCustomerReturnModal(false);
          setEditingCustomerReturn(null);
          setInitialSaleForReturn(null);
        }}
        customers={customers}
        products={products}
        sales={sales}
        customerReturns={customerReturns}
        customerLedger={customerLedger}
        existingReturn={editingCustomerReturn}
        initialSale={initialSaleForReturn}
        onSaveReturn={handleSaveCustomerReturn}
      />

      {/* 16. Vendor Return Modal */}
      <VendorReturnModal
        isOpen={showVendorReturnModal}
        onClose={() => {
          setShowVendorReturnModal(false);
          setEditingVendorReturn(null);
        }}
        vendors={vendors}
        sales={sales}
        products={products}
        purchases={purchases}
        vendorReturns={vendorReturns}
        vendorLedger={ledgerEntries}
        existingReturn={editingVendorReturn}
        onSaveReturn={handleSaveVendorReturn}
      />

      {/* 17. Return Voucher / Credit/Debit Note Preview & Print Modal */}
      <ReturnVoucherModal
        isOpen={showReturnVoucherModal}
        onClose={() => {
          setShowReturnVoucherModal(false);
          setVoucherReturnDoc(null);
        }}
        returnDoc={voucherReturnDoc}
        type={voucherReturnType}
        customer={customers.find(c => c.id === (voucherReturnDoc as CustomerReturn)?.customerId)}
        vendor={vendors.find(v => v.id === (voucherReturnDoc as VendorReturn)?.vendorId)}
      />

      {/* 18. Product History Modal (Purchases, Sales, Returns Ledger) */}
      <ProductHistoryModal
        isOpen={showProductHistoryModal}
        onClose={() => {
          setShowProductHistoryModal(false);
          setProductForHistory(null);
        }}
        product={productForHistory}
        purchases={purchases}
        sales={sales}
        customerReturns={customerReturns}
        vendorReturns={vendorReturns}
        pricingSettings={pricingSettings}
        onViewSaleInvoice={(sale) => {
          setActiveSaleForInvoice(sale);
          setShowInvoiceModal(true);
        }}
        onViewPurchaseInvoice={(purchase) => {
          setActivePurchaseForInvoice(purchase);
          setShowPurchaseInvoiceModal(true);
        }}
      />

      {/* 19. Quotation Form Modal (7-Day Validity, No Stock Deducted) */}
      <QuotationFormModal
        isOpen={showQuotationFormModal}
        onClose={() => {
          setShowQuotationFormModal(false);
          setEditingQuotation(null);
        }}
        onSaveQuotation={handleSaveQuotation}
        editingQuotation={editingQuotation}
        products={products}
        customers={customers}
        pricingSettings={pricingSettings}
        quotationsList={quotations}
      />

      {/* 20. Quotation View Modal (Detailed Printable Estimate) */}
      <QuotationViewModal
        isOpen={showQuotationViewModal}
        onClose={() => {
          setShowQuotationViewModal(false);
          setViewingQuotation(null);
        }}
        quotation={viewingQuotation}
        onEdit={handleEditQuotation}
        onDelete={handleDeleteQuotation}
        onConvertToSale={handleConvertToSaleFromQuotation}
        onRenewValidity={handleRenewQuotationValidity}
      />

      {/* 21. Purchase Order Form Modal (Draft & Issued POs) */}
      <PurchaseOrderFormModal
        isOpen={showPOFormModal}
        onClose={() => {
          setShowPOFormModal(false);
          setEditingPOForModal(null);
          setPoModalVendorId(undefined);
        }}
        onSavePO={handleSavePO}
        editingPO={editingPOForModal}
        vendors={vendors}
        sales={sales}
        products={products}
        initialVendorId={poModalVendorId}
        purchaseOrdersList={purchaseOrders}
      />

      {/* 22. Purchase Order Cargo Receiving & Freight Allocation Modal */}
      <PurchaseOrderReceiveModal
        isOpen={showPOReceiveModal}
        onClose={() => {
          setShowPOReceiveModal(false);
          setActivePOForReceive(null);
        }}
        purchaseOrder={activePOForReceive}
        products={products}
        vendors={vendors}
        sales={sales}
        onProcessReceiving={handleProcessPOCargoReceiving}
      />

      {/* 23. Purchase Order / Goods Received Note View & Print Modal */}
      <PurchaseOrderViewModal
        isOpen={showPOViewModal}
        onClose={() => {
          setShowPOViewModal(false);
          setViewingPO(null);
        }}
        purchaseOrder={viewingPO}
        vendors={vendors}
        sales={sales}
        onEdit={handleOpenEditPO}
        onReceive={handleOpenReceiveCargo}
        onDelete={handleDeletePO}
      />

      {/* 24. Customer Demand / Backorder Request Form Modal */}
      <DemandFormModal
        isOpen={showDemandFormModal}
        onClose={() => {
          setShowDemandFormModal(false);
          setEditingDemand(null);
        }}
        onSave={(demandPayload) => handleSaveDemand(demandPayload as Demand)}
        existingDemand={editingDemand}
        products={products}
        customers={customers}
      />

      {/* 25. Staff Management & Granular RBAC Permissions Modal */}
      <StaffManagementModal
        isOpen={showStaffModal}
        onClose={() => setShowStaffModal(false)}
        employees={employees}
        onUpdateEmployees={(updated) => {
          setEmployees(updated);
          saveStoredEmployees(updated);
          const client = getSupabaseClient(supabaseConfig);
          if (client) {
            syncStaffAndDevicesToSupabase(client, updated, getStoredRegisteredDevices()).catch(err => {
              console.warn('Immediate employee sync error:', err);
            });
          }
        }}
        activeDeviceId={deviceInfo.deviceId}
        currentDeviceId={deviceInfo.deviceId}
        currentUserId={activeEmployeeId}
        deviceInfo={deviceInfo}
      />

      

      <StockBreachToast 
        breaches={stockBreaches} 
        onOpenCreatePO={(presets) => handleOpenCreatePO(undefined, presets)}
        onDismiss={(id) => setStockBreaches(prev => prev.filter(b => b.product.id !== id))}
      />
      
      {/* Keyboard Shortcut HUD Toast Notification */}
      {shortcutToast && (
        <div className="fixed bottom-6 right-6 z-50 pointer-events-none transition-all duration-300 animate-in fade-in slide-in-from-bottom-3">
          <div className="flex items-center gap-2.5 px-4 py-2.5 bg-slate-900/95 text-white rounded-2xl shadow-xl border border-slate-700/80 backdrop-blur-xs">
            <div className="w-6 h-6 rounded-lg bg-red-600/30 text-red-400 flex items-center justify-center font-bold text-xs border border-red-500/30">
              <Keyboard className="w-3.5 h-3.5" />
            </div>
            <div className="text-xs font-semibold">
              <span className="text-slate-300 font-normal">Shortcut activated: </span>
              <span className="text-white font-bold">{shortcutToast.title}</span>
            </div>
            <kbd className="px-2 py-0.5 text-[10px] font-mono font-bold bg-slate-800 text-red-400 border border-slate-600 rounded-md">
              {shortcutToast.shortcut}
            </kbd>
          </div>
        </div>
      )}

    </div>
  );
}
