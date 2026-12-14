import { requestUrl } from "obsidian";
import { BookRecord, BookSource, collectCatalogResults, enrichBookRecords, normalizeIsbn } from "./book-data";

const NDL_ENDPOINT = "https://ndlsearch.ndl.go.jp/api/sru";
const GOOGLE_ENDPOINT = "https://www.googleapis.com/books/v1/volumes";
const OPENBD_ENDPOINT = "https://api.openbd.jp/v1/get";
const RESULT_LIMIT = 20;

function decodeXml(xml: string): Document {
	const document = new DOMParser().parseFromString(xml, "application/xml");
	if (document.querySelector("parsererror")) throw new Error("Invalid XML response");
	return document;
}

function descendants(element: Element, localName: string): Element[] {
	return Array.from(element.getElementsByTagName("*"))
		.filter((child) => child.localName?.toLowerCase() === localName.toLowerCase());
}

function textValues(element: Element, localName: string): string[] {
	return descendants(element, localName)
		.map((child) => child.textContent?.trim() ?? "")
		.filter(Boolean);
}

function unique(values: string[]): string[] {
	return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function isbnValues(element: Element): string[] {
	const candidates = descendants(element, "identifier").flatMap((node) => {
		const value = node.textContent?.trim() ?? "";
		const attributes = Array.from(node.attributes).map((attribute) => attribute.value).join(" ");
		if (!/isbn/iu.test(attributes) && !/^(?:urn:isbn:|isbn(?:-1[03])?:?\s*)?[0-9Xx][0-9Xx -]{8,20}$/iu.test(value)) return [];
		const candidate = value.replace(/^urn:isbn:/iu, "").replace(/^isbn(?:-1[03])?:?\s*/iu, "");
		const isbn = normalizeIsbn(candidate);
		return /^(?:97[89]\d{10}|\d{9}[\dX])$/u.test(isbn) ? [isbn] : [];
	});
	return unique(candidates);
}

function parseNdlRecord(record: Element): BookRecord | undefined {
	const title = textValues(record, "title")[0];
	if (!title) return undefined;
	const identifierNodes = descendants(record, "identifier");
	const url = identifierNodes.map((node) => node.textContent?.trim() ?? "").find((value) => /^https?:\/\//iu.test(value));
	return {
		title,
		authors: unique(textValues(record, "creator")),
		publisher: textValues(record, "publisher")[0],
		published: textValues(record, "issued")[0] ?? textValues(record, "date")[0],
		isbns: isbnValues(record),
		description: textValues(record, "description")[0],
		url,
		sources: ["ndl"],
	};
}

function queryForNdl(query: string): string {
	const isbn = normalizeIsbn(query);
	if (/^(?:97[89]\d{10}|\d{9}[\dX])$/u.test(isbn)) return `isbn="${isbn}"`;
	const escaped = query.replace(/\\/gu, "\\\\").replace(/"/gu, "\\\"");
	return `title="${escaped}" OR creator="${escaped}"`;
}

async function searchNdl(query: string): Promise<BookRecord[]> {
	const url = new URL(NDL_ENDPOINT);
	url.searchParams.set("operation", "searchRetrieve");
	url.searchParams.set("version", "1.2");
	url.searchParams.set("recordSchema", "dcndl");
	url.searchParams.set("maximumRecords", String(RESULT_LIMIT));
	url.searchParams.set("query", queryForNdl(query));
	const response = await requestUrl({ url: url.toString(), method: "GET", headers: { Accept: "application/xml" } });
	const document = decodeXml(response.text);
	const records = Array.from(document.getElementsByTagNameNS("*", "record"));
	return records.map(parseNdlRecord).filter((record): record is BookRecord => !!record);
}

function googleQuery(query: string): string {
	const isbn = normalizeIsbn(query);
	return /^(?:97[89]\d{10}|\d{9}[\dX])$/u.test(isbn) ? `isbn:${isbn}` : query;
}

function parseGoogleRecord(item: Record<string, unknown>): BookRecord | undefined {
	const info = item.volumeInfo;
	if (!info || typeof info !== "object") return undefined;
	const volume = info as Record<string, unknown>;
	const title = typeof volume.title === "string" ? volume.title.trim() : "";
	if (!title) return undefined;
	const authors = Array.isArray(volume.authors) ? volume.authors.filter((value): value is string => typeof value === "string") : [];
	const identifiers = Array.isArray(volume.industryIdentifiers) ? volume.industryIdentifiers : [];
	const imageLinks = volume.imageLinks && typeof volume.imageLinks === "object"
		? volume.imageLinks as Record<string, unknown>
		: {};
	const isbns = identifiers.flatMap((value) => {
		if (!value || typeof value !== "object") return [];
		const identifier = (value as Record<string, unknown>).identifier;
		return typeof identifier === "string" ? [normalizeIsbn(identifier)] : [];
	}).filter((isbn) => /^(?:97[89]\d{10}|\d{9}[\dX])$/u.test(isbn));
	return {
		title,
		authors,
		publisher: typeof volume.publisher === "string" ? volume.publisher : undefined,
		published: typeof volume.publishedDate === "string" ? volume.publishedDate : undefined,
		isbns,
		description: typeof volume.description === "string" ? volume.description : undefined,
		url: typeof volume.infoLink === "string" ? volume.infoLink : undefined,
		coverUrl: typeof imageLinks.thumbnail === "string"
			? imageLinks.thumbnail
			: typeof imageLinks.smallThumbnail === "string" ? imageLinks.smallThumbnail : undefined,
		sources: ["google"],
	};
}

async function searchGoogle(query: string, apiKey?: string): Promise<BookRecord[]> {
	const url = new URL(GOOGLE_ENDPOINT);
	url.searchParams.set("q", googleQuery(query));
	url.searchParams.set("maxResults", String(RESULT_LIMIT));
	url.searchParams.set("printType", "books");
	if (apiKey?.trim()) url.searchParams.set("key", apiKey.trim());
	const response = await requestUrl({ url: url.toString(), method: "GET" });
	const data: unknown = response.json;
	if (!data || typeof data !== "object") throw new Error("Invalid Google Books response");
	const items = (data as Record<string, unknown>).items;
	if (!Array.isArray(items)) return [];
	return items.map((item) => item && typeof item === "object" ? parseGoogleRecord(item as Record<string, unknown>) : undefined)
		.filter((record): record is BookRecord => !!record);
}

function openBdDescription(data: Record<string, unknown>): string | undefined {
	const onix = data.onix;
	if (!onix || typeof onix !== "object") return undefined;
	const collateral = (onix as Record<string, unknown>).CollateralDetail;
	if (!collateral || typeof collateral !== "object") return undefined;
	const textContent = (collateral as Record<string, unknown>).TextContent;
	if (!Array.isArray(textContent)) return undefined;
	for (const content of textContent) {
		if (!content || typeof content !== "object") continue;
		const text = (content as Record<string, unknown>).Text;
		if (typeof text === "string" && text.trim()) return text.trim();
	}
	return undefined;
}

function parseOpenBdItem(item: unknown): BookRecord | undefined {
	if (!item || typeof item !== "object") return undefined;
	const record = item as Record<string, unknown>;
	const summary = record.summary;
	if (!summary || typeof summary !== "object") return undefined;
	const data = summary as Record<string, unknown>;
	const title = typeof data.title === "string" ? data.title.trim() : "";
	if (!title) return undefined;
	const author = typeof data.author === "string" && data.author.trim() ? [data.author.trim()] : [];
	const isbn = typeof data.isbn === "string" ? normalizeIsbn(data.isbn) : "";
	return {
		title,
		authors: author,
		publisher: typeof data.publisher === "string" ? data.publisher : undefined,
		published: typeof data.pubdate === "string" ? data.pubdate : undefined,
		isbns: isbn ? [isbn] : [],
		description: openBdDescription(record),
		coverUrl: typeof data.cover === "string" && data.cover.trim() ? data.cover.trim() : undefined,
		sources: ["openbd"],
	};
}

async function fetchOpenBd(isbns: string[]): Promise<BookRecord[]> {
	const supplements: BookRecord[] = [];
	for (let index = 0; index < isbns.length; index += 10) {
		const batch = isbns.slice(index, index + 10);
		try {
			const url = new URL(OPENBD_ENDPOINT);
			url.searchParams.set("isbn", batch.join(","));
			const response = await requestUrl({ url: url.toString(), method: "GET" });
			const data: unknown = response.json;
			if (!Array.isArray(data)) continue;
			for (const item of data) {
				const supplement = parseOpenBdItem(item);
				if (supplement) supplements.push(supplement);
			}
		} catch {
			// openBD only enriches results; catalog matches remain useful without it.
		}
	}
	return supplements;
}

async function supplementOpenBd(records: BookRecord[]): Promise<BookRecord[]> {
	const isbns = [...new Set(records.flatMap((record) => record.isbns.map(normalizeIsbn).filter((isbn) => /^(?:97[89]\d{10}|\d{9}[\dX])$/u.test(isbn))))];
	if (!isbns.length) return records;
	return enrichBookRecords(records, await fetchOpenBd(isbns));
}

export async function searchBooks(query: string, googleBooksApiKey?: string): Promise<{ books: BookRecord[]; errors: BookSource[]; usedOpenBdFallback: boolean }> {
	const [ndl, google] = await Promise.allSettled([searchNdl(query), searchGoogle(query, googleBooksApiKey)]);
	const combined = collectCatalogResults(ndl, google);
	if (combined.books.length) {
		return { books: await supplementOpenBd(combined.books), errors: combined.errors, usedOpenBdFallback: false };
	}
	const isbn = normalizeIsbn(query);
	if (/^(?:97[89]\d{10}|\d{9}[\dX])$/u.test(isbn)) {
		const books = await fetchOpenBd([isbn]);
		if (books.length) return { books, errors: combined.errors, usedOpenBdFallback: true };
	}
	return { books: [], errors: combined.errors, usedOpenBdFallback: false };
}
