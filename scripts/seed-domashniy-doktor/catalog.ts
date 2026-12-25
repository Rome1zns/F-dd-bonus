export interface CategoryDef {
  collectionId: string;
  name: string;
  cashbackRate: number;
}

export interface CatalogItem {
  sku: string;
  productId: string;
  name: string;
  collectionId: string;
  categoryName: string;
  brand: string;
  priceMajorKzt: number;
  priceMajorRub: number;
  cashbackRate: number;
}

export const CATEGORIES: readonly CategoryDef[] = [
  { collectionId: "rehab", name: "Реабилитация и средства передвижения", cashbackRate: 0.05 },
  { collectionId: "orthopedics", name: "Ортопедия и фиксация", cashbackRate: 0.05 },
  { collectionId: "bedridden-care", name: "Уход за лежачими больными и гигиена", cashbackRate: 0.03 },
  { collectionId: "home-medtech", name: "Домашняя медицинская техника и приборы", cashbackRate: 0.07 },
  { collectionId: "air-climate", name: "Климат, очистка и обеззараживание воздуха", cashbackRate: 0.05 },
  { collectionId: "physiotherapy", name: "Физиотерапия, массаж и прогревание", cashbackRate: 0.05 },
  { collectionId: "consumables", name: "Расходные медицинские материалы и аптечки", cashbackRate: 0.03 },
  { collectionId: "diabetes", name: "Товары при диабете", cashbackRate: 0.05 },
  { collectionId: "mom-baby", name: "Мама и малыш", cashbackRate: 0.03 },
  { collectionId: "pharmacy-accessories", name: "Аптека, аксессуары и медицинские украшения", cashbackRate: 0.03 },
] as const;

const CAT_MAP = new Map(CATEGORIES.map((c) => [c.collectionId, c]));

function item(
  sku: string,
  collectionId: string,
  name: string,
  brand: string,
  priceMajorKzt: number,
  priceMajorRub: number,
): CatalogItem {
  const cat = CAT_MAP.get(collectionId);
  if (!cat) throw new Error(`Unknown category: ${collectionId}`);
  return {
    sku,
    productId: `prod_${sku.toLowerCase()}`,
    name,
    collectionId,
    categoryName: cat.name,
    brand,
    priceMajorKzt,
    priceMajorRub,
    cashbackRate: cat.cashbackRate,
  };
}

