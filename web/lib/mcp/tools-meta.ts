export interface McpToolCatalogItem {
  name: string;
  title: string;
  category: 'Sales & Ops' | 'Finance & Menu' | 'Inventory' | 'People & CRM';
  description: string;
  dataPoints: string;
}

export const MCP_TOOLS_CATALOG: McpToolCatalogItem[] = [
  {
    name: 'get_store_overview',
    title: 'Store Pulse & Overview',
    category: 'Sales & Ops',
    description:
      'Executive store snapshot across any IST range: revenue, cash/UPI split, order count, unpaid dues, P&L profit, top sellers, low kitchen stock, and team duty summary.',
    dataPoints: 'Orders, Payments, P&L, Kitchen Alerts, Team Duty, WhatsApp Queue',
  },
  {
    name: 'query_orders',
    title: 'Orders & Bills Search',
    category: 'Sales & Ops',
    description:
      'Search and inspect bills with line items, payment mode (CASH/UPI/UNPAID), kitchen status, customer name/phone, and IST timestamps.',
    dataPoints: 'orders + order_items',
  },
  {
    name: 'get_live_kds_queue',
    title: 'Live KDS Drink Queue',
    category: 'Sales & Ops',
    description:
      'Active FIFO barista queue showing pending drinks, claimed baristas (MAKING), wait durations, and unpaid/paid statuses.',
    dataPoints: 'Live orders + kds_claims_active + roster',
  },
  {
    name: 'get_pnl_report',
    title: 'Profit & Loss Report',
    category: 'Finance & Menu',
    description:
      'Full P&L for any IST range or month: gross sales, 5% inclusive GST, recipe COGS, prorated overheads (rent, electricity, salaries), gross/net margins, and break-even run rate.',
    dataPoints: 'orders, inventory_usage, fixed_costs_config',
  },
  {
    name: 'get_menu_and_recipes',
    title: 'Menu & Recipe Costing',
    category: 'Finance & Menu',
    description:
      'POS menu items, availability, prices, mapped ingredient recipes, per-drink estimated COGS, and gross margin analysis.',
    dataPoints: 'menu_items, inventory_usage, inventory_items',
  },
  {
    name: 'get_kitchen_inventory',
    title: 'Kitchen V2 Stock & Consumption',
    category: 'Inventory',
    description:
      'Live Kitchen V2 balances across all SKUs (sealed + unsealed packets & remaining weight), Stock-In deliveries, Daily Closing consumption, low-stock flags, and audit log.',
    dataPoints: 'kitchen_inv_catalog, v2 balances, stock-in, closing & audit trail',
  },
  {
    name: 'get_purchase_bills_and_prices',
    title: 'Purchase Ledger & Price Alerts',
    category: 'Inventory',
    description:
      'Supplier purchase bills, SKU price-history trends, price hike / unit anomaly flags, master stock levels, and recent WhatsApp bill parsing statuses.',
    dataPoints: 'inventory_orders, inventory_items, sku_price_matrix, whatsapp_messages',
  },
  {
    name: 'get_ingredient_usage',
    title: 'Recipe Ingredient Consumption',
    category: 'Inventory',
    description:
      'Theoretical ingredient quantities consumed from sold drinks/food over any IST period, with estimated spend and live remaining stock.',
    dataPoints: 'orders × inventory_usage × inventory_items',
  },
  {
    name: 'get_team_attendance_and_payroll',
    title: 'Team Attendance, Payroll & Devices',
    category: 'People & CRM',
    description:
      'Staff roster, daily/monthly attendance logs (including open overnight check-ins), worked hours, prorated salary/leave deductions, bonuses, store checklists, geofence config, and device registry.',
    dataPoints: 'attendance_staff_roster, attendance logs, payroll, checklist, device_reg_*',
  },
  {
    name: 'get_customers_crm',
    title: 'Customers & Repeat Orders CRM',
    category: 'People & CRM',
    description:
      'Top and repeat customers sorted by spend/order frequency, plus full order history lookup by customer name or phone.',
    dataPoints: 'customers + orders',
  },
];
