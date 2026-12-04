/** 迁自原業務報價表單的三版型和字段套填；保持原Word run/样式及其他ZIP成员。 */
import { readDocxArchive } from "./word-archive";
import { moneyCents } from "./money";
import { contractDetailTags, mdvrModels, validateContractDetails, WordSnapshotSchema,
  type WordSnapshot, type WordDetails, type ContractTemplateInfo } from "./word-contracts";
export { contractDetailTags, mdvrModels } from "./word-contracts";
const paymentTerm = "月結 30 天";
const wordChildren = (node: Element | null | undefined, name: string): Element[] => Array.from(node?.children ?? [])
  .filter((child) => child.namespaceURI === node?.namespaceURI && child.localName === name);
const wordChild = (node: Element | null | undefined, name: string): Element | undefined => wordChildren(node, name)[0];
const wordAttribute = (node: Element | null | undefined, name = "val") => node?.getAttributeNS(node.namespaceURI, name);

export function paragraphNumbering(numbering: Element | null) {
  const lists = wordChildren(numbering, "num");
  const definitions = wordChildren(numbering, "abstractNum");
  const counters = new Map<string, number>();
  return (paragraph: Element) => {
    const props = wordChild(wordChild(paragraph, "pPr"), "numPr");
    const id = wordAttribute(wordChild(props, "numId"));
    const level = wordAttribute(wordChild(props, "ilvl")) ?? "0";
    const list = lists.find((node) => wordAttribute(node, "numId") === id);
    if (!list || !id) return "";
    const definitionId = wordAttribute(wordChild(list, "abstractNumId"));
    const definition = definitions.find((node) => wordAttribute(node, "abstractNumId") === definitionId);
    const override = wordChildren(list, "lvlOverride").find((node) => wordAttribute(node, "ilvl") === level);
    const config = wordChild(override, "lvl") ??
      wordChildren(definition, "lvl").find((node) => wordAttribute(node, "ilvl") === level);
    const format = wordAttribute(wordChild(config, "numFmt"));
    if (format === "bullet") return "• ";
    if (format !== "decimal" || level !== "0") return "";
    const start = Number(wordAttribute(wordChild(override, "startOverride")) ??
      wordAttribute(wordChild(config, "start")) ?? 1);
    const number = counters.get(id) ?? start;
    counters.set(id, number + 1);
    return (wordAttribute(wordChild(config, "lvlText")) ?? "%1.").replace("%1", String(number)) + " ";
  };
}

export function wordParagraphText(paragraph: Element): string {
  const namespace = paragraph.namespaceURI;
  function read(node: Element): string {
    if (node.namespaceURI !== namespace) return "";
    if (["txbxContent", "drawing", "pict", "del", "moveFrom"].includes(node.localName)) return "";
    if (node.localName === "t") return node.textContent ?? "";
    if (node.localName === "tab") return "\t";
    if (node.localName === "br" || node.localName === "cr") return "\n";
    return Array.from(node.children).map(read).join("");
  }
  return read(paragraph).trim();
}

function formTextNodes(paragraph: Element) {
  return wordChildren(paragraph, "r").flatMap((run) => wordChildren(run, "t"));
}

function fillWordSlot(paragraph: Element, pattern: RegExp, value: string) {
  const nodes = formTextNodes(paragraph);
  const match = nodes.map((node) => node.textContent).join("").match(pattern);
  if (!match) throw new Error("Word 範本的套填欄位與支援版型不符。");
  replaceWordText(nodes, match.index!, match[0].length, value);
}

function replaceWordText(nodes: Element[], start: number, length: number, value: string | number) {
  const end = start + length;
  let offset = 0;
  for (const node of nodes) {
    const original = node.textContent ?? "";
    const from = offset;
    offset += original.length;
    if (offset <= start || from >= end) continue;
    node.textContent = original.slice(0, Math.max(0, start - from))
      + (start >= from ? String(value) : "") + original.slice(Math.min(original.length, end - from));
    node.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
  }
}

function appendWordValue(paragraph: Element, value: string | undefined) {
  if (!value) return;
  const node = formTextNodes(paragraph).at(-1);
  if (!node) throw new Error("Word 範本缺少套填欄位。");
  node.textContent += " " + value;
  node.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
}

