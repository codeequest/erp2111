/**
 * Translation of the API error texts (the API answers in English).
 *
 * The keys are the English sentences themselves (they contain dots and spaces, so they cannot
 * live in the dot-path dictionaries of `messages/`). Three levels:
 *  1. SENTENCES: fixed sentences, translated one by one;
 *  2. RULES: "<field> must be …" patterns (class-validator and our DTOs), with FIELDS for the names;
 *  3. anything else: `translateApiText` returns null and the caller shows its generic text.
 */
import type { Locale } from './config';

type Lang = Exclude<Locale, 'en'>;
type Dict = Record<string, Record<Lang, string>>;

const SENTENCES: Dict = {
  'A bill needs at least one line': { fr: 'Une facture fournisseur doit avoir au moins une ligne.', ar: 'يجب أن تحتوي فاتورة المورد على بند واحد على الأقل.' },
  'A counted quantity cannot be negative': { fr: 'Une quantité comptée ne peut pas être négative.', ar: 'لا يمكن أن تكون الكمية المعدودة سالبة.' },
  'A line does not belong to this sales order': { fr: "Une ligne n'appartient pas à cette commande client.", ar: 'أحد البنود لا ينتمي إلى طلب العميل هذا.' },
  'A percentage discount cannot exceed 100': { fr: 'Une remise en pourcentage ne peut pas dépasser 100.', ar: 'لا يمكن أن يتجاوز الخصم بالنسبة المئوية 100.' },
  'A purchase order needs at least one line': { fr: "Un bon de commande doit avoir au moins une ligne.", ar: 'يجب أن يحتوي أمر الشراء على بند واحد على الأقل.' },
  'An inactive tax rate cannot be the default': { fr: 'Un taux de TVA inactif ne peut pas être le taux par défaut.', ar: 'لا يمكن أن تكون نسبة ضريبة غير نشطة هي النسبة الافتراضية.' },
  'Attach a CSV or .xlsx file in the "file" field': { fr: 'Joignez un fichier CSV ou .xlsx.', ar: 'أرفق ملف CSV أو ‎.xlsx.' },
  'Attach an .xlsx file in the "file" field': { fr: 'Joignez un fichier .xlsx.', ar: 'أرفق ملف ‎.xlsx.' },
  'Attach an image in the "file" field': { fr: 'Joignez une image.', ar: 'أرفق صورة.' },
  'Category not found': { fr: 'Catégorie introuvable.', ar: 'الفئة غير موجودة.' },
  'Customer not found': { fr: 'Client introuvable.', ar: 'العميل غير موجود.' },
  'Each unit can be listed only once': { fr: 'Chaque unité ne peut apparaître qu’une fois.', ar: 'لا يمكن إدراج كل وحدة إلا مرة واحدة.' },
  'Enter a quantity to deliver on at least one line': { fr: 'Saisissez une quantité à livrer sur au moins une ligne.', ar: 'أدخل كمية للتسليم في بند واحد على الأقل.' },
  'Enter a quantity to return on at least one line': { fr: 'Saisissez une quantité à retourner sur au moins une ligne.', ar: 'أدخل كمية للإرجاع في بند واحد على الأقل.' },
  'Invalid receipt date': { fr: 'Date de réception invalide.', ar: 'تاريخ الاستلام غير صالح.' },
  'No active warehouse': { fr: 'Aucun entrepôt actif.', ar: 'لا يوجد مستودع نشط.' },
  'No active warehouse: create one first': { fr: 'Aucun entrepôt actif : créez-en un d’abord.', ar: 'لا يوجد مستودع نشط: أنشئ مستودعًا أولًا.' },
  'Not enough stock in the warehouse to confirm this order': { fr: "Stock insuffisant dans l'entrepôt pour confirmer cette commande.", ar: 'المخزون في المستودع غير كافٍ لتأكيد هذا الطلب.' },
  'Nothing to adjust: every line matches the current stock': { fr: 'Rien à ajuster : toutes les lignes correspondent au stock actuel.', ar: 'لا شيء للتعديل: كل البنود مطابقة للمخزون الحالي.' },
  'Nothing to order for this supplier: the suggestions changed, reload them': { fr: 'Rien à commander pour ce fournisseur : les suggestions ont changé, rechargez-les.', ar: 'لا شيء للطلب من هذا المورد: تغيّرت الاقتراحات، أعد تحميلها.' },
  'Only JPEG, PNG or WebP images are accepted': { fr: 'Seules les images JPEG, PNG ou WebP sont acceptées.', ar: 'تُقبل صور JPEG أو PNG أو WebP فقط.' },
  'Only PNG or JPEG images are accepted for the logo': { fr: 'Le logo doit être une image PNG ou JPEG.', ar: 'يجب أن يكون الشعار صورة PNG أو JPEG.' },
  'Order lines need an invoice made from a sales order': { fr: 'Les lignes de commande exigent une facture issue d’une commande client.', ar: 'تتطلب بنود الطلب فاتورة صادرة عن طلب عميل.' },
  'Purchase order not found': { fr: 'Bon de commande introuvable.', ar: 'أمر الشراء غير موجود.' },
  'Source and destination warehouses must differ': { fr: "Les entrepôts d'origine et de destination doivent être différents.", ar: 'يجب أن يختلف مستودع المصدر عن مستودع الوجهة.' },
  'Supplier not found': { fr: 'Fournisseur introuvable.', ar: 'المورد غير موجود.' },
  'Tax rate not found': { fr: 'Taux de TVA introuvable.', ar: 'نسبة الضريبة غير موجودة.' },
  'The base unit cannot also be a pack size': { fr: "L'unité de base ne peut pas être aussi un conditionnement.", ar: 'لا يمكن أن تكون الوحدة الأساسية حجم تعبئة أيضًا.' },
  'The bill has no lines': { fr: "La facture fournisseur n'a aucune ligne.", ar: 'فاتورة المورد لا تحتوي على أي بند.' },
  'The credit note needs at least one line': { fr: "L'avoir doit avoir au moins une ligne.", ar: 'يجب أن يحتوي الإشعار الدائن على بند واحد على الأقل.' },
  'The customer is inactive': { fr: 'Ce client est inactif.', ar: 'هذا العميل غير نشط.' },
  'The customer must be the customer of the invoice': { fr: 'Le client doit être celui de la facture.', ar: 'يجب أن يكون العميل هو عميل الفاتورة.' },
  'The customer must be the customer of the sales order': { fr: 'Le client doit être celui de la commande.', ar: 'يجب أن يكون العميل هو عميل الطلب.' },
  'The customer of an invoice made from an order cannot change': { fr: "Le client d'une facture issue d'une commande ne peut pas changer.", ar: 'لا يمكن تغيير عميل فاتورة صادرة عن طلب.' },
  'The file has no product rows': { fr: "Le fichier ne contient aucune ligne produit.", ar: 'لا يحتوي الملف على أي صف منتجات.' },
  'The file has no rows': { fr: 'Le fichier est vide.', ar: 'الملف فارغ.' },
  'The file is not a valid Excel workbook (.xlsx)': { fr: "Le fichier n'est pas un classeur Excel valide (.xlsx).", ar: 'الملف ليس مصنف Excel صالحًا (‎.xlsx).' },
  'The file must be an .xlsx workbook': { fr: 'Le fichier doit être un classeur .xlsx.', ar: 'يجب أن يكون الملف مصنف ‎.xlsx.' },
  'The image must be 2 MB or smaller': { fr: "L'image doit faire 2 Mo au plus.", ar: 'يجب ألا يتجاوز حجم الصورة 2 ميغابايت.' },
  'The invoice needs at least one line': { fr: 'La facture doit avoir au moins une ligne.', ar: 'يجب أن تحتوي الفاتورة على بند واحد على الأقل.' },
  'The logo must be 2 MB or smaller': { fr: 'Le logo doit faire 2 Mo au plus.', ar: 'يجب ألا يتجاوز حجم الشعار 2 ميغابايت.' },
  'The order would take the customer above the credit limit': { fr: 'Cette commande ferait dépasser au client son plafond de crédit.', ar: 'سيتجاوز هذا الطلب حد الائتمان للعميل.' },
  'The purchase order belongs to another supplier': { fr: 'Ce bon de commande appartient à un autre fournisseur.', ar: 'أمر الشراء هذا يخص موردًا آخر.' },
  'The purchase order has no lines': { fr: "Le bon de commande n'a aucune ligne.", ar: 'أمر الشراء لا يحتوي على أي بند.' },
  'The receipt date cannot be in the future': { fr: 'La date de réception ne peut pas être dans le futur.', ar: 'لا يمكن أن يكون تاريخ الاستلام في المستقبل.' },
  'The warehouse is inactive': { fr: "L'entrepôt est inactif.", ar: 'المستودع غير نشط.' },
  'This supplier is inactive': { fr: 'Ce fournisseur est inactif.', ar: 'هذا المورد غير نشط.' },
  'This warehouse is inactive': { fr: 'Cet entrepôt est inactif.', ar: 'هذا المستودع غير نشط.' },
  'Transfer quantities must be > 0': { fr: 'Les quantités transférées doivent être supérieures à 0.', ar: 'يجب أن تكون كميات التحويل أكبر من 0.' },
  'Unit not found': { fr: 'Unité introuvable.', ar: 'الوحدة غير موجودة.' },
  'Unknown customer': { fr: 'Client inconnu.', ar: 'عميل غير معروف.' },
  'Unknown sales order': { fr: 'Commande client inconnue.', ar: 'طلب عميل غير معروف.' },
  'Unknown unit': { fr: 'Unité inconnue.', ar: 'وحدة غير معروفة.' },
  'Unknown warehouse': { fr: 'Entrepôt inconnu.', ar: 'مستودع غير معروف.' },
  'Warehouse not found': { fr: 'Entrepôt introuvable.', ar: 'المستودع غير موجود.' },
  'method must be CASH or BANK_TRANSFER': { fr: 'Mode de paiement : espèces ou virement uniquement.', ar: 'طريقة الدفع: نقدًا أو تحويل بنكي فقط.' },
  'customerId or salesOrderId is required': { fr: 'Choisissez un client ou une commande.', ar: 'اختر عميلًا أو طلبًا.' },
  'invoiceId or customerId is required': { fr: 'Choisissez une facture ou un client.', ar: 'اختر فاتورة أو عميلًا.' },
  'reason is required (at least 3 characters)': { fr: 'Le motif est obligatoire (3 caractères au moins).', ar: 'السبب مطلوب (3 أحرف على الأقل).' },
  'currency must be a 3-letter ISO 4217 code': { fr: 'La devise doit être un code ISO de 3 lettres (ex. TND).', ar: 'يجب أن تكون العملة رمز ISO من 3 أحرف (مثل TND).' },
};

