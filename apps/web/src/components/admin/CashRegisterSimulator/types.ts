export interface CashItem {
  sku: string;
  name: string;
  brand: string;
  category: string;
  price: number; // В тенге (KZT)
  quantity: number;
}

export interface CustomerState {
  phone: string;
  isRegistered: boolean;
  customerId?: string;
  memberId?: string;
  balance: number; // В тенге (KZT)
  isFrozen: boolean;
  name?: string;
}

export interface FiscalReceipt {
  receiptId: string;
  receiptNumber: string;
  shiftNumber: number;
  dateTime: string;
  cashierName: string;
  customerPhone: string;
  items: CashItem[];
  subtotal: number;
  discountBonus: number;
  totalPayable: number;
  cashbackEarned: number;
  newBalance: number;
  paymentType: "CASH" | "CARD";
  fiscalSign: string;
  isRefund?: boolean;
  originalReceiptId?: string;
}

export interface NetworkLogEntry {
  id: string;
  timestamp: string;
  method: "POST" | "GET";
  url: string;
  statusCode: number;
  durationMs: number;
  requestBody: unknown;
  responseBody: unknown;
}

export type PresetScenarioKey =
  | "new-customer"
  | "redeem-50"
  | "request-otp"
  | "receipt-double"
  | "refund-order"
  | "close-shift";

export const SAMPLE_MEDTECH_CATALOG: CashItem[] = [
  {
    sku: "MED-OMR-M2",
    name: "Тонометр автоматический Omron M2 Basic",
    brand: "Omron",
    category: "Тонометры",
    price: 28900,
    quantity: 1,
  },
  {
    sku: "MED-MIC-NEB200",
    name: "Ингалятор компрессорный Microlife NEB 200",
    brand: "Microlife",
    category: "Небулайзеры",
    price: 18500,
    quantity: 1,
  },
  {
    sku: "MED-ARM-CR1",
    name: "Костыли локтевые регулируемые Armed FS937L",
    brand: "Armed",
    category: "Ортопедия",
    price: 7400,
    quantity: 1,
  },
  {
    sku: "MED-BWELL-WN114",
    name: "Ингалятор ультразвуковой B.Well WN-114",
    brand: "B.Well",
    category: "Небулайзеры",
    price: 22300,
    quantity: 1,
  },
  {
    sku: "MED-ACCU-INSTANT",
    name: "Глюкометр Accu-Chek Instant + 50 тест-полосок",
    brand: "Accu-Chek",
    category: "Диабетика",
    price: 14200,
    quantity: 1,
  },
];
