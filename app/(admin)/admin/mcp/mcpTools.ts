export type ToolInfo = { name: string; description: string };

export const readTools: ToolInfo[] = [
  {
    name: "whoami",
    description: "Authenticated admin, token name, scopes, and expiry.",
  },
  {
    name: "list_users",
    description: "Search users by role or query, with pagination.",
  },
  {
    name: "get_user",
    description: "One user with linked accounts and activity counts.",
  },
  {
    name: "list_projects",
    description: "Projects filtered by user, flagged state, or query.",
  },
  {
    name: "get_project",
    description: "Project detail with members, submissions, and journals.",
  },
  {
    name: "list_journals",
    description: "Journal entries with excerpts and image counts.",
  },
  {
    name: "get_journal",
    description: "Full journal content and image URLs.",
  },
  {
    name: "list_submissions",
    description: "Submissions filtered by user, status, or Ari phase.",
  },
  {
    name: "get_submission",
    description: "Full review, Ari, hackatime, and unified fields.",
  },
  {
    name: "list_credit_transactions",
    description: "Credit ledger, with balance when filtered by user.",
  },
  {
    name: "list_passport_orders",
    description: "Passport orders with status and shipment state.",
  },
  {
    name: "get_passport_order",
    description: "One passport order with events and shipments.",
  },
  {
    name: "get_shop_item",
    description: "One shop item, active or hidden, with order count and regional prices.",
  },
  {
    name: "list_shop_items",
    description: "Shop catalogue with stock, price, regional prices, and visibility.",
  },
  {
    name: "list_shop_orders",
    description: "Shop orders with item, maker, credits, and state.",
  },
  {
    name: "get_shop_order",
    description: "One shop order with its ledger entries, passport orders, and whether it can be refunded.",
  },
  {
    name: "list_shop_pricing",
    description: "The whole price grid: base price plus override, hidden, and effective price per region.",
  },
  {
    name: "list_shop_categories",
    description: "Every shop category with its item and active counts.",
  },
];

export const budgetReadTools: ToolInfo[] = [
  {
    name: "get_budget_overview",
    description: "Budget summary, sync state, and flagged orders. Superadmin only.",
  },
  {
    name: "list_budget_entries",
    description: "Ledger entries filtered by category, source, dates, or exclusion, with cursor paging. Superadmin only.",
  },
];

export const writeTools: ToolInfo[] = [
  {
    name: "create_shop_item",
    description: "Create a shop item, optionally with regional price overrides.",
  },
  {
    name: "update_shop_item",
    description: "Change item fields and regional prices; omitted fields stay as they are.",
  },
  {
    name: "set_shop_item_active",
    description: "Show or hide an item in the shop.",
  },
  {
    name: "set_shop_item_pinned",
    description: "Pin an item to the top of the shop or unpin it.",
  },
  {
    name: "adjust_shop_item_stock",
    description: "Add or remove stock with a signed delta. Refuses unlimited items.",
  },
  {
    name: "delete_shop_item",
    description: "Permanently delete an item with no orders. Superadmin only.",
  },
  {
    name: "refund_shop_order",
    description: "Cancel a pending order and refund its credits. Superadmin only.",
  },
];

export const pricingTools: ToolInfo[] = [
  {
    name: "set_shop_item_price",
    description: "Set an item's base price. Returns before and after.",
  },
  {
    name: "set_shop_item_region_price",
    description: "Set, hide, or clear one region's price on one item.",
  },
  {
    name: "set_shop_item_region_prices",
    description: "Replace an item's whole set of regional prices in one write.",
  },
  {
    name: "set_shop_item_cost",
    description: "Set an item's internal cost, sourcing link and notes, or move it to the passport queue.",
  },
  {
    name: "set_shop_item_region_cost",
    description: "Set or clear one region's internal cost override on one item.",
  },
  {
    name: "bulk_update_shop_prices",
    description: "Change many prices by absolute value or percent, with a dryRun preview.",
  },
  {
    name: "rename_shop_category",
    description: "Rename, merge, or clear a category across every item that has it.",
  },
];

export const budgetWriteTools: ToolInfo[] = [
  {
    name: "add_budget_entry",
    description: "Add a manual ledger entry in dollars. Superadmin only.",
  },
  {
    name: "set_budget_entry_category",
    description: "Recategorise an entry and lock it against syncs. Superadmin only.",
  },
  {
    name: "set_budget_entry_excluded",
    description: "Remove an entry from the totals or restore it. Superadmin only.",
  },
  {
    name: "delete_manual_budget_entry",
    description: "Delete a manually added entry. Superadmin only.",
  },
  {
    name: "set_budget_order_excluded",
    description: "Remove a shop order from the totals or restore it. Superadmin only.",
  },
  {
    name: "sync_budget",
    description: "Pull HCB transactions and Airtable hours. Superadmin only.",
  },
];