export const CATALOG: readonly CatalogItem[] = [
  // 1. Реабилитация и средства передвижения (DD-001..DD-013)
  item("DD-001", "rehab", "Инвалидная коляска механическая складная", "Armed", 118000, 21500),
  item("DD-002", "rehab", "Ходунки шагающие регулируемые", "B.Well", 26500, 4800),
  item("DD-003", "rehab", "Костыли подлокотные алюминиевые (пара)", "Barry", 16800, 3100),
  item("DD-004", "rehab", "Трость 4-опорная телескопическая", "Ortonica", 12500, 2300),
  item("DD-005", "rehab", "Палки для скандинавской ходьбы", "NordicMed", 14900, 2700),
  item("DD-006", "rehab", "Прикроватная опора с поручнем", "Armed", 29000, 5300),
  item("DD-007", "rehab", "Поручень откидной для ванной и туалета", "Mega-Optim", 15400, 2800),
  item("DD-008", "rehab", "Санитарное кресло-туалет на колёсах", "Armed", 48000, 8800),
  item("DD-009", "rehab", "Стул для душа с нескользящим сиденьем", "Barry", 21500, 3900),
  item("DD-010", "rehab", "Насадка на унитаз с регулируемыми поручнями", "Mega-Optim", 24000, 4400),
  item("DD-011", "rehab", "Подъёмник гидравлический для перемещения больных", "Vermeiren", 345000, 63000),
  item("DD-012", "rehab", "Кровать медицинская функциональная с приводом", "Armed", 285000, 52000),
  item("DD-013", "rehab", "Реабилитационный педальный велотренажёр", "Bradex", 31000, 5600),

  // 2. Ортопедия и фиксация (DD-014..DD-025)
  item("DD-014", "orthopedics", "Бандаж послеоперационный абдоминальный", "Orlett", 18500, 3400),
  item("DD-015", "orthopedics", "Бандаж дородовый поддерживающий для беременных", "Fosta", 14200, 2600),
  item("DD-016", "orthopedics", "Корсет пояснично-крестцовый полужёсткий", "Orlett", 34500, 6300),
  item("DD-017", "orthopedics", "Ортез коленный с шарнирами", "Medi", 42000, 7700),
  item("DD-018", "orthopedics", "Воротник шейный ортопедический Шанца", "Trives", 6800, 1250),
  item("DD-019", "orthopedics", "Корректор осанки реклинатор грудной", "Orlett", 19800, 3600),
  item("DD-020", "orthopedics", "Компрессионные чулки 2 класс компрессии", "Bauerfeind", 36000, 6600),
  item("DD-021", "orthopedics", "Стельки ортопедические каркасные кожаные", "Talus", 11500, 2100),
  item("DD-022", "orthopedics", "Корректор вальгусной деформации и разделители", "Comforma", 4200, 780),
  item("DD-023", "orthopedics", "Коврик ортопедический массажный модульный (8 пазлов)", "Орто Пазл", 13900, 2500),
  item("DD-024", "orthopedics", "Подушка ортопедическая с эффектом памяти для сна", "Trelax", 22900, 4200),
  item("DD-025", "orthopedics", "Полимерный пластиковый гипсовый бинт Scotchcast", "3M", 7400, 1350),

  // 3. Уход за лежачими больными и гигиена (DD-026..DD-035)
  item("DD-026", "bedridden-care", "Подгузники для взрослых ночные (30 шт., размер L)", "Seni", 14800, 2700),
  item("DD-027", "bedridden-care", "Впитывающие трусы для взрослых (10 шт., размер M)", "Tena", 6400, 1180),
  item("DD-028", "bedridden-care", "Пелёнки впитывающие одноразовые 60×90 см (30 шт.)", "Hartmann", 7900, 1450),
  item("DD-029", "bedridden-care", "Матрас противопролежневый ячеистый с компрессором", "Armed", 38500, 7000),
  item("DD-030", "bedridden-care", "Подушка противопролежневая гелевая для кресла", "Barry", 19500, 3550),
  item("DD-031", "bedridden-care", "Очищающая пенка и защитный крем для лежачих", "Menalind", 6900, 1260),
  item("DD-032", "bedridden-care", "Судно медицинское подкладное с крышкой", "Полимербыт", 3400, 620),
  item("DD-033", "bedridden-care", "Мочеприёмник прикроватный 2000 мл (набор 5 шт.)", "Apexmed", 2900, 530),
  item("DD-034", "bedridden-care", "Мочесборник педиатрический стерильный (10 шт.)", "Vogt Medical", 1400, 260),
  item("DD-035", "bedridden-care", "Калоприёмник двухкомпонентный и паста-герметик", "Coloplast", 21800, 3980),

  // 4. Домашняя медицинская техника и приборы (DD-036..DD-050)
  item("DD-036", "home-medtech", "Тонометр автоматический на плечо с адаптером M3 Comfort", "Omron", 44500, 8100),
  item("DD-037", "home-medtech", "Глюкометр высокоточный Instant", "Accu-Chek", 14500, 2650),
  item("DD-038", "home-medtech", "Тест-полоски для глюкометра (50 шт.)", "Accu-Chek", 9800, 1790),
  item("DD-039", "home-medtech", "Ланцеты стерильные для прокалывателя (100 шт.)", "Accu-Chek", 4600, 840),
  item("DD-040", "home-medtech", "Пульсоксиметр напалечный SpO2 OLED", "Choicemmed", 11200, 2050),
  item("DD-041", "home-medtech", "Термометр инфракрасный бесконтактный WF-4000", "B.Well", 15900, 2900),
  item("DD-042", "home-medtech", "Небулайзер компрессорный детский и взрослый NE-C28", "Omron", 46800, 8500),
  item("DD-043", "home-medtech", "Кислородный концентратор домашний 5 л/мин", "Armed", 265000, 48500),
  item("DD-044", "home-medtech", "Кислородный баллончик с маской 16 л", "Prana", 4500, 820),
  item("DD-045", "home-medtech", "Отсос медицинский портативный (аспиратор)", "Armed", 74000, 13500),
  item("DD-046", "home-medtech", "Слуховой аппарат заушный цифровой + комплект батареек", "Исток-Аудио", 68000, 12400),
  item("DD-047", "home-medtech", "Ирригатор полости рта стационарный + 5 насадок", "B.Well", 28900, 5280),
  item("DD-048", "home-medtech", "Лампа фототерапевтическая от желтухи новорождённых", "ОФТН-03", 92000, 16800),
  item("DD-049", "home-medtech", "Стетофонендоскоп терапевтический Classic III", "Littmann", 54000, 9850),
  item("DD-050", "home-medtech", "Весы детские медицинские с чашей до 20 кг", "Maman", 27500, 5000),

  // 5. Климат, очистка и обеззараживание воздуха (DD-051..DD-054)
  item("DD-051", "air-climate", "Облучатель-рециркулятор бактерицидный настенный", "Дезар", 59000, 10800),
  item("DD-052", "air-climate", "Лампа кварцевая бактерицидная «Солнышко»", "ОУФК-01", 23500, 4300),
  item("DD-053", "air-climate", "Солевая лампа гималайская «Скала» 3–4 кг", "Wonder Life", 9500, 1740),
  item("DD-054", "air-climate", "Увлажнитель и очиститель воздуха ультразвуковой", "Boneco", 49500, 9050),

  // 6. Физиотерапия, массаж и прогревание (DD-055..DD-061)
  item("DD-055", "physiotherapy", "Аппарат магнитотерапии Алмаг-01", "Еламед", 56000, 10200),
  item("DD-056", "physiotherapy", "Аппарат для прогревания и физиотерапии Фея", "Еламед", 24500, 4480),
  item("DD-057", "physiotherapy", "Миостимулятор двухканальный TENS/EMS", "Beurer", 32000, 5850),
  item("DD-058", "physiotherapy", "Аппликатор игольчатый «Коврик большой»", "Ляпко", 17400, 3180),
  item("DD-059", "physiotherapy", "Массажёр электрический перкуссионный для тела", "Yamaguchi", 39000, 7100),
  item("DD-060", "physiotherapy", "Грелка электрическая мягкая с терморегулятором", "Beurer", 18200, 3320),
  item("DD-061", "physiotherapy", "Фитбол гимнастический антиразрывной + валик", "Bradex", 9800, 1790),

  // 7. Расходные медицинские материалы и аптечки (DD-062..DD-070)
  item("DD-062", "consumables", "Аптечка домашняя и автомобильная универсальная", "ФЭСТ", 6200, 1130),
  item("DD-063", "consumables", "Маски медицинские трёхслойные (уп. 50 шт.)", "Амедис", 2400, 440),
  item("DD-064", "consumables", "Перчатки смотровые нитриловые неопудренные (100 шт.)", "Benovy", 5800, 1060),
  item("DD-065", "consumables", "Бахилы особо прочные (100 пар)", "Элекон", 2100, 380),
  item("DD-066", "consumables", "Бинт эластичный самофиксирующийся Peha-haft", "Hartmann", 2900, 530),
  item("DD-067", "consumables", "Салфетки марлевые стерильные 16×14 (20 шт.)", "ВераМед", 1600, 290),
  item("DD-068", "consumables", "Пластырь фиксирующий рулонный на нетканой основе", "Omnifix", 3200, 580),
  item("DD-069", "consumables", "Катетер урологический Нелатона стерильный (10 шт.)", "Apexmed", 2800, 510),
  item("DD-070", "consumables", "Антисептик кожный для рук и поверхностей 1 л", "Септолит", 3600, 660),

  // 8. Товары при диабете (DD-071..DD-072)
  item("DD-071", "diabetes", "Крем-бальзам для диабетической стопы с мочевиной 10%", "DiaDerm", 3800, 690),
  item("DD-072", "diabetes", "Иглы для инсулиновых шприц-ручек 4 мм (100 шт.)", "BD Micro-Fine", 7200, 1320),

  // 9. Мама и малыш (DD-073..DD-076)
  item("DD-073", "mom-baby", "Молокоотсос электрический двухфазный Swing", "Medela", 64000, 11700),
  item("DD-074", "mom-baby", "Аспиратор назальный детский электронный WC-150", "B.Well", 13800, 2520),
  item("DD-075", "mom-baby", "Спейсер с маской для ингаляций детский", "AeroChamber", 11500, 2100),
  item("DD-076", "mom-baby", "Бутылочка антиколиковая с силиконовой соской 260 мл", "Philips Avent", 5400, 990),

  // 10. Аптека, аксессуары и медицинские украшения (DD-077..DD-079)
  item("DD-077", "pharmacy-accessories", "Витаминно-минеральный комплекс с магнием и D3 (60 капс.)", "Solgar", 12400, 2260),
  item("DD-078", "pharmacy-accessories", "Костюм медицинский женский/мужской (хлопок-стрейч)", "MedSuit", 24500, 4480),
  item("DD-079", "pharmacy-accessories", "Брошь медицинская «Фонендоскоп» (подарок врачу)", "MedGift", 4800, 880),
] as const;

