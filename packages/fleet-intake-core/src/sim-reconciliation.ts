/** ICCID 原始报表对照；只产生比对结论，不据报表直接激活、解绑或补卡。 */
import { normalizeKey } from "./errors";

export type IccidCheck = "conflict" | "unrecorded" | "matched" | "cardMismatch" | "numberMismatch" | "reportCardMissing" | "reportNumberMissing" | "unlisted";
export interface IccidReportIndex {
  byNumber: ReadonlyMap<string, ReadonlySet<string>>;
  byCard: ReadonlyMap<string, ReadonlySet<string>>;
}

export function reportedSimNumber(value: string): string {
  const number = normalizeKey(value), match = /^(?:\+?886)?(9[0-9]{8})$/.exec(number);
  return match ? `0${match[1]}` : number;
}

export function indexIccidReports(rows: readonly { number: string; card: string }[]): IccidReportIndex {
  const byNumber = new Map<string, Set<string>>(), byCard = new Map<string, Set<string>>();
  for (const row of rows) {
    const number = reportedSimNumber(row.number), card = normalizeKey(row.card);
    if (number) {
      if (!byNumber.has(number)) byNumber.set(number, new Set());
      byNumber.get(number)!.add(card);
    }
    if (card) {
      if (!byCard.has(card)) byCard.set(card, new Set());
      byCard.get(card)!.add(number);
    }
  }
  return { byNumber, byCard };
}

export function simIccidCheck(number: string, card: string, index: IccidReportIndex): { iccidCheck: IccidCheck; reportNumbers: string[]; reportIccids: string[] } {
  card = normalizeKey(card);
  const cards = new Set([...index.byNumber.get(number) ?? []].filter(Boolean));
  const numbers = new Set([...index.byCard.get(card) ?? []].filter(Boolean));
  const others = new Set([...numbers].filter(value => value !== number));
  let iccidCheck: IccidCheck;
  if (cards.size > 1 || others.size > 1 || (cards.size > 0 && others.size > 0)) iccidCheck = "conflict";
  else if (!card && index.byNumber.has(number)) iccidCheck = "unrecorded";
  else if (card && cards.has(card)) iccidCheck = "matched";
  else if (cards.size) iccidCheck = "cardMismatch";
  else if (others.size) iccidCheck = "numberMismatch";
  else if (index.byNumber.has(number)) iccidCheck = "reportCardMissing";
  else if (card && index.byCard.has(card)) iccidCheck = "reportNumberMissing";
  else iccidCheck = "unlisted";
  return { iccidCheck,
    reportNumbers: [...new Set([...numbers, ...(index.byNumber.has(number) ? [number] : [])])].sort(),
    reportIccids: [...new Set([...cards, ...(card && index.byCard.has(card) ? [card] : [])])].sort() };
}
