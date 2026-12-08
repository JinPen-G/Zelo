/** 原红蓝票关系只由获权活动分配及原文档行相互印证；不从号码或金额推断。 */
import { z } from "zod";
import { ClientError, type ClientLifetime, type ClientPageData, type ClientPageRequest, type ClientScope } from "@rental-os/platform-client-contracts";
import { INVOICE_CLIENT_ROUTES as routes } from "@rental-os/multimodal-core/client-invoices";
import type { OrdersClientRequest } from "@rental-os/multimodal-core/client-orders";
import { createCustomerBusinessPorts } from "../client-business";
import { InvoiceMatchedBusiness as Business, InvoiceMatchingReference } from "./invoice-matching";
import { readCustomerInvoiceOrigins } from "./invoice-origins";

const Id = z.string().uuid(), Parties = z.object({ enterpriseId: Id, customerId: Id }), Colour = z.enum(["blue", "red"]);
const Allocation = InvoiceMatchingReference.shape.allocations.element.extend({ id: Id, documentLineId: z.string(), originalAllocationId: Id.nullable() });
const Book = z.object({ id: Id, revision: z.number().int().positive(), documentId: Id, identityNumber: z.string(), colour: Colour, legallyVoided: z.boolean(),
  matching: InvoiceMatchingReference.extend({ allocations: z.array(Allocation) }).optional(),
  lines: z.array(z.object({ lineId: z.string(), originalDocumentId: Id.nullable(), originalLineId: z.string().nullable() })) });
const Application = z.object({ id: Id, revision: z.number().int().positive(), colour: Colour, state: z.string(),
  lines: z.array(Allocation.pick({ chargeId: true, business: true, originalAllocationId: true })) });
const Catalogue = z.object({ invoices: z.array(Book), requests: z.array(Application) });
const inFlight = new Set(["submitted", "approved", "issuing", "unknown"]);
type Book = z.infer<typeof Book>;
type BusinessRef = z.infer<typeof Business>;
type Allocation = z.infer<typeof Allocation>;
type Link = { route: typeof routes.book | typeof routes.request; params: z.infer<typeof Parties> & { id: string }; title: string;
  colour: z.infer<typeof Colour>; status?: string; legallyVoided?: boolean; stamp: string };
const sameBusiness = (left: BusinessRef, right: BusinessRef) => left.kind === right.kind && left.id === right.id;
const invoicePath = ({ enterpriseId, customerId }: z.infer<typeof Parties>) => `/enterprises/${enterpriseId}/customers/${customerId}/invoices`;
const allocationsFor = (book: Book, business: BusinessRef) => book.matching?.allocations.filter(row => sameBusiness(row.business, business)) ?? [];

export async function readCustomerInvoiceColourBasis(http: OrdersClientRequest, request: ClientPageRequest, page: ClientPageData,
  scope: ClientScope, lifetime: ClientLifetime) {
  const parties = Parties.parse(request.params), id = Id.parse(request.params.id), path = `${invoicePath(parties)}/books/${id}`;
  let raw: unknown;
  const origin = await readCustomerInvoiceOrigins({ async request(route, input, life) {
    if (route !== path || input.method !== "get") throw new ClientError("denied");
    raw = await http.request(route, input, life); return raw;
  } }, routes.book, request, page, scope, lifetime);
  lifetime.assertCurrent();
  const book = Book.parse(raw);
  const businesses = book.matching ? origin.sources.flatMap(row => row.kind ? [{ id: row.id, kind: row.kind }] : []) : [];
  return { parties: origin.parties, book, businesses, stamp: JSON.stringify([origin.proof, book]) };
}

const matchesOriginal = (blue: Book, first: Allocation, red: Book, second: Allocation) => {
  if (first.originalAllocationId !== null || second.originalAllocationId !== first.id || first.chargeId !== second.chargeId
    || !sameBusiness(first.business, second.business) || blue.documentId === red.documentId) return false;
  const firstLines = blue.lines.filter(row => row.lineId === first.documentLineId), secondLines = red.lines.filter(row => row.lineId === second.documentLineId);
  return firstLines.length === 1 && secondLines.length === 1 && secondLines[0].originalDocumentId === blue.documentId && secondLines[0].originalLineId === first.documentLineId;
};