/** Field names as the API writes them → label. Unknown fields are shown as sent. */
const FIELDS: Dict = {
  amount: { fr: 'Montant', ar: 'المبلغ' },
  'allocation amount': { fr: "Montant affecté", ar: 'المبلغ المخصص' },
  paidAt: { fr: 'Date du paiement', ar: 'تاريخ الدفع' },
  issueDate: { fr: "Date d'émission", ar: 'تاريخ الإصدار' },
  dueDate: { fr: "Date d'échéance", ar: 'تاريخ الاستحقاق' },
  orderDate: { fr: 'Date de commande', ar: 'تاريخ الطلب' },
  validUntil: { fr: "Date de validité", ar: 'صالح حتى' },
  deliveredAt: { fr: 'Date de livraison', ar: 'تاريخ التسليم' },
  returnedAt: { fr: 'Date de retour', ar: 'تاريخ الإرجاع' },
  receivedAt: { fr: 'Date de réception', ar: 'تاريخ الاستلام' },
  date: { fr: 'Date', ar: 'التاريخ' },
  dateFrom: { fr: 'Date de début', ar: 'تاريخ البداية' },
  dateTo: { fr: 'Date de fin', ar: 'تاريخ النهاية' },
  from: { fr: 'Date de début', ar: 'تاريخ البداية' },
  to: { fr: 'Date de fin', ar: 'تاريخ النهاية' },
  asOf: { fr: 'Date', ar: 'التاريخ' },
  quantity: { fr: 'Quantité', ar: 'الكمية' },
  qty: { fr: 'Quantité', ar: 'الكمية' },
  unitPrice: { fr: 'Prix unitaire', ar: 'سعر الوحدة' },
  price: { fr: 'Prix', ar: 'السعر' },
  discountPct: { fr: 'Remise (%)', ar: 'الخصم (%)' },
  discountValue: { fr: 'Remise', ar: 'الخصم' },
  percent: { fr: 'Pourcentage', ar: 'النسبة' },
  adjustPercent: { fr: 'Ajustement (%)', ar: 'التعديل (%)' },
  creditLimit: { fr: 'Plafond de crédit', ar: 'حد الائتمان' },
  factor: { fr: 'Coefficient', ar: 'المعامل' },
  code: { fr: 'Code', ar: 'الرمز' },
  prefix: { fr: 'Préfixe', ar: 'البادئة' },
  name: { fr: 'Nom', ar: 'الاسم' },
  email: { fr: 'E-mail', ar: 'البريد الإلكتروني' },
  password: { fr: 'Mot de passe', ar: 'كلمة المرور' },
  phone: { fr: 'Téléphone', ar: 'الهاتف' },
  categoryId: { fr: 'Catégorie', ar: 'الفئة' },
  customerId: { fr: 'Client', ar: 'العميل' },
  supplierId: { fr: 'Fournisseur', ar: 'المورد' },
  partnerId: { fr: 'Partenaire', ar: 'الشريك' },
  warehouseId: { fr: 'Entrepôt', ar: 'المستودع' },
  productId: { fr: 'Produit', ar: 'المنتج' },
  unitId: { fr: 'Unité', ar: 'الوحدة' },
  taxRateId: { fr: 'Taux de TVA', ar: 'نسبة الضريبة' },
  reason: { fr: 'Motif', ar: 'السبب' },
  reference: { fr: 'Référence', ar: 'المرجع' },
  notes: { fr: 'Notes', ar: 'ملاحظات' },
  method: { fr: 'Mode de paiement', ar: 'طريقة الدفع' },
  currency: { fr: 'Devise', ar: 'العملة' },
  barcode: { fr: 'Code-barres', ar: 'الرمز الشريطي' },
  sku: { fr: 'Référence (SKU)', ar: 'رمز المنتج (SKU)' },
};

