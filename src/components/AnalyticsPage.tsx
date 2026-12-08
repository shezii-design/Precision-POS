import React, { useMemo, useState } from 'react';
import { Product, Sale, Purchase, Customer, ProductVelocityMetrics, InventoryVelocitySummary } from '../types';
import { 
  calculateSmartROP, 
  buildProductSalesMap, 
  calculateAllInventoryVelocity, 
  calculateInventoryVelocitySummary,
  SmartROPInsight 
} from '../services/analytics';
import { formatPKR, formatPKRShort } from '../services/pricing';
import {
  exportAnalyticsToExcel,
  exportInventoryVelocityToExcel,
  buildSalesByItemReport,
  buildSalesByCustomerReport,
  exportSalesByItemToExcel,
  exportSalesByItemToCSV,
  exportSalesByCustomerToExcel,
  exportSalesByCustomerToCSV,
  exportCombinedSalesReportToExcel,
} from '../services/excel';
import { calculateProductStockValue } from "../services/storage";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { 
  AlertTriangle, 
  PackageX, 
  TrendingUp, 
  Search, 
  Calendar, 
  ChevronRight, 
  Lightbulb, 
  ArrowRight, 
  Truck, 
  Sparkles, 
  Download,
  Flame,
  Zap,
  Clock,
  ShieldAlert,
  ArrowUpDown,
  Filter,
  CheckCircle2,
  Tag,
  MapPin,
  Box,
  Layers,
  RotateCcw,
  PackageCheck,
  FileSpreadsheet,
  Users,
  UserCheck,
  Package
} from 'lucide-react';
import { format, subDays, subMonths, isAfter, startOfMonth, endOfMonth } from 'date-fns';

interface AnalyticsPageProps {
  products: Product[];
  sales: Sale[];
  purchases: Purchase[];
  customers?: Customer[];
  velocityMap?: Map<string, ProductVelocityMetrics>;
  velocitySummary?: InventoryVelocitySummary;
  onOpenProductHistory: (product: Product) => void;
  onOpenCreatePO?: (presets: Array<{ productId: string, orderedQuantity: number }>) => void;
}

export type AnalyticsTab = 
  | 'fast_movers' 
  | 'steady_movers'
  | 'slow_movers' 
  | 'dead_stock' 
  | 'smart_rop' 
  | 'seasonality'
  | 'sales_export';

