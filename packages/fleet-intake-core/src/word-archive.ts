/** 受限 Office ZIP 读取，保留原 DOCX 非目标成员字节。不执行宏或请求外部关系。 */
const MAX_FILE = 10 * 1024 * 1024, MAX_XML = 8 * 1024 * 1024, MAX_TOTAL = 64 * 1024 * 1024;
const MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
interface Entry { name: string; flags: number; method: number; compressedSize: number; size: number; checksum: number;
  offset: number; dataStart: number; centralOffset: number; centralEnd: number }

export function zipCrc32(bytes: Uint8Array): number {
  let crc = -1;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320); }
  return (crc ^ -1) >>> 0;
}

function readOfficeArchive(input: ArrayBuffer, kind: "docx" | "xlsx") {
  const word = kind === "docx", xmlLimit = word ? MAX_XML : 16 * 1024 * 1024;
  const invalid = (): never => { throw new Error(word ? "Word 檔案結構、大小或壓縮內容不完整，請重新匯入有效的 .docx。"
    : "Excel 檔案結構、大小或壓縮內容不完整，請重新匯入有效的 .xlsx。"); };
  if (input.byteLength < 22 || input.byteLength > (word ? MAX_FILE : 6 * 1024 * 1024)) return invalid();
  const buffer = input.slice(0), view = new DataView(buffer), decoder = new TextDecoder("utf-8", { fatal: true });
  const span = (start: number, size: number, end = buffer.byteLength) => {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(size) || start < 0 || size < 0 || start + size > end) invalid();
  };
  let end = buffer.byteLength - 22;
  const minimum = Math.max(0, end - 65535);
  while (end >= minimum && (view.getUint32(end, true) !== 0x06054b50 || end + 22 + view.getUint16(end + 20, true) !== buffer.byteLength)) end--;
  if (end < minimum) return invalid();
  const count = view.getUint16(end + 10, true), centralStart = view.getUint32(end + 16, true);
  if (!count || count > 2048 || view.getUint16(end + 4, true) || view.getUint16(end + 6, true)
    || view.getUint16(end + 8, true) !== count || centralStart + view.getUint32(end + 12, true) !== end) return invalid();
  const files = new Map<string, Entry>(); let offset = centralStart, total = 0;
  for (let index = 0; index < count; index++) {
    span(offset, 46, end);
    if (view.getUint32(offset, true) !== 0x02014b50) return invalid();
    const nameSize = view.getUint16(offset + 28, true), next = offset + 46 + nameSize
      + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    span(offset, next - offset, end);
    const name = decoder.decode(new Uint8Array(buffer, offset + 46, nameSize));
    if (!name || name.length > 512 || /[\\:\u0000-\u001f]/.test(name) || name.startsWith("/")
      || name.split("/").some(part => part === "." || part === "..") || files.has(name) || /vbaProject\.bin$/i.test(name)) return invalid();
    const flags = view.getUint16(offset + 8, true), method = view.getUint16(offset + 10, true),
      compressedSize = view.getUint32(offset + 20, true), size = view.getUint32(offset + 24, true), local = view.getUint32(offset + 42, true);
    total += size;
    if (flags & ~0x080e || ![0, 8].includes(method) || view.getUint16(offset + 34, true)
      || size > MAX_TOTAL || total > MAX_TOTAL || compressedSize > MAX_FILE) return invalid();
    span(local, 30, centralStart);
    const localNameSize = view.getUint16(local + 26, true), dataStart = local + 30 + localNameSize + view.getUint16(local + 28, true);
    span(local, dataStart - local + compressedSize, centralStart);
    if (view.getUint32(local, true) !== 0x04034b50 || view.getUint16(local + 6, true) !== flags
      || view.getUint16(local + 8, true) !== method || decoder.decode(new Uint8Array(buffer, local + 30, localNameSize)) !== name) return invalid();
    const checksum = view.getUint32(offset + 16, true);
    const extra = (start: number, length: number) => {
      const limit = start + length;
      while (start < limit) {
        span(start, 4, limit);
        const id = view.getUint16(start, true), size = view.getUint16(start + 2, true);
        if (id === 1 || id === 0x9901) invalid(); // ZIP64/AES不属于受支持的DOCX归档。
        span(start + 4, size, limit); start += 4 + size;
      }
    };
    extra(offset + 46 + nameSize, view.getUint16(offset + 30, true));
    extra(local + 30 + localNameSize, view.getUint16(local + 28, true));
    if (!(flags & 8) && (view.getUint32(local + 14, true) !== checksum || view.getUint32(local + 18, true) !== compressedSize
      || view.getUint32(local + 22, true) !== size)) return invalid();
    files.set(name, { name, flags, method, compressedSize, size, checksum, offset: local, dataStart, centralOffset: offset, centralEnd: next });
    offset = next;
  }
  if (offset !== end || !files.has(word ? "word/document.xml" : "xl/workbook.xml") || !files.has("[Content_Types].xml")) return invalid();
  const parts = [...files.values()].sort((a, b) => a.offset - b.offset);
  for (const [index, entry] of parts.entries()) {
    const finish = entry.dataStart + entry.compressedSize, next = parts[index + 1]?.offset ?? centralStart;
    if (finish > next || index === 0 && entry.offset !== 0) return invalid();
    if (entry.flags & 8) {
      span(finish, 12, next);
      const descriptor = view.getUint32(finish, true) === 0x08074b50 ? finish + 4 : finish;
      span(descriptor, 12, next);
      if (view.getUint32(descriptor, true) !== entry.checksum || view.getUint32(descriptor + 4, true) !== entry.compressedSize
        || view.getUint32(descriptor + 8, true) !== entry.size) return invalid();
    }
  }
  async function readXml(name: string): Promise<Element | null> {
    const entry = files.get(name); if (!entry) return null;
    if (entry.size > xmlLimit) return invalid();
    const bytes = new Uint8Array(buffer.slice(entry.dataStart, entry.dataStart + entry.compressedSize));
    let unpacked: Uint8Array<ArrayBuffer> = bytes;
    if (entry.method === 8) {
      const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const chunks: Uint8Array[] = []; let length = 0;
      try {
        for (;;) { const chunk = await reader.read(); if (chunk.done) break;
          length += chunk.value.length; if (length > entry.size || length > xmlLimit) { await reader.cancel(); return invalid(); }
          chunks.push(chunk.value);
        }
      } finally { reader.releaseLock(); }
      unpacked = new Uint8Array(length); let position = 0;
      for (const chunk of chunks) { unpacked.set(chunk, position); position += chunk.length; }
    }
    if (unpacked.length !== entry.size || zipCrc32(unpacked) !== entry.checksum) return invalid();
    const text = decoder.decode(unpacked);
    if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) return invalid();
    const xml = new DOMParser().parseFromString(text, "application/xml");
    if (xml.getElementsByTagName("parsererror").length || !xml.documentElement) return invalid();
    const pending: { node: Element; depth: number }[] = [{ node: xml.documentElement, depth: 0 }]; let nodes = 0;
    while (pending.length) {
      const { node, depth } = pending.pop()!;
      if (++nodes > (word ? 100_000 : 500_000) || depth > 256) return invalid();
      for (const child of Array.from(node.children)) pending.push({ node: child, depth: depth + 1 });
    }
    return xml.documentElement;
  }
  async function assertWordDocument(): Promise<void> {
    const types = await readXml("[Content_Types].xml"), relations = await readXml("_rels/.rels");
    if (!types || types.localName !== "Types" || types.namespaceURI !== "http://schemas.openxmlformats.org/package/2006/content-types"
      || !relations || relations.localName !== "Relationships" || relations.namespaceURI !== "http://schemas.openxmlformats.org/package/2006/relationships") return invalid();
    const main = Array.from(types.children).filter(node => node.namespaceURI === types.namespaceURI && node.localName === "Override"
      && node.getAttribute("PartName") === "/word/document.xml");
    if (main.length !== 1 || main[0].getAttribute("ContentType") !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml") return invalid();
    const documents = Array.from(relations.children).filter(node => node.namespaceURI === relations.namespaceURI && node.localName === "Relationship"
      && node.getAttribute("Type") === "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument");
    if (documents.length !== 1 || !["word/document.xml", "/word/document.xml"].includes(documents[0].getAttribute("Target") ?? "")
      || documents[0].getAttribute("TargetMode") === "External") return invalid();
  }
  function replaceFile(name: string, bytes: Uint8Array): Blob {
    const target = files.get(name);
    if (!target || bytes.length > MAX_XML || total - target.size + bytes.length > MAX_TOTAL) return invalid();
    const checksum = zipCrc32(bytes), locals: BlobPart[] = [], offsets = new Map<Entry, number>(); let position = 0;
    for (const [index, entry] of parts.entries()) {
      offsets.set(entry, position);
      if (entry === target) {
        const header = buffer.slice(entry.offset, entry.offset + 30 + view.getUint16(entry.offset + 26, true)), local = new DataView(header);
        local.setUint16(6, entry.flags & ~0x0e, true); local.setUint16(8, 0, true); local.setUint32(14, checksum, true);
        local.setUint32(18, bytes.length, true); local.setUint32(22, bytes.length, true); local.setUint16(28, 0, true);
        locals.push(header, Uint8Array.from(bytes)); position += header.byteLength + bytes.length;
      } else {
        const local = buffer.slice(entry.offset, parts[index + 1]?.offset ?? centralStart);
        locals.push(local); position += local.byteLength;
      }
    }
    const central = [...files.values()].map(entry => {
      const record = buffer.slice(entry.centralOffset, entry.centralEnd), header = new DataView(record);
      header.setUint32(42, offsets.get(entry)!, true);
      if (entry === target) { header.setUint16(8, entry.flags & ~0x0e, true); header.setUint16(10, 0, true);
        header.setUint32(16, checksum, true); header.setUint32(20, bytes.length, true); header.setUint32(24, bytes.length, true); }
      return record;
    });
    const closing = buffer.slice(end), directory = new DataView(closing);
    directory.setUint32(12, central.reduce((size, record) => size + record.byteLength, 0), true); directory.setUint32(16, position, true);
    const blob = new Blob([...locals, ...central, closing], { type: MIME });
    if (blob.size > MAX_FILE) return invalid();
    return blob;
  }
  return { readXml, replaceFile, assertWordDocument };
}

export const readDocxArchive = (input: ArrayBuffer) => readOfficeArchive(input, "docx");
export const readXlsxArchive = (input: ArrayBuffer) => {
  const { readXml } = readOfficeArchive(input, "xlsx");
  return { readXml };
};
