import {
  CATEGORIES,
  CATALOG,
  unitPriceMinor,
  validateCatalogIntegrity,
  type CatalogItem,
} from "./catalog.ts";
import {
  loadEnvIfMissing,
  openApiSession,
  parseCliArgs,
  withIdempotency,
  type SeedCliOptions,
} from "./api-client.ts";
import {
  runPostprocess,
  type ConversionTimestampPlan,
  type LoyaltyTxTimestampPlan,
  type OrderTimestampPlan,
} from "./postprocess.ts";
import { normalizeKzPhone } from "../../packages/core/src/phone/index.ts";

const CATALOG_BY_SKU = new Map(CATALOG.map((item) => [item.sku, item]));

function sku(code: string): CatalogItem {
  const found = CATALOG_BY_SKU.get(code);
  if (!found) throw new Error(`Missing catalog SKU: ${code}`);
  return found;
}

interface CustomerSeed {
  externalId: string;
  name: string;
  phone: string;
  city: string;
  line1: string;
  metadata: Record<string, unknown>;
}

function buildCustomers(currency: "KZT" | "RUB"): CustomerSeed[] {
  const cities =
    currency === "RUB"
      ? ["Москва", "Санкт-Петербург", "Казань", "Екатеринбург"]
      : ["Алматы", "Астана", "Караганда", "Шымкент"];
  const phonePrefix = currency === "RUB" ? "+7 916" : "+7 701";

  const specs: Array<{
    name: string;
    roleMeta: Record<string, unknown>;
    street: string;
  }> = [
    // 1-5: Doctors & partners
    {
      name: "Др. Серик Ахметов",
      roleMeta: { isDoctor: true, patientType: "doctor", doctorSpecialty: "Ортопед-травматолог", clinic: "ГКБ №4" },
      street: "ул. Толе би, 93",
    },
    {
      name: "Др. Елена Волкова",
      roleMeta: { isDoctor: true, patientType: "doctor", doctorSpecialty: "Пульмонолог", clinic: "Центр дыхания" },
      street: "пр. Абая, 114",
    },
    {
      name: "Др. Арман Нурланов",
      roleMeta: { isDoctor: true, patientType: "doctor", doctorSpecialty: "Реабилитолог", clinic: "МедЦентр Профи" },
      street: "ул. Сатпаева, 42",
    },
    {
      name: "Др. Ольга Соколова",
      roleMeta: { isDoctor: true, patientType: "doctor", doctorSpecialty: "Эндокринолог", clinic: "Диабет-Клиник" },
      street: "ул. Достык, 58",
    },
    {
      name: "Др. Тимур Ибраев",
      roleMeta: { isDoctor: true, patientType: "doctor", doctorSpecialty: "Педиатр", clinic: "Детский доктор" },
      street: "ул. Жандосова, 21",
    },
    // 6-12: Diabetes patients
    {
      name: "Алия Сулейменова",
      roleMeta: { chronicProfile: "diabetes", patientType: "chronic", preferredBranch: "Центральный салон" },
      street: "ул. Тимирязева, 65",
    },
    {
      name: "Виктор Кузнецов",
      roleMeta: { chronicProfile: "diabetes", patientType: "chronic", preferredBranch: "Южный филиал" },
      street: "ул. Розыбакиева, 132",
    },
    {
      name: "Гульнара Касымова",
      roleMeta: { chronicProfile: "diabetes", patientType: "chronic", preferredBranch: "Северный филиал" },
      street: "пр. Райымбека, 208",
    },
    {
      name: "Дмитрий Попов",
      roleMeta: { chronicProfile: "diabetes", patientType: "chronic", preferredBranch: "Центральный салон" },
      street: "ул. Фурманова, 77",
    },
    {
      name: "Жанар Бекова",
      roleMeta: { chronicProfile: "diabetes", patientType: "chronic", preferredBranch: "Восточный филиал" },
      street: "ул. Гоголя, 89",
    },
    {
      name: "Николай Морозов",
      roleMeta: { chronicProfile: "diabetes", patientType: "chronic", preferredBranch: "Южный филиал" },
      street: "ул. Шаляпина, 19",
    },
    {
      name: "Сауле Ержанова",
      roleMeta: { chronicProfile: "diabetes", patientType: "chronic", preferredBranch: "Центральный салон" },
      street: "ул. Байтурсынова, 102",
    },
    // 13-20: Caregivers & rehab families
    {
      name: "Мадина Оспанова",
      roleMeta: { segmentHint: "care", patientType: "caregiver", preferredBranch: "Центральный салон" },
      street: "ул. Шевченко, 140",
    },
    {
      name: "Алексей Смирнов",
      roleMeta: { segmentHint: "care", patientType: "caregiver", preferredBranch: "Западный салон" },
      street: "мкр. Орбита-3, 18",
    },
    {
      name: "Динара Жумабаева",
      roleMeta: { segmentHint: "care", patientType: "caregiver", preferredBranch: "Северный филиал" },
      street: "пр. Сейфуллина, 412",
    },
    {
      name: "Игорь Петров",
      roleMeta: { segmentHint: "care", patientType: "caregiver", preferredBranch: "Южный филиал" },
      street: "ул. Манаса, 34",
    },
    {
      name: "Асем Тажибаева",
      roleMeta: { segmentHint: "care", patientType: "caregiver", preferredBranch: "Центральный салон" },
      street: "ул. Курмангазы, 48",
    },
    {
      name: "Павел Новиков",
      roleMeta: { segmentHint: "care", patientType: "caregiver", preferredBranch: "Восточный филиал" },
      street: "ул. Кабанбай батыра, 71",
    },
    {
      name: "Роза Абдуллина",
      roleMeta: { segmentHint: "care", patientType: "caregiver", preferredBranch: "Северный филиал" },
      street: "ул. Ауэзова, 95",
    },
    {
      name: "Марат Кенжебаев",
      roleMeta: { segmentHint: "care", patientType: "caregiver", preferredBranch: "Центральный салон" },
      street: "пр. Аль-Фараби, 63",
    },
    // 21-26: Young parents
    {
      name: "Айгерим Нурпеисова",
      roleMeta: { segmentHint: "mom-baby", patientType: "parent", preferredBranch: "Детский отдел" },
      street: "мкр. Самал-2, 44",
    },
    {
      name: "Татьяна Орлова",
      roleMeta: { segmentHint: "mom-baby", patientType: "parent", preferredBranch: "Детский отдел" },
      street: "ул. Гагарина, 155",
    },
    {
      name: "Зарина Мухамедова",
      roleMeta: { segmentHint: "mom-baby", patientType: "parent", preferredBranch: "Центральный салон" },
      street: "ул. Жарокова, 81",
    },
    {
      name: "Максим Лебедев",
      roleMeta: { segmentHint: "mom-baby", patientType: "parent", preferredBranch: "Южный филиал" },
      street: "ул. Навои, 210",
    },
    {
      name: "Наталья Егорова",
      roleMeta: { segmentHint: "mom-baby", patientType: "parent", preferredBranch: "Детский отдел" },
      street: "ул. Панфилова, 118",
    },
    {
      name: "Данияр Тулегенов",
      roleMeta: { segmentHint: "mom-baby", patientType: "parent", preferredBranch: "Северный филиал" },
      street: "ул. Макатаева, 39",
    },
    // 27-32: Regular & VIP ortho clients
    {
      name: "Бауыржан Сарсенов",
      roleMeta: { patientType: "vip-ortho", preferredBranch: "Ортопедический салон №1" },
      street: "пр. Назарбаева, 187",
    },
    {
      name: "Светлана Ким",
      roleMeta: { patientType: "vip-ortho", preferredBranch: "Ортопедический салон №1" },
      street: "ул. Валиханова, 52",
    },
    {
      name: "Руслан Мусин",
      roleMeta: { patientType: "regular", preferredBranch: "Южный филиал" },
      street: "ул. Богенбай батыра, 129",
    },
    {
      name: "Мария Фёдорова",
      roleMeta: { patientType: "regular", preferredBranch: "Центральный салон" },
      street: "ул. Кунаева, 74",
    },
    {
      name: "Нурлан Сагиндыков",
      roleMeta: { patientType: "regular", preferredBranch: "Восточный филиал" },
      street: "ул. Маметовой, 28",
    },
    {
      name: "Анна Васильева",
      roleMeta: { patientType: "regular", preferredBranch: "Западный салон" },
      street: "мкр. Аксай-2, 14",
    },
    // 33-35: New / first-visit clients
    {
      name: "Камила Серикова",
      roleMeta: { patientType: "new", preferredBranch: "Онлайн-витрина" },
      street: "ул. Торайгырова, 17",
    },
    {
      name: "Артём Соловьёв",
      roleMeta: { patientType: "new", preferredBranch: "Онлайн-витрина" },
      street: "ул. Мустафина, 9",
    },
    {
      name: "Ляззат Досанова",
      roleMeta: { patientType: "new", preferredBranch: "Онлайн-витрина" },
      street: "мкр. Таугуль, 33",
    },
  ];

  return specs.map((spec, idx) => {
    const num = String(idx + 1).padStart(3, "0");
    const rawPhone = `${phonePrefix} ${String(210 + idx).padStart(3, "0")} ${String(10 + (idx % 80)).padStart(2, "0")} ${String(15 + ((idx * 3) % 80)).padStart(2, "0")}`;
    const phone = currency === "KZT" ? normalizeKzPhone(rawPhone) : rawPhone;
    return {
      externalId: `DD-CUST-${num}`,
      name: spec.name,
      phone,
      city: cities[idx % cities.length] ?? cities[0]!,
      line1: spec.street,
      metadata: spec.roleMeta,
    };
  });
}