function fillWordCell(paragraph: Element, value: string) {
  if (!value) return;
  if (!paragraph) throw new Error("Word 範本缺少需要套填的表格欄位。");
  if (formTextNodes(paragraph).length) {
    fillWordSlot(paragraph, /^ +$/, value);
    return;
  }
  const document = paragraph.ownerDocument!;
  const run = document.createElementNS(paragraph.namespaceURI, paragraph.prefix + ":r");
  const format = wordChild(wordChild(paragraph, "pPr"), "rPr");
  if (format) run.append(format.cloneNode(true));
  const node = document.createElementNS(paragraph.namespaceURI, paragraph.prefix + ":t");
  node.textContent = value;
  run.append(node);
  paragraph.append(run);
}

function fillWordDate(paragraph: Element, anchor: RegExp, date: string) {
  const [year, month, day] = date.split("-").map(Number);
  fillWordSlot(paragraph, anchor, " " + year + " ");
  fillWordSlot(paragraph, /(?<=年) +(?=月)/, " " + month + " ");
  fillWordSlot(paragraph, /(?<=月) +(?=日)/, " " + day + " ");
}

function contractTable(root: Element) {
  const namespace = root.namespaceURI!;
  const table = Array.from(root?.getElementsByTagNameNS(namespace, "tbl") ?? [])
    .find((entry) => (entry.textContent ?? "").includes("申請暨服務契約書"));
  const rows = wordChildren(table, "tr").map((row) => wordChildren(row, "tc"));
  const label = (row: number) => rows[row]?.[0]?.textContent?.replace(/\s/g, "");
  const slot = (row: number, cell: number, paragraph = 0): Element => wordChildren(rows[row]?.[cell], "p")[paragraph];
  if (label(2) !== "客戶名稱" || label(9) !== "服務月租費") return null;
  if (label(3)?.includes("MDVR設備數") && label(10) === "賣斷設備" && label(11) === "安裝設定費" && slot(3, 1) &&
      wordParagraphText(slot(3, 1)).includes("4ch MDVR(雙SD)")) {
    return {slot, layout:"mdvr", hardware:10, install:11, payment:12, sales:15};
  }
  if (!label(3)?.includes("IDU設備數")) return null;
  if (label(11) === "賣斷設備" && label(12) === "安裝設定費") {
    return {slot, layout:"professional", hardware:11, install:12, payment:13, sales:17};
  }
  if (label(10) === "安裝設定費" && slot(3, 1) && wordParagraphText(slot(3, 1)).includes("□標準型")) {
    return {slot, layout:"standard", install:10, payment:11, sales:14};
  }
  return null;
}

const contractQuoteTags = [
  "報價單號", "報價版次", "報價日期", "方案名稱", "對外品名", "方案台數", "方案單價",
  "方案小計", "服務月租單價", "每月服務費", "安裝單價", "安裝台數", "安裝費合計",
  "硬體明細", "硬體費合計", "一次性費用合計", "付款條件", "業務姓名", "業務電話", "業務Email"
];
export const supportedContractTags = new Set([...Object.keys(contractDetailTags), ...contractQuoteTags]);

function contractTagOccurrences(root: Element) {
  const body = wordChild(root, "body");
  const paragraphs = Array.from(body?.getElementsByTagNameNS(root.namespaceURI!, "p") ?? []);
  return paragraphs.flatMap((paragraph) => {
    const nodes = formTextNodes(paragraph);
    const text = nodes.map((node) => node.textContent).join("");
    return [...text.matchAll(/\{\{([^{}\r\n]+)\}\}/g)].map((match) => ({
      nodes, start:match.index, length:match[0].length, name:match[1].trim()
    }));
  });
}

export function inspectContractTemplate(root: Element): ContractTemplateInfo & { unknown: string[] } {
  if (root.localName !== "document" || root.namespaceURI !== "http://schemas.openxmlformats.org/wordprocessingml/2006/main")
    throw new Error("Word 正文命名空間無效。");
  if (!wordChild(root, "body")) throw new Error("Word 檔缺少正文。");
  const tags = [...new Set(contractTagOccurrences(root).map(({name}) => name))];
  const unknown = tags.filter((name) => !supportedContractTags.has(name));
  const layout = tags.length ? undefined : contractTable(root)?.layout;
  return {format:tags.length ? (unknown.length ? "unmapped" : "mapped")
    : layout ? "fixed" : "unmapped", layout, tags, unknown};
}