type Rule = [RegExp, Record<Lang, string>];
/** `{f}` = field label, `{a}` / `{b}` = captured values, `{g}` = second field label. */
const RULES: Rule[] = [
  [/^(.+?) (?:must be (?:a valid date )?YYYY-MM-DD|must be a valid date YYYY-MM-DD)$/, { fr: '{f} : date invalide (format AAAA-MM-JJ).', ar: '{f}: تاريخ غير صالح (الصيغة YYYY-MM-DD).' }],
  [/^(.+?) cannot be in the future$/, { fr: '{f} : la date ne peut pas être dans le futur.', ar: '{f}: لا يمكن أن يكون التاريخ في المستقبل.' }],
  [/^(\w+) must be on or before (\w+)$/, { fr: '{f} doit être antérieure ou égale à {g}.', ar: 'يجب أن يكون {f} قبل {g} أو مساويًا له.' }],
  [/^(.+?) must be between (-?[\d.]+) and (-?[\d.]+)(?: \(.*\))?$/, { fr: '{f} : valeur entre {a} et {b}.', ar: '{f}: قيمة بين {a} و{b}.' }],
  [/^(.+?) must be above (-?[\d.]+) and at most (-?[\d.]+)$/, { fr: '{f} : valeur supérieure à {a} et au plus {b}.', ar: '{f}: قيمة أكبر من {a} وبحد أقصى {b}.' }],
  [/^(.+?) must be greater than 0(?: with at most \d+ decimals)?$/, { fr: '{f} : montant supérieur à 0 (2 décimales au plus).', ar: '{f}: مبلغ أكبر من 0 (منزلتان عشريتان كحد أقصى).' }],
  [/^(.+?) must be a (?:positive|non-negative) (?:number|amount)(?: with (?:at most|up to) \d+ decimals)?$/, { fr: '{f} : nombre positif ou nul attendu.', ar: '{f}: يجب أن يكون رقمًا موجبًا أو صفرًا.' }],
  [/^(.+?) must be a (?:number|valid number)(?: like .*| with (?:at most|up to) \d+ decimals)?$/, { fr: '{f} : nombre invalide.', ar: '{f}: رقم غير صالح.' }],
  [/^(.+?) (?:is required|should not be empty|cannot be empty)$/, { fr: '{f} est obligatoire.', ar: '{f} مطلوب.' }],
  [/^(.+?) must be an email$/, { fr: '{f} : adresse e-mail invalide.', ar: '{f}: بريد إلكتروني غير صالح.' }],
  [/^(.+?) must be a UUID$/, { fr: '{f} : sélection invalide.', ar: '{f}: اختيار غير صالح.' }],
  [/^(.+?) must be longer than or equal to (\d+) characters$/, { fr: '{f} : {a} caractères au moins.', ar: '{f}: {a} أحرف على الأقل.' }],
  [/^(.+?) must be shorter than or equal to (\d+) characters$/, { fr: '{f} : {a} caractères au plus.', ar: '{f}: {a} أحرف كحد أقصى.' }],
  [/^(.+?) must be one of the following values: .*$/, { fr: '{f} : valeur non autorisée.', ar: '{f}: قيمة غير مسموح بها.' }],
  [/^(.+?) may only contain letters, digits.*$/, { fr: '{f} : lettres, chiffres, « . », « _ » et « - » uniquement.', ar: '{f}: أحرف وأرقام و«.» و«_» و«-» فقط.' }],
  [/^(.+?) must be 1–10 letters, digits, - or _$/, { fr: '{f} : 1 à 10 lettres, chiffres, « - » ou « _ ».', ar: '{f}: من 1 إلى 10 أحرف أو أرقام أو «-» أو «_».' }],
  [/^(.+?) must be 1-12 characters.*$/, { fr: '{f} : 1 à 12 caractères (lettres, chiffres, « _ » ou « / »).', ar: '{f}: من 1 إلى 12 حرفًا (أحرف أو أرقام أو «_» أو «/»).' }],
  [/^(.+?) must be a string$/, { fr: '{f} : texte attendu.', ar: '{f}: يجب أن يكون نصًا.' }],
  [/^property (.+?) should not exist$/, { fr: 'Champ non autorisé : {f}.', ar: 'حقل غير مسموح به: {f}.' }],
  [/^At most (\d+) rows can be (?:imported|read) at once$/, { fr: '{a} lignes au plus par fichier.', ar: '{a} صفًا كحد أقصى في كل ملف.' }],
  [/^The period cannot exceed (\d+) days$/, { fr: 'La période ne peut pas dépasser {a} jours.', ar: 'لا يمكن أن تتجاوز الفترة {a} يومًا.' }],
  [/^Row (\d+) must contain the column names$/, { fr: 'La ligne {a} doit contenir les noms de colonnes.', ar: 'يجب أن يحتوي الصف {a} على أسماء الأعمدة.' }],
];
/** Rules whose first capture is a number, not a field. */
const NUMERIC_FIRST = new Set([RULES.length - 3, RULES.length - 2, RULES.length - 1]);