type ExportDatePreset = 'all_time' | 'today' | '7d' | '30d' | 'this_month' | 'custom';

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({
  products,
  sales,
  purchases,
  customers = [],
  velocityMap: propVelocityMap,
  velocitySummary: propVelocitySummary,
  onOpenProductHistory,
  onOpenCreatePO
}) => {
  const [activeTab, setActiveTab] = useState<AnalyticsTab>('fast_movers');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedItems, setSelectedItems] = useState<Record<string, number>>({});
  const [deadStockWindowFilter, setDeadStockWindowFilter] = useState<'all' | '180d' | 'never_sold'>('all');

  // Sales Data Export State (By Item & By Customer / Walk-in)
  const [exportSubMode, setExportSubMode] = useState<'by_item' | 'by_customer'>('by_item');
  const [exportDatePreset, setExportDatePreset] = useState<ExportDatePreset>('all_time');
  const [exportStartDate, setExportStartDate] = useState('');
  const [exportEndDate, setExportEndDate] = useState('');
  const [selectedExportProductId, setSelectedExportProductId] = useState<string>('all');
  const [includeZeroSalesItems, setIncludeZeroSalesItems] = useState<boolean>(true);
  const [exportCustomerType, setExportCustomerType] = useState<'all' | 'saved' | 'walkin' | 'vendor'>('all');
  const [selectedExportCustomerKey, setSelectedExportCustomerKey] = useState<string>('all');

  // Compute velocity metrics if not passed from parent
  const velocityMap = useMemo(() => {
    return propVelocityMap || calculateAllInventoryVelocity(products, sales);
  }, [propVelocityMap, products, sales]);

  const velocitySummary = useMemo(() => {
    return propVelocitySummary || calculateInventoryVelocitySummary(products, velocityMap);
  }, [propVelocitySummary, products, velocityMap]);

  const toggleSelection = (productId: string, qty: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedItems(prev => {
      const next = { ...prev };
      if (next[productId]) {
        delete next[productId];
      } else {
        next[productId] = qty;
      }
      return next;
    });
  };

  const handleSelectAllInTab = (itemsToSelect: Array<{ id: string; qty: number }>) => {
    setSelectedItems(prev => {
      const allSelected = itemsToSelect.every(it => prev[it.id]);
      if (allSelected) {
        const next = { ...prev };
        itemsToSelect.forEach(it => delete next[it.id]);
        return next;
      } else {
        const next = { ...prev };
        itemsToSelect.forEach(it => {
          next[it.id] = it.qty;
        });
        return next;
      }
    });
  };

  const handleCreatePO = () => {
    if (onOpenCreatePO) {
      const presets = Object.entries(selectedItems).map(([productId, orderedQuantity]) => ({ productId, orderedQuantity }));
      onOpenCreatePO(presets);
      setSelectedItems({});
    }
  };

  // 1. Seasonality Data (Overall Sales per Month for last 12 months)
  const seasonalityData = useMemo(() => {
    const data: any[] = [];
    for (let i = 11; i >= 0; i--) {
      const monthStart = startOfMonth(subMonths(new Date(), i));
      const monthEnd = endOfMonth(monthStart);
      
      const monthlySales = sales.filter(s => {
        const d = new Date(s.date || new Date());
        return d >= monthStart && d <= monthEnd;
      });

      const revenue = monthlySales.reduce((sum, s) => sum + (s.netAmount !== undefined ? s.netAmount : (s.totalAmount || 0)), 0);
      const units = monthlySales.reduce((sum, s) => sum + (s.items || []).reduce((acc, it) => acc + (it.netQuantity !== undefined ? it.netQuantity : (it.quantity || 1)), 0), 0);

      data.push({
        month: format(monthStart, 'MMM yyyy'),
        revenue,
        units
      });
    }
    return data;
  }, [sales]);

  // 2. Fast-Selling Movers List (Last sale within 30d & >= 3 sales in 90d)
  const fastMovers = useMemo(() => {
    return products
      .map(p => ({
        product: p,
        metrics: velocityMap.get(p.id)!
      }))
      .filter(item => item.metrics && item.metrics.velocityTier === 'fast')
      .sort((a, b) => {
        if (a.metrics.isStockoutRisk && !b.metrics.isStockoutRisk) return -1;
        if (!a.metrics.isStockoutRisk && b.metrics.isStockoutRisk) return 1;
        if ((b.metrics.salesCountLast90Days || 0) !== (a.metrics.salesCountLast90Days || 0)) {
          return (b.metrics.salesCountLast90Days || 0) - (a.metrics.salesCountLast90Days || 0);
        }
        return (b.metrics.unitsLast30Days || 0) - (a.metrics.unitsLast30Days || 0);
      });
  }, [products, velocityMap]);

  // 2b. Steady Movers List (Sold in last 90d, doesn't meet Fast rule)
  const steadyMovers = useMemo(() => {
    return products
      .map(p => ({
        product: p,
        metrics: velocityMap.get(p.id)!
      }))
      .filter(item => item.metrics && item.metrics.velocityTier === 'moderate')
      .sort((a, b) => {
        const dA = a.metrics.daysSinceLastSale ?? 999;
        const dB = b.metrics.daysSinceLastSale ?? 999;
        if (dA !== dB) return dA - dB;
        return (b.metrics.totalRevenue || 0) - (a.metrics.totalRevenue || 0);
      });
  }, [products, velocityMap]);

  // 3. Dead Stock List (No sale in 180+ days, or never sold since stocked)
  const deadStockItems = useMemo(() => {
    return products
      .map(p => ({
        product: p,
        metrics: velocityMap.get(p.id)!
      }))
      .filter(item => {
        if (!item.metrics || item.metrics.velocityTier !== 'dead') return false;

        if (deadStockWindowFilter === 'never_sold') {
          return item.metrics.daysSinceLastSale === null;
        }
        if (deadStockWindowFilter === '180d') {
          return item.metrics.daysSinceLastSale !== null && item.metrics.daysSinceLastSale > 180;
        }
        return true;
      })
      .sort((a, b) => (b.metrics.tiedUpCapital || 0) - (a.metrics.tiedUpCapital || 0));
  }, [products, velocityMap, deadStockWindowFilter]);

  // 4. Slow-Moving Stock List (Last sale 91–180 days ago)
  const slowMovers = useMemo(() => {
    return products
      .map(p => ({
        product: p,
        metrics: velocityMap.get(p.id)!
      }))
      .filter(item => item.metrics && item.metrics.velocityTier === 'slow')
      .sort((a, b) => (b.metrics.tiedUpCapital || 0) - (a.metrics.tiedUpCapital || 0));
  }, [products, velocityMap]);

  // 5. Smart Reorder Point (ROP) Insights
  const smartReorderInsights = useMemo(() => {
    const insights: Array<SmartROPInsight & { type: 'increase' | 'decrease' }> = [];
    const salesMap = buildProductSalesMap(sales);
    
    for (const p of products) {
      const insight = calculateSmartROP(p, salesMap);
      if (insight) {
        insights.push({
          ...insight,
          type: insight.suggestedROP > 15 ? 'increase' : 'decrease'
        });
      }
    }
    return insights.sort((a, b) => b.suggestedROP - a.suggestedROP);
  }, [products, sales]);

  // Text filtering across active tabs
  const filteredFastMovers = useMemo(() => {
    if (!searchTerm.trim()) return fastMovers;
    const q = searchTerm.toLowerCase();
    return fastMovers.filter(i => 
      (i.product.name && i.product.name.toLowerCase().includes(q)) || 
      (i.product.internalId && i.product.internalId.toLowerCase().includes(q)) ||
      (i.product.brandName && i.product.brandName.toLowerCase().includes(q))
    );
  }, [fastMovers, searchTerm]);

  const filteredSteadyMovers = useMemo(() => {
    if (!searchTerm.trim()) return steadyMovers;
    const q = searchTerm.toLowerCase();
    return steadyMovers.filter(i => 
      (i.product.name && i.product.name.toLowerCase().includes(q)) || 
      (i.product.internalId && i.product.internalId.toLowerCase().includes(q)) ||
      (i.product.brandName && i.product.brandName.toLowerCase().includes(q))
    );
  }, [steadyMovers, searchTerm]);

  const filteredDeadStock = useMemo(() => {
    if (!searchTerm.trim()) return deadStockItems;
    const q = searchTerm.toLowerCase();
    return deadStockItems.filter(i => 
      (i.product.name && i.product.name.toLowerCase().includes(q)) || 
      (i.product.internalId && i.product.internalId.toLowerCase().includes(q)) ||
      (i.product.brandName && i.product.brandName.toLowerCase().includes(q)) ||
      (i.product.cabinNumber && i.product.cabinNumber.toLowerCase().includes(q))
    );
  }, [deadStockItems, searchTerm]);

  const filteredSlowMovers = useMemo(() => {
    if (!searchTerm.trim()) return slowMovers;
    const q = searchTerm.toLowerCase();
    return slowMovers.filter(i => 
      (i.product.name && i.product.name.toLowerCase().includes(q)) || 
      (i.product.internalId && i.product.internalId.toLowerCase().includes(q)) ||
      (i.product.brandName && i.product.brandName.toLowerCase().includes(q))
    );
  }, [slowMovers, searchTerm]);

  const filteredSmartInsights = useMemo(() => {
    if (!searchTerm.trim()) return smartReorderInsights;
    const q = searchTerm.toLowerCase();
    return smartReorderInsights.filter(i => 
      (i.product.name && i.product.name.toLowerCase().includes(q)) || 
      (i.product.internalId && i.product.internalId.toLowerCase().includes(q))
    );
  }, [smartReorderInsights, searchTerm]);

  // 6. Sales Export Calculations (By Item & By Customer / Walk-in)
  const resolvedExportDates = useMemo(() => {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    if (exportDatePreset === 'all_time') return { startDate: undefined, endDate: undefined };
    if (exportDatePreset === 'today') return { startDate: todayStr, endDate: todayStr };
    if (exportDatePreset === '7d') return { startDate: format(subDays(new Date(), 6), 'yyyy-MM-dd'), endDate: todayStr };
    if (exportDatePreset === '30d') return { startDate: format(subDays(new Date(), 29), 'yyyy-MM-dd'), endDate: todayStr };
    if (exportDatePreset === 'this_month') return { startDate: format(startOfMonth(new Date()), 'yyyy-MM-dd'), endDate: todayStr };
    return {
      startDate: exportStartDate || undefined,
      endDate: exportEndDate || undefined,
    };
  }, [exportDatePreset, exportStartDate, exportEndDate]);

  const itemDropdownOptions = useMemo(() => {
    const baseReport = buildSalesByItemReport(products, sales, customers, {
      startDate: resolvedExportDates.startDate,
      endDate: resolvedExportDates.endDate,
      includeZeroSalesItems: true,
    });
    return [...baseReport.rows].sort((a, b) => a.productName.localeCompare(b.productName));
  }, [products, sales, customers, resolvedExportDates]);

  const customerDropdownOptions = useMemo(() => {
    const baseReport = buildSalesByCustomerReport(sales, customers, {
      startDate: resolvedExportDates.startDate,
      endDate: resolvedExportDates.endDate,
      customerTypeFilter: exportCustomerType,
    });
    return [...baseReport.rows].sort((a, b) => a.customerName.localeCompare(b.customerName));
  }, [sales, customers, resolvedExportDates, exportCustomerType]);

  const salesExportItemOptions = useMemo(() => ({
    startDate: resolvedExportDates.startDate,
    endDate: resolvedExportDates.endDate,
    searchQuery: searchTerm,
    selectedProductId: selectedExportProductId,
    includeZeroSalesItems,
  }), [resolvedExportDates, searchTerm, selectedExportProductId, includeZeroSalesItems]);

  const salesExportCustomerOptions = useMemo(() => ({
    startDate: resolvedExportDates.startDate,
    endDate: resolvedExportDates.endDate,
    searchQuery: searchTerm,
    customerTypeFilter: exportCustomerType,
    selectedCustomerKey: selectedExportCustomerKey,
  }), [resolvedExportDates, searchTerm, exportCustomerType, selectedExportCustomerKey]);

  const salesByItemReport = useMemo(() => {
    return buildSalesByItemReport(products, sales, customers, salesExportItemOptions);
  }, [products, sales, customers, salesExportItemOptions]);

  const salesByCustomerReport = useMemo(() => {
    return buildSalesByCustomerReport(sales, customers, salesExportCustomerOptions);
  }, [sales, customers, salesExportCustomerOptions]);

  const productByIdMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      {/* Top Header & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
              SALES VELOCITY & INVENTORY INTELLIGENCE
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight mt-1 flex items-center gap-2">
            <span>Inventory Movement & Sales Tracking</span>
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time classification into Fast Movers, Steady Turners, Slow Moving, and Dormant Dead Stock with locked capital auditing.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="relative w-64 sm:w-72">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={activeTab === 'sales_export' ? 'Filter item, customer, walk-in...' : 'Filter part name, ID, brand...'}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-white border border-slate-300 rounded-xl text-sm font-semibold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 shadow-2xs"
            />
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('sales_export')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl font-bold text-xs sm:text-sm shadow-xs transition-all cursor-pointer border ${
              activeTab === 'sales_export'
                ? 'bg-sky-700 text-white border-sky-700'
                : 'bg-sky-50 hover:bg-sky-100 text-sky-900 border-sky-200'
            }`}
            title="Export Sales Data by Item and by Customer / Walk-in Name"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Sales Exports</span>
          </button>

          <button
            onClick={() => exportInventoryVelocityToExcel(products, velocityMap)}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs sm:text-sm shadow-xs transition-all cursor-pointer"
            title="Download full Velocity & Dead Stock Excel audit file"
          >
            <Download className="w-4 h-4" />
            <span>Export Velocity Excel</span>
          </button>
        </div>
      </div>

      {/* Floating Batch Actions Bar when items are selected */}
      {Object.keys(selectedItems).length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 animate-in slide-in-from-bottom-5">
          <div className="bg-slate-900 text-white px-5 sm:px-6 py-3 rounded-full shadow-2xl flex items-center gap-4 border border-slate-700">
            <div className="font-bold text-sm">
              <span className="text-emerald-400 font-black">{Object.keys(selectedItems).length}</span> items selected
            </div>
            <div className="w-px h-6 bg-slate-700"></div>
            <button
              onClick={handleCreatePO}
              className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 px-4 py-1.5 rounded-full font-black text-xs sm:text-sm transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Truck className="w-4 h-4" />
              <span>Create Purchase Order</span>
            </button>
            <button
              onClick={() => setSelectedItems({})}
              className="text-xs text-slate-400 hover:text-white font-semibold cursor-pointer underline"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* EXECUTIVE KPI METRIC CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Fast Movers */}
        <div 
          onClick={() => setActiveTab('fast_movers')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
            activeTab === 'fast_movers'
              ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-500/30 shadow-sm'
              : 'bg-white border-slate-200 hover:border-emerald-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-emerald-800 uppercase tracking-wide flex items-center gap-1">
              <Flame className="w-4 h-4 text-emerald-600 fill-emerald-600" /> Fast Selling
            </span>
            <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-emerald-100 text-emerald-900 border border-emerald-200">
              {velocitySummary.fastMoversCount} items
            </span>
          </div>
          <div className="mt-3">
            <div className="text-2xl sm:text-3xl font-black text-slate-900">
              {velocitySummary.fastMoversUnits30d} <span className="text-xs font-semibold text-slate-500">units/30d</span>
            </div>
            <div className="text-xs font-bold text-emerald-700 mt-1 truncate">
              ₨ {formatPKR(velocitySummary.fastMoversRevenue30d)} (30d revenue)
            </div>
            {velocitySummary.stockoutRiskCount > 0 ? (
              <div className="mt-2 text-[10px] font-black text-rose-700 bg-rose-100 px-2 py-0.5 rounded border border-rose-200 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                {velocitySummary.stockoutRiskCount} at Stockout Danger!
              </div>
            ) : (
              <div className="mt-2 text-[10px] font-semibold text-emerald-700 bg-emerald-100/70 px-2 py-0.5 rounded border border-emerald-200">
                Sale &le;30d &amp; 3+ sales in 90d
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Steady Turners */}
        <div 
          onClick={() => setActiveTab('steady_movers')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
            activeTab === 'steady_movers'
              ? 'bg-blue-50 border-blue-400 ring-2 ring-blue-500/30 shadow-sm'
              : 'bg-white border-slate-200 hover:border-blue-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-blue-800 uppercase tracking-wide flex items-center gap-1">
              <Zap className="w-4 h-4 text-blue-600" /> Steady Movers
            </span>
            <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-blue-100 text-blue-900 border border-blue-200">
              {velocitySummary.moderateCount} items
            </span>
          </div>
          <div className="mt-3">
            <div className="text-xl sm:text-2xl font-black text-slate-800">
              Steady Turnover
            </div>
            <div className="text-xs text-slate-500 font-semibold mt-1">
              Active within last 90 days
            </div>
            <div className="mt-2 text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
              Sold in 90d (under Fast rule)
            </div>
          </div>
        </div>

        {/* Card 3: Slow Moving */}
        <div 
          onClick={() => setActiveTab('slow_movers')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
            activeTab === 'slow_movers'
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-500/30 shadow-sm'
              : 'bg-white border-slate-200 hover:border-amber-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-amber-900 uppercase tracking-wide flex items-center gap-1">
              <Clock className="w-4 h-4 text-amber-600" /> Slow Moving
            </span>
            <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-amber-100 text-amber-900 border border-amber-200">
              {velocitySummary.slowMoversCount} items
            </span>
          </div>
          <div className="mt-3">
            <div className="text-xl sm:text-2xl font-black text-amber-900 font-mono truncate">
              ₨ {formatPKRShort(velocitySummary.slowMoversTiedUpCapital)}
            </div>
            <div className="text-xs text-slate-500 font-semibold mt-1">
              At-risk tied capital
            </div>
            <div className="mt-2 text-[10px] font-semibold text-amber-800 bg-amber-100/80 px-2 py-0.5 rounded border border-amber-200">
              Last sale 91–180 days ago
            </div>
          </div>
        </div>

        {/* Card 4: Dead Stock Audit */}
        <div 
          onClick={() => setActiveTab('dead_stock')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between ${
            activeTab === 'dead_stock'
              ? 'bg-purple-50 border-purple-400 ring-2 ring-purple-500/30 shadow-sm'
              : 'bg-white border-slate-200 hover:border-purple-300 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-black text-purple-900 uppercase tracking-wide flex items-center gap-1">
              <PackageX className="w-4 h-4 text-purple-600" /> Dead Stock
            </span>
            <span className="px-2 py-0.5 rounded-full text-xs font-mono font-black bg-purple-100 text-purple-900 border border-purple-300">
              {velocitySummary.deadStockCount} items
            </span>
          </div>
          <div className="mt-3">
            <div className="text-xl sm:text-2xl font-black text-rose-700 font-mono truncate">
              ₨ {formatPKRShort(velocitySummary.deadStockTiedUpCapital)}
            </div>
            <div className="text-xs text-purple-900 font-bold mt-1">
              Locked Idle Working Capital
            </div>
            <div className="mt-2 text-[10px] font-black text-purple-800 bg-purple-100 px-2 py-0.5 rounded border border-purple-200">
              180+ days no sale or never sold
            </div>
          </div>
        </div>
      </div>

      {/* NAVIGATION TABS BAR */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-1 flex-wrap">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl border border-slate-200 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('fast_movers')}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'fast_movers'
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Flame className="w-4 h-4 text-emerald-600 fill-emerald-600" />
            <span>Fast Movers ({fastMovers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('steady_movers')}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'steady_movers'
                ? 'bg-white text-blue-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Zap className="w-4 h-4 text-blue-600" />
            <span>Steady Movers ({steadyMovers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('slow_movers')}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'slow_movers'
                ? 'bg-white text-amber-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock className="w-4 h-4 text-amber-600" />
            <span>Slow Moving ({slowMovers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('dead_stock')}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'dead_stock'
                ? 'bg-white text-purple-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <PackageX className="w-4 h-4 text-purple-600" />
            <span>Dead Stock ({deadStockItems.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('smart_rop')}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'smart_rop'
                ? 'bg-white text-indigo-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Lightbulb className="w-4 h-4 text-indigo-600" />
            <span>Smart ROP & EOQ ({smartReorderInsights.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('seasonality')}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'seasonality'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calendar className="w-4 h-4 text-slate-600" />
            <span>12-Month Sales Chart</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('sales_export')}
            className={`px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
              activeTab === 'sales_export'
                ? 'bg-white text-sky-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 text-sky-600" />
            <span>Sales Data Export</span>
          </button>
        </div>

        <div className="text-xs text-slate-500 font-semibold">
          {activeTab === 'sales_export'
            ? exportSubMode === 'by_item'
              ? `Showing ${salesByItemReport.rows.length} items (${salesByItemReport.totals.soldItemCount} with sales)`
              : `Showing ${salesByCustomerReport.rows.length} customers & walk-ins`
            : activeTab === 'seasonality'
            ? 'Showing 12 months'
            : `Showing ${
                activeTab === 'fast_movers'
                  ? filteredFastMovers.length
                  : activeTab === 'steady_movers'
                  ? filteredSteadyMovers.length
                  : activeTab === 'dead_stock'
                  ? filteredDeadStock.length
                  : activeTab === 'slow_movers'
                  ? filteredSlowMovers.length
                  : filteredSmartInsights.length
              } items`}
        </div>
      </div>

      {/* TAB CONTENT 1: FAST-SELLING CHAMPIONS */}
      {activeTab === 'fast_movers' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Flame className="w-5 h-5 text-emerald-600 fill-emerald-600" />
                <span>Fast-Moving Revenue Champions</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Items with their last sale within the last 30 days and at least 3 sales in the last 90 days.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const items = filteredFastMovers.map(i => ({
                    id: i.product.id,
                    qty: i.product.minStockAlert || 10
                  }));
                  handleSelectAllInTab(items);
                }}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
              >
                {filteredFastMovers.every(i => selectedItems[i.product.id]) ? 'Deselect All' : 'Select All Fast Movers'}
              </button>
            </div>
          </div>

          {filteredFastMovers.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-sm font-semibold">
              No fast-selling items match your search. Make more sales invoices to build velocity tracking!
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[850px]">
                <thead className="bg-slate-50 text-slate-700 text-xs font-black uppercase tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-3 w-10">
                      <span className="sr-only">Select</span>
                    </th>
                    <th className="py-3 px-3">Part Name & ID</th>
                    <th className="py-3 px-3">Brand & Type</th>
                    <th className="py-3 px-3">Current Stock</th>
                    <th className="py-3 px-3 text-emerald-800">30d Sales</th>
                    <th className="py-3 px-3 text-emerald-800">30d Revenue</th>
                    <th className="py-3 px-3">ADS Rate</th>
                    <th className="py-3 px-3">Days of Cover</th>
                    <th className="py-3 px-3">Stockout Risk</th>
                    <th className="py-3 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {filteredFastMovers.map(({ product: p, metrics: m }) => {
                    const isSelected = !!selectedItems[p.id];
                    const isRisk = m.isStockoutRisk;

                    return (
                      <tr 
                        key={p.id}
                        onClick={() => onOpenProductHistory(p)}
                        className={`hover:bg-slate-50/80 transition-colors cursor-pointer ${
                          isRisk ? 'bg-rose-50/40' : ''
                        }`}
                      >
                        <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onClick={(e) => toggleSelection(p.id, p.minStockAlert || 10, e)}
                            onChange={() => {}}
                            className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-black text-slate-900">{p.name}</div>
                          <div className="text-xs font-mono font-bold text-slate-500">{p.internalId}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-xs font-bold text-slate-700">{p.brandName}</div>
                          <div className="text-[11px] text-slate-500">{p.typeName}</div>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-flex px-2 py-0.5 rounded-md font-mono font-black text-xs ${
                            (p.stockQuantity || 0) <= (p.minStockAlert || 5)
                              ? 'bg-rose-100 text-rose-800 border border-rose-200'
                              : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}>
                            {p.stockQuantity} {p.unit}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-black text-emerald-700">{m.unitsLast30Days} pcs</div>
                          <div className="text-[11px] font-semibold text-slate-500">
                            {m.salesCountLast90Days} sales/90d • {m.daysSinceLastSale}d ago
                          </div>
                        </td>
                        <td className="py-3 px-3 font-bold text-slate-800 font-mono">
                          {formatPKR(m.revenueLast30Days)}
                        </td>
                        <td className="py-3 px-3 text-xs font-semibold text-slate-600 font-mono">
                          {m.dailySalesRate} pcs/day
                        </td>
                        <td className="py-3 px-3">
                          <span className={`text-xs font-extrabold ${
                            m.stockDaysOfCover <= 14 ? 'text-rose-600' : 'text-slate-700'
                          }`}>
                            {(p.stockQuantity || 0) <= 0 ? '0 (Out)' : m.stockDaysOfCover < 1000 ? `~${Math.round(m.stockDaysOfCover)} days` : 'Adequate'}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          {isRisk ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-black text-rose-800 bg-rose-100 px-2 py-0.5 rounded-full border border-rose-300 animate-pulse">
                              <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                              {(p.stockQuantity || 0) <= 0 ? 'Out of Stock' : 'Critical (<14d)'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                              Healthy Buffer
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenCreatePO) {
                                onOpenCreatePO([{ productId: p.id, orderedQuantity: p.minStockAlert || 10 }]);
                              }
                            }}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer inline-flex items-center gap-1"
                          >
                            <Truck className="w-3 h-3" />
                            <span>Reorder</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT 1B: STEADY MOVERS */}
      {activeTab === 'steady_movers' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Zap className="w-5 h-5 text-blue-600" />
                <span>Steady-Moving Inventory</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Items sold within the last 90 days that do not meet the Fast Moving threshold (either &lt; 3 sales in 90 days or last sale 31–90 days ago).
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const items = filteredSteadyMovers.map(i => ({
                    id: i.product.id,
                    qty: i.product.minStockAlert || 10
                  }));
                  handleSelectAllInTab(items);
                }}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
              >
                {filteredSteadyMovers.length > 0 && filteredSteadyMovers.every(i => selectedItems[i.product.id])
                  ? 'Deselect All'
                  : 'Select All Steady Movers'}
              </button>
            </div>
          </div>

          {filteredSteadyMovers.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-sm font-semibold">
              No steady-moving items found for this filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[850px]">
                <thead className="bg-blue-50/70 text-blue-950 text-xs font-black uppercase tracking-wider border-b border-blue-100">
                  <tr>
                    <th className="py-3 px-3 w-10">
                      <span className="sr-only">Select</span>
                    </th>
                    <th className="py-3 px-3">Part Name &amp; ID</th>
                    <th className="py-3 px-3">Brand &amp; Type</th>
                    <th className="py-3 px-3">Current Stock</th>
                    <th className="py-3 px-3 text-blue-900">90d Sales (Count / Units)</th>
                    <th className="py-3 px-3">Last Sold</th>
                    <th className="py-3 px-3">Reason</th>
                    <th className="py-3 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {filteredSteadyMovers.map(({ product: p, metrics: m }) => {
                    const isSelected = !!selectedItems[p.id];
                    const reasonBadge =
                      m.daysSinceLastSale !== null && m.daysSinceLastSale <= 30
                        ? `${m.salesCountLast90Days} sale(s) in 90d (<3 for Fast)`
                        : `Last sale ${m.daysSinceLastSale}d ago (31–90d)`;

                    return (
                      <tr
                        key={p.id}
                        onClick={() => onOpenProductHistory(p)}
                        className="hover:bg-blue-50/30 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onClick={(e) => toggleSelection(p.id, p.minStockAlert || 10, e)}
                            onChange={() => {}}
                            className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-black text-slate-900">{p.name}</div>
                          <div className="text-xs font-mono font-bold text-slate-500">{p.internalId}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-xs font-bold text-slate-700">{p.brandName}</div>
                          <div className="text-[11px] text-slate-500">{p.typeName}</div>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-flex px-2 py-0.5 rounded-md font-mono font-black text-xs ${
                            (p.stockQuantity || 0) <= 0
                              ? 'bg-rose-100 text-rose-800 border border-rose-200'
                              : 'bg-blue-100 text-blue-800 border border-blue-200'
                          }`}>
                            {p.stockQuantity} {p.unit}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-bold text-blue-800 font-mono">
                          {m.salesCountLast90Days} sales • {m.unitsLast90Days} {p.unit}
                        </td>
                        <td className="py-3 px-3 text-xs font-bold text-slate-700">
                          {m.daysSinceLastSale !== null ? `${m.daysSinceLastSale} days ago` : '—'}
                        </td>
                        <td className="py-3 px-3">
                          <span className="inline-flex px-2 py-0.5 rounded-md text-xs font-semibold bg-blue-50 text-blue-900 border border-blue-200">
                            {reasonBadge}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenCreatePO) {
                                onOpenCreatePO([{ productId: p.id, orderedQuantity: p.minStockAlert || 10 }]);
                              }
                            }}
                            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer inline-flex items-center gap-1"
                          >
                            <Truck className="w-3 h-3" />
                            <span>Reorder</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT 2: DEAD STOCK AUDIT & LIQUIDATION DESK */}
      {activeTab === 'dead_stock' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <PackageX className="w-5 h-5 text-purple-600" />
                <h3 className="text-base font-black text-slate-900">
                  Dead Stock Liquidation &amp; Working Capital Recovery Desk
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Items with no sales in 180+ days, or never sold since stocked. Sorted by highest tied-up idle capital first.
              </p>
            </div>

            {/* Dormancy Window Filter Pills */}
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-bold overflow-x-auto">
              <button
                type="button"
                onClick={() => setDeadStockWindowFilter('all')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  deadStockWindowFilter === 'all' ? 'bg-white text-purple-900 shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Dead ({deadStockItems.length})
              </button>
              <button
                type="button"
                onClick={() => setDeadStockWindowFilter('180d')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  deadStockWindowFilter === '180d' ? 'bg-white text-purple-900 shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                180+ Days No Sale
              </button>
              <button
                type="button"
                onClick={() => setDeadStockWindowFilter('never_sold')}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  deadStockWindowFilter === 'never_sold' ? 'bg-white text-purple-900 shadow-xs font-black' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Never Sold
              </button>
            </div>
          </div>

          {filteredDeadStock.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-sm font-semibold">
              🎉 No dead stock found for this criteria! All inventory is moving actively.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[850px]">
                <thead className="bg-purple-50/60 text-purple-950 text-xs font-black uppercase tracking-wider border-b border-purple-100">
                  <tr>
                    <th className="py-3 px-3">Part Name & ID</th>
                    <th className="py-3 px-3">Brand & Category</th>
                    <th className="py-3 px-3">Location & Cabin</th>
                    <th className="py-3 px-3">Dead Qty</th>
                    <th className="py-3 px-3">Cost Rate</th>
                    <th className="py-3 px-3 text-purple-900 font-black">Tied-Up Capital (₨)</th>
                    <th className="py-3 px-3">Days Inactive</th>
                    <th className="py-3 px-3">Recommended Recovery Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {filteredDeadStock.map(({ product: p, metrics: m }) => {
                    const daysInactive = m.daysSinceLastSale !== null ? `${m.daysSinceLastSale} days` : 'Never Sold';

                    return (
                      <tr 
                        key={p.id}
                        onClick={() => onOpenProductHistory(p)}
                        className="hover:bg-purple-50/30 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-3">
                          <div className="font-black text-slate-900">{p.name}</div>
                          <div className="text-xs font-mono font-bold text-slate-500">{p.internalId}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-xs font-bold text-slate-700">{p.brandName}</div>
                          <div className="text-[11px] text-slate-500">{p.typeName}</div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700">
                          <div className="flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-red-500 shrink-0" />
                            <span>{p.locationName}</span>
                          </div>
                          {p.cabinNumber && (
                            <div className="text-[11px] font-mono text-slate-500 ml-4.5">
                              Cabin: {p.cabinNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono font-black text-slate-800">
                          {p.stockQuantity} {p.unit}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-slate-700">
                          {formatPKR(p.costPrice)}
                        </td>
                        <td className="py-3 px-3 font-mono font-black text-rose-700 text-sm">
                          {formatPKR(m.tiedUpCapital)}
                        </td>
                        <td className="py-3 px-3">
                          <span className="inline-flex px-2 py-0.5 rounded-md text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {daysInactive}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-xs font-semibold text-purple-900 bg-purple-50 border border-purple-200/80 p-1.5 rounded-lg max-w-[240px]">
                            {m.recommendation}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT 3: SLOW-MOVING WATCHLIST */}
      {activeTab === 'slow_movers' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-600" />
                <h3 className="text-base font-black text-slate-900">
                  Slow-Moving Inventory Watchlist
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Items whose last sale occurred 91–180 days ago. Risk of moving into Dead Stock if no new sale happens soon.
              </p>
            </div>

            <div className="text-xs font-bold text-amber-800 bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-200">
              Total Capital: ₨ {formatPKR(velocitySummary.slowMoversTiedUpCapital)}
            </div>
          </div>

          {filteredSlowMovers.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-sm font-semibold">
              No slow-moving items detected! Your inventory coverage is balanced.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[850px]">
                <thead className="bg-amber-50/60 text-amber-950 text-xs font-black uppercase tracking-wider border-b border-amber-100">
                  <tr>
                    <th className="py-3 px-3">Part Name & ID</th>
                    <th className="py-3 px-3">Brand & Category</th>
                    <th className="py-3 px-3">Current Stock</th>
                    <th className="py-3 px-3">Stock Days of Cover</th>
                    <th className="py-3 px-3 text-amber-900 font-black">Capital Tied (₨)</th>
                    <th className="py-3 px-3">Last Sold</th>
                    <th className="py-3 px-3">Procurement Advisory</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {filteredSlowMovers.map(({ product: p, metrics: m }) => (
                    <tr 
                      key={p.id}
                      onClick={() => onOpenProductHistory(p)}
                      className="hover:bg-amber-50/30 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-3">
                        <div className="font-black text-slate-900">{p.name}</div>
                        <div className="text-xs font-mono font-bold text-slate-500">{p.internalId}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-xs font-bold text-slate-700">{p.brandName}</div>
                        <div className="text-[11px] text-slate-500">{p.typeName}</div>
                      </td>
                      <td className="py-3 px-3 font-mono font-black text-slate-800">
                        {p.stockQuantity} {p.unit}
                      </td>
                      <td className="py-3 px-3 font-bold text-amber-900">
                        {m.stockDaysOfCover < 1000 ? `~${Math.round(m.stockDaysOfCover)} days cover` : 'Over 1 year'}
                      </td>
                      <td className="py-3 px-3 font-mono font-bold text-slate-800">
                        {formatPKR(m.tiedUpCapital)}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        {m.daysSinceLastSale ? `${m.daysSinceLastSale} days ago` : 'Rare'}
                      </td>
                      <td className="py-3 px-3">
                        <span className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 px-2 py-1 rounded-md block max-w-[260px]">
                          {m.recommendation}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT 4: SMART ROP & EOQ INSIGHTS */}
      {activeTab === 'smart_rop' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-4 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <Lightbulb className="w-5 h-5 text-indigo-600" />
                <h3 className="text-base font-black text-slate-900">
                  AI Smart Reorder Points (ROP) & Economic Order Quantities (EOQ)
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Statistical reorder thresholds dynamically adjusted based on 90-day demand run rate, lead time, and seasonal trends.
              </p>
            </div>

            <button
              onClick={() => exportAnalyticsToExcel(products, sales)}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export ROP Excel</span>
            </button>
          </div>

          {filteredSmartInsights.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-sm font-semibold">
              All reorder thresholds are currently calibrated optimally!
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredSmartInsights.map(insight => (
                <div 
                  key={insight.product.id}
                  onClick={() => onOpenProductHistory(insight.product)}
                  className="p-4 rounded-2xl border border-slate-200 hover:border-indigo-300 hover:shadow-xs transition-all cursor-pointer bg-slate-50/50 flex flex-col justify-between space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="font-black text-slate-900 truncate" title={insight.product.name}>
                        {insight.product.name}
                      </div>
                      <div className="text-xs font-mono font-bold text-slate-500">
                        {insight.product.internalId} • {insight.product.brandName}
                      </div>
                    </div>

                    <input 
                      type="checkbox" 
                      checked={!!selectedItems[insight.product.id]}
                      onClick={(e) => toggleSelection(insight.product.id, insight.eoq, e)}
                      onChange={() => {}}
                      className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer shrink-0 mt-0.5"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-white p-2 rounded-xl border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-bold uppercase">Forecast ADS</div>
                      <div className="font-black text-slate-800 mt-0.5">
                        {insight.forecastedAds.toFixed(2)} pcs/day
                      </div>
                    </div>
                    <div className="bg-white p-2 rounded-xl border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-bold uppercase">EOQ / Cycle</div>
                      <div className="font-black text-slate-800 mt-0.5">
                        {insight.eoq} pcs / {insight.reorderCycle}d
                      </div>
                    </div>
                  </div>

                  {insight.seasonIndicator && (
                    <div className={`text-xs font-bold px-2 py-1 rounded-lg border text-center ${insight.seasonColor}`}>
                      {insight.seasonIndicator}
                    </div>
                  )}

                  <div className="flex items-center justify-between bg-emerald-50 p-2.5 rounded-xl border border-emerald-200 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-emerald-800">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                      Suggested Min Alert:
                    </div>
                    <div className="font-black text-emerald-800 text-sm font-mono">
                      {insight.suggestedROP} pcs
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT 5: 12-MONTH SALES SEASONALITY GRAPH */}
      {activeTab === 'seasonality' && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Calendar className="w-5 h-5 text-emerald-600" />
                <span>12-Month Sales Seasonality Trend</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Monthly revenue and unit volume generated across all product sales invoices.
              </p>
            </div>
          </div>

          <div className="h-80 pt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={seasonalityData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis 
                  dataKey="month" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 12, fill: '#64748B' }} 
                  dy={10} 
                />
                <YAxis 
                  yAxisId="left" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 12, fill: '#64748B' }} 
                  tickFormatter={(val) => `₨ ${(val/1000).toFixed(0)}k`} 
                />
                <YAxis 
                  yAxisId="right" 
                  orientation="right" 
                  axisLine={false} 
                  tickLine={false} 
                  tick={{ fontSize: 12, fill: '#64748B' }} 
                />
                <Tooltip 
                  cursor={{ fill: '#F1F5F9' }} 
                  contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} 
                  formatter={(value: number, name: string) => {
                    if (name === 'revenue') return [formatPKR(value), 'Revenue'];
                    return [value, 'Units Sold'];
                  }} 
                />
                <Bar yAxisId="left" dataKey="revenue" fill="#059669" radius={[4, 4, 0, 0]} name="revenue" />
                <Bar yAxisId="right" dataKey="units" fill="#38BDF8" radius={[4, 4, 0, 0]} name="units" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* TAB CONTENT 6: SALES DATA EXPORTS (BY ITEM & BY CUSTOMER / WALK-IN) */}
      {activeTab === 'sales_export' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden space-y-5 p-5">
          {/* Header & Combined Export */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-sky-600" />
                <span>Export Sales Data by Item &amp; by Customer / Walk-in</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Analyze and download complete sales spreadsheets grouped by existing inventory items or by customer name (including saved accounts and walk-in buyers).
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                exportCombinedSalesReportToExcel(products, sales, customers, {
                  startDate: resolvedExportDates.startDate,
                  endDate: resolvedExportDates.endDate,
                  includeZeroSalesItems,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-xs transition-all cursor-pointer shrink-0"
              title="Download single Excel workbook containing Sales by Item, Sales by Customer & Walk-in, and Itemized Sales Log sheets"
            >
              <Download className="w-4 h-4 text-emerald-400" />
              <span>Export Complete Workbook (Item + Customer)</span>
            </button>
          </div>

          {/* Date Range Filter Row */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200/80">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-black text-slate-600 uppercase tracking-wider mr-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-slate-500" /> Period:
              </span>
              {(
                [
                  { id: 'all_time', label: 'All Time' },
                  { id: 'today', label: 'Today' },
                  { id: '7d', label: 'Last 7 Days' },
                  { id: '30d', label: 'Last 30 Days' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'custom', label: 'Custom Dates' },
                ] as const
              ).map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setExportDatePreset(preset.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    exportDatePreset === preset.id
                      ? 'bg-sky-600 text-white shadow-2xs'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {exportDatePreset === 'custom' && (
              <div className="flex items-center gap-2 flex-wrap">
                <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                  <span>From:</span>
                  <input
                    type="date"
                    value={exportStartDate}
                    onChange={(e) => setExportStartDate(e.target.value)}
                    className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                  />
                </label>
                <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                  <span>To:</span>
                  <input
                    type="date"
                    value={exportEndDate}
                    onChange={(e) => setExportEndDate(e.target.value)}
                    className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Sub-mode Toggle: By Item vs By Customer / Walk-in */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setExportSubMode('by_item')}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                exportSubMode === 'by_item'
                  ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-500/20'
                  : 'bg-white border-slate-200 hover:border-emerald-300'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className={`p-2.5 rounded-xl ${exportSubMode === 'by_item' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-black text-sm text-slate-900">1. Sales Data by Item</div>
                  <div className="text-xs text-slate-500 font-medium">
                    Existing inventory parts &amp; sold items with qty, returns, revenue &amp; buyers
                  </div>
                </div>
              </div>
              <span className="text-xs font-mono font-black px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                {salesByItemReport.rows.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setExportSubMode('by_customer')}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between ${
                exportSubMode === 'by_customer'
                  ? 'bg-sky-50 border-sky-400 ring-2 ring-sky-500/20'
                  : 'bg-white border-slate-200 hover:border-sky-300'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className={`p-2.5 rounded-xl ${exportSubMode === 'by_customer' ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-black text-sm text-slate-900">2. Sales Data by Customer / Walk-in</div>
                  <div className="text-xs text-slate-500 font-medium">
                    Saved customer accounts, named walk-ins &amp; Walk-in Customer invoices
                  </div>
                </div>
              </div>
              <span className="text-xs font-mono font-black px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700">
                {salesByCustomerReport.rows.length}
              </span>
            </button>
          </div>

          {/* VIEW 1: EXPORT BY ITEM */}
          {exportSubMode === 'by_item' && (
            <div className="space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 bg-emerald-50/40 rounded-xl border border-emerald-200/70">
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Filter className="w-4 h-4 text-emerald-700 shrink-0" />
                    <select
                      value={selectedExportProductId}
                      onChange={(e) => setSelectedExportProductId(e.target.value)}
                      className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 max-w-xs"
                    >
                      <option value="all">All Inventory &amp; Sold Items ({itemDropdownOptions.length})</option>
                      {itemDropdownOptions.map(item => (
                        <option key={item.productKey} value={item.productKey}>
                          {item.internalId ? `${item.internalId} — ` : ''}{item.productName} ({item.netQtySold} sold)
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer select-none bg-white px-3 py-1.5 rounded-xl border border-slate-200">
                    <input
                      type="checkbox"
                      checked={includeZeroSalesItems}
                      onChange={(e) => setIncludeZeroSalesItems(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
                    />
                    <span>Include inventory items with 0 sales</span>
                  </label>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => exportSalesByItemToExcel(products, sales, customers, salesExportItemOptions)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-xs transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Item Sales (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportSalesByItemToCSV(products, sales, customers, salesExportItemOptions)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-600" />
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              {/* KPI Totals Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Items Listed</div>
                  <div className="text-lg font-black text-slate-900 mt-0.5">
                    {salesByItemReport.totals.itemCount}{' '}
                    <span className="text-xs font-semibold text-emerald-700">({salesByItemReport.totals.soldItemCount} sold)</span>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Net Units Sold</div>
                  <div className="text-lg font-black text-slate-900 font-mono mt-0.5">
                    {salesByItemReport.totals.netQty}
                    {salesByItemReport.totals.returnedQty > 0 && (
                      <span className="text-[11px] font-bold text-rose-600 ml-1">(-{salesByItemReport.totals.returnedQty} ret)</span>
                    )}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Gross Item Sales</div>
                  <div className="text-lg font-black text-slate-800 font-mono mt-0.5">
                    ₨ {formatPKR(salesByItemReport.totals.grossRevenue)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[10px] font-bold uppercase text-emerald-700">Net Revenue</div>
                  <div className="text-lg font-black text-emerald-800 font-mono mt-0.5">
                    ₨ {formatPKR(salesByItemReport.totals.netRevenue)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
                  <div className="text-[10px] font-bold uppercase text-sky-700">Est. Gross Profit</div>
                  <div className="text-lg font-black text-sky-900 font-mono mt-0.5">
                    ₨ {formatPKR(salesByItemReport.totals.estimatedProfit)}
                  </div>
                </div>
              </div>

              {salesByItemReport.rows.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-sm font-semibold">
                  No items match your current filter or date range.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-sm min-w-[920px]">
                    <thead className="bg-slate-50 text-slate-700 text-xs font-black uppercase tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3">Item Name &amp; ID</th>
                        <th className="py-3 px-3">Brand &amp; Stock</th>
                        <th className="py-3 px-3">Invoices</th>
                        <th className="py-3 px-3">Net Qty Sold</th>
                        <th className="py-3 px-3">Avg Rate</th>
                        <th className="py-3 px-3 text-emerald-800">Net Sales (PKR)</th>
                        <th className="py-3 px-3 text-sky-800">Est. Profit</th>
                        <th className="py-3 px-3">Customers / Walk-ins</th>
                        <th className="py-3 px-3">Last Sold</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {salesByItemReport.rows.map(row => {
                        const existingProd = productByIdMap.get(row.productId);
                        return (
                          <tr
                            key={row.productKey}
                            onClick={() => existingProd && onOpenProductHistory(existingProd)}
                            className={`transition-colors ${existingProd ? 'hover:bg-slate-50 cursor-pointer' : ''} ${
                              row.invoiceCount === 0 ? 'bg-slate-50/40 text-slate-500' : ''
                            }`}
                          >
                            <td className="py-2.5 px-3">
                              <div className="font-black text-slate-900">{row.productName}</div>
                              <div className="text-xs font-mono font-bold text-slate-500">
                                {row.internalId || 'Custom Item'}
                                {!row.isExistingProduct && (
                                  <span className="ml-1.5 text-[10px] font-sans font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                                    Archive / Custom
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="text-xs font-bold text-slate-700">{row.brandName || '—'}</div>
                              <div className="text-[11px] font-mono text-slate-500">
                                Stock: {row.currentStock} {row.unit}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-700">
                              {row.invoiceCount}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-mono font-black text-slate-900">
                                {row.netQtySold} {row.unit}
                              </div>
                              {row.returnedQty > 0 && (
                                <div className="text-[10px] font-bold text-rose-600">
                                  Gross {row.grossQtySold} − Ret {row.returnedQty}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-xs text-slate-700">
                              ₨ {formatPKR(row.avgSellingRate)}
                            </td>
                            <td className="py-2.5 px-3 font-mono font-black text-emerald-700">
                              ₨ {formatPKR(row.netRevenue)}
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-sky-800">
                              ₨ {formatPKR(row.estimatedProfit)}
                            </td>
                            <td className="py-2.5 px-3 max-w-[240px]">
                              <div className="text-xs text-slate-600 truncate" title={row.customersSummary}>
                                {row.customersSummary || <span className="text-slate-400 italic">No sales in range</span>}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                              {row.lastSoldDate && !isNaN(new Date(row.lastSoldDate).getTime())
                                ? format(new Date(row.lastSoldDate), 'dd MMM yyyy')
                                : row.lastSoldDate || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* VIEW 2: EXPORT BY CUSTOMER / WALK-IN */}
          {exportSubMode === 'by_customer' && (
            <div className="space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3.5 bg-sky-50/40 rounded-xl border border-sky-200/70">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-xs font-bold">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'saved', label: 'Saved Customers' },
                        { id: 'walkin', label: 'Walk-ins' },
                        { id: 'vendor', label: 'Vendors' },
                      ] as const
                    ).map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setExportCustomerType(t.id);
                          setSelectedExportCustomerKey('all');
                        }}
                        className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                          exportCustomerType === t.id
                            ? 'bg-sky-600 text-white shadow-2xs font-black'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <select
                    value={selectedExportCustomerKey}
                    onChange={(e) => setSelectedExportCustomerKey(e.target.value)}
                    className="px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-800 max-w-xs"
                  >
                    <option value="all">All Matching Customers &amp; Walk-ins ({customerDropdownOptions.length})</option>
                    {customerDropdownOptions.map(c => (
                      <option key={c.customerKey} value={c.customerKey}>
                        {c.customerName} [{c.customerCategory}] ({c.invoiceCount} inv)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => exportSalesByCustomerToExcel(sales, customers, salesExportCustomerOptions)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-black shadow-xs transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Customer &amp; Walk-in Sales (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportSalesByCustomerToCSV(sales, customers, salesExportCustomerOptions)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-600" />
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              {/* KPI Totals Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Customers &amp; Walk-ins</div>
                  <div className="text-lg font-black text-slate-900 mt-0.5">
                    {salesByCustomerReport.totals.customerCount}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500">
                    {salesByCustomerReport.totals.savedCustomerCount} saved • {salesByCustomerReport.totals.walkInCount} walk-in
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Invoices</div>
                  <div className="text-lg font-black text-slate-900 font-mono mt-0.5">
                    {salesByCustomerReport.totals.invoiceCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Net Units Sold</div>
                  <div className="text-lg font-black text-slate-900 font-mono mt-0.5">
                    {salesByCustomerReport.totals.netQty}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
                  <div className="text-[10px] font-bold uppercase text-sky-700">Net Sales Revenue</div>
                  <div className="text-lg font-black text-sky-900 font-mono mt-0.5">
                    ₨ {formatPKR(salesByCustomerReport.totals.netSalesAmount)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-[10px] font-bold uppercase text-amber-800">Received / Due</div>
                  <div className="text-sm font-black text-emerald-700 font-mono mt-0.5">
                    ₨ {formatPKR(salesByCustomerReport.totals.amountReceived)} paid
                  </div>
                  <div className="text-[11px] font-bold text-rose-700 font-mono">
                    ₨ {formatPKR(salesByCustomerReport.totals.balanceDue)} due
                  </div>
                </div>
              </div>

              {salesByCustomerReport.rows.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-sm font-semibold">
                  No customer or walk-in sales match your current filter or date range.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-sm min-w-[920px]">
                    <thead className="bg-slate-50 text-slate-700 text-xs font-black uppercase tracking-wider border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3">Customer / Walk-in Name</th>
                        <th className="py-3 px-3">Type</th>
                        <th className="py-3 px-3">Invoices</th>
                        <th className="py-3 px-3">Net Qty</th>
                        <th className="py-3 px-3 text-sky-900">Net Sales (PKR)</th>
                        <th className="py-3 px-3 text-emerald-800">Received</th>
                        <th className="py-3 px-3 text-rose-700">Balance Due</th>
                        <th className="py-3 px-3">Top Items Bought</th>
                        <th className="py-3 px-3">Last Sale</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {salesByCustomerReport.rows.map(row => (
                        <tr key={row.customerKey} className="hover:bg-slate-50 transition-colors">
                          <td className="py-2.5 px-3">
                            <div className="font-black text-slate-900 flex items-center gap-1.5">
                              {!row.isWalkIn && <UserCheck className="w-3.5 h-3.5 text-sky-600 shrink-0" />}
                              <span>{row.customerName}</span>
                            </div>
                            {(row.phone || row.city) && (
                              <div className="text-xs text-slate-500">
                                {[row.phone, row.city].filter(Boolean).join(' • ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                row.isWalkIn
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : row.isVendor
                                  ? 'bg-purple-50 text-purple-800 border-purple-200'
                                  : 'bg-sky-50 text-sky-800 border-sky-200'
                              }`}
                            >
                              {row.customerCategory}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-700">
                            {row.invoiceCount}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900">
                            {row.netQty}
                            {row.returnedQty > 0 && (
                              <span className="text-[10px] font-bold text-rose-600 block">
                                (-{row.returnedQty} ret)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-black text-sky-800">
                            ₨ {formatPKR(row.netSalesAmount)}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold text-emerald-700">
                            ₨ {formatPKR(row.amountReceived)}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold">
                            {row.balanceDue > 0 ? (
                              <span className="text-rose-700">₨ {formatPKR(row.balanceDue)}</span>
                            ) : (
                              <span className="text-slate-400">₨ 0</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 max-w-[260px]">
                            <div className="text-xs text-slate-600 truncate" title={row.itemsPurchasedSummary}>
                              {row.itemsPurchasedSummary || '—'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
                            {row.lastSaleDate && !isNaN(new Date(row.lastSaleDate).getTime())
                              ? format(new Date(row.lastSaleDate), 'dd MMM yyyy')
                              : row.lastSaleDate || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