export function contractTemplateStatus(template: ReturnType<typeof inspectContractTemplate>) {
  if (template.format === "fixed") {
    const name = template.layout === "standard" ? "三年標準租賃" : template.layout === "mdvr" ? "三年 MDVR 半租全保" : "三年專業租賃";
    return "已辨識" + name + "版型，可直接套填。";
  }
  if (template.format === "mapped") return "已辨識 " + template.tags.length + " 個套填欄位：" + template.tags.join("、") + "。";
  if (template.unknown?.length) return "未支援的套填欄位：" + template.unknown.join("、") + "。請依欄位清單更正 Word 後重新匯入。";
  return "原檔可儲存。請在 Word 加入套填欄位後重新匯入，例如 {{客戶名稱}}。";
}

export async function readContractTemplate(blob: Blob) {
  const archive = readDocxArchive(await blob.arrayBuffer());
  await archive.assertWordDocument();
  const [root, numbering] = await Promise.all([archive.readXml("word/document.xml"), archive.readXml("word/numbering.xml")]);
  if (!root) throw new Error("Word 缺少正文。");
  const detected = inspectContractTemplate(root), prefix = paragraphNumbering(numbering), body = wordChild(root, "body")!;
  const nodes = detected.format === "fixed" ? wordChildren(body, "p") : Array.from(body.getElementsByTagNameNS(root.namespaceURI!, "p"));
  const terms = nodes.flatMap(paragraph => { const text = wordParagraphText(paragraph); return text ? [prefix(paragraph) + text] : []; }).join("\n\n");
  if (terms.length > 100_000) throw new Error("Word 條款超出方案可保存的長度。");
  return { ...detected, terms };
}

export function mappedContractValues(snapshot: WordSnapshot, details: WordDetails): Record<string, string | number> {
  const {values, version, plan, sales, data} = snapshot;
  const amount = new Intl.NumberFormat("zh-TW", {maximumFractionDigits:2});
  const total = (value: number | null) => value == null ? "" : amount.format(value / 100);
  const date = (value: string | undefined) => {
    const [year, month, day] = (value ?? "").split("-").map(Number);
    return year && month && day ? year + " 年 " + month + " 月 " + day + " 日" : "";
  };
  const result: Record<string, string> = {};
  for (const [name, key] of Object.entries(contractDetailTags)) {
    result[name] = key === "startDate" || key === "signDate" ? date(details[key]) : details[key] ?? "";
  }
  return {...result,
    報價單號:values.number, 報價版次:"V" + version, 報價日期:date(values.date),
    方案名稱:plan.name, 對外品名:plan.publicName, 方案台數:data.units,
    方案單價:amount.format(data.planPrice), 方案小計:total(data.planTotal),
    服務月租單價:data.hasOneTimePlan ? "" : amount.format(data.planPrice), 每月服務費:total(data.monthlyTotal),
    安裝單價:amount.format(data.installation), 安裝台數:data.installs, 安裝費合計:total(data.installationTotal),
    硬體明細:data.items.map(({item, quantity}) => item + " × " + quantity).join("、"),
    硬體費合計:total(data.hardwareTotal), 一次性費用合計:total(data.oneTimeTotal), 付款條件:paymentTerm,
    業務姓名:sales.name, 業務電話:sales.phone, "業務Email":sales.email
  };
}

function fillSoldEquipment(slot: (row: number, cell: number, paragraph?: number) => Element, entries: WordSnapshot["data"]["items"]) {
  const known = new Map<string, [number, RegExp, RegExp]>([
    ["路純錄DVR", [2, /□(?= +路純錄DVR)/, /(?<=路純錄DVR) +(?=組)/]],
    ["行車紀錄器", [2, /□(?=行車紀錄器)/, /(?<=行車紀錄器) +(?=組)/]],
    ["刷卡鐘", [3, /□(?=刷卡鐘)/, /(?<=刷卡鐘) +(?=組)/]],
    ["PND", [3, /□(?=PND)/, /(?<=PND) +(?=組)/]],
    ["酒測器", [4, /□(?=酒測器)/, /(?<=酒測器) +(?=組)/]],
    ["4G電子封條", [4, /□(?=4G電子封條)/, /(?<=4G電子封條) +(?=組)/]]
  ]);
  const quantities = new Map<string, number>();
  entries.forEach(({item, quantity}) => {
    quantities.set(item, (quantities.get(item) ?? 0) + quantity);
  });
  const other = [];
  for (const [item, quantity] of quantities) {
    const rule = known.get(item);
    if (!rule) {
      other.push(item + " × " + quantity);
      continue;
    }
    const [paragraph, box, blank] = rule;
    fillWordSlot(slot(11, 1, paragraph), box, "☑");
    fillWordSlot(slot(11, 1, paragraph), blank, " " + quantity + " ");
  }
  if (other.length) fillWordSlot(slot(11, 1, 4), /□其他 +X +組/, "☑其他 " + other.join("、"));
}