interface OrderPlan {
  externalId: string;
  customerExternalId: string;
  status: "CREATED" | "PAID" | "CANCELED" | "FULFILLED";
  skus: Array<{ sku: string; qty: number }>;
  redeemCode?: string;
  stackCodes?: string[];
  failAttempt?: { voucherCode: string; note: string };
  dayOffset: number;
  note: string;
}

function buildOrderPlans(): OrderPlan[] {
  const plans: OrderPlan[] = [
    // Day 28..21
    { externalId: "DD-ORD-001", customerExternalId: "DD-CUST-013", status: "FULFILLED", skus: [{ sku: "DD-001", qty: 1 }, { sku: "DD-029", qty: 1 }], redeemCode: "DDGIFT-25K", dayOffset: 28, note: "Комплект реабилитации: коляска и противопролежневый матрас" },
    { externalId: "DD-ORD-002", customerExternalId: "DD-CUST-006", status: "FULFILLED", skus: [{ sku: "DD-037", qty: 1 }, { sku: "DD-038", qty: 2 }, { sku: "DD-039", qty: 1 }], redeemCode: "GLUCO10", dayOffset: 27, note: "Контроль сахара: глюкометр, полоски, ланцеты" },
    { externalId: "DD-ORD-003", customerExternalId: "DD-CUST-027", status: "FULFILLED", skus: [{ sku: "DD-016", qty: 1 }, { sku: "DD-024", qty: 1 }], redeemCode: "ORTO15", dayOffset: 26, note: "Ортопедия для позвоночника и сна" },
    { externalId: "DD-ORD-004", customerExternalId: "DD-CUST-001", status: "FULFILLED", skus: [{ sku: "DD-049", qty: 1 }, { sku: "DD-078", qty: 1 }, { sku: "DD-079", qty: 1 }], redeemCode: "DOCPARTNER", dayOffset: 25, note: "Заказ врача: стетофонендоскоп, костюм и брошь" },
    { externalId: "DD-ORD-005", customerExternalId: "DD-CUST-021", status: "FULFILLED", skus: [{ sku: "DD-042", qty: 1 }, { sku: "DD-075", qty: 1 }, { sku: "DD-074", qty: 1 }], redeemCode: "NEBULIZER10", dayOffset: 25, note: "Ингаляционная терапия ребёнку: небулайзер, спейсер, аспиратор" },
    { externalId: "DD-ORD-006", customerExternalId: "DD-CUST-014", status: "FULFILLED", skus: [{ sku: "DD-012", qty: 1 }, { sku: "DD-006", qty: 1 }], redeemCode: "DDGIFT-50K", dayOffset: 24, note: "Функциональная медицинская кровать и прикроватная опора" },
    { externalId: "DD-ORD-007", customerExternalId: "DD-CUST-007", status: "FULFILLED", skus: [{ sku: "DD-071", qty: 2 }, { sku: "DD-072", qty: 1 }], redeemCode: "DIABET500", dayOffset: 23, note: "Уход при диабете: крем для стопы и иглы" },
    { externalId: "DD-ORD-008", customerExternalId: "DD-CUST-028", status: "FULFILLED", skus: [{ sku: "DD-017", qty: 1 }, { sku: "DD-025", qty: 2 }], redeemCode: "SPINA10", dayOffset: 22, note: "Фиксация коленного сустава и полимерный гипс" },
    { externalId: "DD-ORD-009", customerExternalId: "DD-CUST-015", status: "FULFILLED", skus: [{ sku: "DD-026", qty: 2 }, { sku: "DD-028", qty: 2 }, { sku: "DD-031", qty: 1 }], redeemCode: "CARE2026", dayOffset: 22, note: "Гигиенический уход за лежачим пациентом" },
    { externalId: "DD-ORD-010", customerExternalId: "DD-CUST-002", status: "FULFILLED", skus: [{ sku: "DD-036", qty: 1 }, { sku: "DD-040", qty: 1 }], redeemCode: "TONOMETR15", dayOffset: 21, note: "Диагностика: тонометр Omron и пульсоксиметр" },

    // Day 20..14
    { externalId: "DD-ORD-011", customerExternalId: "DD-CUST-016", status: "FULFILLED", skus: [{ sku: "DD-002", qty: 1 }, { sku: "DD-008", qty: 1 }], redeemCode: "DDGIFT-30K", dayOffset: 20, note: "Ходунки и санитарное кресло-туалет" },
    { externalId: "DD-ORD-012", customerExternalId: "DD-CUST-022", status: "FULFILLED", skus: [{ sku: "DD-048", qty: 1 }, { sku: "DD-050", qty: 1 }], redeemCode: "NEBLIMIT1", dayOffset: 19, note: "Оборудование для новорождённого: лампа от желтухи и весы" },
    { externalId: "DD-ORD-013", customerExternalId: "DD-CUST-029", status: "FULFILLED", skus: [{ sku: "DD-019", qty: 1 }, { sku: "DD-021", qty: 1 }, { sku: "DD-023", qty: 1 }], redeemCode: "STELKI10", dayOffset: 18, note: "Корректор осанки, стельки и массажный коврик" },
    { externalId: "DD-ORD-014", customerExternalId: "DD-CUST-008", status: "FULFILLED", skus: [{ sku: "DD-038", qty: 2 }, { sku: "DD-071", qty: 1 }], redeemCode: "DIACARE15", dayOffset: 18, note: "Повторная покупка тест-полосок и диабетического крема" },
    { externalId: "DD-ORD-015", customerExternalId: "DD-CUST-003", status: "FULFILLED", skus: [{ sku: "DD-013", qty: 1 }, { sku: "DD-061", qty: 1 }], redeemCode: "DOCFIRST", dayOffset: 17, note: "Реабилитационный велотренажёр и фитбол" },
    { externalId: "DD-ORD-016", customerExternalId: "DD-CUST-017", status: "FULFILLED", skus: [{ sku: "DD-007", qty: 1 }, { sku: "DD-009", qty: 1 }, { sku: "DD-010", qty: 1 }], redeemCode: "FAMILY1000", dayOffset: 16, note: "Оснащение ванной комнаты для маломобильного пациента" },
    { externalId: "DD-ORD-017", customerExternalId: "DD-CUST-023", status: "FULFILLED", skus: [{ sku: "DD-073", qty: 1 }, { sku: "DD-076", qty: 2 }], redeemCode: "DDSTART5", dayOffset: 15, note: "Молокоотсос Medela и бутылочки" },
    { externalId: "DD-ORD-018", customerExternalId: "DD-CUST-018", status: "FULFILLED", skus: [{ sku: "DD-011", qty: 1 }], dayOffset: 15, note: "Гидравлический подъёмник для больных" },
    { externalId: "DD-ORD-019", customerExternalId: "DD-CUST-030", status: "FULFILLED", skus: [{ sku: "DD-055", qty: 1 }, { sku: "DD-058", qty: 1 }], redeemCode: "CARE2026", dayOffset: 14, note: "Домашняя физиотерапия: Алмаг-01 и аппликатор Ляпко" },
    { externalId: "DD-ORD-020", customerExternalId: "DD-CUST-004", status: "FULFILLED", skus: [{ sku: "DD-043", qty: 1 }, { sku: "DD-044", qty: 2 }], redeemCode: "DRCARD20", dayOffset: 14, note: "Кислородный концентратор и баллончики" },

    // Day 13..7
    { externalId: "DD-ORD-021", customerExternalId: "DD-CUST-019", status: "FULFILLED", skus: [{ sku: "DD-027", qty: 2 }, { sku: "DD-032", qty: 1 }, { sku: "DD-033", qty: 1 }], dayOffset: 13, note: "Уход и санитария: трусы, судно, мочеприёмник" },
    { externalId: "DD-ORD-022", customerExternalId: "DD-CUST-024", status: "FULFILLED", skus: [{ sku: "DD-051", qty: 1 }, { sku: "DD-053", qty: 1 }, { sku: "DD-054", qty: 1 }], redeemCode: "FAMILY1000", dayOffset: 12, note: "Климат в детской: рециркулятор, солевая лампа, увлажнитель" },
    { externalId: "DD-ORD-023", customerExternalId: "DD-CUST-009", status: "FULFILLED", skus: [{ sku: "DD-037", qty: 1 }, { sku: "DD-072", qty: 2 }], redeemCode: "INSULIN10", dayOffset: 11, note: "Набор при диабете: глюкометр и инсулиновые иглы" },
    { externalId: "DD-ORD-024", customerExternalId: "DD-CUST-031", status: "FULFILLED", skus: [{ sku: "DD-014", qty: 1 }, { sku: "DD-018", qty: 1 }, { sku: "DD-022", qty: 1 }], redeemCode: "KORSET2000", dayOffset: 10, note: "Бандаж, воротник Шанца и корректоры" },
    { externalId: "DD-ORD-025", customerExternalId: "DD-CUST-005", status: "FULFILLED", skus: [{ sku: "DD-041", qty: 1 }, { sku: "DD-042", qty: 1 }], redeemCode: "DOCNEB12", dayOffset: 10, note: "Инфракрасный термометр и небулайзер для педиатрии" },
    { externalId: "DD-ORD-026", customerExternalId: "DD-CUST-020", status: "FULFILLED", skus: [{ sku: "DD-030", qty: 1 }, { sku: "DD-034", qty: 1 }, { sku: "DD-035", qty: 1 }], redeemCode: "DDGIFT-15K", dayOffset: 9, note: "Противопролежневая подушка и средства ухода за стомой" },
    { externalId: "DD-ORD-027", customerExternalId: "DD-CUST-032", status: "FULFILLED", skus: [{ sku: "DD-015", qty: 1 }, { sku: "DD-020", qty: 1 }], redeemCode: "PODUSHKA12", dayOffset: 8, note: "Дородовый бандаж и компрессионный трикотаж" },
    { externalId: "DD-ORD-028", customerExternalId: "DD-CUST-010", status: "FULFILLED", skus: [{ sku: "DD-056", qty: 1 }, { sku: "DD-060", qty: 1 }], dayOffset: 8, note: "Прогревание: аппарат Фея и электрогрелка" },
    { externalId: "DD-ORD-029", customerExternalId: "DD-CUST-025", status: "FULFILLED", skus: [{ sku: "DD-052", qty: 1 }, { sku: "DD-062", qty: 1 }], redeemCode: "FAMILY1000", dayOffset: 7, note: "Кварцевая лампа «Солнышко» и домашняя аптечка" },
    { externalId: "DD-ORD-030", customerExternalId: "DD-CUST-027", status: "FULFILLED", skus: [{ sku: "DD-003", qty: 1 }, { sku: "DD-004", qty: 1 }, { sku: "DD-005", qty: 1 }], redeemCode: "DDGIFT-10K", dayOffset: 7, note: "Костыли, трость и палки для скандинавской ходьбы" },

    // Day 6..1
    { externalId: "DD-ORD-031", customerExternalId: "DD-CUST-006", status: "FULFILLED", skus: [{ sku: "DD-047", qty: 1 }, { sku: "DD-071", qty: 1 }], redeemCode: "SUGARFREE12", dayOffset: 6, note: "Ирригатор и диабетический уход за стопой" },
    { externalId: "DD-ORD-032", customerExternalId: "DD-CUST-011", status: "FULFILLED", skus: [{ sku: "DD-036", qty: 1 }, { sku: "DD-077", qty: 2 }], redeemCode: "OXIMETR500", dayOffset: 5, note: "Тонометр Omron и витаминный комплекс" },
    { externalId: "DD-ORD-033", customerExternalId: "DD-CUST-028", status: "FULFILLED", skus: [{ sku: "DD-057", qty: 1 }, { sku: "DD-059", qty: 1 }], redeemCode: "CARE2026", dayOffset: 5, note: "Миостимулятор и перкуссионный массажёр" },
    { externalId: "DD-ORD-034", customerExternalId: "DD-CUST-001", status: "PAID", skus: [{ sku: "DD-063", qty: 3 }, { sku: "DD-064", qty: 2 }, { sku: "DD-065", qty: 2 }], redeemCode: "MEDSUITE15", dayOffset: 4, note: "Расходники для клиники: маски, перчатки, бахилы" },
    { externalId: "DD-ORD-035", customerExternalId: "DD-CUST-013", status: "PAID", skus: [{ sku: "DD-066", qty: 3 }, { sku: "DD-067", qty: 3 }, { sku: "DD-068", qty: 2 }], dayOffset: 4, note: "Перевязочные материалы: бинты, салфетки, пластыри" },
    { externalId: "DD-ORD-036", customerExternalId: "DD-CUST-014", status: "PAID", skus: [{ sku: "DD-045", qty: 1 }, { sku: "DD-069", qty: 2 }, { sku: "DD-070", qty: 2 }], redeemCode: "INHALER1500", dayOffset: 3, note: "Аспиратор домашний, катетеры и кожный антисептик" },
    { externalId: "DD-ORD-037", customerExternalId: "DD-CUST-002", status: "PAID", skus: [{ sku: "DD-046", qty: 1 }, { sku: "DD-079", qty: 1 }], redeemCode: "MEDGIFT10", dayOffset: 3, note: "Слуховой аппарат и сувенир врачу" },
    { externalId: "DD-ORD-038", customerExternalId: "DD-CUST-012", status: "PAID", skus: [{ sku: "DD-038", qty: 2 }, { sku: "DD-072", qty: 1 }], failAttempt: { voucherCode: "NEBEXPIRED", note: "Попытка применить истёкший код NEBEXPIRED" }, dayOffset: 2, note: "Заказ при диабете с проверкой истёкшего промокода" },
    { externalId: "DD-ORD-039", customerExternalId: "DD-CUST-026", status: "PAID", skus: [{ sku: "DD-042", qty: 1 }, { sku: "DD-075", qty: 1 }], stackCodes: ["NEBULIZER10", "CARE2026"], dayOffset: 2, note: "Стекинг 2 промокодов на небулайзер + спейсер" },
    { externalId: "DD-ORD-040", customerExternalId: "DD-CUST-031", status: "PAID", skus: [{ sku: "DD-021", qty: 2 }, { sku: "DD-024", qty: 1 }], failAttempt: { voucherCode: "ORTHOARCHIVE", note: "Попытка применить отключённый код ORTHOARCHIVE" }, dayOffset: 1, note: "Стельки и ортопедическая подушка" },
    { externalId: "DD-ORD-041", customerExternalId: "DD-CUST-015", status: "CANCELED", skus: [{ sku: "DD-026", qty: 1 }, { sku: "DD-064", qty: 1 }], failAttempt: { voucherCode: "ORTO15", note: "ORTO15 на чеке без категории orthopedics" }, dayOffset: 1, note: "Отменённый заказ с проверкой правила категории" },

    // Day 0 (Today -> populates redemptionsToday in Insights)
    { externalId: "DD-ORD-042", customerExternalId: "DD-CUST-029", status: "FULFILLED", skus: [{ sku: "DD-016", qty: 1 }, { sku: "DD-040", qty: 1 }], redeemCode: "ORTO15", dayOffset: 0, note: "Сегодняшний заказ: корсет для спины и пульсоксиметр" },
    { externalId: "DD-ORD-043", customerExternalId: "DD-CUST-006", status: "PAID", skus: [{ sku: "DD-036", qty: 1 }, { sku: "DD-038", qty: 1 }], redeemCode: "TONOMETR15", dayOffset: 0, note: "Сегодняшний заказ: тонометр Omron и тест-полоски" },
    { externalId: "DD-ORD-044", customerExternalId: "DD-CUST-033", status: "CREATED", skus: [{ sku: "DD-041", qty: 1 }, { sku: "DD-077", qty: 1 }], failAttempt: { voucherCode: "DOCPARTNER", note: "Не-врач попытался применить DOCPARTNER" }, dayOffset: 0, note: "Новый заказ: термометр ИК и витамины" },
    { externalId: "DD-ORD-045", customerExternalId: "DD-CUST-034", status: "CANCELED", skus: [{ sku: "DD-070", qty: 1 }, { sku: "DD-063", qty: 1 }], failAttempt: { voucherCode: "DDPAUSED", note: "Применение промокода приостановленной кампании" }, dayOffset: 0, note: "Отменённый заказ нового клиента" },
  ];

  // Guarantee DD-001..DD-079 and all 10 categories are covered!
  const coveredSkus = new Set<string>();
  const coveredCats = new Set<string>();
  for (const plan of plans) {
    for (const line of plan.skus) {
      const catItem = sku(line.sku);
      coveredSkus.add(catItem.sku);
      coveredCats.add(catItem.collectionId);
    }
  }
  const missingSkus = CATALOG.filter((c) => !coveredSkus.has(c.sku)).map((c) => c.sku);
  if (missingSkus.length > 0) {
    throw new Error(`Order plans missing SKUs: ${missingSkus.join(", ")}`);
  }
  if (coveredCats.size !== CATEGORIES.length) {
    throw new Error(`Order plans cover ${coveredCats.size}/10 categories`);
  }
  return plans;
}

