// Task #1973 — Delte typer for Lager-fanene.

export type FrontLite = {
  id: string;
  name: string;
  slug: string;
  isActive?: boolean;
  isDefault?: boolean;
};

export type WarehouseCell = {
  warehouseId: string;
  quantity: number;
  reserved: number;
  inTransit30d?: number;
};

// Re-eksport for bakoverkompatibilitet med NyTransferOverlay.
export type WarehouseRow = MatrixWarehouse;

export type MatrixWarehouse = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  isDefault: boolean;
  frontId: string | null;
  frontName: string | null;
  isThreepl?: boolean;
  capacityVolumeMl?: number | null;
  capacityWeightG?: number | null;
};

export type MatrixRow = {
  sku: string;
  productName: string;
  primaryImageUrl: string | null;
  totalStock: number;
  threshold: number | null;
  perWarehouse: WarehouseCell[];
};

export type MatrixResponse = {
  warehouses: MatrixWarehouse[];
  rows: MatrixRow[];
};

// Task #1973 — Kapasitets-varsel returnert fra PO-receipt og
// transfer-receive når mottak dyttet lokasjonen over vekt-kapasitet.
export type CapacityWarning = {
  warehouseId: string;
  warehouseName: string;
  totalWeightG: number;
  capacityWeightG: number | null;
  capacityVolumeMl: number | null;
  percentUsedWeight: number | null;
  overCapacity: boolean;
  overByGrams: number;
};
