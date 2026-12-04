/** 第一工作表和原业务表头的浏览器适配；服务端仍验证全部解析结果、权限、当前数据和原操作键。 */
import { normalizeKey } from "./errors";
import { readXlsxArchive } from "./word-archive";

const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRelations = "http://schemas.openxmlformats.org/package/2006/relationships";
const contentTypes = "http://schemas.openxmlformats.org/package/2006/content-types";
type Cell = { value: string; type: string | null };
type SheetRow = { line: number; cells: Map<string, Cell> };
const child = (parent: Element | undefined | null, local: string) => children(parent, local)[0];
function children(parent: Element | undefined | null, local: string): Element[] {
  return Array.from(parent?.children ?? []).filter(node => node.namespaceURI === parent?.namespaceURI && node.localName === local);
}
function rich(element: Element | undefined) {
  const runs = children(element, "r").flatMap(run => children(run, "t"));
  return [...children(element, "t"), ...runs].map(node => node.textContent ?? "").join("");
}
const invalid = (): never => { throw new Error("無法讀取 Excel 第一個工作表，請選擇有效的 .xlsx。"); };

export async function readFleetFirstSheet(blob: Blob): Promise<SheetRow[]> {
  if (blob.size > 6 * 1024 * 1024) return invalid();
  const { readXml } = readXlsxArchive(await blob.arrayBuffer());
  const [types, workbook, rels, shared] = await Promise.all([
    readXml("[Content_Types].xml"), readXml("xl/workbook.xml"), readXml("xl/_rels/workbook.xml.rels"), readXml("xl/sharedStrings.xml")
  ]);
  if (types?.localName !== "Types" || types.namespaceURI !== contentTypes
    || workbook?.localName !== "workbook" || workbook.namespaceURI !== spreadsheet
    || rels?.localName !== "Relationships" || rels.namespaceURI !== packageRelations
    || shared && (shared.localName !== "sst" || shared.namespaceURI !== spreadsheet)) return invalid();
  const workbookTypes = children(types, "Override").filter(node => node.getAttribute("PartName") === "/xl/workbook.xml");
  if (workbookTypes.length !== 1 || workbookTypes[0].getAttribute("ContentType")
    !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml") return invalid();
  const first = child(child(workbook, "sheets"), "sheet"), sheetId = first?.getAttributeNS(relationships, "id");
  if (!sheetId) return invalid();
  const relation = children(rels, "Relationship").filter(node => node.getAttribute("Id") === sheetId);
  if (relation.length !== 1 || relation[0].getAttribute("Type") !== relationships + "/worksheet"
    || relation[0].getAttribute("TargetMode") === "External") return invalid();
  const target = (relation[0].getAttribute("Target") ?? "").replace(/^\/xl\//, "");
  if (!/^worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(target)) return invalid();
  const sheet = await readXml("xl/" + target);
  if (sheet?.namespaceURI !== spreadsheet || sheet.localName !== "worksheet") return invalid();
  const strings = children(shared, "si").map(rich);
  const rows: SheetRow[] = [], seen = new Set<number>();
  for (const row of children(child(sheet, "sheetData"), "row")) {
    const line = Number(row.getAttribute("r"));
    if (!Number.isSafeInteger(line) || line < 1 || line > 1_048_576 || seen.has(line)) return invalid();
    const cells = new Map<string, Cell>();
    for (const cell of children(row, "c")) {
      const coordinate = /^([A-Z]{1,3})([1-9][0-9]*)$/.exec(cell.getAttribute("r") ?? "");
      if (!coordinate || +coordinate[2] !== line || cells.has(coordinate[1]) || child(cell, "f")) return invalid();
      const type = cell.getAttribute("t") || null;
      let value = child(cell, "v")?.textContent ?? "";
      if (type === "s") {
        if (!/^[0-9]+$/.test(value) || !Number.isSafeInteger(+value) || strings[+value] === undefined) return invalid();
        value = strings[+value];
      }
      if (type === "inlineStr") value = rich(child(cell, "is"));
      cells.set(coordinate[1], { value: value.trim(), type });
    }
    seen.add(line);
    if ([...cells.values()].some(cell => cell.value !== "")) rows.push({ line, cells });
    if (rows.length > 20_001) throw new Error("一次最多匯入 20,000 列。");
  }
  if (rows.length < 2) throw new Error("Excel 第一個工作表需要標題及至少一筆資料。");
  return rows;
}

const headerKey = (value: string) => normalizeKey(value).replace(/\s+/g, "");
function column(row: SheetRow, aliases: readonly string[], label: string): string {
  const matches = [...row.cells].filter(([, cell]) => aliases.includes(headerKey(cell.value)));
  if (matches.length !== 1) throw new Error(`Excel 標題列須有一個「${label}」欄。`);
  return matches[0][0];
}
const value = (row: SheetRow, id: string) => row.cells.get(id)?.value ?? "";
const textTypes = ["s", "inlineStr", "str"];
function textCard(row: SheetRow, columnId: string) {
  const cell = row.cells.get(columnId);
  if (!cell?.value || !textTypes.includes(cell.type ?? "")) throw new Error(`Excel 第 ${row.line} 列的 ICCID 須以完整文字儲存。`);
  return cell.value;
}

export function groupImportRows([head, ...rows]: SheetRow[]) {
  if (!head) return invalid();
  const kind = column(head, ["群組類型"], "群組類型"), name = column(head, ["群組名稱"], "群組名稱");
  const position = column(head, ["群組位置"], "群組位置"), customer = column(head, ["客戶名稱"], "客戶名稱");
  const sales = column(head, ["業務", "業務姓名"], "業務");
  return rows.map(row => ({ line: row.line, groupType: value(row, kind), groupName: value(row, name),
    groupPosition: value(row, position), customer: value(row, customer), sales: value(row, sales) }));
}

// Excel 数字型 CID 只有最多十五位且为整数时才保留；文字型不会经过 Number 或去前导零。
function numericCid(value: string, line: number) {
  const match = /^[+-]?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(value);
  const fail = () => { throw new Error(`Excel 第 ${line} 列的 CID 請以文字格式儲存。`); };
  if (!match || value.length > 128) return fail();
  const whole = match[1] ?? "", fraction = match[2] ?? match[3] ?? "", digits = whole + fraction;
  const point = whole.length + Number(match[4] ?? 0);
  if (!/[1-9]/.test(digits)) return "0";
  if (value.startsWith("-") || !Number.isSafeInteger(point) || point < 1 || point - digits.length > 15
    || /[1-9]/.test(digits.slice(point))) return fail();
  const result = digits.slice(0, point).padEnd(point, "0").replace(/^0+/, "");
  if (result.length > 15) return fail();
  return result;
}

export function cidImportRows([head, ...rows]: SheetRow[]) {
  if (!head || [...head.cells.values()].filter(cell => cell.value).length !== 1) return invalid();
  const id = column(head, ["cid"], "CID");
  return rows.map(row => {
    if ([...row.cells].some(([key, cell]) => key !== id && cell.value)) throw new Error(`Excel 第 ${row.line} 列有 CID 欄以外的資料。`);
    const cell = row.cells.get(id);
    if (!cell?.value) throw new Error(`Excel 第 ${row.line} 列請填寫 CID。`);
    return { line: row.line, cid: cell.type === "n" || cell.type === null ? numericCid(cell.value, row.line) : cell.value };
  });
}

export function blankCardImportRows([head, ...rows]: SheetRow[]) {
  if (!head) return invalid();
  const aliases = ["卡號", "sim卡號", "sim卡片號碼", "iccid", "sim卡號(iccid)"];
  const explicit = [...head.cells.values()].some(cell => aliases.includes(headerKey(cell.value)));
  const id = column(head, explicit ? aliases : ["序號"], "卡號");
  return rows.filter(row => value(row, id)).map(row => {
    const card = textCard(row, id);
    if (!explicit && !/^89[0-9]{16,20}$/.test(normalizeKey(card))) throw new Error(`Excel 第 ${row.line} 列的序號不是完整的 ICCID。`);
    return card;
  });
}

export function carrierImportRows([head, ...rows]: SheetRow[]) {
  if (!head) return invalid();
  const phone = column(head, ["門號", "行動門號", "sim門號"], "門號");
  const card = column(head, ["sim卡號", "sim卡片號碼", "sim卡片號", "sim卡號(iccid)", "iccid", "卡片號碼"], "ICCID");
  const status = column(head, ["門號狀態", "電信狀態", "電信門號狀態"], "門號狀態");
  return rows.filter(row => value(row, phone) || value(row, card) || value(row, status)).map(row => ({
    number: value(row, phone), iccid: textCard(row, card), status: value(row, status)
  }));
}