function field(name: string, lang: Lang): string {
  // Nested DTO paths ("lines.0.quantity"): keep the last part.
  const key = FIELDS[name] ? name : name.split('.').pop() ?? name;
  return FIELDS[key]?.[lang] ?? name;
}

function translateOne(text: string, lang: Lang): string | null {
  const s = text.trim().replace(/\.$/, '');
  const exact = SENTENCES[s];
  if (exact) return exact[lang];
  for (let i = 0; i < RULES.length; i++) {
    const [re, out] = RULES[i];
    const m = re.exec(s);
    if (!m) continue;
    const [, c1 = '', c2 = '', c3 = ''] = m;
    const numericFirst = NUMERIC_FIRST.has(i);
    const isFieldPair = re.source.includes('on or before');
    return out[lang]
      .replace('{f}', numericFirst ? '' : field(c1, lang))
      .replace('{g}', isFieldPair ? field(c2, lang) : '')
      .replace('{a}', numericFirst ? c1 : c2)
      .replace('{b}', c3);
  }
  return null;
}

/**
 * Translates an API error text (one message or a list). English: returned as sent.
 * Returns null when one of the messages is unknown, so the caller can fall back.
 */
export function translateApiText(message: string | string[] | undefined, locale: Locale): string | null {
  if (!message || (Array.isArray(message) && !message.length)) return null;
  const list = Array.isArray(message) ? message : [message];
  if (locale === 'en') return list.join(', ');
  const out: string[] = [];
  for (const m of list) {
    const t = translateOne(m, locale);
    if (t == null) return null;
    out.push(t);
  }
  return [...new Set(out)].join(' ');
}
