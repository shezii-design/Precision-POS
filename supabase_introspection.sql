-- SUPABASE SCHEMA INTROSPECTION SCRIPT
-- Run this in your Supabase SQL Editor and share the resulting list/table with us.

SELECT 
    'TABLE' AS object_type,
    t.table_name AS object_name,
    c.column_name || ' (' || c.data_type || ')' AS details
FROM information_schema.tables t
LEFT JOIN information_schema.columns c 
    ON c.table_schema = t.table_schema 
   AND c.table_name = t.table_name
WHERE t.table_schema = 'public' 
  AND t.table_type = 'BASE TABLE'

UNION ALL

SELECT 
    'FUNCTION' AS object_type,
    r.routine_name AS object_name,
    'Returns: ' || r.data_type AS details
FROM information_schema.routines r
WHERE r.routine_schema = 'public'

ORDER BY object_type, object_name;