export function unitPriceMinor(entry: CatalogItem, currency: "KZT" | "RUB"): number {
  const major = currency === "RUB" ? entry.priceMajorRub : entry.priceMajorKzt;
  return Math.round(major * 100);
}

export function validateCatalogIntegrity(): void {
  if (CATEGORIES.length !== 10) {
    throw new Error(`Expected 10 categories, got ${CATEGORIES.length}`);
  }
  if (CATALOG.length !== 79) {
    throw new Error(`Expected 79 catalog SKUs, got ${CATALOG.length}`);
  }
  const seenSku = new Set<string>();
  const seenProd = new Set<string>();
  for (let i = 1; i <= 79; i++) {
    const expectedSku = `DD-${String(i).padStart(3, "0")}`;
    const entry = CATALOG[i - 1];
    if (!entry || entry.sku !== expectedSku) {
      throw new Error(`Catalog index ${i} expected SKU ${expectedSku}, got ${entry?.sku}`);
    }
    if (!CAT_MAP.has(entry.collectionId)) {
      throw new Error(`Unknown collectionId ${entry.collectionId} on ${entry.sku}`);
    }
    if (seenSku.has(entry.sku) || seenProd.has(entry.productId)) {
      throw new Error(`Duplicate SKU or productId: ${entry.sku}`);
    }
    seenSku.add(entry.sku);
    seenProd.add(entry.productId);
  }
}