export async function generateWordContract(template: { blob: Blob }, snapshotInput: WordSnapshot, device: string, detailsInput: unknown) {
  const snapshot = WordSnapshotSchema.parse(snapshotInput);
  const archive = readDocxArchive(await template.blob.arrayBuffer());
  await archive.assertWordDocument();
  const root = await archive.readXml("word/document.xml"); if (!root) throw new Error("Word 缺少正文。");
  const detected = inspectContractTemplate(root);
  if (detected.format === "unmapped") throw new Error(contractTemplateStatus(detected));
  const details = validateContractDetails(snapshot, detected, detailsInput);
  if (detected.format === "mapped") {
    const values = mappedContractValues(snapshot, details);
    const occurrences = contractTagOccurrences(root);
    for (const {nodes, start, length, name} of occurrences.reverse()) {
      replaceWordText(nodes, start, length, values[name] ?? "");
    }
    const xml = new XMLSerializer().serializeToString(root.ownerDocument);
    return archive.replaceFile("word/document.xml", new TextEncoder().encode(xml));
  }
  const table = contractTable(root); if (!table) throw new Error("Word 範本版型無法套填。");
  const {slot, layout, hardware, install, payment, sales} = table;
  const {data} = snapshot;
  const amount = new Intl.NumberFormat("zh-TW", {maximumFractionDigits:2});
  const total = (value: number | null) => {
    if (value === null || !Number.isSafeInteger(value)) throw new Error("原報價缺少合約金額。");
    return " " + amount.format(value / 100) + " ";
  };
  const units = (value: number | string) => " " + value + " ";

  for (const [row, column, value] of ([
    [2, 1, details.customer], [2, 3, layout === "standard" ? "" : details.industry],
    [4, 1, details.contact], [4, 3, details.mobile], [4, 5, details.landline],
    [5, 1, details.fax], [5, 3, details.customerEmail], [6, 1, details.address],
    [7, 1, details.billingContact], [7, 3, details.billingPhone]
  ] as [number, number, string][])) {
    fillWordCell(slot(row, column), value);
  }

  const body = wordChild(root, "body");
  const bodyParagraphs = wordChildren(body, "p");
  const opening = bodyParagraphs.find((paragraph) => wordParagraphText(paragraph).startsWith("立合約人："));
  if (opening) fillWordSlot(opening, /(?<=立合約人：) +(?=\(以下簡稱甲方\))/, " " + details.customer + " ");
  const startDate = bodyParagraphs.find((paragraph) => wordParagraphText(paragraph).startsWith("本合約自"));
  if (!startDate) throw new Error("Word 範本缺少計費起始日欄位。");
  fillWordDate(startDate, /(?<=本合約自) +(?=年)/, details.startDate);
  for (const box of root.getElementsByTagNameNS(root.namespaceURI!, "txbxContent")) {
    const paragraphs = wordChildren(box, "p");
    if (paragraphs[0] && /^甲\s*方：$/.test(wordParagraphText(paragraphs[0]))) {
      appendWordValue(paragraphs[0], details.customer);
      const representative = paragraphs.find((paragraph) => /^代\s*表\s*人：$/.test(wordParagraphText(paragraph)));
      if (representative) appendWordValue(representative, details.representative);
      const taxSlot = paragraphs.find((paragraph) => wordParagraphText(paragraph) === "統一編號：");
      if (taxSlot) appendWordValue(taxSlot, details.taxId);
      const signature = paragraphs.find((paragraph) => wordParagraphText(paragraph).includes("簽約日期："));
      if (signature) fillWordDate(signature, /(?<=簽約日期：) +(?=年)/, details.signDate);
    }
    if (paragraphs[0] && /^□\s*首購\s*□\s*(升級|續約)\s*□\s*異動/.test(wordParagraphText(paragraphs[0]))) {
      fillWordSlot(paragraphs[0], new RegExp("□(?= *" + details.applicationType + ")"), "☑");
    }
  }

  const mdvr = layout === "mdvr";
  const standard = layout === "standard";
  const mdvrIndex = mdvr && details.mdvrDevice?.startsWith("8ch") ? 1 : 0;
  if (mdvr && !(mdvrModels as readonly string[]).includes(details.mdvrDevice)) throw new Error("請選擇 MDVR 設備型號。");
  if (!data.hasOneTimePlan) {
    const model = mdvr ? details.mdvrDevice : standard ? "標準型" : device;
    if (!mdvr && !standard && !["專業型","基礎版","駕駛行為版","擷影型數位大餅版","數位大餅型","關務署型"].includes(model)) {
      throw new Error("請在 PM 方案管理設定合約 IDU 設備型別。");
    }
    const modelPattern = model.replace(/[()]/g, "\\$&");
    const paragraph = slot(3, 1, ["數位大餅型","關務署型"].includes(model) ? 1 : 0);
    fillWordSlot(paragraph, new RegExp("□(?=" + modelPattern + " +台)"), "☑");
    fillWordSlot(paragraph, new RegExp("(?<=" + modelPattern + ") +(?=台)"), units(data.units));
    if (["基礎版","駕駛行為版"].includes(model)) fillWordSlot(paragraph, /□(?=擷影型\()/, "☑");
    const monthly = slot(9, 1, mdvrIndex);
    if (!standard) fillWordSlot(monthly, /^□/, "☑");
    fillWordSlot(monthly, / +(?=元／月)/, total(moneyCents(data.planPrice)));
    fillWordSlot(monthly, mdvr ? /(?<=x) +(?=組)/ : /(?<=x) +(?=台IDU設備)/, units(data.units));
    fillWordSlot(slot(9, 2, 1), /^ +(?=元)/, total(data.monthlyTotal));
  }
  const hardwareEntries = [...data.items];
  if (data.hasOneTimePlan) hardwareEntries.unshift({item:snapshot.plan.publicName, quantity:data.units, price:data.planPrice, subtotal:data.planTotal});
  const salesParagraph = [slot(sales, 0), slot(sales, 0, 1)].find((p) => p && wordParagraphText(p).startsWith("業務："));
  if (salesParagraph) fillWordSlot(salesParagraph, /(?<=業務：) +$/, " " + snapshot.sales.name);
  if (mdvr && hardwareEntries.length) {
    if (hardware === undefined) throw new Error("Word 範本缺少賣斷設備欄。");
    const blank = slot(hardware, 1, 4);
    const rows = hardwareEntries.map(() => blank.cloneNode(true) as Element);
    blank.replaceWith(...rows);
    hardwareEntries.forEach(({item, quantity, price}, index) => {
      const row = rows[index];
      fillWordSlot(row, /(?<=其他設備：) +(?=：)/, item);
      fillWordSlot(row, /(?<=：) +(?=元x)/, total(moneyCents(price)));
      fillWordSlot(row, /(?<=x) +(?=組)/, units(quantity));
    });
  } else if (standard && hardwareEntries.length) {
    const note = slot(sales, 0, 2);
    appendWordValue(note, hardwareEntries.map(({item, price, quantity}) =>
      item + total(moneyCents(price)).trim() + " 元 × " + quantity).join("、"));
  } else if (!mdvr && !standard) {
    fillSoldEquipment(slot, hardwareEntries);
  }
  if (hardware) fillWordSlot(slot(hardware, 2, 1), /^ +(?=元)/,
    total(data.hardwareTotal + (data.hasOneTimePlan ? data.planTotal : 0)));
  const installation = slot(install, 1, mdvrIndex);
  if (mdvr) fillWordSlot(installation, /^□/, "☑");
  fillWordSlot(installation, mdvr ? /(?<=：) +(?=元x)/ : /^ +(?=元x)/, total(moneyCents(data.installation)));
  fillWordSlot(installation, /(?<=元x) +(?=台車)/, units(data.installs));
  fillWordSlot(slot(install, 2, 1), /^ +(?=元)/, total(data.installationTotal));
  fillWordSlot(slot(payment, 0, 1), /(?<=每月) +(?=日)/, units(details.statementDay));
  fillWordSlot(slot(payment, 0, 1), new RegExp("□(?=" + details.paymentMethod + ")"), "☑");
  fillWordSlot(slot(payment, 0, 2), new RegExp("□(?=" + details.invoiceCycle + ")"), "☑");
  const xml = new XMLSerializer().serializeToString(root.ownerDocument);
  return archive.replaceFile("word/document.xml", new TextEncoder().encode(xml));
}
