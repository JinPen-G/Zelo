/** 有界 CSV / Office Open XML 传输。XLSX 只读静态单元格，拒绝公式、宏、外链、加密及异常ZIP。
 * 不执行Excel内容；仅使用Node标准库解压并在分配前核长度，解析结果仍须经过Core字段和业务校验。 */
import { inflateRawSync } from "node:zlib";
import { BUSINESS_LIMITS, BusinessComponentsError, type BusinessField, type BusinessScalar } from "@rental-os/core-contracts/business-components";

const invalid = (message: string): never => { throw new BusinessComponentsError("invalid", message); };
export function csvText(rows: readonly (readonly BusinessScalar[])[]): string {
  return "\ufeff" + rows.map(row => row.map(value => {
    let text = value === null ? "" : String(value);
    if (typeof value === "string" && /^[\s\u0000-\u001f]*[=+@-]/u.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n");
}
export function parseCsv(text: string): string[][] {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return invalid("CSV 含非法控制字符");
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false, closed = false;
  const push = () => { if (cell.length > BUSINESS_LIMITS.cellCharacters) invalid("单元格过长"); row.push(cell); cell = ""; closed = false;
    if (row.length > BUSINESS_LIMITS.columns) invalid("列数超限"); };
  const end = () => { push(); if (row.some(value => value.length)) rows.push(row); row = [];
    if (rows.length > BUSINESS_LIMITS.importRows + 1) invalid("每次最多导入500行"); };
  text = text.replace(/^\ufeff/, "");
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"') { if (text[index + 1] === '"') { cell += '"'; index++; } else { quoted = false; closed = true; } }
      else cell += char;
    } else if (char === '"') { if (cell || closed) invalid("CSV 引号格式错误"); quoted = true; }
    else if (char === ",") push();
    else if (char === "\n" || char === "\r") { if (char === "\r" && text[index + 1] === "\n") index++; end(); }
    else { if (closed) invalid("CSV 引号后的内容无效"); cell += char; }
    if (cell.length > BUSINESS_LIMITS.cellCharacters) invalid("单元格过长");
  }
  if (quoted) invalid("CSV 引号未闭合");
  if (cell || row.length || closed) end();
  return rows;
}
function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0); }
  return (value ^ 0xffffffff) >>> 0;
}
function unzip(bytes: Buffer): Map<string, Buffer> {
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65_557); at--) if (bytes.readUInt32LE(at) === 0x06054b50
    && at + 22 + bytes.readUInt16LE(at + 20) === bytes.length) { end = at; break; }
  if (end < 0) return invalid("不是完整的 XLSX ZIP 文件");
  const count = bytes.readUInt16LE(end + 10), directory = bytes.readUInt32LE(end + 16);
  if (bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6) || count !== bytes.readUInt16LE(end + 8)
    || count > BUSINESS_LIMITS.archiveEntries || directory + bytes.readUInt32LE(end + 12) !== end) invalid("XLSX 目录不受支持");
  let cursor = directory, total = 0;
  const entries = new Map<string, Buffer>(), regions: Array<[number, number]> = [];
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) invalid("XLSX 目录损坏");
    const flags = bytes.readUInt16LE(cursor + 8), method = bytes.readUInt16LE(cursor + 10), checksum = bytes.readUInt32LE(cursor + 16);
    const compressed = bytes.readUInt32LE(cursor + 20), size = bytes.readUInt32LE(cursor + 24), nameSize = bytes.readUInt16LE(cursor + 28);
    const extra = bytes.readUInt16LE(cursor + 30), comment = bytes.readUInt16LE(cursor + 32), start = bytes.readUInt32LE(cursor + 42);
    if (flags & ~0x808 || ![0, 8].includes(method) || bytes.readUInt16LE(cursor + 34) || cursor + 46 + nameSize + extra + comment > end
      || size > BUSINESS_LIMITS.workbookBytes || (total += size) > BUSINESS_LIMITS.workbookBytes || start + 30 > directory)
      invalid("XLSX 压缩、加密或大小不受支持");
    const name = bytes.toString("utf8", cursor + 46, cursor + 46 + nameSize);
    if (!name || name.startsWith("/") || name.includes("\\") || name.split("/").some(part => part === ".." || part === ".")
      || entries.has(name) || /(?:\.bin$|vba|externalLinks|embeddings|activeX)/i.test(name)) invalid("XLSX 含重复路径、宏或外部对象");
    if (bytes.readUInt32LE(start) !== 0x04034b50 || bytes.readUInt16LE(start + 6) !== flags || bytes.readUInt16LE(start + 8) !== method)
      invalid("XLSX 本地目录不一致");
    const localName = bytes.readUInt16LE(start + 26), data = start + 30 + localName + bytes.readUInt16LE(start + 28);
    if (bytes.toString("utf8", start + 30, start + 30 + localName) !== name || data + compressed > directory
      || regions.some(([a, b]) => start < b && data + compressed > a)) invalid("XLSX 字节范围不一致");
    regions.push([start, data + compressed]);
    const raw = bytes.subarray(data, data + compressed);
    let decoded: Buffer;
    try { decoded = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }); }
    catch { return invalid("XLSX 解压失败或超限"); }
    if (decoded.length !== size || crc32(decoded) !== checksum) invalid("XLSX 字节校验失败");
    entries.set(name, decoded); cursor += 46 + nameSize + extra + comment;
  }
  if (cursor !== end) invalid("XLSX 目录长度不一致");
  return entries;
}
interface XmlNode { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }
function unescapeXml(value: string): string {
  return value.replace(/&([^;\s]+);?/g, (match, name: string) => {
    if (!match.endsWith(";")) return invalid("XML 实体格式错误");
    const known: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    if (Object.hasOwn(known, name)) return known[name];
    const point = /^#x[0-9a-f]+$/i.test(name) ? parseInt(name.slice(2), 16) : /^#\d+$/.test(name) ? Number(name.slice(1)) : 0;
    if (!Number.isSafeInteger(point) || point < 32 && ![9, 10, 13].includes(point) || point > 0x10ffff || point >= 0xd800 && point <= 0xdfff)
      return invalid("XML 含不支持的实体");
    return String.fromCodePoint(point);
  });
}
function xml(bytes: Buffer): XmlNode {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return invalid("XLSX XML 需要 UTF-8"); }
  if (/<!|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) invalid("XLSX 不允许DTD、实体声明或控制字符");
  text = text.replace(/^\ufeff?<\?xml\s[^?]*\?>/, "");
  const root: XmlNode = { name: "root", attrs: {}, children: [], text: "" }, stack = [root];
  let at = 0, nodes = 0;
  while (at < text.length) {
    if (text[at] !== "<") { const next = text.indexOf("<", at); stack.at(-1)!.text += unescapeXml(text.slice(at, next < 0 ? text.length : next)); at = next < 0 ? text.length : next; continue; }
    const match = /^<(\/?)([A-Za-z_][\w.:-]*)([^<>]*?)\s*(\/?)>/.exec(text.slice(at));
    if (!match) invalid("XLSX XML 不完整");
    const [, close, name, attributes, self] = match!;
    if (close) { if (self || attributes.trim() || stack.length === 1 || stack.pop()!.name !== name) invalid("XLSX XML 层级不符"); }
    else {
      if (++nodes > 100_000 || stack.length > 16) invalid("XLSX XML 复杂度超限");
      const attrs: Record<string, string> = Object.create(null); let rest = attributes;
      while (rest.trim()) {
        const attribute = /^\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(rest);
        if (!attribute || Object.hasOwn(attrs, attribute[1])) invalid("XLSX XML 属性无效");
        attrs[attribute![1]] = unescapeXml(attribute![2] ?? attribute![3]); rest = rest.slice(attribute![0].length);
      }
      if (name.split(":").at(-1) === "f" || Object.entries(attrs).some(([key, value]) => key === "TargetMode" && value.toLowerCase() === "external"))
        invalid("不接受公式或外部链接，请先将单元格转换为普通值");
      if (Object.entries(attrs).some(([key, value]) => key === "ContentType" && /macroEnabled|vba|oleObject|activeX/i.test(value)
        || key === "Target" && /^(?:[a-z]+:|\/\/)/i.test(value))) invalid("不接受宏、嵌入对象或外部链接");
      const node = { name, attrs, children: [], text: "" }; stack.at(-1)!.children.push(node); if (!self) stack.push(node);
    }
    at += match![0].length;
  }
  if (stack.length !== 1 || root.children.length !== 1 || root.text.trim()) invalid("XLSX XML 未闭合");
  return root.children[0];
}
const local = (node: XmlNode) => node.name.split(":").at(-1);
const children = (node: XmlNode, name: string) => node.children.filter(child => local(child) === name);
const textOf = (node: XmlNode): string => node.text + node.children.map(textOf).join("");
export function parseXlsx(bytes: Buffer): string[][] {
  const archive = unzip(bytes), parsed = new Map<string, XmlNode>();
  for (const [path, value] of archive) if (path.endsWith(".xml") || path.endsWith(".rels")) parsed.set(path, xml(value));
  const workbook = parsed.get("xl/workbook.xml"), relationships = parsed.get("xl/_rels/workbook.xml.rels");
  if (!workbook || !relationships || !parsed.has("[Content_Types].xml")) invalid("缺少 XLSX 工作簿资料");
  const sheets = children(workbook!, "sheets").flatMap(node => children(node, "sheet"));
  if (sheets.length !== 1 || sheets[0].attrs.state && sheets[0].attrs.state !== "visible") invalid("请只保留一个可见数据工作表");
  const relationship = children(relationships!, "Relationship").find(node => node.attrs.Id === sheets[0].attrs["r:id"]);
  const target = relationship?.attrs.Target?.replace(/^\/xl\//, "");
  if (!target || !/^worksheets\/[a-zA-Z0-9_-]+\.xml$/.test(target)) invalid("工作表路径不受支持");
  const sheet = parsed.get(`xl/${target}`); if (!sheet) invalid("工作表资料缺失");
  const strings = parsed.get("xl/sharedStrings.xml"), shared = strings ? children(strings, "si").map(textOf) : [];
  const rows = children(sheet!, "sheetData").flatMap(node => children(node, "row"));
  if (rows.length > BUSINESS_LIMITS.importRows + 1) invalid("每次最多导入500行");
  const result: string[][] = [], seenRows = new Set<number>();
  for (const row of rows) {
    const rowNumber = Number(row.attrs.r); if (!Number.isSafeInteger(rowNumber) || rowNumber < 1 || rowNumber > 501 || seenRows.has(rowNumber)) invalid("工作表行号超限或重复");
    seenRows.add(rowNumber); const values: string[] = [], seen = new Set<number>();
    for (const cell of children(row, "c")) {
      const ref = /^([A-Z]{1,3})(\d+)$/.exec(cell.attrs.r ?? ""); if (!ref || Number(ref[2]) !== rowNumber) invalid("单元格位置无效");
      const column = [...ref![1]].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1;
      if (column >= BUSINESS_LIMITS.columns || seen.has(column)) invalid("工作表列数超限或位置重复"); seen.add(column);
      const value = children(cell, "v")[0]?.text ?? "", type = cell.attrs.t;
      if (type && !["s", "inlineStr", "str", "n", "b", "d"].includes(type)) invalid("工作表含错误或不支持的单元格类型");
      const sharedIndex = Number(value);
      if (type === "s" && (!/^\d+$/.test(value) || !Number.isSafeInteger(sharedIndex) || sharedIndex >= shared.length)) invalid("共享字符串索引无效");
      values[column] = type === "s" ? shared[sharedIndex] : type === "inlineStr" ? children(cell, "is").map(textOf).join("") : type === "b" ? value === "1" ? "true" : value === "0" ? "false" : invalid("布尔值无效") : value;
      if (values[column].length > BUSINESS_LIMITS.cellCharacters) invalid("单元格过长");
    }
    result.push(Array.from({ length: values.length }, (_, index) => values[index] ?? ""));
  }
  const width = result[0]?.length ?? 0;
  return result.map(row => { if (row.length > width) invalid("数据列超出表头"); return Array.from({ length: width }, (_, index) => row[index] ?? ""); });
}
function zipStored(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [], directory: Buffer[] = []; let offset = 0;
  for (const [path, value] of Object.entries(files)) {
    const name = Buffer.from(path), bytes = Buffer.from(value), crc = crc32(bytes), header = Buffer.alloc(30), entry = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt32LE(crc, 14); header.writeUInt32LE(bytes.length, 18); header.writeUInt32LE(bytes.length, 22); header.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(bytes.length, 20); entry.writeUInt32LE(bytes.length, 24); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(header, name, bytes); directory.push(entry, name); offset += header.length + name.length + bytes.length;
  }
  const central = Buffer.concat(directory), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(directory.length / 2, 8); end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(central.length, 12); end.writeUInt32LE(offset, 16); return Buffer.concat([...parts, central, end]);
}
const escapeXml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
export function xlsxBytes(rows: readonly (readonly BusinessScalar[])[]): Buffer {
  const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", rel = "http://schemas.openxmlformats.org/package/2006/relationships";
  const col = (value: number): string => value < 26 ? String.fromCharCode(65 + value) : col(Math.floor(value / 26) - 1) + col(value % 26);
  const sheet = rows.map((row, i) => `<row r="${i + 1}">${row.map((value, j) => typeof value === "number"
    ? `<c r="${col(j)}${i + 1}" t="n"><v>${value}</v></c>` : `<c r="${col(j)}${i + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value === null ? "" : String(value))}</t></is></c>`).join("")}</row>`).join("");
  return zipStored({ "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "_rels/.rels": `<Relationships xmlns="${rel}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<workbook xmlns="${ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Records" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${rel}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<worksheet xmlns="${ns}"><sheetData>${sheet}</sheetData></worksheet>` });
}
export function parseTransfer(format: "csv" | "xlsx", content: string): { bytes: Buffer; rows: string[][] } {
  const bytes = Buffer.from(content, "base64");
  if (!bytes.length || bytes.length > BUSINESS_LIMITS.importBytes || bytes.toString("base64") !== content) invalid("文件编码或大小不合法（最多2MiB）");
  let rows: string[][];
  try { rows = format === "xlsx" ? parseXlsx(bytes) : parseCsv(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch (error) { if (error instanceof BusinessComponentsError) throw error; return invalid("文件格式无法解析"); }
  if (rows.length < 2 || rows.length > BUSINESS_LIMITS.importRows + 1 || !rows[0].length
    || new Set(rows[0]).size !== rows[0].length || rows[0].some(value => !value.trim()) || rows.some(row => row.length !== rows[0].length))
    invalid("表头重复、为空或数据列数不一致");
  return { bytes, rows };
}
export function cellValue(field: BusinessField, value: string): BusinessScalar {
  if (value === "") return null;
  if (field.type === "number") { if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(value) || !Number.isFinite(Number(value))) invalid("数字格式无效"); return Number(value); }
  if (field.type === "boolean") { if (!["true", "false"].includes(value)) invalid("布尔字段只接受true/false"); return value === "true"; }
  return value;
}
