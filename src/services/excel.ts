import * as XLSX from 'xlsx';
import {
  Product,
  ProductSellingPrice,
  StockLog,
  Sale,
  PurchaseOrder,
  ProductVelocityMetrics,
  Customer,
  UnifiedRoznamchaRow,
  RoznamchaSummary,
  LoanAccountSummary,
  DailyClosing,
  SupplierTargetAndCapMetrics,
  SystemAuditLog
} from '../types';
import { getNextInternalId } from './storage';
import { calculateSmartROP, buildProductSalesMap } from './analytics';

/**
 * Sanitizes string cell values against CSV / Excel Formula Injection (CWE-1236).
 * If a value starts with dangerous characters (=, +, -, @, \t, \r), prepends a single quote (').
 */
export function sanitizeFormulaCell(val: unknown): unknown {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.length > 0 && /^[=+\-@\t\r]/.test(trimmed)) {
      return `'${val}`;
    }
  }
  return val;
}

export function exportProductsToExcel(products: Product[], fileName: string = 'inventory_export.xlsx'): void {
  const rows = products.map(p => {
    // Find tier prices safely
    const sellingPrices = Array.isArray(p.sellingPrices) ? p.sellingPrices : [];
    const wholesale = sellingPrices.find(s => s?.tierName?.toLowerCase()?.includes('wholesale'))?.price || '';
    const retail = sellingPrices.find(s => s?.tierName?.toLowerCase()?.includes('retail'))?.price || '';
    const generalPrice = sellingPrices.find(s => s?.tierId === 'tier-general' || s?.tierName?.toLowerCase()?.includes('general'))?.price || '';
    const tier3 = sellingPrices[2]?.price || '';
    const tier4 = sellingPrices[3]?.price || '';
    const tier5 = sellingPrices[4]?.price || '';

    return {
      'Internal ID': sanitizeFormulaCell(p.internalId),
      'Product Name': sanitizeFormulaCell(p.name),
      'Type / Category': sanitizeFormulaCell(p.typeName),
      'Brand': sanitizeFormulaCell(p.brandName),
      'Location': sanitizeFormulaCell(p.locationName),
      'Cabin Number': sanitizeFormulaCell(p.cabinNumber),
      'Stock Quantity': p.stockQuantity,
      'Unit': sanitizeFormulaCell(p.unit),
      'Cost Price (PKR)': p.costPrice,
      'Wholesale Price (PKR)': wholesale,
      'Retail Price (PKR)': retail,
      'General Price (PKR)': generalPrice,
      'Tier 3 Price (PKR)': tier3,
      'Tier 4 Price (PKR)': tier4,
      'Tier 5 Price (PKR)': tier5,
      // Dimensions fixed in INCHES for export
      'Height (Inches)': p.dimensions?.height !== undefined ? p.dimensions.height : '',
      'OD or Length (Inches)': p.dimensions?.outerDia !== undefined ? p.dimensions.outerDia : '',
      'ID or Width (Inches)': p.dimensions?.innerDia !== undefined ? p.dimensions.innerDia : '',
      'Thread': sanitizeFormulaCell(p.dimensions?.thread || ''),
      'Gasket OD (Inches)': p.dimensions?.gasket_OD !== undefined ? p.dimensions.gasket_OD : '',
      'Gasket ID (Inches)': p.dimensions?.gasket_ID !== undefined ? p.dimensions.gasket_ID : '',
      'Machine Applications': sanitizeFormulaCell(p.machineNames || ''),
      'Cross References': sanitizeFormulaCell(p.crossReferences || ''),
      'Image URL': sanitizeFormulaCell(p.image || ''),
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Inventory');

  // Auto column widths
  const colWidths = [
    { wch: 12 }, // Internal ID
    { wch: 18 }, // Name
    { wch: 20 }, // Type
    { wch: 16 }, // Brand
    { wch: 16 }, // Location
    { wch: 14 }, // Cabin
    { wch: 14 }, // Stock
    { wch: 8 },  // Unit
    { wch: 16 }, // Cost
    { wch: 18 }, // Wholesale
    { wch: 18 }, // Retail
    { wch: 18 }, // General Price
    { wch: 16 }, // Tier 3
    { wch: 16 }, // Tier 4
    { wch: 16 }, // Tier 5
    { wch: 15 }, // H
    { wch: 20 }, // OD
    { wch: 20 }, // ID
    { wch: 15 }, // Thread
    { wch: 18 }, // Gasket OD
    { wch: 18 }, // Gasket ID
    { wch: 30 }, // Machines
    { wch: 30 }, // Cross refs
    { wch: 30 }, // Image
  ];
  worksheet['!cols'] = colWidths;

  XLSX.writeFile(workbook, fileName);
}

export function exportProductsToCSV(products: Product[], fileName: string = 'inventory_export.csv'): void {
  const rows = products.map(p => {
    const sellingPrices = Array.isArray(p.sellingPrices) ? p.sellingPrices : [];
    const wholesale = sellingPrices.find(s => s?.tierName?.toLowerCase()?.includes('wholesale'))?.price || '';
    const retail = sellingPrices.find(s => s?.tierName?.toLowerCase()?.includes('retail'))?.price || '';
    const generalPrice = sellingPrices.find(s => s?.tierId === 'tier-general' || s?.tierName?.toLowerCase()?.includes('general'))?.price || '';

    return {
      'Internal ID': sanitizeFormulaCell(p.internalId),
      'Product Name': sanitizeFormulaCell(p.name),
      'Type': sanitizeFormulaCell(p.typeName),
      'Brand': sanitizeFormulaCell(p.brandName),
      'Location': sanitizeFormulaCell(p.locationName),
      'Cabin Number': sanitizeFormulaCell(p.cabinNumber),
      'Stock Quantity': p.stockQuantity,
      'Unit': sanitizeFormulaCell(p.unit),
      'Cost Price (PKR)': p.costPrice,
      'Wholesale Price (PKR)': wholesale,
      'Retail Price (PKR)': retail,
      'General Price (PKR)': generalPrice,
      'Height (Inches)': p.dimensions?.height !== undefined ? p.dimensions.height : '',
      'OD or Length (Inches)': p.dimensions?.outerDia !== undefined ? p.dimensions.outerDia : '',
      'ID or Width (Inches)': p.dimensions?.innerDia !== undefined ? p.dimensions.innerDia : '',
      'Thread': sanitizeFormulaCell(p.dimensions?.thread || ''),
      'Gasket OD (Inches)': p.dimensions?.gasket_OD !== undefined ? p.dimensions.gasket_OD : '',
      'Gasket ID (Inches)': p.dimensions?.gasket_ID !== undefined ? p.dimensions.gasket_ID : '',
      'Machine Applications': sanitizeFormulaCell((p.machineNames || '').replace(/\n/g, '; ')),
      'Cross References': sanitizeFormulaCell((p.crossReferences || '').replace(/\n/g, '; ')),
      'Image URL': sanitizeFormulaCell(p.image || ''),
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const csvOutput = XLSX.utils.sheet_to_csv(worksheet);

  const blob = new Blob([csvOutput], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Formats a stock log row for spreadsheet export with full formula sanitization (CWE-1236)
 */
function mapAuditLogToExportRow(log: StockLog) {
  const dateObj = new Date(log.timestamp);
  const formattedDate = isNaN(dateObj.getTime())
    ? log.timestamp
    : dateObj.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });

  const deltaFormatted = log.change > 0 ? `+${log.change}` : `${log.change}`;

  return {
    'Timestamp': sanitizeFormulaCell(formattedDate),
    'Internal ID': sanitizeFormulaCell(log.internalId || ''),
    'Product Name': sanitizeFormulaCell(log.productName || ''),
    'Type / Category': sanitizeFormulaCell(log.typeName || ''),
    'Brand': sanitizeFormulaCell(log.brandName || ''),
    'Movement Type': sanitizeFormulaCell(log.movementType || log.reason || ''),
    'Reason': sanitizeFormulaCell(log.reason || ''),
    'Ref Document #': sanitizeFormulaCell(log.referenceNumber || log.referenceId || ''),
    'Customer / Vendor / Auditor': sanitizeFormulaCell(log.entityName || ''),
    'Previous Stock': log.previousStock,
    'Stock Change (Delta)': deltaFormatted,
    'New Stock Snapshot': log.newStock,
    'Unit': sanitizeFormulaCell(log.unit || 'Pcs'),
    'Unit Rate (PKR)': log.unitRate !== undefined ? log.unitRate : '',
    'Total Movement Value (PKR)': log.totalMovementValue !== undefined ? log.totalMovementValue : '',
    'Location': sanitizeFormulaCell(log.locationName || ''),
    'Cabin Number': sanitizeFormulaCell(log.cabinNumber || ''),
    'Notes / Details': sanitizeFormulaCell(log.notes || ''),
  };
}

export function exportAuditLogsToExcel(logs: StockLog[], fileName: string = 'inventory_audit_log.xlsx'): void {
  const rows = logs.map(mapAuditLogToExportRow);
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Audit Log');

  const colWidths = [
    { wch: 20 }, // Timestamp
    { wch: 14 }, // Internal ID
    { wch: 20 }, // Product Name
    { wch: 20 }, // Type
    { wch: 16 }, // Brand
    { wch: 18 }, // Movement Type
    { wch: 20 }, // Reason
    { wch: 18 }, // Ref Document #
    { wch: 26 }, // Entity
    { wch: 14 }, // Prev Stock
    { wch: 16 }, // Change
    { wch: 16 }, // New Stock
    { wch: 8 },  // Unit
    { wch: 16 }, // Unit Rate
    { wch: 22 }, // Total Value
    { wch: 16 }, // Location
    { wch: 14 }, // Cabin
    { wch: 38 }, // Notes
  ];
  worksheet['!cols'] = colWidths;

  XLSX.writeFile(workbook, fileName);
}

export function exportAuditLogsToCSV(logs: StockLog[], fileName: string = 'inventory_audit_log.csv'): void {
  const rows = logs.map(mapAuditLogToExportRow);
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const csvOutput = XLSX.utils.sheet_to_csv(worksheet);

  const blob = new Blob([csvOutput], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function downloadSampleTemplate(format: 'xlsx' | 'csv' = 'xlsx'): void {
  const sampleData = [
    {
      'Internal ID': 'KFH-2501',
      'Product Name': 'sfc-5706',
      'Type / Category': 'Fuel Water Separator',
      'Brand': 'Sure Filter',
      'Location': 'Warehouse A',
      'Cabin Number': 'C-12',
      'Stock Quantity': 50,
      'Unit': 'Pcs',
      'Cost Price (PKR)': 3200,
      'Wholesale Price (PKR)': 3520,
      'Retail Price (PKR)': 4000,
      'General Price (PKR)': 0,
      'Height (Inches)': 7.85,
      'OD or Length (Inches)': 3.75,
      'ID or Width (Inches)': '',
      'Thread': '1"-14',
      'Gasket OD (Inches)': 3.55,
      'Gasket ID (Inches)': 3.15,
      'Machine Applications': 'Perkins 1104D Engine; CAT 320D Excavator',
      'Cross References': 'FS19732; P550909; 361-9554',
      'Image URL': 'https://images.unsplash.com/photo-1486006920555-c77dce18193b?auto=format&fit=crop&w=400&q=80',
    },
    {
      'Internal ID': 'KFH-2502',
      'Product Name': 'LF16015',
      'Type / Category': 'Oil Filter',
      'Brand': 'Fleetguard',
      'Location': 'Main Shop',
      'Cabin Number': 'Rack-04',
      'Stock Quantity': 100,
      'Unit': 'Pcs',
      'Cost Price (PKR)': 1850,
      'Wholesale Price (PKR)': 2035,
      'Retail Price (PKR)': 2315,
      'Height (Inches)': 6.85,
      'OD or Length (Inches)': 3.66,
      'ID or Width (Inches)': '',
      'Thread': 'M20 x 1.5',
      'Gasket OD (Inches)': 2.83,
      'Gasket ID (Inches)': '',
      'Machine Applications': 'Cummins 6BT 5.9L; Dongfeng Truck',
      'Cross References': 'BD7317; 3937736; P550425',
      'Image URL': '',
    }
  ];

  const worksheet = XLSX.utils.json_to_sheet(sampleData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Inventory_Template');

  if (format === 'xlsx') {
    XLSX.writeFile(workbook, 'inventory_import_template.xlsx');
  } else {
    const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csvOutput], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'inventory_import_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

export interface ParsedImportRow {
  internalId?: string;
  name: string;
  typeName: string;
  brandName: string;
  locationName: string;
  cabinNumber: string;
  stockQuantity: number;
  unit: string;
  costPrice: number;
  wholesalePrice?: number;
  retailPrice?: number;
  generalPrice?: number;
  height?: number;
  outerDia?: number;
  innerDia?: number;
  thread?: string;
  gasket_OD?: number;
  gasket_ID?: number;
  machineNames?: string;
  crossReferences?: string;
  image?: string;
}

export async function parseFileForImport(file: File): Promise<ParsedImportRow[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
const worksheet = workbook.Sheets[firstSheetName];
        
        // Fix for Excel auto-formatting URLs as hyperlinks or formulas which truncates cell values
        if (worksheet['!ref']) {
          const range = XLSX.utils.decode_range(worksheet['!ref']);
          for (let R = range.s.r; R <= range.e.r; ++R) {
            for (let C = range.s.c; C <= range.e.c; ++C) {
              const cellAddress = XLSX.utils.encode_cell({ r: R, c: C });
              const cell = worksheet[cellAddress];
              if (!cell) continue;
              
              let extractedUrl = null;
              if (cell.l && cell.l.Target) {
                extractedUrl = cell.l.Target;
              } else if (cell.f && typeof cell.f === 'string') {
                const match = cell.f.match(/HYPERLINK\(\s*"([^"]+)"/i);
                if (match && match[1]) {
                  extractedUrl = match[1];
                }
              }
              
              if (extractedUrl) {
                cell.v = extractedUrl;
                cell.w = extractedUrl;
              }
            }
          }
        }

        const rawJson: Array<Record<string, unknown>> = XLSX.utils.sheet_to_json(worksheet);

        const parsedRows: ParsedImportRow[] = [];

        for (const row of rawJson) {
          // Normalize keys (lower, trim)
          const normalized: Record<string, unknown> = {};
          for (const key of Object.keys(row)) {
            const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
            normalized[cleanKey] = row[key];
          }

          const name = String(normalized['productname'] || normalized['name'] || normalized['itemname'] || normalized['partnumber'] || '').trim();
          if (!name) continue; // skip blank rows

          const internalId = String(normalized['internalid'] || normalized['id'] || normalized['kfhid'] || '').trim();
          const typeName = String(normalized['typecategory'] || normalized['type'] || normalized['category'] || 'General Part').trim();
          const brandName = String(normalized['brand'] || normalized['brandname'] || 'Standard').trim();
          const locationName = String(normalized['location'] || normalized['locationname'] || 'Main Shop').trim();
          const cabinNumber = String(normalized['cabinnumber'] || normalized['cabin'] || normalized['rack'] || 'C-01').trim();
          const stockQuantity = Number(normalized['stockquantity'] || normalized['stock'] || normalized['qty'] || normalized['quantity'] || 0);
          const unit = String(normalized['unit'] || normalized['quantityunit'] || 'Pcs').trim();
          const costPrice = Number(normalized['costpricepkr'] || normalized['costprice'] || normalized['cost'] || 0);
          const wholesalePrice = Number(normalized['wholesalepricepkr'] || normalized['wholesaleprice'] || normalized['wholesale'] || 0);
          const retailPrice = Number(normalized['retailpricepkr'] || normalized['retailprice'] || normalized['retail'] || 0);
          const generalPrice = Number(normalized['generalpricepkr'] || normalized['generalprice'] || normalized['general'] || 0);

          // Dimensions (in inches for import)
          const height = normalized['heightinches'] || normalized['heightin'] || normalized['height'] || normalized['h'] ? Number(normalized['heightinches'] || normalized['heightin'] || normalized['height'] || normalized['h']) : undefined;
          const outerDia = normalized['odorlengthinches'] || normalized['odorlength'] || normalized['outerdiameter'] || normalized['od'] || normalized['length'] || normalized['l'] ? Number(normalized['odorlengthinches'] || normalized['odorlength'] || normalized['outerdiameter'] || normalized['od'] || normalized['length'] || normalized['l']) : undefined;
          const innerDia = normalized['idorwidthinches'] || normalized['idorwidth'] || normalized['innerdiameter'] || normalized['id'] || normalized['width'] || normalized['w'] ? Number(normalized['idorwidthinches'] || normalized['idorwidth'] || normalized['innerdiameter'] || normalized['id'] || normalized['width'] || normalized['w']) : undefined;
          const thread = String(normalized['thread'] || normalized['threadsize'] || normalized['threads'] || '').trim();
          const gasket_OD = normalized['gasketodinches'] || normalized['gasketod'] ? Number(normalized['gasketodinches'] || normalized['gasketod']) : undefined;
          const gasket_ID = normalized['gasketidinches'] || normalized['gasketid'] ? Number(normalized['gasketidinches'] || normalized['gasketid']) : undefined;

          // Multiline fields
          const rawMachines = String(normalized['machineapplications'] || normalized['machines'] || normalized['engines'] || '');
          const machineNames = rawMachines.replace(/;/g, '\n').trim();

          const rawCross = String(normalized['crossreferences'] || normalized['crossreference'] || normalized['interchange'] || '');
          const crossReferences = rawCross.replace(/;/g, '\n').trim();

          const image = String(normalized['imageurl'] || normalized['image'] || normalized['imagelink'] || normalized['picture'] || normalized['url'] || normalized['link'] || normalized['productimage'] || normalized['itemimage'] || '').trim();

          parsedRows.push({
            internalId: internalId || undefined,
            name,
            typeName,
            brandName,
            locationName,
            cabinNumber,
            stockQuantity: isNaN(stockQuantity) ? 0 : stockQuantity,
            unit,
            costPrice: isNaN(costPrice) ? 0 : costPrice,
            wholesalePrice: !isNaN(wholesalePrice) && wholesalePrice > 0 ? wholesalePrice : undefined,
            retailPrice: !isNaN(retailPrice) && retailPrice > 0 ? retailPrice : undefined,
            generalPrice: !isNaN(generalPrice) && generalPrice > 0 ? generalPrice : undefined,
            height: height && !isNaN(height) ? height : undefined,
            outerDia: outerDia && !isNaN(outerDia) ? outerDia : undefined,
            innerDia: innerDia && !isNaN(innerDia) ? innerDia : undefined,
            thread: thread || undefined,
            gasket_OD: gasket_OD && !isNaN(gasket_OD) ? gasket_OD : undefined,
            gasket_ID: gasket_ID && !isNaN(gasket_ID) ? gasket_ID : undefined,
            machineNames: machineNames || undefined,
            crossReferences: crossReferences || undefined,
            image: image || undefined,
          });
        }

        resolve(parsedRows);
      } catch (err) {
        reject(err);
      }
    };

    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
}



export function exportAnalyticsToExcel(products: Product[], sales: Sale[], fileName: string = 'analytics_eoq_export.xlsx'): void {
  const salesMap = buildProductSalesMap(sales);
  const now = new Date();

  const rows = products.map(p => {
    const insight = calculateSmartROP(p, salesMap, now);
    
    return {
      'Internal ID': sanitizeFormulaCell(p.internalId),
      'Part Number (Name)': sanitizeFormulaCell(p.name),
      'Brand': sanitizeFormulaCell(p.brandName),
      'Type / Category': sanitizeFormulaCell(p.typeName),
      'Location': sanitizeFormulaCell(p.locationName),
      'Cabin / Shelf': sanitizeFormulaCell(p.cabinNumber),
      'Current Stock': p.stockQuantity,
      'Min Stock Alert (Current)': p.minStockAlert,
      'Unit': p.unit,
      'Cost Price (PKR)': p.costPrice,
      '30-Day Sales': insight ? insight.forecastedAds * 30 : 0,
      'Daily Sales Avg': insight ? Number(insight.forecastedAds.toFixed(2)) : 0,
      'Smart ROP (Suggested Min)': insight ? insight.suggestedROP : p.minStockAlert,
      'Calculated EOQ (Order Qty)': insight ? insight.eoq : 0,
      'Stock Status': p.stockQuantity <= (insight ? insight.suggestedROP : p.minStockAlert) ? 'LOW STOCK' : 'Healthy',
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Analytics & EOQ');
  
  // Auto-size columns roughly
  const colWidths = [
    { wch: 12 }, // ID
    { wch: 25 }, // Name
    { wch: 15 }, // Brand
    { wch: 15 }, // Type
    { wch: 15 }, // Location
    { wch: 12 }, // Cabin
    { wch: 15 }, // Stock
    { wch: 25 }, // Min Stock
    { wch: 8 },  // Unit
    { wch: 15 }, // Cost Price
    { wch: 15 }, // 30-Day Sales
    { wch: 15 }, // Daily Avg
    { wch: 25 }, // Smart ROP
    { wch: 25 }, // Calculated EOQ
    { wch: 15 }, // Stock Status
  ];
  worksheet['!cols'] = colWidths;

  XLSX.writeFile(workbook, fileName);
}

export function exportVendorLedgerToExcel(vendorName: string, ledgerRows: any[], currentBalance: number, fileName?: string): void {
  // Ensure rows are strictly sorted chronologically ascending by timestamp
  const sorted = [...ledgerRows].sort((a, b) => {
    const tA = new Date(a.date || a.createdAt || 0).getTime();
    const tB = new Date(b.date || b.createdAt || 0).getTime();
    return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
  });

  const rows = sorted.map(r => {
    const d = new Date(r.date || r.createdAt);
    const valid = !isNaN(d.getTime());
    const dateStr = valid ? d.toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : String(r.date || '');
    const timeStr = valid ? d.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit', hour12: true }) : '';

    return {
      'Date': sanitizeFormulaCell(dateStr),
      'Time': sanitizeFormulaCell(timeStr),
      'Type': sanitizeFormulaCell(r.sourceType === 'opening_balance' ? 'Opening Balance' : r.sourceType === 'cash_sent' ? 'Cash Sent' : r.sourceType === 'cash_received' ? 'Cash Received' : r.sourceType === 'purchase' ? 'Purchase Bill' : r.sourceType === 'sale' ? 'Sale (Invoice)' : 'Adjustment'),
      'Ref / Bill No': sanitizeFormulaCell(r.billNumber || r.entryCode || ''),
      'Description': sanitizeFormulaCell(r.description || ''),
      'Debit (Rs)': r.debit || 0,
      'Credit (Rs)': r.credit || 0,
      'Running Balance (Rs)': r.runningBalance
    };
  });

  const finalFileName = fileName || `${vendorName.replace(/\s+/g, '_')}_Ledger_Statement.xlsx`;
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Ledger Statement');

  const colWidths = [
    { wch: 15 }, // Date
    { wch: 12 }, // Time
    { wch: 20 }, // Type
    { wch: 20 }, // Ref
    { wch: 45 }, // Description
    { wch: 15 }, // Debit
    { wch: 15 }, // Credit
    { wch: 20 }, // Balance
  ];
  worksheet['!cols'] = colWidths;

  XLSX.writeFile(workbook, finalFileName);
}

export function exportCustomerLedgerToExcel(customerName: string, ledgerRows: any[], currentBalance: number, fileName?: string): void {
  // Ensure rows are strictly sorted chronologically ascending by timestamp
  const sorted = [...ledgerRows].sort((a, b) => {
    const tA = new Date(a.date || a.createdAt || 0).getTime();
    const tB = new Date(b.date || b.createdAt || 0).getTime();
    return (isNaN(tA) ? 0 : tA) - (isNaN(tB) ? 0 : tB);
  });

  const rows = sorted.map(r => {
    const d = new Date(r.date || r.createdAt);
    const valid = !isNaN(d.getTime());
    const dateStr = valid ? d.toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : String(r.date || '');
    const timeStr = valid ? d.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit', hour12: true }) : '';

    return {
      'Date': sanitizeFormulaCell(dateStr),
      'Time': sanitizeFormulaCell(timeStr),
      'Type': sanitizeFormulaCell(r.sourceType === 'opening_balance' ? 'Opening Balance' : r.sourceType === 'payment_received' ? 'Payment Received' : r.sourceType === 'cash_refund' ? 'Cash Refund' : r.sourceType === 'sale' ? 'Sale (Invoice)' : 'Adjustment'),
      'Ref / Invoice No': sanitizeFormulaCell(r.billNumber || r.entryCode || ''),
      'Description': sanitizeFormulaCell(r.description || ''),
      'Debit (Rs)': r.debit || 0,
      'Credit (Rs)': r.credit || 0,
      'Running Balance (Rs)': r.runningBalance
    };
  });

  const finalFileName = fileName || `${customerName.replace(/\s+/g, '_')}_Ledger_Statement.xlsx`;
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Ledger Statement');

  const colWidths = [
    { wch: 15 }, // Date
    { wch: 12 }, // Time
    { wch: 20 }, // Type
    { wch: 20 }, // Ref
    { wch: 45 }, // Description
    { wch: 15 }, // Debit
    { wch: 15 }, // Credit
    { wch: 20 }, // Balance
  ];
  worksheet['!cols'] = colWidths;

  XLSX.writeFile(workbook, finalFileName);
}

export function exportPurchaseOrderToExcel(po: PurchaseOrder, isVendorCopy: boolean = false): void {
  const sanitizedPoNumber = (po.poNumber || po.id).replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = isVendorCopy 
    ? `PO_${sanitizedPoNumber}_Vendor_Order.xlsx`
    : `PO_${sanitizedPoNumber}_Internal_Goods_Note.xlsx`;

  let rows: any[] = [];
  if (isVendorCopy) {
    rows = (po.items || []).map((item, idx) => ({
      '#': idx + 1,
      'Item Code / Internal ID': sanitizeFormulaCell(item.internalId || ''),
      'Product / Part Name': sanitizeFormulaCell(item.productName || ''),
      'Brand': sanitizeFormulaCell(item.brandName || ''),
      'Type / Category': sanitizeFormulaCell(item.typeName || ''),
      'Order Quantity': item.orderedQuantity || 0,
      'Unit': sanitizeFormulaCell(item.unit || 'Pcs'),
    }));
  } else {
    rows = (po.items || []).map((item, idx) => ({
      '#': idx + 1,
      'Item Code / Internal ID': sanitizeFormulaCell(item.internalId || ''),
      'Product / Part Name': sanitizeFormulaCell(item.productName || ''),
      'Brand': sanitizeFormulaCell(item.brandName || ''),
      'Type / Category': sanitizeFormulaCell(item.typeName || ''),
      'Ordered Qty': item.orderedQuantity || 0,
      'Received Qty': item.receivedQuantity || 0,
      'Unit': sanitizeFormulaCell(item.unit || 'Pcs'),
      'Base Unit Rate (PKR)': item.actualUnitPrice || item.estimatedUnitPrice || 0,
      'Allocated Cargo/pc (PKR)': item.allocatedCargoCost || 0,
      'Landed Unit Cost (PKR)': item.landedUnitCost || 0,
      'Line Total (PKR)': item.totalLineCost || 0,
    }));
  }

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  const sheetName = isVendorCopy ? 'Purchase Order' : 'Goods Received Note';
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

  if (isVendorCopy) {
    worksheet['!cols'] = [
      { wch: 6 },  // #
      { wch: 18 }, // Internal ID
      { wch: 32 }, // Product Name
      { wch: 18 }, // Brand
      { wch: 18 }, // Type
      { wch: 16 }, // Order Quantity
      { wch: 10 }, // Unit
    ];
  } else {
    worksheet['!cols'] = [
      { wch: 6 },  // #
      { wch: 18 }, // Internal ID
      { wch: 32 }, // Product Name
      { wch: 18 }, // Brand
      { wch: 18 }, // Type
      { wch: 14 }, // Ordered Qty
      { wch: 14 }, // Received Qty
      { wch: 10 }, // Unit
      { wch: 20 }, // Base Unit Rate
      { wch: 22 }, // Allocated Cargo
      { wch: 22 }, // Landed Unit Cost
      { wch: 18 }, // Line Total
    ];
  }

  XLSX.writeFile(workbook, fileName);
}

export function exportInventoryVelocityToExcel(
  products: Product[],
  velocityMap: Map<string, ProductVelocityMetrics>,
  fileName: string = 'inventory_sales_velocity_and_dead_stock.xlsx'
): void {
  // 1. All Items Velocity Sheet
  const allRows = products.map((p, idx) => {
    const v = velocityMap.get(p.id);
    return {
      '#': idx + 1,
      'Internal ID': sanitizeFormulaCell(p.internalId),
      'Product Name': sanitizeFormulaCell(p.name),
      'Brand': sanitizeFormulaCell(p.brandName),
      'Type / Category': sanitizeFormulaCell(p.typeName),
      'Location': sanitizeFormulaCell(p.locationName),
      'Cabin': sanitizeFormulaCell(p.cabinNumber || ''),
      'Current Stock': p.stockQuantity || 0,
      'Unit': sanitizeFormulaCell(p.unit),
      'Cost Price (PKR)': p.costPrice || 0,
      'Tied-up Capital (PKR)': v ? v.tiedUpCapital : (p.stockQuantity || 0) * (p.costPrice || 0),
      'Velocity Tier': sanitizeFormulaCell(v ? v.tierLabel.replace(/[🔥⚡🐢💀🆕🚨]/g, '').trim() : 'Unknown'),
      '30-Day Sales (Units)': v ? v.unitsLast30Days : 0,
      '30-Day Revenue (PKR)': v ? v.revenueLast30Days : 0,
      '60-Day Sales (Units)': v ? v.unitsLast60Days : 0,
      '90-Day Sales (Units)': v ? v.unitsLast90Days : 0,
      '90-Day Sales (Invoices)': v ? v.salesCountLast90Days : 0,
      'Total Units Sold': v ? v.totalUnitsSold : 0,
      'Daily Sales Run Rate (ADS)': v ? v.dailySalesRate : 0,
      'Days Since Last Sale': v && v.daysSinceLastSale !== null ? v.daysSinceLastSale : 'Never Sold',
      'Stock Days of Cover': v && v.stockDaysOfCover < 1000 ? Math.round(v.stockDaysOfCover) : 'N/A (Zero Sales)',
      'Stockout Risk': v && v.isStockoutRisk ? 'CRITICAL RISK' : 'Normal',
      'Business Action / Recommendation': sanitizeFormulaCell(v?.recommendation || ''),
    };
  });

  // 2. Dead Stock Liquidation Sheet (No sale in 180+ days, or never sold since stocked; sorted by tied-up capital desc)
  const deadStockItems = products
    .filter(p => {
      const v = velocityMap.get(p.id);
      return v && v.velocityTier === 'dead';
    })
    .sort((a, b) => {
      const cA = velocityMap.get(a.id)?.tiedUpCapital || 0;
      const cB = velocityMap.get(b.id)?.tiedUpCapital || 0;
      return cB - cA;
    });

  const deadStockRows = deadStockItems.map((p, idx) => {
    const v = velocityMap.get(p.id);
    const capital = v ? v.tiedUpCapital : (p.stockQuantity || 0) * (p.costPrice || 0);
    return {
      '#': idx + 1,
      'Internal ID': sanitizeFormulaCell(p.internalId),
      'Product Name': sanitizeFormulaCell(p.name),
      'Brand': sanitizeFormulaCell(p.brandName),
      'Type': sanitizeFormulaCell(p.typeName),
      'Location': sanitizeFormulaCell(p.locationName),
      'Cabin': sanitizeFormulaCell(p.cabinNumber || ''),
      'Dead Stock Qty': p.stockQuantity || 0,
      'Cost Rate (PKR)': p.costPrice || 0,
      'Tied-up Idle Capital (PKR)': capital,
      'Days Without Sale': v && v.daysSinceLastSale !== null ? v.daysSinceLastSale : 'Never Sold',
      'Recommended Action': sanitizeFormulaCell(v?.recommendation || 'Clearance discount 20-30% or return to vendor debit note'),
    };
  });

  // 3. Fast Selling Champions Sheet
  const fastItems = products
    .filter(p => {
      const v = velocityMap.get(p.id);
      return v && v.velocityTier === 'fast';
    })
    .sort((a, b) => {
      const sA = velocityMap.get(a.id)?.salesCountLast90Days || 0;
      const sB = velocityMap.get(b.id)?.salesCountLast90Days || 0;
      if (sB !== sA) return sB - sA;
      const uA = velocityMap.get(a.id)?.unitsLast30Days || 0;
      const uB = velocityMap.get(b.id)?.unitsLast30Days || 0;
      return uB - uA;
    });

  const fastRows = fastItems.map((p, idx) => {
    const v = velocityMap.get(p.id);
    return {
      '#': idx + 1,
      'Internal ID': sanitizeFormulaCell(p.internalId),
      'Product Name': sanitizeFormulaCell(p.name),
      'Brand': sanitizeFormulaCell(p.brandName),
      'Type': sanitizeFormulaCell(p.typeName),
      'Current Stock': p.stockQuantity || 0,
      '90-Day Sales (Invoices)': v ? v.salesCountLast90Days : 0,
      '30-Day Units Sold': v ? v.unitsLast30Days : 0,
      '30-Day Revenue (PKR)': v ? v.revenueLast30Days : 0,
      'Days of Cover Remaining': v && v.stockDaysOfCover < 1000 ? Math.round(v.stockDaysOfCover) : 'Stockout',
      'Stockout Alert': v?.isStockoutRisk ? 'REORDER URGENT' : 'Healthy',
      'Recommended Action': sanitizeFormulaCell(v?.recommendation || ''),
    };
  });

  const workbook = XLSX.utils.book_new();

  const wsAll = XLSX.utils.json_to_sheet(allRows);
  XLSX.utils.book_append_sheet(workbook, wsAll, 'Velocity Overview');

  if (deadStockRows.length > 0) {
    const wsDead = XLSX.utils.json_to_sheet(deadStockRows);
    XLSX.utils.book_append_sheet(workbook, wsDead, 'Dead Stock Audit');
  }

  if (fastRows.length > 0) {
    const wsFast = XLSX.utils.json_to_sheet(fastRows);
    XLSX.utils.book_append_sheet(workbook, wsFast, 'Fast Movers Priority');
  }

  XLSX.writeFile(workbook, fileName);
}

// ============================================================================
// ANALYTICS SALES EXPORTS: BY ITEM & BY CUSTOMER (SAVED + WALK-IN)
// ============================================================================

export interface SalesExportFilterOptions {
  startDate?: string; // YYYY-MM-DD
  endDate?: string;   // YYYY-MM-DD
  searchQuery?: string;
  selectedProductId?: string; // 'all' or product.id / custom key
  includeZeroSalesItems?: boolean;
  customerTypeFilter?: 'all' | 'saved' | 'walkin' | 'vendor';
  selectedCustomerKey?: string; // 'all' or resolved customerKey
}

export interface SalesByItemLineTransaction {
  saleId: string;
  date: string;
  customerKey: string;
  customerName: string;
  customerCategory: string;
  isWalkIn: boolean;
  customerPhone: string;
  productKey: string;
  productId: string;
  internalId: string;
  productName: string;
  brandName: string;
  typeName: string;
  unit: string;
  grossQty: number;
  returnedQty: number;
  netQty: number;
  unitPrice: number;
  grossLineTotal: number;
  returnedLineTotal: number;
  netLineTotal: number;
  paymentType: string;
  paymentMethod: string;
}

export interface SalesByItemRow {
  productKey: string;
  productId: string;
  internalId: string;
  productName: string;
  brandName: string;
  typeName: string;
  unit: string;
  currentStock: number;
  costPrice: number;
  retailPrice: number;
  isExistingProduct: boolean;
  invoiceCount: number;
  customerCount: number;
  grossQtySold: number;
  returnedQty: number;
  netQtySold: number;
  avgSellingRate: number;
  grossSalesAmount: number;
  returnedAmount: number;
  netRevenue: number;
  estimatedCogs: number;
  estimatedProfit: number;
  customersSummary: string;
  lastSoldDate: string | null;
}

export interface SalesByItemReport {
  rows: SalesByItemRow[];
  transactions: SalesByItemLineTransaction[];
  totals: {
    itemCount: number;
    soldItemCount: number;
    invoiceCount: number;
    grossQty: number;
    returnedQty: number;
    netQty: number;
    grossRevenue: number;
    returnedRevenue: number;
    netRevenue: number;
    estimatedCogs: number;
    estimatedProfit: number;
  };
}

export interface SalesByCustomerInvoiceRow {
  saleId: string;
  date: string;
  customerKey: string;
  customerName: string;
  customerCategory: string;
  isWalkIn: boolean;
  phone: string;
  itemsSummary: string;
  grossQty: number;
  returnedQty: number;
  netQty: number;
  grossAmount: number;
  discountAmount: number;
  returnedAmount: number;
  netAmount: number;
  amountReceived: number;
  balanceDue: number;
  paymentType: string;
  paymentMethod: string;
}

export interface SalesByCustomerLineRow {
  saleId: string;
  date: string;
  customerKey: string;
  customerName: string;
  customerCategory: string;
  isWalkIn: boolean;
  phone: string;
  internalId: string;
  productName: string;
  brandName: string;
  unit: string;
  grossQty: number;
  returnedQty: number;
  netQty: number;
  unitPrice: number;
  netLineTotal: number;
}

export interface SalesByCustomerRow {
  customerKey: string;
  customerName: string;
  customerCategory: 'Saved Customer' | 'Saved Customer (Company)' | 'Vendor Account' | 'Walk-in (Named)' | 'Walk-in';
  isWalkIn: boolean;
  isVendor: boolean;
  phone: string;
  city: string;
  invoiceCount: number;
  grossQty: number;
  returnedQty: number;
  netQty: number;
  grossSalesAmount: number;
  discountTotal: number;
  returnedAmount: number;
  netSalesAmount: number;
  amountReceived: number;
  balanceDue: number;
  paymentMethodsSummary: string;
  itemsPurchasedSummary: string;
  firstSaleDate: string | null;
  lastSaleDate: string | null;
}

export interface SalesByCustomerReport {
  rows: SalesByCustomerRow[];
  invoices: SalesByCustomerInvoiceRow[];
  lineItems: SalesByCustomerLineRow[];
  totals: {
    customerCount: number;
    savedCustomerCount: number;
    walkInCount: number;
    invoiceCount: number;
    grossQty: number;
    returnedQty: number;
    netQty: number;
    grossSalesAmount: number;
    returnedAmount: number;
    netSalesAmount: number;
    amountReceived: number;
    balanceDue: number;
  };
}

function parseSaleDateMs(dateStr?: string): number {
  if (!dateStr) return 0;
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T12:00:00`).getTime();
  }
  const t = new Date(trimmed).getTime();
  return isNaN(t) ? 0 : t;
}

function formatExportDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  const ms = parseSaleDateMs(dateStr);
  if (!ms) return String(dateStr);
  const d = new Date(ms);
  return d.toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' });
}

function filterSalesByDateRange(salesInput: Sale[], startDate?: string, endDate?: string): Sale[] {
  const sales = (salesInput || []).filter(s => !s.isVoided && !s.isReversal);
  if (!startDate && !endDate) return sales;
  const startMs = startDate ? new Date(`${startDate}T00:00:00`).getTime() : null;
  const endMs = endDate ? new Date(`${endDate}T23:59:59.999`).getTime() : null;

  return sales.filter(s => {
    const ms = parseSaleDateMs(s.date || s.createdAt);
    if (!ms) return false;
    if (startMs !== null && ms < startMs) return false;
    if (endMs !== null && ms > endMs) return false;
    return true;
  });
}

function buildCustomerLookupMaps(customers: Customer[] = []) {
  const byId = new Map<string, Customer>();
  const byName = new Map<string, Customer>();
  for (const c of customers) {
    if (c.id) byId.set(c.id, c);
    if (c.name) {
      const normalized = c.name.trim().toLowerCase();
      if (normalized && normalized !== 'walk-in customer' && normalized !== 'walk-in') {
        if (!byName.has(normalized)) byName.set(normalized, c);
      }
    }
  }
  return { byId, byName };
}

function resolveSaleCustomerIdentity(
  sale: Sale,
  byId: Map<string, Customer>,
  byName: Map<string, Customer>
): {
  customerKey: string;
  customerName: string;
  customerCategory: 'Saved Customer' | 'Saved Customer (Company)' | 'Vendor Account' | 'Walk-in (Named)' | 'Walk-in';
  isWalkIn: boolean;
  isVendor: boolean;
  phone: string;
  city: string;
} {
  if (sale.customerId && byId.has(sale.customerId)) {
    const c = byId.get(sale.customerId)!;
    return {
      customerKey: `saved:${c.id}`,
      customerName: c.name,
      customerCategory: c.type === 'company' ? 'Saved Customer (Company)' : 'Saved Customer',
      isWalkIn: false,
      isVendor: false,
      phone: c.phone || sale.customerPhone || '',
      city: c.city || '',
    };
  }

  if (sale.isVendorSale || sale.vendorId) {
    const vName = (sale.vendorName || sale.customerName || 'Vendor Account').trim();
    return {
      customerKey: `vendor:${sale.vendorId || vName.toLowerCase()}`,
      customerName: vName,
      customerCategory: 'Vendor Account',
      isWalkIn: false,
      isVendor: true,
      phone: sale.customerPhone || '',
      city: '',
    };
  }

  const rawName = (sale.customerName || '').trim();
  const normalizedName = rawName.toLowerCase();

  if (normalizedName && normalizedName !== 'walk-in customer' && normalizedName !== 'walk-in' && byName.has(normalizedName)) {
    const matched = byName.get(normalizedName)!;
    return {
      customerKey: `saved:${matched.id}`,
      customerName: matched.name,
      customerCategory: matched.type === 'company' ? 'Saved Customer (Company)' : 'Saved Customer',
      isWalkIn: false,
      isVendor: false,
      phone: matched.phone || sale.customerPhone || '',
      city: matched.city || '',
    };
  }

  if (!rawName || /^(walk[\s-]*in(\s+customer)?|cash(\s+customer)?)$/i.test(rawName)) {
    return {
      customerKey: 'walkin:__general__',
      customerName: 'Walk-in Customer',
      customerCategory: 'Walk-in',
      isWalkIn: true,
      isVendor: false,
      phone: sale.customerPhone || '',
      city: '',
    };
  }

  return {
    customerKey: `walkin:${normalizedName}`,
    customerName: rawName,
    customerCategory: 'Walk-in (Named)',
    isWalkIn: true,
    isVendor: false,
    phone: sale.customerPhone || '',
    city: '',
  };
}

function getRetailPrice(product: Product): number {
  const prices = Array.isArray(product.sellingPrices) ? product.sellingPrices : [];
  const retail = prices.find(sp => sp?.tierName?.toLowerCase()?.includes('retail'))?.price;
  if (typeof retail === 'number' && !isNaN(retail)) return retail;
  const firstValid = prices.find(sp => typeof sp?.price === 'number' && sp.price > 0)?.price;
  return firstValid || 0;
}

export function buildSalesByItemReport(
  products: Product[],
  sales: Sale[],
  customers: Customer[] = [],
  options: SalesExportFilterOptions = {}
): SalesByItemReport {
  const filteredSales = filterSalesByDateRange(sales, options.startDate, options.endDate);
  const { byId: custById, byName: custByName } = buildCustomerLookupMaps(customers);

  const productById = new Map<string, Product>();
  const productByInternalId = new Map<string, Product>();
  for (const p of products) {
    productById.set(p.id, p);
    if (p.internalId) productByInternalId.set(p.internalId.trim().toLowerCase(), p);
  }

  interface ItemAccumulator {
    row: SalesByItemRow;
    invoiceIds: Set<string>;
    customerQtyMap: Map<string, { name: string; qty: number }>;
    lastSoldMs: number;
  }

  const accumulators = new Map<string, ItemAccumulator>();

  // Seed with every item already present in inventory
  for (const p of products) {
    accumulators.set(p.id, {
      row: {
        productKey: p.id,
        productId: p.id,
        internalId: p.internalId || '',
        productName: p.name || '',
        brandName: p.brandName || '',
        typeName: p.typeName || '',
        unit: p.unit || 'Pcs',
        currentStock: typeof p.stockQuantity === 'number' ? p.stockQuantity : 0,
        costPrice: typeof p.costPrice === 'number' ? p.costPrice : 0,
        retailPrice: getRetailPrice(p),
        isExistingProduct: true,
        invoiceCount: 0,
        customerCount: 0,
        grossQtySold: 0,
        returnedQty: 0,
        netQtySold: 0,
        avgSellingRate: 0,
        grossSalesAmount: 0,
        returnedAmount: 0,
        netRevenue: 0,
        estimatedCogs: 0,
        estimatedProfit: 0,
        customersSummary: '',
        lastSoldDate: null,
      },
      invoiceIds: new Set<string>(),
      customerQtyMap: new Map<string, { name: string; qty: number }>(),
      lastSoldMs: 0,
    });
  }

  const allTransactions: SalesByItemLineTransaction[] = [];

  for (const sale of filteredSales) {
    const saleDateStr = sale.date || sale.createdAt || '';
    const saleMs = parseSaleDateMs(saleDateStr);
    const cust = resolveSaleCustomerIdentity(sale, custById, custByName);

    for (const item of sale.items || []) {
      const matchedProd =
        (item.productId && productById.get(item.productId)) ||
        (item.internalId && productByInternalId.get(item.internalId.trim().toLowerCase())) ||
        undefined;

      const productKey = matchedProd
        ? matchedProd.id
        : `custom:${item.productId || item.internalId || item.productName}`;

      if (!accumulators.has(productKey)) {
        accumulators.set(productKey, {
          row: {
            productKey,
            productId: item.productId || productKey,
            internalId: item.internalId || '',
            productName: item.productName || item.customName || 'Unnamed Item',
            brandName: item.brandName || '',
            typeName: item.typeName || '',
            unit: item.unit || 'Pcs',
            currentStock: 0,
            costPrice: item.fifoCost ?? item.costPrice ?? 0,
            retailPrice: item.unitPrice || 0,
            isExistingProduct: false,
            invoiceCount: 0,
            customerCount: 0,
            grossQtySold: 0,
            returnedQty: 0,
            netQtySold: 0,
            avgSellingRate: 0,
            grossSalesAmount: 0,
            returnedAmount: 0,
            netRevenue: 0,
            estimatedCogs: 0,
            estimatedProfit: 0,
            customersSummary: '',
            lastSoldDate: null,
          },
          invoiceIds: new Set<string>(),
          customerQtyMap: new Map<string, { name: string; qty: number }>(),
          lastSoldMs: 0,
        });
      }

      const acc = accumulators.get(productKey)!;
      const grossQty = Number(item.quantity || 0);
      const returnedQty = Number(item.returnedQuantity || 0);
      const netQty = item.netQuantity !== undefined ? Number(item.netQuantity) : Math.max(0, grossQty - returnedQty);
      const unitPrice = Number(item.unitPrice || 0);
      const grossLineTotal = item.totalPrice !== undefined ? Number(item.totalPrice) : grossQty * unitPrice;
      const netLineTotal = item.netTotalPrice !== undefined ? Number(item.netTotalPrice) : netQty * unitPrice;
      const returnedLineTotal = Math.max(0, grossLineTotal - netLineTotal);

      const unitCost =
        typeof item.fifoCost === 'number' && item.fifoCost > 0
          ? item.fifoCost
          : typeof item.costPrice === 'number' && item.costPrice > 0
          ? item.costPrice
          : acc.row.costPrice;
      const lineCogs = netQty * unitCost;

      acc.row.grossQtySold += grossQty;
      acc.row.returnedQty += returnedQty;
      acc.row.netQtySold += netQty;
      acc.row.grossSalesAmount += grossLineTotal;
      acc.row.returnedAmount += returnedLineTotal;
      acc.row.netRevenue += netLineTotal;
      acc.row.estimatedCogs += lineCogs;
      acc.invoiceIds.add(sale.id);

      const existingCustStat = acc.customerQtyMap.get(cust.customerKey);
      if (existingCustStat) {
        existingCustStat.qty += netQty;
      } else {
        acc.customerQtyMap.set(cust.customerKey, { name: cust.customerName, qty: netQty });
      }

      if (saleMs >= acc.lastSoldMs) {
        acc.lastSoldMs = saleMs;
        acc.row.lastSoldDate = saleDateStr;
      }

      allTransactions.push({
        saleId: sale.id,
        date: saleDateStr,
        customerKey: cust.customerKey,
        customerName: cust.customerName,
        customerCategory: cust.customerCategory,
        isWalkIn: cust.isWalkIn,
        customerPhone: cust.phone,
        productKey,
        productId: acc.row.productId,
        internalId: acc.row.internalId,
        productName: acc.row.productName,
        brandName: acc.row.brandName,
        typeName: acc.row.typeName,
        unit: acc.row.unit,
        grossQty,
        returnedQty,
        netQty,
        unitPrice,
        grossLineTotal,
        returnedLineTotal,
        netLineTotal,
        paymentType: sale.paymentType || 'cash',
        paymentMethod: sale.paymentMethod || 'Cash',
      });
    }
  }

  // Finalize computed fields on each item row
  const finalizedRows: SalesByItemRow[] = [];
  for (const acc of accumulators.values()) {
    const r = acc.row;
    r.invoiceCount = acc.invoiceIds.size;
    r.customerCount = acc.customerQtyMap.size;
    r.avgSellingRate = r.netQtySold > 0 ? Math.round((r.netRevenue / r.netQtySold) * 100) / 100 : r.retailPrice;
    r.estimatedProfit = r.netRevenue - r.estimatedCogs;
    const sortedCusts = Array.from(acc.customerQtyMap.values()).sort((a, b) => b.qty - a.qty);
    r.customersSummary = sortedCusts
      .slice(0, 6)
      .map(c => `${c.name} (${c.qty})`)
      .join(', ') + (sortedCusts.length > 6 ? ` +${sortedCusts.length - 6} more` : '');
    finalizedRows.push(r);
  }

  // Apply item filters
  const q = (options.searchQuery || '').trim().toLowerCase();
  const includeZero = options.includeZeroSalesItems !== undefined ? options.includeZeroSalesItems : true;
  const selectedId = options.selectedProductId && options.selectedProductId !== 'all' ? options.selectedProductId : null;

  const filteredRows = finalizedRows
    .filter(r => {
      if (selectedId && r.productKey !== selectedId && r.productId !== selectedId) return false;
      if (!includeZero && r.invoiceCount === 0 && r.grossQtySold === 0) return false;
      if (q) {
        const hit =
          r.productName.toLowerCase().includes(q) ||
          r.internalId.toLowerCase().includes(q) ||
          r.brandName.toLowerCase().includes(q) ||
          r.typeName.toLowerCase().includes(q) ||
          r.customersSummary.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (b.netRevenue !== a.netRevenue) return b.netRevenue - a.netRevenue;
      if (b.netQtySold !== a.netQtySold) return b.netQtySold - a.netQtySold;
      return a.productName.localeCompare(b.productName);
    });

  const allowedProductKeys = new Set(filteredRows.map(r => r.productKey));
  const filteredTransactions = allTransactions
    .filter(t => allowedProductKeys.has(t.productKey))
    .sort((a, b) => parseSaleDateMs(b.date) - parseSaleDateMs(a.date));

  const distinctInvoices = new Set(filteredTransactions.map(t => t.saleId));
  const totals = {
    itemCount: filteredRows.length,
    soldItemCount: filteredRows.filter(r => r.invoiceCount > 0).length,
    invoiceCount: distinctInvoices.size,
    grossQty: filteredRows.reduce((s, r) => s + r.grossQtySold, 0),
    returnedQty: filteredRows.reduce((s, r) => s + r.returnedQty, 0),
    netQty: filteredRows.reduce((s, r) => s + r.netQtySold, 0),
    grossRevenue: filteredRows.reduce((s, r) => s + r.grossSalesAmount, 0),
    returnedRevenue: filteredRows.reduce((s, r) => s + r.returnedAmount, 0),
    netRevenue: filteredRows.reduce((s, r) => s + r.netRevenue, 0),
    estimatedCogs: filteredRows.reduce((s, r) => s + r.estimatedCogs, 0),
    estimatedProfit: filteredRows.reduce((s, r) => s + r.estimatedProfit, 0),
  };

  return {
    rows: filteredRows,
    transactions: filteredTransactions,
    totals,
  };
}

export function buildSalesByCustomerReport(
  sales: Sale[],
  customers: Customer[] = [],
  options: SalesExportFilterOptions = {}
): SalesByCustomerReport {
  const filteredSales = filterSalesByDateRange(sales, options.startDate, options.endDate);
  const { byId: custById, byName: custByName } = buildCustomerLookupMaps(customers);

  interface CustomerAccumulator {
    row: SalesByCustomerRow;
    paymentMethods: Set<string>;
    itemQtyMap: Map<string, { label: string; qty: number }>;
    firstMs: number;
    lastMs: number;
  }

  const accumulators = new Map<string, CustomerAccumulator>();
  const allInvoices: SalesByCustomerInvoiceRow[] = [];
  const allLineItems: SalesByCustomerLineRow[] = [];

  for (const sale of filteredSales) {
    const cust = resolveSaleCustomerIdentity(sale, custById, custByName);
    const saleDateStr = sale.date || sale.createdAt || '';
    const saleMs = parseSaleDateMs(saleDateStr);

    if (!accumulators.has(cust.customerKey)) {
      accumulators.set(cust.customerKey, {
        row: {
          customerKey: cust.customerKey,
          customerName: cust.customerName,
          customerCategory: cust.customerCategory,
          isWalkIn: cust.isWalkIn,
          isVendor: cust.isVendor,
          phone: cust.phone,
          city: cust.city,
          invoiceCount: 0,
          grossQty: 0,
          returnedQty: 0,
          netQty: 0,
          grossSalesAmount: 0,
          discountTotal: 0,
          returnedAmount: 0,
          netSalesAmount: 0,
          amountReceived: 0,
          balanceDue: 0,
          paymentMethodsSummary: '',
          itemsPurchasedSummary: '',
          firstSaleDate: null,
          lastSaleDate: null,
        },
        paymentMethods: new Set<string>(),
        itemQtyMap: new Map<string, { label: string; qty: number }>(),
        firstMs: Number.MAX_SAFE_INTEGER,
        lastMs: 0,
      });
    }

    const acc = accumulators.get(cust.customerKey)!;
    if (!acc.row.phone && cust.phone) acc.row.phone = cust.phone;

    let invGrossQty = 0;
    let invReturnedQty = 0;
    let invNetQty = 0;
    const invItemLabels: string[] = [];

    for (const item of sale.items || []) {
      const grossQty = Number(item.quantity || 0);
      const returnedQty = Number(item.returnedQuantity || 0);
      const netQty = item.netQuantity !== undefined ? Number(item.netQuantity) : Math.max(0, grossQty - returnedQty);
      const unitPrice = Number(item.unitPrice || 0);
      const netLineTotal = item.netTotalPrice !== undefined ? Number(item.netTotalPrice) : netQty * unitPrice;

      invGrossQty += grossQty;
      invReturnedQty += returnedQty;
      invNetQty += netQty;

      const label = item.productName || item.customName || item.internalId || 'Item';
      invItemLabels.push(`${label} ×${netQty}`);

      const itemKey = item.productId || item.internalId || label.toLowerCase();
      const prevItem = acc.itemQtyMap.get(itemKey);
      if (prevItem) {
        prevItem.qty += netQty;
      } else {
        acc.itemQtyMap.set(itemKey, { label, qty: netQty });
      }

      allLineItems.push({
        saleId: sale.id,
        date: saleDateStr,
        customerKey: cust.customerKey,
        customerName: cust.customerName,
        customerCategory: cust.customerCategory,
        isWalkIn: cust.isWalkIn,
        phone: acc.row.phone,
        internalId: item.internalId || '',
        productName: label,
        brandName: item.brandName || '',
        unit: item.unit || 'Pcs',
        grossQty,
        returnedQty,
        netQty,
        unitPrice,
        netLineTotal,
      });
    }

    const grossAmount = Number(sale.totalAmount || 0);
    const discountAmount = Number(sale.discountAmount || 0);
    const returnedAmount = Number(sale.totalReturnedAmount || 0);
    const netAmount = sale.netAmount !== undefined ? Number(sale.netAmount) : Math.max(0, grossAmount - returnedAmount);
    const amountReceived =
      sale.netAmountReceived !== undefined ? Number(sale.netAmountReceived) : Number(sale.amountReceived || 0);
    const balanceDue =
      sale.netBalanceDue !== undefined
        ? Number(sale.netBalanceDue)
        : Number(sale.balanceDue !== undefined ? sale.balanceDue : Math.max(0, netAmount - amountReceived));

    acc.row.invoiceCount += 1;
    acc.row.grossQty += invGrossQty;
    acc.row.returnedQty += invReturnedQty;
    acc.row.netQty += invNetQty;
    acc.row.grossSalesAmount += grossAmount;
    acc.row.discountTotal += discountAmount;
    acc.row.returnedAmount += returnedAmount;
    acc.row.netSalesAmount += netAmount;
    acc.row.amountReceived += amountReceived;
    acc.row.balanceDue += balanceDue;

    acc.paymentMethods.add(sale.paymentMethod || (sale.paymentType === 'credit' ? 'Credit / Khata' : 'Cash'));

    if (saleMs > 0) {
      if (saleMs < acc.firstMs) {
        acc.firstMs = saleMs;
        acc.row.firstSaleDate = saleDateStr;
      }
      if (saleMs >= acc.lastMs) {
        acc.lastMs = saleMs;
        acc.row.lastSaleDate = saleDateStr;
      }
    }

    allInvoices.push({
      saleId: sale.id,
      date: saleDateStr,
      customerKey: cust.customerKey,
      customerName: cust.customerName,
      customerCategory: cust.customerCategory,
      isWalkIn: cust.isWalkIn,
      phone: acc.row.phone,
      itemsSummary: invItemLabels.join(', '),
      grossQty: invGrossQty,
      returnedQty: invReturnedQty,
      netQty: invNetQty,
      grossAmount,
      discountAmount,
      returnedAmount,
      netAmount,
      amountReceived,
      balanceDue,
      paymentType: sale.paymentType || 'cash',
      paymentMethod: sale.paymentMethod || 'Cash',
    });
  }

  const finalizedRows: SalesByCustomerRow[] = [];
  for (const acc of accumulators.values()) {
    const r = acc.row;
    r.paymentMethodsSummary = Array.from(acc.paymentMethods).join(', ');
    const sortedItems = Array.from(acc.itemQtyMap.values()).sort((a, b) => b.qty - a.qty);
    r.itemsPurchasedSummary =
      sortedItems
        .slice(0, 6)
        .map(it => `${it.label} (${it.qty})`)
        .join(', ') + (sortedItems.length > 6 ? ` +${sortedItems.length - 6} more` : '');
    finalizedRows.push(r);
  }

  const q = (options.searchQuery || '').trim().toLowerCase();
  const typeFilter = options.customerTypeFilter || 'all';
  const selectedKey = options.selectedCustomerKey && options.selectedCustomerKey !== 'all' ? options.selectedCustomerKey : null;

  const filteredRows = finalizedRows
    .filter(r => {
      if (selectedKey && r.customerKey !== selectedKey) return false;
      if (typeFilter === 'saved' && (r.isWalkIn || r.isVendor)) return false;
      if (typeFilter === 'walkin' && !r.isWalkIn) return false;
      if (typeFilter === 'vendor' && !r.isVendor) return false;
      if (q) {
        const hit =
          r.customerName.toLowerCase().includes(q) ||
          r.phone.toLowerCase().includes(q) ||
          r.city.toLowerCase().includes(q) ||
          r.customerCategory.toLowerCase().includes(q) ||
          r.itemsPurchasedSummary.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (b.netSalesAmount !== a.netSalesAmount) return b.netSalesAmount - a.netSalesAmount;
      if (b.invoiceCount !== a.invoiceCount) return b.invoiceCount - a.invoiceCount;
      return a.customerName.localeCompare(b.customerName);
    });

  const allowedKeys = new Set(filteredRows.map(r => r.customerKey));
  const filteredInvoices = allInvoices
    .filter(inv => allowedKeys.has(inv.customerKey))
    .sort((a, b) => parseSaleDateMs(b.date) - parseSaleDateMs(a.date));
  const filteredLineItems = allLineItems
    .filter(li => allowedKeys.has(li.customerKey))
    .sort((a, b) => parseSaleDateMs(b.date) - parseSaleDateMs(a.date));

  const totals = {
    customerCount: filteredRows.length,
    savedCustomerCount: filteredRows.filter(r => !r.isWalkIn && !r.isVendor).length,
    walkInCount: filteredRows.filter(r => r.isWalkIn).length,
    invoiceCount: filteredRows.reduce((s, r) => s + r.invoiceCount, 0),
    grossQty: filteredRows.reduce((s, r) => s + r.grossQty, 0),
    returnedQty: filteredRows.reduce((s, r) => s + r.returnedQty, 0),
    netQty: filteredRows.reduce((s, r) => s + r.netQty, 0),
    grossSalesAmount: filteredRows.reduce((s, r) => s + r.grossSalesAmount, 0),
    returnedAmount: filteredRows.reduce((s, r) => s + r.returnedAmount, 0),
    netSalesAmount: filteredRows.reduce((s, r) => s + r.netSalesAmount, 0),
    amountReceived: filteredRows.reduce((s, r) => s + r.amountReceived, 0),
    balanceDue: filteredRows.reduce((s, r) => s + r.balanceDue, 0),
  };

  return {
    rows: filteredRows,
    invoices: filteredInvoices,
    lineItems: filteredLineItems,
    totals,
  };
}

function buildSalesByItemSheetRows(report: SalesByItemReport) {
  const rows = report.rows.map((r, idx) => ({
    '#': idx + 1,
    'Internal ID': sanitizeFormulaCell(r.internalId || 'Custom'),
    'Product / Item Name': sanitizeFormulaCell(r.productName),
    'Brand': sanitizeFormulaCell(r.brandName),
    'Category / Type': sanitizeFormulaCell(r.typeName),
    'Unit': sanitizeFormulaCell(r.unit),
    'Current Stock': r.currentStock,
    'Invoices Count': r.invoiceCount,
    'Customers Count': r.customerCount,
    'Gross Qty Sold': r.grossQtySold,
    'Returned Qty': r.returnedQty,
    'Net Qty Sold': r.netQtySold,
    'Avg Selling Rate (PKR)': r.avgSellingRate,
    'Gross Sales (PKR)': r.grossSalesAmount,
    'Returned Amount (PKR)': r.returnedAmount,
    'Net Sales Revenue (PKR)': r.netRevenue,
    'Est. COGS (PKR)': r.estimatedCogs,
    'Est. Gross Profit (PKR)': r.estimatedProfit,
    'Customers / Walk-ins Bought': sanitizeFormulaCell(r.customersSummary || (r.invoiceCount === 0 ? 'No sales in period' : '')),
    'Last Sold Date': sanitizeFormulaCell(r.lastSoldDate ? formatExportDate(r.lastSoldDate) : 'Never / Not in Range'),
  }));

  if (rows.length > 0) {
    rows.push({
      '#': '' as any,
      'Internal ID': sanitizeFormulaCell('TOTAL'),
      'Product / Item Name': sanitizeFormulaCell(`${report.totals.itemCount} Items (${report.totals.soldItemCount} Sold)`),
      'Brand': '',
      'Category / Type': '',
      'Unit': '',
      'Current Stock': '' as any,
      'Invoices Count': report.totals.invoiceCount,
      'Customers Count': '' as any,
      'Gross Qty Sold': report.totals.grossQty,
      'Returned Qty': report.totals.returnedQty,
      'Net Qty Sold': report.totals.netQty,
      'Avg Selling Rate (PKR)': '' as any,
      'Gross Sales (PKR)': report.totals.grossRevenue,
      'Returned Amount (PKR)': report.totals.returnedRevenue,
      'Net Sales Revenue (PKR)': report.totals.netRevenue,
      'Est. COGS (PKR)': report.totals.estimatedCogs,
      'Est. Gross Profit (PKR)': report.totals.estimatedProfit,
      'Customers / Walk-ins Bought': '',
      'Last Sold Date': '',
    });
  }

  return rows;
}

function buildSalesByCustomerSheetRows(report: SalesByCustomerReport) {
  const rows = report.rows.map((r, idx) => ({
    '#': idx + 1,
    'Customer Name': sanitizeFormulaCell(r.customerName),
    'Customer Type': sanitizeFormulaCell(r.customerCategory),
    'Phone': sanitizeFormulaCell(r.phone || ''),
    'City': sanitizeFormulaCell(r.city || ''),
    'Invoices Count': r.invoiceCount,
    'Gross Qty': r.grossQty,
    'Returned Qty': r.returnedQty,
    'Net Units Bought': r.netQty,
    'Gross Sales (PKR)': r.grossSalesAmount,
    'Discounts (PKR)': r.discountTotal,
    'Returns / Credits (PKR)': r.returnedAmount,
    'Net Sales Revenue (PKR)': r.netSalesAmount,
    'Amount Received (PKR)': r.amountReceived,
    'Balance Due (PKR)': r.balanceDue,
    'Payment Methods': sanitizeFormulaCell(r.paymentMethodsSummary),
    'Items Purchased': sanitizeFormulaCell(r.itemsPurchasedSummary),
    'First Sale Date': sanitizeFormulaCell(r.firstSaleDate ? formatExportDate(r.firstSaleDate) : ''),
    'Last Sale Date': sanitizeFormulaCell(r.lastSaleDate ? formatExportDate(r.lastSaleDate) : ''),
  }));

  if (rows.length > 0) {
    rows.push({
      '#': '' as any,
      'Customer Name': sanitizeFormulaCell(`TOTAL (${report.totals.customerCount} Customers / Walk-ins)`),
      'Customer Type': sanitizeFormulaCell(`${report.totals.savedCustomerCount} Saved, ${report.totals.walkInCount} Walk-in`),
      'Phone': '',
      'City': '',
      'Invoices Count': report.totals.invoiceCount,
      'Gross Qty': report.totals.grossQty,
      'Returned Qty': report.totals.returnedQty,
      'Net Units Bought': report.totals.netQty,
      'Gross Sales (PKR)': report.totals.grossSalesAmount,
      'Discounts (PKR)': '' as any,
      'Returns / Credits (PKR)': report.totals.returnedAmount,
      'Net Sales Revenue (PKR)': report.totals.netSalesAmount,
      'Amount Received (PKR)': report.totals.amountReceived,
      'Balance Due (PKR)': report.totals.balanceDue,
      'Payment Methods': '',
      'Items Purchased': '',
      'First Sale Date': '',
      'Last Sale Date': '',
    });
  }

  return rows;
}

export function exportSalesByItemToExcel(
  products: Product[],
  sales: Sale[],
  customers: Customer[] = [],
  options: SalesExportFilterOptions = {},
  fileName?: string
): void {
  const report = buildSalesByItemReport(products, sales, customers, options);
  const summaryRows = buildSalesByItemSheetRows(report);

  const detailRows = report.transactions.map((t, idx) => ({
    '#': idx + 1,
    'Date': sanitizeFormulaCell(formatExportDate(t.date)),
    'Invoice #': sanitizeFormulaCell(t.saleId),
    'Internal ID': sanitizeFormulaCell(t.internalId || 'Custom'),
    'Product / Item Name': sanitizeFormulaCell(t.productName),
    'Brand': sanitizeFormulaCell(t.brandName),
    'Category': sanitizeFormulaCell(t.typeName),
    'Customer Name': sanitizeFormulaCell(t.customerName),
    'Customer Type': sanitizeFormulaCell(t.customerCategory),
    'Phone': sanitizeFormulaCell(t.customerPhone),
    'Gross Qty': t.grossQty,
    'Returned Qty': t.returnedQty,
    'Net Qty': t.netQty,
    'Unit': sanitizeFormulaCell(t.unit),
    'Unit Rate (PKR)': t.unitPrice,
    'Gross Total (PKR)': t.grossLineTotal,
    'Returned (PKR)': t.returnedLineTotal,
    'Net Line Total (PKR)': t.netLineTotal,
    'Payment Type': sanitizeFormulaCell(t.paymentType),
    'Payment Method': sanitizeFormulaCell(t.paymentMethod),
  }));

  const workbook = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(
    summaryRows.length > 0 ? summaryRows : [{ Notice: 'No matching items found' }]
  );
  wsSummary['!cols'] = [
    { wch: 6 },  // #
    { wch: 14 }, // Internal ID
    { wch: 28 }, // Product Name
    { wch: 16 }, // Brand
    { wch: 16 }, // Type
    { wch: 8 },  // Unit
    { wch: 14 }, // Stock
    { wch: 14 }, // Invoices
    { wch: 14 }, // Customers
    { wch: 14 }, // Gross Qty
    { wch: 13 }, // Returned Qty
    { wch: 13 }, // Net Qty
    { wch: 18 }, // Avg Rate
    { wch: 18 }, // Gross Sales
    { wch: 18 }, // Returned Amt
    { wch: 20 }, // Net Sales
    { wch: 18 }, // Est COGS
    { wch: 20 }, // Est Profit
    { wch: 36 }, // Customers Summary
    { wch: 18 }, // Last Sold
  ];
  XLSX.utils.book_append_sheet(workbook, wsSummary, 'Sales by Item');

  if (detailRows.length > 0) {
    const wsDetails = XLSX.utils.json_to_sheet(detailRows);
    wsDetails['!cols'] = [
      { wch: 6 },  // #
      { wch: 14 }, // Date
      { wch: 16 }, // Invoice
      { wch: 14 }, // Internal ID
      { wch: 26 }, // Product
      { wch: 14 }, // Brand
      { wch: 14 }, // Category
      { wch: 24 }, // Customer Name
      { wch: 22 }, // Customer Type
      { wch: 15 }, // Phone
      { wch: 11 }, // Gross Qty
      { wch: 12 }, // Returned Qty
      { wch: 11 }, // Net Qty
      { wch: 8 },  // Unit
      { wch: 15 }, // Rate
      { wch: 16 }, // Gross
      { wch: 14 }, // Returned
      { wch: 17 }, // Net
      { wch: 14 }, // Pay Type
      { wch: 16 }, // Pay Method
    ];
    XLSX.utils.book_append_sheet(workbook, wsDetails, 'Item Sales Breakdown');
  }

  const finalName = fileName || `sales_by_item_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(workbook, finalName);
}

export function exportSalesByItemToCSV(
  products: Product[],
  sales: Sale[],
  customers: Customer[] = [],
  options: SalesExportFilterOptions = {},
  fileName?: string
): void {
  const report = buildSalesByItemReport(products, sales, customers, options);
  const rows = buildSalesByItemSheetRows(report);
  const worksheet = XLSX.utils.json_to_sheet(
    rows.length > 0 ? rows : [{ Notice: 'No matching items found' }]
  );
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sales by Item');
  const finalName = fileName || `sales_by_item_${new Date().toISOString().slice(0, 10)}.csv`;
  XLSX.writeFile(workbook, finalName, { bookType: 'csv' });
}

export function exportSalesByCustomerToExcel(
  sales: Sale[],
  customers: Customer[] = [],
  options: SalesExportFilterOptions = {},
  fileName?: string
): void {
  const report = buildSalesByCustomerReport(sales, customers, options);
  const summaryRows = buildSalesByCustomerSheetRows(report);

  const invoiceRows = report.invoices.map((inv, idx) => ({
    '#': idx + 1,
    'Date': sanitizeFormulaCell(formatExportDate(inv.date)),
    'Invoice #': sanitizeFormulaCell(inv.saleId),
    'Customer Name': sanitizeFormulaCell(inv.customerName),
    'Customer Type': sanitizeFormulaCell(inv.customerCategory),
    'Phone': sanitizeFormulaCell(inv.phone || ''),
    'Items Summary': sanitizeFormulaCell(inv.itemsSummary),
    'Gross Qty': inv.grossQty,
    'Returned Qty': inv.returnedQty,
    'Net Qty': inv.netQty,
    'Gross Invoice (PKR)': inv.grossAmount,
    'Discount (PKR)': inv.discountAmount,
    'Returns / Credits (PKR)': inv.returnedAmount,
    'Net Invoice (PKR)': inv.netAmount,
    'Amount Received (PKR)': inv.amountReceived,
    'Balance Due (PKR)': inv.balanceDue,
    'Payment Type': sanitizeFormulaCell(inv.paymentType),
    'Payment Method': sanitizeFormulaCell(inv.paymentMethod),
  }));

  const itemDetailRows = report.lineItems.map((li, idx) => ({
    '#': idx + 1,
    'Date': sanitizeFormulaCell(formatExportDate(li.date)),
    'Invoice #': sanitizeFormulaCell(li.saleId),
    'Customer Name': sanitizeFormulaCell(li.customerName),
    'Customer Type': sanitizeFormulaCell(li.customerCategory),
    'Phone': sanitizeFormulaCell(li.phone || ''),
    'Internal ID': sanitizeFormulaCell(li.internalId || 'Custom'),
    'Product / Item Name': sanitizeFormulaCell(li.productName),
    'Brand': sanitizeFormulaCell(li.brandName),
    'Gross Qty': li.grossQty,
    'Returned Qty': li.returnedQty,
    'Net Qty': li.netQty,
    'Unit': sanitizeFormulaCell(li.unit),
    'Unit Rate (PKR)': li.unitPrice,
    'Net Line Total (PKR)': li.netLineTotal,
  }));

  const workbook = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(
    summaryRows.length > 0 ? summaryRows : [{ Notice: 'No matching customer or walk-in sales found' }]
  );
  wsSummary['!cols'] = [
    { wch: 6 },  // #
    { wch: 28 }, // Customer Name
    { wch: 22 }, // Customer Type
    { wch: 16 }, // Phone
    { wch: 14 }, // City
    { wch: 14 }, // Invoices
    { wch: 12 }, // Gross Qty
    { wch: 12 }, // Returned Qty
    { wch: 15 }, // Net Units
    { wch: 18 }, // Gross Sales
    { wch: 15 }, // Discounts
    { wch: 18 }, // Returns
    { wch: 20 }, // Net Sales
    { wch: 18 }, // Received
    { wch: 18 }, // Balance Due
    { wch: 22 }, // Payment Methods
    { wch: 38 }, // Items Purchased
    { wch: 15 }, // First Sale
    { wch: 15 }, // Last Sale
  ];
  XLSX.utils.book_append_sheet(workbook, wsSummary, 'Sales by Customer');

  if (invoiceRows.length > 0) {
    const wsInvoices = XLSX.utils.json_to_sheet(invoiceRows);
    wsInvoices['!cols'] = [
      { wch: 6 },  // #
      { wch: 14 }, // Date
      { wch: 16 }, // Invoice #
      { wch: 26 }, // Customer Name
      { wch: 22 }, // Customer Type
      { wch: 15 }, // Phone
      { wch: 38 }, // Items Summary
      { wch: 11 }, // Gross Qty
      { wch: 12 }, // Returned Qty
      { wch: 11 }, // Net Qty
      { wch: 18 }, // Gross Inv
      { wch: 14 }, // Discount
      { wch: 18 }, // Returns
      { wch: 18 }, // Net Inv
      { wch: 18 }, // Received
      { wch: 16 }, // Balance Due
      { wch: 14 }, // Pay Type
      { wch: 16 }, // Pay Method
    ];
    XLSX.utils.book_append_sheet(workbook, wsInvoices, 'Customer Invoices');
  }

  if (itemDetailRows.length > 0) {
    const wsItems = XLSX.utils.json_to_sheet(itemDetailRows);
    wsItems['!cols'] = [
      { wch: 6 },  // #
      { wch: 14 }, // Date
      { wch: 16 }, // Invoice #
      { wch: 26 }, // Customer Name
      { wch: 22 }, // Customer Type
      { wch: 15 }, // Phone
      { wch: 14 }, // Internal ID
      { wch: 26 }, // Product
      { wch: 14 }, // Brand
      { wch: 11 }, // Gross Qty
      { wch: 12 }, // Returned Qty
      { wch: 11 }, // Net Qty
      { wch: 8 },  // Unit
      { wch: 15 }, // Unit Rate
      { wch: 18 }, // Net Line Total
    ];
    XLSX.utils.book_append_sheet(workbook, wsItems, 'Items by Customer');
  }

  const finalName = fileName || `sales_by_customer_and_walkin_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(workbook, finalName);
}

export function exportSalesByCustomerToCSV(
  sales: Sale[],
  customers: Customer[] = [],
  options: SalesExportFilterOptions = {},
  fileName?: string
): void {
  const report = buildSalesByCustomerReport(sales, customers, options);
  const rows = buildSalesByCustomerSheetRows(report);
  const worksheet = XLSX.utils.json_to_sheet(
    rows.length > 0 ? rows : [{ Notice: 'No matching customer or walk-in sales found' }]
  );
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Sales by Customer');
  const finalName = fileName || `sales_by_customer_and_walkin_${new Date().toISOString().slice(0, 10)}.csv`;
  XLSX.writeFile(workbook, finalName, { bookType: 'csv' });
}

export function exportCombinedSalesReportToExcel(
  products: Product[],
  sales: Sale[],
  customers: Customer[] = [],
  options: SalesExportFilterOptions = {},
  fileName?: string
): void {
  const itemReport = buildSalesByItemReport(products, sales, customers, options);
  const customerReport = buildSalesByCustomerReport(sales, customers, options);

  const itemRows = buildSalesByItemSheetRows(itemReport);
  const customerRows = buildSalesByCustomerSheetRows(customerReport);
  const lineRows = itemReport.transactions.map((t, idx) => ({
    '#': idx + 1,
    'Date': sanitizeFormulaCell(formatExportDate(t.date)),
    'Invoice #': sanitizeFormulaCell(t.saleId),
    'Internal ID': sanitizeFormulaCell(t.internalId || 'Custom'),
    'Product / Item Name': sanitizeFormulaCell(t.productName),
    'Brand': sanitizeFormulaCell(t.brandName),
    'Customer Name': sanitizeFormulaCell(t.customerName),
    'Customer Type': sanitizeFormulaCell(t.customerCategory),
    'Phone': sanitizeFormulaCell(t.customerPhone),
    'Gross Qty': t.grossQty,
    'Returned Qty': t.returnedQty,
    'Net Qty': t.netQty,
    'Unit Rate (PKR)': t.unitPrice,
    'Net Line Total (PKR)': t.netLineTotal,
    'Payment Type': sanitizeFormulaCell(t.paymentType),
  }));

  const workbook = XLSX.utils.book_new();

  const wsItem = XLSX.utils.json_to_sheet(itemRows.length > 0 ? itemRows : [{ Notice: 'No matching items found' }]);
  wsItem['!cols'] = [
    { wch: 6 }, { wch: 14 }, { wch: 28 }, { wch: 16 }, { wch: 16 }, { wch: 8 },
    { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 13 }, { wch: 13 },
    { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 18 }, { wch: 20 },
    { wch: 36 }, { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(workbook, wsItem, 'Sales by Item');

  const wsCust = XLSX.utils.json_to_sheet(customerRows.length > 0 ? customerRows : [{ Notice: 'No matching customers found' }]);
  wsCust['!cols'] = [
    { wch: 6 }, { wch: 28 }, { wch: 22 }, { wch: 16 }, { wch: 14 }, { wch: 14 },
    { wch: 12 }, { wch: 12 }, { wch: 15 }, { wch: 18 }, { wch: 15 }, { wch: 18 },
    { wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 22 }, { wch: 38 }, { wch: 15 }, { wch: 15 },
  ];
  XLSX.utils.book_append_sheet(workbook, wsCust, 'Sales by Customer & Walk-in');

  if (lineRows.length > 0) {
    const wsLines = XLSX.utils.json_to_sheet(lineRows);
    wsLines['!cols'] = [
      { wch: 6 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 26 }, { wch: 14 },
      { wch: 24 }, { wch: 22 }, { wch: 15 }, { wch: 11 }, { wch: 12 }, { wch: 11 },
      { wch: 15 }, { wch: 18 }, { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(workbook, wsLines, 'Itemized Sales Log');
  }

  const finalName = fileName || `complete_sales_report_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(workbook, finalName);
}

// ============================================================================
// P&L, ROZNAMCHA (DAILY CASH BOOK), DAILY CLOSING & AUDIT LOG EXPORTS
// ============================================================================

export interface RoznamchaAndPLExportPayload {
  dateRangeLabel: string;
  startDate: string;
  endDate: string;
  financialSummary: {
    netRevenue: number;
    grossSales: number;
    salesReturns: number;
    cogs: number;
    grossProfit: number;
    grossMarginPct: number;
    operatingExpenses: number;
    netOperatingProfit: number;
    netMarginPct: number;
  };
  roznamchaRows: UnifiedRoznamchaRow[];
  roznamchaSummary: RoznamchaSummary;
  loanBook: LoanAccountSummary[];
  dailyClosings: DailyClosing[];
  supplierMetrics: SupplierTargetAndCapMetrics;
  auditLogs: SystemAuditLog[];
}

export function exportRoznamchaAndPLToExcel(
  payload: RoznamchaAndPLExportPayload,
  fileName?: string
): void {
  const workbook = XLSX.utils.book_new();
  const { financialSummary: pl, roznamchaRows, roznamchaSummary: rs, loanBook, dailyClosings, supplierMetrics, auditLogs } = payload;

  // Sheet 1: P&L & Cash Reconciliation
  const sheet1Rows = [
    { 'Section': 'PERIOD', 'Metric': 'Reporting Range', 'Amount (PKR)': 0, 'Notes': payload.dateRangeLabel },
    { 'Section': 'BUSINESS P&L (PROFIT)', 'Metric': 'Gross Sales Revenue', 'Amount (PKR)': pl.grossSales, 'Notes': 'Excludes voided invoices' },
    { 'Section': 'BUSINESS P&L (PROFIT)', 'Metric': 'Less: Sales Returns & Allowances', 'Amount (PKR)': -pl.salesReturns, 'Notes': 'Active credit notes / returns' },
    { 'Section': 'BUSINESS P&L (PROFIT)', 'Metric': 'Net Sales Revenue', 'Amount (PKR)': pl.netRevenue, 'Notes': '' },
    { 'Section': 'BUSINESS P&L (PROFIT)', 'Metric': 'Less: Cost of Goods Sold (COGS)', 'Amount (PKR)': -pl.cogs, 'Notes': 'FIFO batch / unit cost basis' },
    { 'Section': 'BUSINESS P&L (PROFIT)', 'Metric': 'Gross Profit', 'Amount (PKR)': pl.grossProfit, 'Notes': `Margin: ${pl.grossMarginPct.toFixed(1)}%` },
    { 'Section': 'BUSINESS P&L (PROFIT)', 'Metric': 'Less: Business Operating Expenses (OPEX)', 'Amount (PKR)': -pl.operatingExpenses, 'Notes': 'Excludes personal, owner drawings, loans & transfers' },
    { 'Section': 'BUSINESS P&L (PROFIT)', 'Metric': 'Net Operating Business Profit', 'Amount (PKR)': pl.netOperatingProfit, 'Notes': `Net Margin: ${pl.netMarginPct.toFixed(1)}%` },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Opening Cash Drawer Balance', 'Amount (PKR)': rs.openingDrawerBalance, 'Notes': `Prior to ${payload.startDate || 'start'}` },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Opening Bank Balance', 'Amount (PKR)': rs.openingBankBalance, 'Notes': `Prior to ${payload.startDate || 'start'}` },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Period Cash In (Business)', 'Amount (PKR)': rs.periodBusinessIn, 'Notes': 'Sales, customer khata, vendor refunds, manual business in' },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Period Cash Out (Business)', 'Amount (PKR)': -rs.periodBusinessOut, 'Notes': 'OPEX, supplier bills, khata refunds, manual business out' },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Personal / Household Inflows', 'Amount (PKR)': rs.periodPersonalIn, 'Notes': 'Excluded from business P&L profit' },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Personal / Household Outflows', 'Amount (PKR)': -rs.periodPersonalOut, 'Notes': 'Excluded from business P&L profit' },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Owner Capital Added / (Withdrawn)', 'Amount (PKR)': rs.periodOwnerCapitalAdded - rs.periodOwnerWithdrawals, 'Notes': `In: ${rs.periodOwnerCapitalAdded} | Out: ${rs.periodOwnerWithdrawals}` },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Loans Taken / (Loans Given)', 'Amount (PKR)': (rs.periodLoanTaken + rs.periodLoanGivenRepaid) - (rs.periodLoanGiven + rs.periodLoanTakenRepaid), 'Notes': 'Net non-business loan cash impact' },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Current Cash Drawer Balance', 'Amount (PKR)': rs.currentDrawerBalance, 'Notes': 'Physical cash in till / drawer' },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Current Bank Account Balance', 'Amount (PKR)': rs.currentBankBalance, 'Notes': 'Bank / JazzCash / Easypaisa / Cheque' },
    { 'Section': 'CASH POSITION (SINGLE SOURCE)', 'Metric': 'Total Cash in Hand (Drawer + Bank)', 'Amount (PKR)': rs.totalCashInHand, 'Notes': 'Contra transfers net to 0' },
  ];
  const ws1 = XLSX.utils.json_to_sheet(sheet1Rows);
  ws1['!cols'] = [{ wch: 28 }, { wch: 38 }, { wch: 18 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(workbook, ws1, '1. P&L & Cash Recon');

  // Sheet 2: Roznamcha Cash Book
  const filteredRoznamcha = roznamchaRows.filter(r => {
    const d = r.calendarDate;
    if (!d) return true;
    if (payload.startDate && d < payload.startDate) return false;
    if (payload.endDate && d > payload.endDate) return false;
    return true;
  });
  const sheet2Rows = filteredRoznamcha.map((r, idx) => ({
    '#': idx + 1,
    'Date': sanitizeFormulaCell(r.calendarDate),
    'Time': sanitizeFormulaCell(new Date(r.timestamp || r.date).toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit', hour12: true })),
    'Classification': sanitizeFormulaCell(r.classification.toUpperCase()),
    'Entry Type': sanitizeFormulaCell(r.entryType.replace(/_/g, ' ')),
    'Affects P&L Profit': r.affectsProfit ? 'Yes' : 'No',
    'Channel': sanitizeFormulaCell(r.channel === 'bank' ? 'Bank Account' : 'Cash Drawer'),
    'Payment Method': sanitizeFormulaCell(r.paymentMethod),
    'Ref / Slip #': sanitizeFormulaCell(r.refNumber),
    'Party / Counterparty': sanitizeFormulaCell(r.partyName),
    'Description': sanitizeFormulaCell(r.description),
    'Cash In (PKR)': r.inflow,
    'Cash Out (PKR)': r.outflow,
    'Drawer Balance (PKR)': r.runningDrawerBalance,
    'Bank Balance (PKR)': r.runningBankBalance,
    'Total Cash Balance (PKR)': r.runningTotalBalance,
    'Status': r.isVoided ? 'VOIDED' : (r.isReversal ? 'REVERSAL' : 'Active'),
    'Void Reason / Notes': sanitizeFormulaCell(r.voidReason || r.notes || ''),
  }));
  const ws2 = XLSX.utils.json_to_sheet(sheet2Rows.length > 0 ? sheet2Rows : [{ Notice: 'No cash entries in selected range' }]);
  ws2['!cols'] = [
    { wch: 6 }, { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 22 }, { wch: 16 },
    { wch: 14 }, { wch: 16 }, { wch: 16 }, { wch: 22 }, { wch: 36 },
    { wch: 15 }, { wch: 15 }, { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 10 }, { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(workbook, ws2, '2. Roznamcha Cash Book');

  // Sheet 3: Qarz & Owner Drawings
  const nonProfitRows = filteredRoznamcha.filter(r => !r.affectsProfit && !r.isReversal);
  const loanAndOwnerRows = [
    ...loanBook.map(l => ({
      'Record Group': 'LOAN ACCOUNT SUMMARY',
      'Date': sanitizeFormulaCell(l.lastDate),
      'Type': l.loanType === 'loan_given' ? 'Qarz Diya (Loan Given)' : 'Qarz Liya (Loan Taken)',
      'Party Name': sanitizeFormulaCell(l.partyName),
      'Phone': sanitizeFormulaCell(l.partyPhone || ''),
      'Principal (PKR)': l.principalAmount,
      'Repaid (PKR)': l.repaidAmount,
      'Outstanding (PKR)': l.outstandingAmount,
      'Status': l.status === 'settled' ? 'Settled' : 'Open',
      'Notes': `${l.entries.length} entries`,
    })),
    ...nonProfitRows
      .filter(r => r.classification === 'owner' || r.classification === 'owner_equity' || r.classification === 'personal')
      .map(r => ({
        'Record Group': (r.classification === 'owner' || r.classification === 'owner_equity') ? 'OWNER CAPITAL / DRAWING' : 'PERSONAL / HOUSEHOLD',
        'Date': sanitizeFormulaCell(r.calendarDate),
        'Type': sanitizeFormulaCell(r.entryType.replace(/_/g, ' ')),
        'Party Name': sanitizeFormulaCell(r.partyName),
        'Phone': '',
        'Principal (PKR)': r.inflow > 0 ? r.inflow : -r.outflow,
        'Repaid (PKR)': 0,
        'Outstanding (PKR)': 0,
        'Status': r.isVoided ? 'VOIDED' : 'Recorded',
        'Notes': sanitizeFormulaCell(r.description),
      })),
  ];
  const ws3 = XLSX.utils.json_to_sheet(loanAndOwnerRows.length > 0 ? loanAndOwnerRows : [{ Notice: 'No Qarz, Personal, or Owner records found' }]);
  ws3['!cols'] = [{ wch: 24 }, { wch: 12 }, { wch: 24 }, { wch: 24 }, { wch: 15 }, { wch: 16 }, { wch: 14 }, { wch: 18 }, { wch: 10 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(workbook, ws3, '3. Qarz & Owner Drawings');

  // Sheet 4: Daily Closings
  const closingRows = dailyClosings.map(c => ({
    'Closing #': sanitizeFormulaCell(c.closingNumber),
    'Business Date': sanitizeFormulaCell(c.date),
    'Opening Drawer (PKR)': c.openingDrawerBalance,
    'Drawer Cash In (PKR)': c.drawerInflows,
    'Drawer Cash Out (PKR)': c.drawerOutflows,
    'Expected Closing (PKR)': c.expectedDrawerClosing,
    'Physical Count (PKR)': c.physicalDrawerCount,
    'Variance (PKR)': c.variance,
    'Variance Status': c.variance === 0 ? 'Balanced' : c.variance > 0 ? 'Excess' : 'Shortage',
    'Adjustment Posted': c.variancePosted ? 'Yes' : 'No',
    'Expected Bank (PKR)': c.expectedBankClosing,
    'Actual Bank (PKR)': c.actualBankBalance ?? '',
    'Closed By': sanitizeFormulaCell(c.closedBy || ''),
    'Status': c.isVoided ? 'VOIDED' : 'Closed',
    'Notes': sanitizeFormulaCell(c.voidReason || c.notes || ''),
  }));
  const ws4 = XLSX.utils.json_to_sheet(closingRows.length > 0 ? closingRows : [{ Notice: 'No daily closings recorded yet' }]);
  ws4['!cols'] = [
    { wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 20 },
    { wch: 18 }, { wch: 15 }, { wch: 15 }, { wch: 16 }, { wch: 18 }, { wch: 18 },
    { wch: 16 }, { wch: 10 }, { wch: 34 },
  ];
  XLSX.utils.book_append_sheet(workbook, ws4, '4. Daily Closings');

  // Sheet 5: Supplier Payback & Caps
  const capRows = [
    {
      'Scope': `SHOP TARGET (${supplierMetrics.year})`,
      'Metric': 'Yearly Supplier Payback Target',
      'Target / Cap (PKR)': supplierMetrics.yearlyPaybackTarget,
      'Actual YTD / MTD (PKR)': supplierMetrics.yearlyPaybackActual,
      'Remaining / Headroom (PKR)': Math.max(0, supplierMetrics.yearlyPaybackTarget - supplierMetrics.yearlyPaybackActual),
      'Progress / Utilization (%)': supplierMetrics.yearlyPaybackProgressPct,
      'Status': supplierMetrics.yearlyPaybackTarget > 0 ? (supplierMetrics.yearlyPaybackProgressPct >= 100 ? 'Target Achieved' : 'In Progress') : 'No Target Set',
    },
    {
      'Scope': `SHOP CAP (${supplierMetrics.month})`,
      'Metric': 'Monthly Purchase Cap',
      'Target / Cap (PKR)': supplierMetrics.monthlyPurchaseCap,
      'Actual YTD / MTD (PKR)': supplierMetrics.monthlyPurchaseActual,
      'Remaining / Headroom (PKR)': supplierMetrics.monthlyPurchaseRemaining,
      'Progress / Utilization (%)': supplierMetrics.monthlyCapUsedPct,
      'Status': supplierMetrics.isMonthlyCapExceeded ? 'CAP EXCEEDED' : (supplierMetrics.monthlyPurchaseCap > 0 ? 'Within Cap' : 'No Cap Set'),
    },
    ...supplierMetrics.vendorBreakdown.map(v => ({
      'Scope': sanitizeFormulaCell(v.vendorName),
      'Metric': 'Vendor YTD Paid vs MTD Purchases',
      'Target / Cap (PKR)': v.yearlyPaybackTarget || supplierMetrics.yearlyPaybackTarget,
      'Actual YTD / MTD (PKR)': v.yearlyPaid,
      'Remaining / Headroom (PKR)': v.monthlyCap ? Math.max(0, v.monthlyCap - v.monthlyPurchased) : 0,
      'Progress / Utilization (%)': v.yearlyPaybackTarget ? Math.round((v.yearlyPaid / v.yearlyPaybackTarget) * 1000) / 10 : 0,
      'Status': `Current Bal: ₨ ${Math.round(v.currentBalance).toLocaleString()} | MTD Pur: ₨ ${Math.round(v.monthlyPurchased).toLocaleString()}`,
    })),
  ];
  const ws5 = XLSX.utils.json_to_sheet(capRows);
  ws5['!cols'] = [{ wch: 24 }, { wch: 30 }, { wch: 20 }, { wch: 20 }, { wch: 22 }, { wch: 22 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(workbook, ws5, '5. Supplier Payback & Caps');

  // Sheet 6: Void & System Audit Log
  const auditRows = (auditLogs || []).map((l, idx) => ({
    '#': idx + 1,
    'Timestamp': sanitizeFormulaCell(l.timestamp),
    'Action': sanitizeFormulaCell(l.action.toUpperCase()),
    'Module / Entity': sanitizeFormulaCell(l.entityType.replace(/_/g, ' ')),
    'Ref #': sanitizeFormulaCell(l.referenceNumber || l.entityId),
    'Party / Item': sanitizeFormulaCell(l.partyName || ''),
    'Document Amount (PKR)': l.amount ?? 0,
    'Total Cash Impact (PKR)': l.cashImpact ?? 0,
    'Drawer Impact (PKR)': l.drawerImpact ?? 0,
    'Bank Impact (PKR)': l.bankImpact ?? 0,
    'Performed By': sanitizeFormulaCell(l.performedBy || 'Owner'),
    'Reason': sanitizeFormulaCell(l.reason || ''),
    'Reversal ID': sanitizeFormulaCell(l.reversalId || ''),
    'Summary': sanitizeFormulaCell(l.summary),
  }));
  const ws6 = XLSX.utils.json_to_sheet(auditRows.length > 0 ? auditRows : [{ Notice: 'No system audit events recorded yet' }]);
  ws6['!cols'] = [
    { wch: 6 }, { wch: 22 }, { wch: 10 }, { wch: 18 }, { wch: 16 }, { wch: 24 },
    { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 15 }, { wch: 28 }, { wch: 20 }, { wch: 44 },
  ];
  XLSX.utils.book_append_sheet(workbook, ws6, '6. Void & Audit Log');

  const finalName = fileName || `roznamcha_pnl_${payload.startDate || 'all'}_to_${payload.endDate || 'today'}.xlsx`;
  XLSX.writeFile(workbook, finalName);
}

export function exportSystemAuditLogsToExcel(
  logs: SystemAuditLog[],
  fileName: string = `system_void_audit_log_${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const rows = (logs || []).map((l, idx) => ({
    '#': idx + 1,
    'Timestamp': sanitizeFormulaCell(new Date(l.timestamp).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })),
    'Action': sanitizeFormulaCell(l.action.toUpperCase()),
    'Module': sanitizeFormulaCell(l.entityType.replace(/_/g, ' ')),
    'Document / Ref #': sanitizeFormulaCell(l.referenceNumber || l.entityId),
    'Party / Item': sanitizeFormulaCell(l.partyName || ''),
    'Amount (PKR)': l.amount ?? 0,
    'Net Cash Impact (PKR)': l.cashImpact ?? 0,
    'Drawer Impact (PKR)': l.drawerImpact ?? 0,
    'Bank Impact (PKR)': l.bankImpact ?? 0,
    'Performed By': sanitizeFormulaCell(l.performedBy || 'Owner'),
    'Reason / Note': sanitizeFormulaCell(l.reason || ''),
    'Reversal Ref': sanitizeFormulaCell(l.reversalId || ''),
    'Summary': sanitizeFormulaCell(l.summary),
  }));
  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Notice: 'No audit records' }]);
  ws['!cols'] = [
    { wch: 6 }, { wch: 22 }, { wch: 10 }, { wch: 18 }, { wch: 18 }, { wch: 24 },
    { wch: 16 }, { wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 30 }, { wch: 20 }, { wch: 45 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'System Audit Log');
  XLSX.writeFile(wb, fileName);
}

export function exportSystemAuditLogsToCSV(
  logs: SystemAuditLog[],
  fileName: string = `system_void_audit_log_${new Date().toISOString().slice(0, 10)}.csv`
): void {
  const rows = (logs || []).map((l, idx) => ({
    '#': idx + 1,
    'Timestamp': sanitizeFormulaCell(l.timestamp),
    'Action': sanitizeFormulaCell(l.action.toUpperCase()),
    'Module': sanitizeFormulaCell(l.entityType),
    'Reference': sanitizeFormulaCell(l.referenceNumber || l.entityId),
    'Party / Item': sanitizeFormulaCell(l.partyName || ''),
    'Amount (PKR)': l.amount ?? 0,
    'Cash Impact (PKR)': l.cashImpact ?? 0,
    'Performed By': sanitizeFormulaCell(l.performedBy || 'Owner'),
    'Reason': sanitizeFormulaCell(l.reason || ''),
    'Summary': sanitizeFormulaCell(l.summary),
  }));
  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Notice: 'No audit records' }]);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}


