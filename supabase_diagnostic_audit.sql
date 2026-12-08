-- SUPABASE SCHEMA & BACKEND DIAGNOSTIC AUDIT SCRIPT
-- Run this query in your Supabase SQL Editor and share the result output table with us.

SELECT 
    'table_check' AS audit_type,
    t.table_name AS item_name,
    CASE 
        WHEN c.relname IS NOT NULL THEN 'EXISTS ✅' 
        ELSE 'MISSING ❌' 
    END AS status,
    CASE 
        WHEN c.relname IS NOT NULL THEN 'Table is present in public schema' 
        ELSE 'Table does not exist in public schema' 
    END AS details
FROM (
    VALUES 
        ('inventory_products'),
        ('categories'),
        ('brands'),
        ('product_types'),
        ('sales'),
        ('purchases'),
        ('purchase_orders'),
        ('customers'),
        ('customer_ledger'),
        ('customer_returns'),
        ('vendors'),
        ('vendor_ledger'),
        ('vendor_returns'),
        ('expenses'),
        ('quotations'),
        ('demands'),
        ('stock_logs'),
        ('employee_accounts'),
        ('pricing_settings'),
        ('application_snapshots'),
        ('cash_book_entries'),
        ('daily_closings'),
        ('system_audit_logs'),
        ('registered_devices')
) AS t(table_name)
LEFT JOIN pg_class c ON c.relname = t.table_name
LEFT JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'

UNION ALL

SELECT 
    'column_check' AS audit_type,
    col.table_name || '.' || col.column_name AS item_name,
    CASE 
        WHEN c.column_name IS NOT NULL THEN 'EXISTS ✅' 
        ELSE 'MISSING ❌' 
    END AS status,
    CASE 
        WHEN c.column_name IS NOT NULL THEN 'Required column is present' 
        ELSE 'Required column is missing from table' 
    END AS details
FROM (
    VALUES 
        ('vendors', 'yearly_payback_target'),
        ('vendors', 'monthly_purchase_cap'),
        ('vendors', 'is_voided'),
        ('purchases', 'is_voided'),
        ('expenses', 'is_voided'),
        ('vendor_returns', 'is_voided'),
        ('customer_returns', 'is_voided'),
        ('sales', 'is_voided'),
        ('cash_book_entries', 'classification'),
        ('cash_book_entries', 'is_reversal')
) AS col(table_name, column_name)
LEFT JOIN information_schema.columns c 
    ON c.table_schema = 'public' 
   AND c.table_name = col.table_name 
   AND c.column_name = col.column_name

UNION ALL

SELECT 
    'rpc_function_check' AS audit_type,
    p.routine_name AS item_name,
    CASE 
        WHEN r.routine_name IS NOT NULL THEN 'EXISTS ✅' 
        ELSE 'MISSING ❌' 
    END AS status,
    CASE 
        WHEN r.routine_name IS NOT NULL THEN 'Stored procedure function exists' 
        ELSE 'Stored procedure function is missing' 
    END AS details
FROM (
    VALUES 
        ('authenticate_employee'),
        ('save_employee_secure'),
        ('process_sale_transaction'),
        ('process_purchase_transaction'),
        ('process_customer_return_transaction')
) AS p(routine_name)
LEFT JOIN information_schema.routines r 
    ON r.routine_schema = 'public' 
   AND r.routine_name = p.routine_name

ORDER BY audit_type, status DESC, item_name;
