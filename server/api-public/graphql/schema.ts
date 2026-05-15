// Task #2304 — GraphQL-schema generert fra Drizzle/Zod-modellene som
// allerede styrer REST-API-et. Bruker rå `graphql`-pakken (uten yoga) så
// vi unngår en til build-avhengighet. Resolverne bruker DataLoader for
// batched JOINs (f.eks. order.customer, order.items.product).
import {
  GraphQLSchema, GraphQLObjectType, GraphQLString, GraphQLInt,
  GraphQLBoolean, GraphQLList, GraphQLNonNull, GraphQLFloat,
} from "graphql";
import DataLoader from "dataloader";
import { sql } from "drizzle-orm";
import { db } from "../../db";

export interface GraphqlContext {
  tenantId: string;
  scopes: string[];
  loaders: Loaders;
  /** Akkumulert query-kompleksitet (mutert under traversering). */
  cost: { value: number; cap: number };
}

interface Loaders {
  customerById: DataLoader<string, Record<string, unknown> | null>;
  productById: DataLoader<string, Record<string, unknown> | null>;
  orderItemsByOrderId: DataLoader<string, Array<Record<string, unknown>>>;
  inventoryBySku: DataLoader<string, Record<string, unknown> | null>;
}

export function createLoaders(tenantId: string): Loaders {
  return {
    customerById: new DataLoader(async (ids: readonly string[]) => {
      const result = await db.execute(sql`
        SELECT * FROM customers WHERE tenant_id = ${tenantId} AND id = ANY(${ids as unknown as string[]})
      `);
      const rows = (result as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [];
      const byId = new Map(rows.map((r) => [r.id as string, r]));
      return ids.map((id) => byId.get(id) ?? null);
    }),
    productById: new DataLoader(async (ids: readonly string[]) => {
      const result = await db.execute(sql`
        SELECT * FROM products WHERE tenant_id = ${tenantId} AND id = ANY(${ids as unknown as string[]})
      `);
      const rows = (result as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [];
      const byId = new Map(rows.map((r) => [r.id as string, r]));
      return ids.map((id) => byId.get(id) ?? null);
    }),
    orderItemsByOrderId: new DataLoader(async (ids: readonly string[]) => {
      const result = await db.execute(sql`
        SELECT * FROM order_items WHERE order_id = ANY(${ids as unknown as string[]})
      `);
      const rows = (result as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [];
      const byOrder = new Map<string, Array<Record<string, unknown>>>();
      for (const r of rows) {
        const oid = r.order_id as string;
        const arr = byOrder.get(oid) ?? [];
        arr.push(r);
        byOrder.set(oid, arr);
      }
      return ids.map((id) => byOrder.get(id) ?? []);
    }),
    inventoryBySku: new DataLoader(async (skus: readonly string[]) => {
      const result = await db.execute(sql`
        SELECT * FROM inventory WHERE tenant_id = ${tenantId} AND sku = ANY(${skus as unknown as string[]})
      `);
      const rows = (result as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [];
      const bySku = new Map(rows.map((r) => [r.sku as string, r]));
      return skus.map((s) => bySku.get(s) ?? null);
    }),
  };
}

function requireScope(ctx: GraphqlContext, scope: string): void {
  if (!ctx.scopes.includes(scope) && !ctx.scopes.includes("*")) {
    throw new Error(`missing_scope:${scope}`);
  }
}

function bumpCost(ctx: GraphqlContext, n: number): void {
  ctx.cost.value += n;
  if (ctx.cost.value > ctx.cost.cap) {
    throw new Error(`query_too_complex (cost=${ctx.cost.value}, cap=${ctx.cost.cap})`);
  }
}

const CustomerType: GraphQLObjectType = new GraphQLObjectType({
  name: "Customer",
  fields: () => ({
    id: { type: new GraphQLNonNull(GraphQLString) },
    email: { type: GraphQLString },
    phone: { type: GraphQLString },
    firstName: { type: GraphQLString, resolve: (s) => s.first_name },
    lastName: { type: GraphQLString, resolve: (s) => s.last_name },
    totalRevenueOre: { type: GraphQLInt, resolve: (s) => s.total_revenue ?? null },
  }),
});

const ProductType: GraphQLObjectType = new GraphQLObjectType({
  name: "Product",
  fields: () => ({
    id: { type: new GraphQLNonNull(GraphQLString) },
    name: { type: GraphQLString },
    slug: { type: GraphQLString },
    status: { type: GraphQLString },
    basePriceOre: { type: GraphQLInt, resolve: (s) => s.base_price_ore ?? s.price ?? null },
    currency: { type: GraphQLString },
  }),
});

const OrderItemType: GraphQLObjectType = new GraphQLObjectType({
  name: "OrderItem",
  fields: () => ({
    id: { type: new GraphQLNonNull(GraphQLString) },
    name: { type: GraphQLString },
    quantity: { type: GraphQLInt },
    priceOre: { type: GraphQLInt, resolve: (s) => s.price ?? null },
    sku: { type: GraphQLString },
    product: {
      type: ProductType,
      resolve: (s, _a, ctx: GraphqlContext) => {
        bumpCost(ctx, 1);
        return s.product_id ? ctx.loaders.productById.load(s.product_id as string) : null;
      },
    },
  }),
});

const OrderType: GraphQLObjectType = new GraphQLObjectType({
  name: "Order",
  fields: () => ({
    id: { type: new GraphQLNonNull(GraphQLString) },
    status: { type: GraphQLString },
    email: { type: GraphQLString },
    phone: { type: GraphQLString },
    firstName: { type: GraphQLString, resolve: (s) => s.first_name },
    lastName: { type: GraphQLString, resolve: (s) => s.last_name },
    currency: { type: GraphQLString },
    orderValueOre: { type: GraphQLInt, resolve: (s) => s.order_value },
    createdAt: { type: GraphQLString, resolve: (s) => (s.created_at instanceof Date ? s.created_at.toISOString() : s.created_at) },
    customer: {
      type: CustomerType,
      resolve: (s, _a, ctx: GraphqlContext) => {
        bumpCost(ctx, 1);
        return s.customer_id ? ctx.loaders.customerById.load(s.customer_id as string) : null;
      },
    },
    items: {
      type: new GraphQLList(OrderItemType),
      resolve: (s, _a, ctx: GraphqlContext) => {
        bumpCost(ctx, 5);
        return ctx.loaders.orderItemsByOrderId.load(s.id as string);
      },
    },
  }),
});

const InventoryType: GraphQLObjectType = new GraphQLObjectType({
  name: "Inventory",
  fields: () => ({
    sku: { type: new GraphQLNonNull(GraphQLString) },
    stockQuantity: { type: GraphQLInt, resolve: (s) => s.stock_quantity },
    lowStockThreshold: { type: GraphQLInt, resolve: (s) => s.low_stock_threshold },
    stockStatus: { type: GraphQLString, resolve: (s) => s.stock_status },
    version: { type: GraphQLInt },
  }),
});

const QueryType = new GraphQLObjectType({
  name: "Query",
  fields: {
    order: {
      type: OrderType,
      args: { id: { type: new GraphQLNonNull(GraphQLString) } },
      resolve: async (_root, { id }, ctx: GraphqlContext) => {
        requireScope(ctx, "orders:read");
        bumpCost(ctx, 1);
        const r = await db.execute(sql`SELECT * FROM orders WHERE tenant_id = ${ctx.tenantId} AND id = ${id} LIMIT 1`);
        return ((r as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0] ?? null;
      },
    },
    orders: {
      type: new GraphQLList(OrderType),
      args: {
        limit: { type: GraphQLInt, defaultValue: 25 },
        status: { type: GraphQLString },
      },
      resolve: async (_root, { limit, status }, ctx: GraphqlContext) => {
        requireScope(ctx, "orders:read");
        const lim = Math.min(Math.max(1, limit ?? 25), 100);
        bumpCost(ctx, lim);
        const r = await db.execute(sql`
          SELECT * FROM orders WHERE tenant_id = ${ctx.tenantId}
            ${status ? sql`AND status = ${status}` : sql``}
          ORDER BY created_at DESC LIMIT ${lim}
        `);
        return (r as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [];
      },
    },
    customer: {
      type: CustomerType,
      args: { id: { type: new GraphQLNonNull(GraphQLString) } },
      resolve: async (_root, { id }, ctx: GraphqlContext) => {
        requireScope(ctx, "customers:read");
        bumpCost(ctx, 1);
        return ctx.loaders.customerById.load(id);
      },
    },
    product: {
      type: ProductType,
      args: { id: { type: new GraphQLNonNull(GraphQLString) } },
      resolve: async (_root, { id }, ctx: GraphqlContext) => {
        requireScope(ctx, "products:read");
        bumpCost(ctx, 1);
        return ctx.loaders.productById.load(id);
      },
    },
    products: {
      type: new GraphQLList(ProductType),
      args: { limit: { type: GraphQLInt, defaultValue: 25 } },
      resolve: async (_root, { limit }, ctx: GraphqlContext) => {
        requireScope(ctx, "products:read");
        const lim = Math.min(Math.max(1, limit ?? 25), 100);
        bumpCost(ctx, lim);
        const r = await db.execute(sql`
          SELECT * FROM products WHERE tenant_id = ${ctx.tenantId}
          ORDER BY created_at DESC LIMIT ${lim}
        `);
        return (r as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [];
      },
    },
    inventory: {
      type: InventoryType,
      args: { sku: { type: new GraphQLNonNull(GraphQLString) } },
      resolve: async (_root, { sku }, ctx: GraphqlContext) => {
        requireScope(ctx, "inventory:read");
        bumpCost(ctx, 1);
        return ctx.loaders.inventoryBySku.load(sku);
      },
    },
    _ping: {
      type: GraphQLBoolean,
      resolve: () => true,
    },
    _cost: {
      type: GraphQLFloat,
      resolve: (_r, _a, ctx: GraphqlContext) => ctx.cost.value,
    },
  },
});

export const baasGraphqlSchema = new GraphQLSchema({ query: QueryType });