export async function readCustomerInvoiceColourLinks(http: OrdersClientRequest, request: ClientPageRequest, page: ClientPageData,
  choice: { stamp: string; business: BusinessRef }, scope: ClientScope, lifetime: ClientLifetime) {
  const basis = await readCustomerInvoiceColourBasis(http, request, page, scope, lifetime);
  const business = basis.businesses.find(row => sameBusiness(row, choice.business));
  if (basis.stamp !== choice.stamp || !business) throw new ClientError("stale");
  const parties = basis.parties, path = invoicePath(parties), main = basis.book;
  let raw: unknown;
  const { invoices } = createCustomerBusinessPorts({ async request(route, input, life) {
    if (route !== path || input.method !== "get" || input.query?.kind !== business.kind || input.query.id !== business.id) throw new ClientError("denied");
    raw = await http.request(route, input, life); return raw;
  } });
  const report = await invoices.business({ params: { ...parties, businessKind: business.kind, businessId: business.id }, search: "" }, scope, lifetime);
  lifetime.assertCurrent();
  const value = Catalogue.parse(raw), cards = new Map(report.items.map(item => [item.id, item]));
  if (cards.size !== report.items.length) throw new ClientError("unavailable");
  const same = value.invoices.find(book => book.id === main.id);
  if (same && JSON.stringify(same) !== JSON.stringify(main)) throw new ClientError("stale");
  const others = value.invoices.filter(book => book.id !== main.id && book.colour !== main.colour);
  const blue = main.colour === "blue" ? [main] : others, red = main.colour === "red" ? [main] : others;
  const original = new Map<string, { book: Book; allocation: Allocation }>();
  for (const book of blue) for (const allocation of allocationsFor(book, business)) {
    if (original.has(allocation.id)) throw new ClientError("unavailable");
    original.set(allocation.id, { book, allocation });
  }
  const related = new Map<string, Book>(), redProved = new Set<string>(), requestSources = new Map<string, Allocation>();
  if (main.colour === "blue") for (const [id, source] of original) requestSources.set(id, source.allocation);
  for (const book of red) for (const allocation of allocationsFor(book, business)) {
    const source = allocation.originalAllocationId ? original.get(allocation.originalAllocationId) : undefined;
    if (!source || !matchesOriginal(source.book, source.allocation, book, allocation)) continue;
    if (redProved.has(allocation.id)) throw new ClientError("unavailable");
    redProved.add(allocation.id);
    const counterpart = main.colour === "blue" ? book : source.book;
    related.set(counterpart.id, counterpart);
    requestSources.set(source.allocation.id, source.allocation);
  }
  const unresolved = main.colour === "red" ? allocationsFor(main, business).some(row => !redProved.has(row.id)) : red.some(book => {
    const documentLines = new Set(book.lines.filter(line => line.originalDocumentId === main.documentId).map(line => line.lineId));
    if (!book.matching) return documentLines.size > 0;
    return allocationsFor(book, business).some(row => !redProved.has(row.id)
      && (documentLines.has(row.documentLineId) || row.originalAllocationId !== null && original.has(row.originalAllocationId)));
  });
  const link = (route: Link["route"], record: Book | z.infer<typeof Application>): Link[] => {
    const card = cards.get(`${route === routes.book ? "book" : "request"}-${record.id}`), destination = card?.destination;
    if (!card || destination?.routeId !== route || destination.params?.id !== record.id
      || destination.params.enterpriseId !== parties.enterpriseId || destination.params.customerId !== parties.customerId) return [];
    return [{ route, params: { ...parties, id: record.id }, title: card.title, status: card.status, colour: record.colour,
      legallyVoided: "legallyVoided" in record ? record.legallyVoided : undefined, stamp: JSON.stringify(record) }];
  };
  const books = [...related.values()].flatMap(book => link(routes.book, book));
  const applications = value.requests.filter(application => application.colour === "red" && inFlight.has(application.state) && application.lines.some(row => {
    const source = row.originalAllocationId ? requestSources.get(row.originalAllocationId) : undefined;
    return source && row.chargeId === source.chargeId && sameBusiness(row.business, source.business);
  })).flatMap(application => link(routes.request, application));
  return { books, applications, unresolved: unresolved || books.length !== related.size };
}

export async function readCustomerInvoiceColourTarget(http: OrdersClientRequest, request: ClientPageRequest, page: ClientPageData,
  choice: { stamp: string; business: BusinessRef }, selected: Link, scope: ClientScope, lifetime: ClientLifetime) {
  const current = await readCustomerInvoiceColourLinks(http, request, page, choice, scope, lifetime);
  const target = [...current.books, ...current.applications].find(item => item.route === selected.route && item.params.id === selected.params.id
    && item.params.enterpriseId === selected.params.enterpriseId && item.params.customerId === selected.params.customerId && item.stamp === selected.stamp);
  if (!target) throw new ClientError("stale");
  const isBook = target.route === routes.book, path = `${invoicePath(target.params)}/${isBook ? "books" : "requests"}/${target.params.id}`;
  let raw: unknown;
  const { invoices } = createCustomerBusinessPorts({ async request(route, input, life) {
    if (route !== path || input.method !== "get") throw new ClientError("denied");
    raw = await http.request(route, input, life); return raw;
  } });
  await (isBook ? invoices.book : invoices.request)({ params: target.params, search: "" }, scope, lifetime);
  lifetime.assertCurrent();
  if (JSON.stringify((isBook ? Book : Application).parse(raw)) !== target.stamp) throw new ClientError("stale");
  return { routeId: target.route, params: target.params };
}