function isoAtOffset(now: Date, dayOffset: number, hourOffset = 2): string {
  const ms = now.getTime() - dayOffset * 24 * 60 * 60 * 1000 - hourOffset * 60 * 60 * 1000;
  return new Date(ms).toISOString();
}

async function run(): Promise<void> {
  loadEnvIfMissing();
  validateCatalogIntegrity();

  const opts: SeedCliOptions = parseCliArgs(process.argv.slice(2));
  const orderPlans = buildOrderPlans();
  const customersSeed = buildCustomers(opts.currency);
  const now = new Date();
  const scaleMoney = (majorKzt: number, majorRub: number) =>
    Math.round((opts.currency === "RUB" ? majorRub : majorKzt) * 100);

  console.log("=== OfferKit Mock Seeder: Домашний Доктор ===");
  console.log(
    JSON.stringify(
      {
        mode: opts.dryRun ? "DRY-RUN" : "EXECUTE",
        baseUrl: opts.baseUrl,
        currency: opts.currency,
        timezone: opts.timezone,
        workspaceName: opts.workspaceName,
        backdateDays: opts.backdateDays,
        catalogSkus: CATALOG.length,
        categories: CATEGORIES.length,
        customers: customersSeed.length,
        orders: orderPlans.length,
      },
      null,
      2,
    ),
  );

  if (opts.dryRun) {
    console.log("[DRY-RUN] Проверка каталога пройдена: 79/79 SKU и 10/10 категорий распределены по 45 заказам.");
    console.log("[DRY-RUN] Запланировано к созданию/проверке:");
    console.log("  - workspace: 1 обновление (name, currency, timezone)");
    console.log("  - rewardTypes: 4 (FREE_DELIVERY, SPACER_GIFT, DEVICE_CALIBRATION, DOCTOR_CONSULT)");
    console.log("  - validationRules: 6 (3 категориальных + врачи + 2 автоакции)");
    console.log("  - segments: 4");
    console.log("  - customers: 35");
    console.log("  - campaigns: 9 (1 loyalty, 5 discount, 1 gift, 1 promotion, 1 referral)");
    console.log("  - vouchers: 32 (27 промокодов + 5 подарочных карт), promotionTiers: 2");
    console.log("  - loyalty: 1 программа, 3 уровня, 3 правила начисления, 6 наград, 30 участников, ~90 транзакций");
    console.log("  - referral: 1 программа, 8 кодов (латинские префиксы DD/DOC), 6 конверсий");
    console.log("  - orders: 45, redemptions: ~36 SUCCESS + 6 FAILURE, sync customer.summary + backdate");
    return;
  }

  const session = await openApiSession(opts.baseUrl);

  try {
    const client = session.client;

    // 1. Workspace settings
    await withIdempotency("dd-seed-workspace", () =>
      client.workspace.update({
        name: opts.workspaceName,
        defaultCurrency: opts.currency,
        defaultTimezone: opts.timezone,
      }),
    );
    console.log("1. Workspace обновлён.");

    // 2. Reward types (4)
    const existingRewardTypes = (await client.rewardTypes.list({ limit: 100 })).data;
    const rewardTypeMap = new Map(existingRewardTypes.map((rt) => [rt.key, rt]));
    const rewardTypeSpecs = [
      {
        key: "FREE_DELIVERY",
        name: "Бесплатная доставка медтехники",
        description: "Курьерская доставка крупногабаритной медтехники до двери",
        payloadSchema: {
          type: "object",
          properties: { courier: { type: "string" }, maxWeightKg: { type: "number" } },
          required: ["courier"],
        },
      },
      {
        key: "SPACER_GIFT",
        name: "Спейсер для ингаляций в подарок",
        description: "Выдача детского или взрослого спейсера при покупке небулайзера",
        payloadSchema: {
          type: "object",
          properties: { sku: { type: "string" } },
          required: ["sku"],
        },
      },
      {
        key: "DEVICE_CALIBRATION",
        name: "Поверка и настройка прибора",
        description: "Бесплатная проверка точности тонометра или глюкометра в сервисном центре",
        payloadSchema: {
          type: "object",
          properties: { serviceCenter: { type: "string" } },
          required: ["serviceCenter"],
        },
      },
      {
        key: "DOCTOR_CONSULT",
        name: "Консультация ортопеда или реабилитолога",
        description: "Индивидуальный подбор ортезов, стелек и средств реабилитации",
        payloadSchema: {
          type: "object",
          properties: { durationMinutes: { type: "number" } },
          required: ["durationMinutes"],
        },
      },
    ];
    for (const rt of rewardTypeSpecs) {
      if (!rewardTypeMap.has(rt.key)) {
        const created = await client.rewardTypes.create(rt);
        rewardTypeMap.set(created.key, created);
      }
    }
    console.log(`2. Типы наград: ${rewardTypeMap.size}.`);

    // 3. Validation rules (6)
    const existingRules = (await client.validationRules.list({ limit: 100 })).data;
    const ruleMap = new Map(existingRules.map((r) => [r.name, r]));
    const ruleSpecs: Array<{
      name: string;
      description: string;
      appliesTo: "voucher" | "promotion" | "earn" | "reward";
      rule: Record<string, unknown>;
    }> = [
      {
        name: "Приборы домашней медтехники в чеке",
        description: "Требует минимум одну позицию из категории home-medtech",
        appliesTo: "voucher",
        rule: { "order.contains_collection": ["home-medtech"] },
      },
      {
        name: "Ортопедия и фиксация в чеке",
        description: "Требует минимум одну позицию из категории orthopedics",
        appliesTo: "voucher",
        rule: { "order.contains_collection": ["orthopedics"] },
      },
      {
        name: "Товары при диабете в чеке",
        description: "Требует минимум одну позицию из категории diabetes",
        appliesTo: "voucher",
        rule: { "order.contains_collection": ["diabetes"] },
      },
      {
        name: "Только для врачей и медпартнёров",
        description: "Проверяет флаг customer.metadata.isDoctor == true",
        appliesTo: "voucher",
        rule: { "==": [{ var: "customer.metadata.isDoctor" }, true] },
      },
      {
        name: "Реабилитация от порога чека",
        description: "Категория rehab и сумма чека выше минимального порога",
        appliesTo: "promotion",
        rule: {
          and: [
            { "order.contains_collection": ["rehab"] },
            { "order.total_above": [scaleMoney(50000, 9000), opts.currency] },
          ],
        },
      },
      {
        name: "Крупная медтехника от порога чека",
        description: "Категория home-medtech и сумма чека выше порога",
        appliesTo: "promotion",
        rule: {
          and: [
            { "order.contains_collection": ["home-medtech"] },
            { "order.total_above": [scaleMoney(40000, 7500), opts.currency] },
          ],
        },
      },
    ];
    for (const rSpec of ruleSpecs) {
      if (!ruleMap.has(rSpec.name)) {
        const created = await client.validationRules.create(rSpec);
        ruleMap.set(created.name, created);
      }
    }
    const vrMedtech = ruleMap.get("Приборы домашней медтехники в чеке")!.id;
    const vrOrtho = ruleMap.get("Ортопедия и фиксация в чеке")!.id;
    const vrDiabetes = ruleMap.get("Товары при диабете в чеке")!.id;
    const vrDoctors = ruleMap.get("Только для врачей и медпартнёров")!.id;
    const vrPromoRehab = ruleMap.get("Реабилитация от порога чека")!.id;
    const vrPromoMedtech = ruleMap.get("Крупная медтехника от порога чека")!.id;
    console.log(`3. Правила валидации: ${ruleMap.size}.`);

    // 4. Segments (4)
    const existingSegments = (await client.segments.list({ limit: 100 })).data;
    const segmentMap = new Map(existingSegments.map((s) => [s.name, s]));
    const segmentSpecs = [
      {
        name: "Постоянные клиенты «Домашнего Доктора»",
        description: "Клиенты с суммарными покупками выше порога LTV",
        rule: { ">": [{ var: "customer.summary.totalSpent" }, scaleMoney(80000, 15000)] },
      },
      {
        name: "Врачи и медицинские партнёры",
        description: "Партнёры-врачи, рекомендующие медтехнику и ортопедию",
        rule: { "==": [{ var: "customer.metadata.isDoctor" }, true] },
      },
      {
        name: "Уход и реабилитация",
        description: "Семьи, приобретающие товары ухода и реабилитации",
        rule: { "==": [{ var: "customer.metadata.segmentHint" }, "care"] },
      },
      {
        name: "Диабет-клуб",
        description: "Покупатели глюкометров, тест-полосок, ланцетов и игл",
        rule: { "==": [{ var: "customer.metadata.chronicProfile" }, "diabetes"] },
      },
    ];
    for (const seg of segmentSpecs) {
      if (!segmentMap.has(seg.name)) {
        const created = await client.segments.create(seg);
        segmentMap.set(created.name, created);
      }
    }
    console.log(`4. Сегменты: ${segmentMap.size}.`);

    // 5. Customers (35) via upsert
    const country = opts.currency === "RUB" ? "RU" : "KZ";
    const customerByExtId = new Map<string, string>();
    for (const c of customersSeed) {
      const res = await client.customers.upsert({
        externalId: c.externalId,
        name: c.name,
        phone: c.phone,
        address: { city: c.city, line1: c.line1, country },
        metadata: c.metadata,
      });
      customerByExtId.set(c.externalId, res.customer.id);
    }
    console.log(`5. Клиенты (upsert): ${customerByExtId.size}.`);

    // 6. Campaigns (idempotent by name)
    const existingCampaigns = (await client.campaigns.list({ limit: 100 })).data;
    const campaignByName = new Map(existingCampaigns.map((c) => [c.name, c]));
    const cohortStartIso = isoAtOffset(now, Math.max(opts.backdateDays, 30) + 5, 0);
    const futureEndIso = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();

    async function ensureCampaign(spec: {
      name: string;
      description: string;
      type: "DISCOUNT" | "GIFT_VOUCHERS" | "LOYALTY_PROGRAM" | "REFERRAL_PROGRAM" | "PROMOTION";
      status: "draft" | "active" | "paused" | "ended";
      validationRuleId?: string;
      autoApply?: boolean;
      perUserRedemptionLimit?: number;
      codeConfig?: { prefix?: string; length?: number; charset?: "uppercase" | "alphanumeric" };
      metadata?: Record<string, unknown>;
    }) {
      const existing = campaignByName.get(spec.name);
      if (existing) {
        if (existing.status !== spec.status) {
          const updated = await client.campaigns.update({
            params: { id: existing.id },
            body: { patch: { status: spec.status } },
          });
          campaignByName.set(updated.name, updated);
          return updated;
        }
        return existing;
      }
      const created = await client.campaigns.create({
        name: spec.name,
        description: spec.description,
        type: spec.type,
        currency: opts.currency,
        timezone: opts.timezone,
        startDate: cohortStartIso,
        endDate: futureEndIso,
        validationRuleId: spec.validationRuleId ?? null,
        autoApply: spec.autoApply,
        perUserRedemptionLimit: spec.perUserRedemptionLimit,
        codeConfig: spec.codeConfig,
        metadata: spec.metadata,
      });
      if (created.status !== spec.status) {
        const updated = await client.campaigns.update({
          params: { id: created.id },
          body: { patch: { status: spec.status } },
        });
        campaignByName.set(updated.name, updated);
        return updated;
      }
      campaignByName.set(created.name, created);
      return created;
    }

    const campLoyalty = await ensureCampaign({
      name: "Домашний Доктор Бонус",
      description: "Накопительная программа лояльности сети ортопедии и медтехники",
      type: "LOYALTY_PROGRAM",
      status: "active",
      metadata: { seedKey: "dd-camp-loyalty" },
    });
    const campMedtech = await ensureCampaign({
      name: "Медтехника для дома: небулайзеры и тонометры",
      description: "Скидки на чек при наличии домашних приборов (категория home-medtech)",
      type: "DISCOUNT",
      status: "active",
      validationRuleId: vrMedtech,
      codeConfig: { prefix: "MED-", length: 6, charset: "uppercase" },
      metadata: { seedKey: "dd-camp-medtech" },
    });
    const campOrtho = await ensureCampaign({
      name: "Ортопедия и поддержка суставов",
      description: "Скидки на чек при покупке бандажей, корсетов, стелек и подушек (orthopedics)",
      type: "DISCOUNT",
      status: "active",
      validationRuleId: vrOrtho,
      codeConfig: { prefix: "ORT-", length: 6, charset: "uppercase" },
      metadata: { seedKey: "dd-camp-ortho" },
    });
    const campDiabetes = await ensureCampaign({
      name: "Забота при диабете",
      description: "Спецпредложения для чеков с товарами категории diabetes",
      type: "DISCOUNT",
      status: "active",
      validationRuleId: vrDiabetes,
      codeConfig: { prefix: "DIA-", length: 6, charset: "uppercase" },
      metadata: { seedKey: "dd-camp-diabetes" },
    });
    const campDoctors = await ensureCampaign({
      name: "Спецпрограмма для врачей-партнёров",
      description: "Закрытые промокоды для врачей и медицинских специалистов",
      type: "DISCOUNT",
      status: "active",
      validationRuleId: vrDoctors,
      codeConfig: { prefix: "DOC-", length: 6, charset: "uppercase" },
      metadata: { seedKey: "dd-camp-doctors" },
    });
    const campOpen = await ensureCampaign({
      name: "Сезонные и семейные промокоды",
      description: "Универсальные промокоды на весь ассортимент",
      type: "DISCOUNT",
      status: "active",
      codeConfig: { prefix: "DD-", length: 6, charset: "uppercase" },
      metadata: { seedKey: "dd-camp-open" },
    });
    const campPaused = await ensureCampaign({
      name: "Архивная сезонная акция",
      description: "Приостановленная кампания для демонстрации статуса paused",
      type: "DISCOUNT",
      status: "paused",
      metadata: { seedKey: "dd-camp-paused" },
    });
    const campGift = await ensureCampaign({
      name: "Подарочные сертификаты «Домашний Доктор»",
      description: "Подарочные карты на медтехнику, ортопедию и уход",
      type: "GIFT_VOUCHERS",
      status: "active",
      codeConfig: { prefix: "DDGIFT-", length: 6, charset: "uppercase" },
      metadata: { seedKey: "dd-camp-gift" },
    });
    const campPromo = await ensureCampaign({
      name: "Автоскидки на реабилитацию и крупную медтехнику",
      description: "Автоматически применяемые скидки корзины при превышении порога",
      type: "PROMOTION",
      status: "active",
      autoApply: true,
      metadata: { seedKey: "dd-camp-promo" },
    });
    const campReferral = await ensureCampaign({
      name: "Приведи пациента — Домашний Доктор",
      description: "Реферальная программа для врачей и постоянных покупателей",
      type: "REFERRAL_PROGRAM",
      status: "active",
      metadata: { seedKey: "dd-camp-referral" },
    });
    console.log(`6. Кампании активны/настроены: ${campaignByName.size}.`);

    // 7. Loyalty program, tiers, rules, rewards, members (enroll BEFORE referrals!)
    const existingPrograms = (await client.loyalty.programs.list({ limit: 100 })).data;
    let loyaltyProgram = existingPrograms.find((p) => p.campaignId === campLoyalty.id);
    if (!loyaltyProgram) {
      loyaltyProgram = await client.loyalty.programs.create({
        campaignId: campLoyalty.id,
        pointsExpiryDays: 365,
        metadata: { seedKey: "dd-loyalty-main", term: "баллы" },
      });
    }

    const existingTiers = (await client.loyalty.tiers.list({ params: { programId: loyaltyProgram.id } })).data;
    const tierByName = new Map(existingTiers.map((t) => [t.name, t]));
    for (const tSpec of [
      { name: "Базовый", threshold: 0, earnMultiplier: 10000, sortOrder: 0 },
      { name: "Забота", threshold: 1000, earnMultiplier: 12000, sortOrder: 1 },
      { name: "Профи-Здоровье", threshold: 5000, earnMultiplier: 15000, sortOrder: 2 },
    ]) {
      if (!tierByName.has(tSpec.name)) {
        const created = await client.loyalty.tiers.create({ programId: loyaltyProgram.id, ...tSpec });
        tierByName.set(created.name, created);
      }
    }

    const existingEarningRules = (
      await client.loyalty.earningRules.list({ params: { programId: loyaltyProgram.id } })
    ).data;
    const earnRuleByName = new Map(existingEarningRules.map((e) => [e.name, e]));
    const basePerCentsDivisor = 3333; // 3% cashback: 1 point per 33.33 major units (3333 minor units)
    for (const er of [
      {
        name: "Кэшбэк 7% на домашнюю медтехнику",
        event: "order.paid.home-medtech",
        validationRuleId: vrMedtech,
        formula: { kind: "custom" as const },
        active: "yes" as const,
      },
      {
        name: "Кэшбэк 5% на ортопедию и реабилитацию",
        event: "order.paid.ortho-rehab",
        validationRuleId: vrOrtho,
        formula: { kind: "custom" as const },
        active: "yes" as const,
      },
      {
        name: "Базовый кэшбэк 3% на расходники и аптеку",
        event: "order.paid.base",
        formula: { kind: "per_cents" as const, divisor: basePerCentsDivisor },
        active: "yes" as const,
      },
    ]) {
      if (!earnRuleByName.has(er.name)) {
        const created = await client.loyalty.earningRules.create({ programId: loyaltyProgram.id, ...er });
        earnRuleByName.set(created.name, created);
      }
    }
    const erMedtech = earnRuleByName.get("Кэшбэк 7% на домашнюю медтехнику")!.id;
    const erOrtho = earnRuleByName.get("Кэшбэк 5% на ортопедию и реабилитацию")!.id;
    const erBase = earnRuleByName.get("Базовый кэшбэк 3% на расходники и аптеку")!.id;

    const existingRewards = (
      await client.loyalty.rewards.list({ params: { programId: loyaltyProgram.id } })
    ).data;
    const rewardByName = new Map(existingRewards.map((r) => [r.name, r]));
    for (const rw of [
      {
        name: "Скидка 1 500 на тест-полоски и расходники",
        description: "Фиксированная скидка на следующую покупку в отделе диабета и расходников",
        cost: 500,
        payload: {
          kind: "discount" as const,
          discount: { type: "AMOUNT" as const, amount: scaleMoney(1500, 300) },
        },
      },
      {
        name: "Скидка 10% на небулайзеры и тонометры",
        description: "Персональная скидка 10% на приборы домашней медтехники",
        cost: 1200,
        payload: {
          kind: "discount" as const,
          discount: {
            type: "PERCENTAGE" as const,
            percent: 1000,
            maxDiscountAmount: scaleMoney(10000, 2000),
          },
        },
      },
      {
        name: "Сертификат 5 000 на ортопедию",
        description: "Подарочный баланс для оплаты корсетов, ортезов и стелек",
        cost: 2000,
        payload: {
          kind: "gift_card" as const,
          creditCents: scaleMoney(5000, 1000),
        },
      },
      {
        name: "Бесплатная доставка медтехники",
        description: "Курьерская доставка функциональной кровати, коляски или ингалятора",
        cost: 400,
        payload: {
          kind: "custom" as const,
          typeKey: "FREE_DELIVERY",
          payload: { courier: "city-express", maxWeightKg: 35 },
        },
      },
      {
        name: "Спейсер детский для ингаляций в подарок",
        description: "Выдача спейсера (DD-075) при покупке ингалятора или небулайзера",
        cost: 800,
        payload: {
          kind: "custom" as const,
          typeKey: "SPACER_GIFT",
          payload: { sku: "DD-075" },
        },
      },
      {
        name: "Поверка тонометра или консультация ортопеда",
        description: "Сервисное обслуживание прибора или приём специалиста в салоне",
        cost: 600,
        payload: {
          kind: "custom" as const,
          typeKey: "DEVICE_CALIBRATION",
          payload: { serviceCenter: "Флагманский салон" },
        },
      },
    ]) {
      if (!rewardByName.has(rw.name)) {
        const created = await client.loyalty.rewards.create({ programId: loyaltyProgram.id, ...rw });
        rewardByName.set(created.name, created);
      }
    }

    // Enroll first 30 customers (including doctors 1-5 & referees 6-11)
    const memberByCustExtId = new Map<string, string>();
    for (let i = 0; i < 30; i++) {
      const custExt = customersSeed[i]!.externalId;
      const custId = customerByExtId.get(custExt)!;
      const member = await client.loyalty.members.enroll({
        programId: loyaltyProgram.id,
        customerId: custId,
      });
      memberByCustExtId.set(custExt, member.id);
    }
    console.log(`7. Лояльность настроена: ${memberByCustExtId.size} участников.`);

    // 8. Promotion tiers (2)
    const existingPromoTiers = (
      await client.promotions.tiers.list({ limit: 100, campaignId: campPromo.id })
    ).data;
    const promoTierMap = new Map(existingPromoTiers.map((p) => [p.name, p]));
    for (const pt of [
      {
        campaignId: campPromo.id,
        name: "Автоскидка 10% на реабилитацию",
        description: "Автоматическая скидка при заказе товаров реабилитации выше порога",
        effect: {
          type: "PERCENTAGE" as const,
          percent: 1000,
          maxDiscountAmount: scaleMoney(35000, 6500),
          appliesTo: { collectionIds: ["rehab"] },
        },
        validationRuleId: vrPromoRehab,
        active: true,
        priority: 10,
        exclusive: false,
      },
      {
        campaignId: campPromo.id,
        name: "Автоскидка 7% на крупную медтехнику",
        description: "Автоматическая скидка при заказе приборов home-medtech выше порога",
        effect: {
          type: "PERCENTAGE" as const,
          percent: 700,
          maxDiscountAmount: scaleMoney(25000, 4500),
          appliesTo: { collectionIds: ["home-medtech"] },
        },
        validationRuleId: vrPromoMedtech,
        active: true,
        priority: 5,
        exclusive: false,
      },
    ]) {
      if (!promoTierMap.has(pt.name)) {
        const created = await client.promotions.tiers.create(pt);
        promoTierMap.set(created.name, created);
      }
    }

    // 9. Vouchers (27 discount codes + 5 gift cards = 32)
    const existingVouchers = (await client.vouchers.list({ limit: 100 })).data;
    const voucherByCode = new Map(existingVouchers.map((v) => [v.code, v]));

    const pastExpiredIso = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString();
    const voucherSpecs: Array<{
      code: string;
      campaignId: string;
      type: "DISCOUNT" | "GIFT_CARD";
      discount?: {
        type: "AMOUNT" | "PERCENTAGE";
        amount?: number;
        percent?: number;
        maxDiscountAmount?: number;
        appliesTo?: { collectionIds?: string[] };
      };
      customRewards?: Array<{ typeKey: string; payload: Record<string, unknown> }>;
      giftBalance?: number;
      redemptionLimit?: number;
      perUserRedemptionLimit?: number;
      priority?: number;
      exclusive?: boolean;
      startDate?: string;
      endDate?: string;
      customerId?: string;
      disableAfterCreate?: boolean;
    }> = [
      // home-medtech (8)
      { code: "NEBULIZER10", campaignId: campMedtech.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000, appliesTo: { collectionIds: ["home-medtech"] } }, customRewards: [{ typeKey: "SPACER_GIFT", payload: { sku: "DD-075" } }], priority: 10 },
      { code: "TONOMETR15", campaignId: campMedtech.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1500, maxDiscountAmount: scaleMoney(12000, 2200), appliesTo: { collectionIds: ["home-medtech"] } }, priority: 8 },
      { code: "INHALER1500", campaignId: campMedtech.id, type: "DISCOUNT", discount: { type: "AMOUNT", amount: scaleMoney(1500, 300) } },
      { code: "GLUCO10", campaignId: campMedtech.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000 } },
      { code: "OXIMETR500", campaignId: campMedtech.id, type: "DISCOUNT", discount: { type: "AMOUNT", amount: scaleMoney(500, 100) } },
      { code: "AIRMED12", campaignId: campMedtech.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1200 } },
      { code: "NEBEXPIRED", campaignId: campMedtech.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000 }, startDate: cohortStartIso, endDate: pastExpiredIso },
      { code: "NEBLIMIT1", campaignId: campMedtech.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000 }, redemptionLimit: 1 },

      // orthopedics (6)
      { code: "ORTO15", campaignId: campOrtho.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1500, maxDiscountAmount: scaleMoney(15000, 2800), appliesTo: { collectionIds: ["orthopedics"] } } },
      { code: "SPINA10", campaignId: campOrtho.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000 } },
      { code: "KORSET2000", campaignId: campOrtho.id, type: "DISCOUNT", discount: { type: "AMOUNT", amount: scaleMoney(2000, 400) } },
      { code: "STELKI10", campaignId: campOrtho.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000 } },
      { code: "PODUSHKA12", campaignId: campOrtho.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1200 } },
      { code: "ORTHOARCHIVE", campaignId: campOrtho.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000 }, disableAfterCreate: true },

      // diabetes (5)
      { code: "DIABET500", campaignId: campDiabetes.id, type: "DISCOUNT", discount: { type: "AMOUNT", amount: scaleMoney(500, 100) } },
      { code: "DIACARE15", campaignId: campDiabetes.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1500 } },
      { code: "INSULIN10", campaignId: campDiabetes.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000 } },
      { code: "SUGARFREE12", campaignId: campDiabetes.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1200 } },
      { code: "DIAVIP20", campaignId: campDiabetes.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 2000 }, customerId: customerByExtId.get("DD-CUST-006") },

      // doctors (5)
      { code: "DOCPARTNER", campaignId: campDoctors.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1500 } },
      { code: "DRCARD20", campaignId: campDoctors.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 2000, maxDiscountAmount: scaleMoney(40000, 7500) }, exclusive: true, priority: 20 },
      { code: "DOCNEB12", campaignId: campDoctors.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1200 } },
      { code: "DOCFIRST", campaignId: campDoctors.id, type: "DISCOUNT", discount: { type: "AMOUNT", amount: scaleMoney(3000, 600) }, perUserRedemptionLimit: 1 },
      { code: "MEDSUITE15", campaignId: campDoctors.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1500 } },

      // open & paused (4)
      { code: "CARE2026", campaignId: campOpen.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 500 }, priority: 1 },
      { code: "DDSTART5", campaignId: campOpen.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 500 } },
      { code: "FAMILY1000", campaignId: campOpen.id, type: "DISCOUNT", discount: { type: "AMOUNT", amount: scaleMoney(1000, 200) } },
      { code: "MEDGIFT10", campaignId: campOpen.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000 } },
      { code: "DDPAUSED", campaignId: campPaused.id, type: "DISCOUNT", discount: { type: "PERCENTAGE", percent: 1000 } },

      // gift cards (5)
      { code: "DDGIFT-10K", campaignId: campGift.id, type: "GIFT_CARD", giftBalance: scaleMoney(10000, 2000) },
      { code: "DDGIFT-15K", campaignId: campGift.id, type: "GIFT_CARD", giftBalance: scaleMoney(15000, 3000) },
      { code: "DDGIFT-25K", campaignId: campGift.id, type: "GIFT_CARD", giftBalance: scaleMoney(25000, 5000) },
      { code: "DDGIFT-30K", campaignId: campGift.id, type: "GIFT_CARD", giftBalance: scaleMoney(30000, 6000) },
      { code: "DDGIFT-50K", campaignId: campGift.id, type: "GIFT_CARD", giftBalance: scaleMoney(50000, 10000) },
    ];

    for (const vSpec of voucherSpecs) {
      if (!voucherByCode.has(vSpec.code)) {
        const created = await client.vouchers.create({
          code: vSpec.code,
          campaignId: vSpec.campaignId,
          type: vSpec.type,
          discount: vSpec.discount,
          customRewards: vSpec.customRewards,
          giftBalance: vSpec.giftBalance,
          redemptionLimit: vSpec.redemptionLimit,
          perUserRedemptionLimit: vSpec.perUserRedemptionLimit,
          priority: vSpec.priority,
          exclusive: vSpec.exclusive,
          startDate: vSpec.startDate ?? cohortStartIso,
          endDate: vSpec.endDate ?? futureEndIso,
          customerId: vSpec.customerId,
          metadata: { seedKey: `dd-voucher-${vSpec.code}` },
        });
        if (vSpec.disableAfterCreate) {
          await client.vouchers.update({
            params: { code: created.code },
            body: { patch: { active: false } },
          });
        }
        voucherByCode.set(created.code, created);
      }
    }
    console.log(`8. Ваучеры и сертификаты: ${voucherByCode.size}.`);

    // 10. Referral program, 8 codes (Latin prefixes!), 6 conversions
    const existingRefProgs = (await client.referrals.programs.list({ limit: 100 })).data;
    let refProgram = existingRefProgs.find((p) => p.campaignId === campReferral.id);
    if (!refProgram) {
      refProgram = await client.referrals.programs.create({
        campaignId: campReferral.id,
        referrerReward: {
          kind: "loyalty_points",
          loyaltyProgramId: loyaltyProgram.id,
          loyaltyPoints: 500,
        },
        refereeReward: {
          kind: "discount",
          discount: { type: "PERCENTAGE", percent: 1000 },
        },
        codeLength: 6,
        metadata: { seedKey: "dd-ref-main" },
      });
    }

    const referrerSpecs = [
      { ext: "DD-CUST-001", prefix: "DOCAHM" },
      { ext: "DD-CUST-002", prefix: "DOCVOL" },
      { ext: "DD-CUST-003", prefix: "DOCARM" },
      { ext: "DD-CUST-004", prefix: "DOCOLG" },
      { ext: "DD-CUST-005", prefix: "DOCTIM" },
      { ext: "DD-CUST-013", prefix: "DDCARE" },
      { ext: "DD-CUST-014", prefix: "DDALX" },
      { ext: "DD-CUST-027", prefix: "DDVIP" },
    ];
    const issuedCodes: Array<{ ext: string; code: string }> = [];
    for (const rSpec of referrerSpecs) {
      const custId = customerByExtId.get(rSpec.ext)!;
      const issued = await client.referrals.issue({
        programId: refProgram.id,
        referrerCustomerId: custId,
        prefix: rSpec.prefix,
      });
      if (!issued.ok || !issued.code) {
        throw new Error(`Referral issue failed for ${rSpec.ext}: ${issued.message}`);
      }
      issuedCodes.push({ ext: rSpec.ext, code: issued.code });
    }

    const existingConvs = (
      await client.referrals.listProgramConversions({
        params: { programId: refProgram.id },
        query: { limit: 100 },
      })
    ).data;
    const convByEvent = new Set(existingConvs.map((c) => c.conversionEventId).filter(Boolean));
    const conversionPlans: ConversionTimestampPlan[] = [];

    for (let i = 0; i < 6; i++) {
      const refEntry = issuedCodes[i]!;
      const refereeExt = customersSeed[5 + i]!.externalId; // DD-CUST-006..011 (all enrolled!)
      const convEventId = `dd-seed-conv-${String(i + 1).padStart(2, "0")}`;
      conversionPlans.push({
        conversionEventId: convEventId,
        convertedAtIso: isoAtOffset(now, 22 - i * 3, 3),
      });
      if (!convByEvent.has(convEventId)) {
        const conv = await client.referrals.convert({
          code: refEntry.code,
          refereeCustomerId: customerByExtId.get(refereeExt)!,
          conversionEventId: convEventId,
        });
        if (!conv.ok) {
          throw new Error(`Referral convert failed (${convEventId}): ${conv.message}`);
        }
      }
    }
    console.log(`9. Реферальная программа: ${issuedCodes.length} кодов, 6 конверсий.`);

    // 11. Orders (45), Redemptions (~36 SUCCESS, 6 FAILURE), Loyalty earn/adjust/redeem
    const existingOrders: Awaited<ReturnType<typeof client.orders.list>>["data"] = [];
    let ordCursor: string | undefined;
    do {
      const page = await client.orders.list(ordCursor ? { cursor: ordCursor } : {});
      existingOrders.push(...page.data);
      ordCursor = page.next;
    } while (ordCursor);
    const orderByExtId = new Map(
      existingOrders.filter((o) => o.externalId).map((o) => [o.externalId!, o]),
    );

    const orderTimestampPlans: OrderTimestampPlan[] = [];
    const loyaltyTxPlans: LoyaltyTxTimestampPlan[] = [];
    const standaloneRedemptions: Array<{ idempotencyKey: string; createdAtIso: string }> = [];

    const memberHistoryCache = new Map<string, Set<string>>();
    async function hasLoyaltyEvent(memberId: string, eventKey: string): Promise<boolean> {
      let keys = memberHistoryCache.get(memberId);
      if (!keys) {
        const hist = (await client.loyalty.members.history({ params: { id: memberId } })).data;
        keys = new Set<string>();
        for (const row of hist) {
          if (row.eventId) keys.add(row.eventId);
          if (row.note) {
            const match = /\[([^\]]+)\]/.exec(row.note);
            if (match?.[1]) keys.add(match[1]);
          }
        }
        memberHistoryCache.set(memberId, keys);
      }
      return keys.has(eventKey);
    }

    // Welcome adjustments for first 10 members (ensures plenty of points + near-expiry sample)
    for (let i = 0; i < 10; i++) {
      const custExt = customersSeed[i]!.externalId;
      const memberId = memberByCustExtId.get(custExt)!;
      const eventKey = `dd-seed-welcome-${custExt}`;
      const txIso = isoAtOffset(now, 28, 1);
      loyaltyTxPlans.push({ eventId: eventKey, createdAtIso: txIso });
      if (!(await hasLoyaltyEvent(memberId, eventKey))) {
        const res = await client.loyalty.members.adjust({
          memberId,
          delta: i < 5 ? 600 : 350,
          note: `Приветственные баллы «Домашний Доктор» [${eventKey}]`,
        });
        if (!res.ok) throw new Error(`Welcome adjust failed: ${res.message}`);
        memberHistoryCache.get(memberId)!.add(eventKey);
      }
    }

    let successRedemptions = 0;
    let failureRedemptions = 0;

    for (const plan of orderPlans) {
      orderTimestampPlans.push({
        externalId: plan.externalId,
        createdAtIso: isoAtOffset(now, plan.dayOffset, 2),
      });

      const custId = customerByExtId.get(plan.customerExternalId)!;
      const orderItemsDb = plan.skus.map(({ sku: code, qty }) => {
        const cat = sku(code);
        return {
          productId: cat.productId,
          sku: cat.sku,
          name: cat.name,
          quantity: qty,
          unitPrice: unitPriceMinor(cat, opts.currency),
        };
      });
      const checkoutItems = plan.skus.map(({ sku: code, qty }) => {
        const cat = sku(code);
        return {
          productId: cat.productId,
          collectionId: cat.collectionId,
          quantity: qty,
          unitPrice: unitPriceMinor(cat, opts.currency),
        };
      });
      const itemsMeta = plan.skus.map(({ sku: code, qty }) => {
        const cat = sku(code);
        return {
          sku: cat.sku,
          productId: cat.productId,
          collectionId: cat.collectionId,
          categoryName: cat.categoryName,
          brand: cat.brand,
          quantity: qty,
        };
      });

      const grossAmount = orderItemsDb.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0);

      let order = orderByExtId.get(plan.externalId);
      if (!order) {
        order = await withIdempotency(`dd-order-${plan.externalId}`, () =>
          client.orders.create({
            externalId: plan.externalId,
            customerId: custId,
            items: orderItemsDb,
            amount: grossAmount,
            discountAmount: 0,
            currency: opts.currency,
            status: plan.status,
            metadata: {
              seedKey: `dd-ord-${plan.externalId}`,
              note: plan.note,
              itemsMeta,
            },
          }),
        );
        orderByExtId.set(plan.externalId, order);
      }

      const existingOrderRedemptions = (
        await client.orders.redemptions({ params: { id: order.id } })
      ).data;

      // Single voucher redemption
      if (plan.redeemCode) {
        const alreadyRedeemed = existingOrderRedemptions.some(
          (r) => r.voucherCode === plan.redeemCode,
        );
        let discountMinor = order.discountAmount;
        if (!alreadyRedeemed) {
          const idemKey = `dd-redeem-${plan.externalId}-${plan.redeemCode}`;
          const res = await withIdempotency(idemKey, () =>
            client.vouchers.redeem({
              params: { code: plan.redeemCode! },
              body: {
                customerId: custId,
                orderId: order!.id,
                externalOrderId: plan.externalId,
                order: {
                  amount: grossAmount,
                  currency: opts.currency,
                  items: checkoutItems,
                },
                idempotencyKey: idemKey,
              },
            }),
          );
          if (!res.ok) {
            throw new Error(
              `Expected SUCCESS redemption for ${plan.externalId} (${plan.redeemCode}), got ${res.code}: ${res.message}`,
            );
          }
          discountMinor = res.amount ?? 0;
          if (discountMinor > 0 && discountMinor !== order.discountAmount) {
            order = await client.orders.update({
              params: { id: order.id },
              body: { patch: { discountAmount: discountMinor } },
            });
          }
        }
        successRedemptions++;
      }

      // Stack redemption
      if (plan.stackCodes && plan.stackCodes.length > 0) {
        const allRedeemed = plan.stackCodes.every((c) =>
          existingOrderRedemptions.some((r) => r.voucherCode === c),
        );
        if (!allRedeemed) {
          const idemKey = `dd-stack-${plan.externalId}`;
          const res = await withIdempotency(idemKey, () =>
            client.vouchers.stackRedeem({
              codes: plan.stackCodes!,
              customerId: custId,
              orderId: order!.id,
              externalOrderId: plan.externalId,
              order: {
                amount: grossAmount,
                currency: opts.currency,
                items: checkoutItems,
              },
              idempotencyKey: idemKey,
            }),
          );
          if (!res.ok) {
            throw new Error(`Stack redeem failed for ${plan.externalId}: ${res.code} ${res.message}`);
          }
          const discountMinor = res.amount ?? 0;
          if (discountMinor > 0 && discountMinor !== order.discountAmount) {
            order = await client.orders.update({
              params: { id: order.id },
              body: { patch: { discountAmount: discountMinor } },
            });
          }
        }
        successRedemptions += plan.stackCodes.length;
      }

      // Intentional failure attempt for /insights failure breakdown
      if (plan.failAttempt) {
        const alreadyFailed = existingOrderRedemptions.some(
          (r) => r.voucherCode === plan.failAttempt!.voucherCode && r.result === "FAILURE",
        );
        if (!alreadyFailed) {
          const idemKey = `dd-fail-${plan.externalId}-${plan.failAttempt.voucherCode}`;
          const res = await withIdempotency(idemKey, () =>
            client.vouchers.redeem({
              params: { code: plan.failAttempt!.voucherCode },
              body: {
                customerId: custId,
                orderId: order!.id,
                externalOrderId: plan.externalId,
                order: {
                  amount: grossAmount,
                  currency: opts.currency,
                  items: checkoutItems,
                },
                idempotencyKey: idemKey,
              },
            }),
          );
          if (res.ok) {
            throw new Error(`Expected FAILURE for ${plan.failAttempt.voucherCode}, got ok`);
          }
        }
        failureRedemptions++;
      }

      // Loyalty earn per PAID/FULFILLED order for enrolled members (1 point = 1 currency unit)
      const memberId = memberByCustExtId.get(plan.customerExternalId);
      if (memberId && (plan.status === "PAID" || plan.status === "FULFILLED")) {
        for (let lineIdx = 0; lineIdx < plan.skus.length; lineIdx++) {
          const line = plan.skus[lineIdx]!;
          const cat = sku(line.sku);
          const lineMinor = line.qty * unitPriceMinor(cat, opts.currency);
          const rawPoints = Math.max(
            5,
            Math.round((lineMinor / 100) * cat.cashbackRate),
          );
          const earningRuleId =
            cat.collectionId === "home-medtech"
              ? erMedtech
              : cat.collectionId === "orthopedics" || cat.collectionId === "rehab"
                ? erOrtho
                : erBase;
          const eventKey = `dd-seed-earn-${plan.externalId}-${cat.sku}`;
          const earnCreatedAt = isoAtOffset(now, plan.dayOffset, 1);
          const isNearExpiry = plan.externalId === "DD-ORD-002" || plan.externalId === "DD-ORD-003";
          const expiresAtIso = isNearExpiry
            ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
            : new Date(Date.parse(earnCreatedAt) + 365 * 24 * 60 * 60 * 1000).toISOString();

          loyaltyTxPlans.push({
            eventId: eventKey,
            createdAtIso: earnCreatedAt,
            expiresAtIso,
          });

          if (!(await hasLoyaltyEvent(memberId, eventKey))) {
            const earnRes = await client.loyalty.members.earn({
              memberId,
              basePoints: rawPoints,
              earningRuleId,
              eventId: eventKey,
              note: `Начисление за ${cat.name} (${cat.sku}) [${eventKey}]`,
              expiresAt: expiresAtIso,
              applyMultiplier: true,
            });
            if (!earnRes.ok) {
              throw new Error(`Loyalty earn failed (${eventKey}): ${earnRes.message}`);
            }
            memberHistoryCache.get(memberId)!.add(eventKey);
          }
        }
      }
    }

    // 6th intentional FAILURE: NEBLIMIT1 exhausted (after DD-ORD-012 succeeded on NEBLIMIT1)
    const limitFailKey = "dd-fail-standalone-NEBLIMIT1";
    standaloneRedemptions.push({
      idempotencyKey: limitFailKey,
      createdAtIso: isoAtOffset(now, 6, 4),
    });
    const limitRes = await withIdempotency(limitFailKey, () =>
      client.vouchers.redeem({
        params: { code: "NEBLIMIT1" },
        body: {
          customerId: customerByExtId.get("DD-CUST-025")!,
          order: {
            amount: scaleMoney(46800, 8500),
            currency: opts.currency,
            items: [
              {
                productId: sku("DD-042").productId,
                collectionId: "home-medtech",
                quantity: 1,
                unitPrice: scaleMoney(46800, 8500),
              },
            ],
          },
          idempotencyKey: limitFailKey,
        },
      }),
    );
    if (!limitRes.ok) failureRedemptions++;

    // Reward redemptions by members with enough points (ensuring non-negative balance!)
    const rewardRedeemCandidates: Array<{ ext: string; rewardName: string; tag: string; dayOffset: number }> = [
      { ext: "DD-CUST-001", rewardName: "Бесплатная доставка медтехники", tag: "dd-seed-lredeem-01", dayOffset: 5 },
      { ext: "DD-CUST-002", rewardName: "Поверка тонометра или консультация ортопеда", tag: "dd-seed-lredeem-02", dayOffset: 4 },
      { ext: "DD-CUST-004", rewardName: "Скидка 10% на небулайзеры и тонометры", tag: "dd-seed-lredeem-03", dayOffset: 3 },
      { ext: "DD-CUST-006", rewardName: "Скидка 1 500 на тест-полоски и расходники", tag: "dd-seed-lredeem-04", dayOffset: 3 },
      { ext: "DD-CUST-013", rewardName: "Спейсер детский для ингаляций в подарок", tag: "dd-seed-lredeem-05", dayOffset: 2 },
      { ext: "DD-CUST-014", rewardName: "Сертификат 5 000 на ортопедию", tag: "dd-seed-lredeem-06", dayOffset: 2 },
      { ext: "DD-CUST-021", rewardName: "Спейсер детский для ингаляций в подарок", tag: "dd-seed-lredeem-07", dayOffset: 1 },
      { ext: "DD-CUST-027", rewardName: "Скидка 1 500 на тест-полоски и расходники", tag: "dd-seed-lredeem-08", dayOffset: 1 },
      { ext: "DD-CUST-016", rewardName: "Бесплатная доставка медтехники", tag: "dd-seed-lredeem-09", dayOffset: 1 },
      { ext: "DD-CUST-018", rewardName: "Бесплатная доставка медтехники", tag: "dd-seed-lredeem-10", dayOffset: 0 },
    ];

    for (const rc of rewardRedeemCandidates) {
      const memberId = memberByCustExtId.get(rc.ext)!;
      const reward = rewardByName.get(rc.rewardName)!;
      loyaltyTxPlans.push({
        eventId: rc.tag,
        createdAtIso: isoAtOffset(now, rc.dayOffset, 0),
      });
      if (!(await hasLoyaltyEvent(memberId, rc.tag))) {
        const memberState = await client.loyalty.members.get({ params: { id: memberId } });
        if (memberState.balance >= reward.cost) {
          const rRes = await client.loyalty.members.redeem({
            memberId,
            rewardId: reward.id,
            note: `Обмен баллов: ${rc.rewardName} [${rc.tag}]`,
          });
          if (!rRes.ok) {
            throw new Error(`Loyalty reward redeem failed (${rc.tag}): ${rRes.message}`);
          }
          memberHistoryCache.get(memberId)!.add(rc.tag);
        }
      }
    }

    // Smoke-check promotions.qualify with a real rehab + medtech cart (read-only evaluation)
    const promoCheck = await client.promotions.qualify({
      customerId: customerByExtId.get("DD-CUST-013"),
      order: {
        amount: scaleMoney(118000, 21500),
        currency: opts.currency,
        items: [
          {
            productId: sku("DD-001").productId,
            collectionId: "rehab",
            quantity: 1,
            unitPrice: scaleMoney(118000, 21500),
          },
        ],
      },
    });
    console.log(
      `10. Заказы (${orderByExtId.size}), списания (SUCCESS≈${successRedemptions}, FAILURE=${failureRedemptions}), промо-квалификация eligible=${promoCheck.eligible.length}.`,
    );

    // 12. SQL Postprocess: backdate + sync customer.summary
    const post = await runPostprocess({
      backdateDays: opts.backdateDays,
      cohortStartIso,
      orders: orderTimestampPlans,
      loyaltyTxsByEventId: loyaltyTxPlans,
      standaloneRedemptionsByKey: standaloneRedemptions,
      conversions: conversionPlans,
      customerIds: [...customerByExtId.values()],
    });
    console.log(
      `11. Postprocess завершён: customer.summary обновлены (${post.customersUpdated}), сдвиг дат (orders=${post.ordersBackdated}, redemptions=${post.redemptionsBackdated}, loyalty_tx=${post.loyaltyTxBackdated}).`,
    );
  } finally {
    await session.cleanup();
  }
}

run().catch((err) => {
  console.error("SEED_FAILED:", err instanceof Error ? err.message : err);
  if (err && typeof err === "object" && "data" in err) {
    console.error("ERROR_DATA:", JSON.stringify((err as { data: unknown }).data, null, 2));
  }
  if (err instanceof Error && err.stack) {
    console.error(err.stack);
  }
  process.exit(1);
});
