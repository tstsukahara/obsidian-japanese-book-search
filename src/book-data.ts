export type BookSource = "ndl" | "google" | "openbd";

export interface BookRecord {
	title: string;
	authors: string[];
	publisher?: string;
	published?: string;
	isbns: string[];
	description?: string;
	url?: string;
	coverUrl?: string;
	sources: BookSource[];
}

export function normalizeIsbn(value: string): string {
	return value.replace(/[^0-9Xx]/gu, "").toUpperCase();
}

/** Normalize a search input to a complete ISBN, calculating an omitted check digit. */
export function normalizeIsbnQuery(value: string): string | undefined {
	const input = value.trim();
	if (!input || !/^[0-9Xx\s-]+$/u.test(input)) return undefined;
	const isbn = normalizeIsbn(input);
	if (/^\d{9}$/u.test(isbn)) {
		const sum = [...isbn].reduce((total, digit, index) => total + Number(digit) * (10 - index), 0);
		const check = (11 - (sum % 11)) % 11;
		return `${isbn}${check === 10 ? "X" : check}`;
	}
	if (/^97[89]\d{9}$/u.test(isbn)) {
		const sum = [...isbn].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
		return `${isbn}${(10 - (sum % 10)) % 10}`;
	}
	return /^(?:\d{9}[\dX]|97[89]\d{10})$/u.test(isbn) ? isbn : undefined;
}

function isbn13FromIsbn10(isbn10: string): string | undefined {
	if (!/^\d{9}[\dX]$/u.test(isbn10)) return undefined;
	const firstTwelve = `978${isbn10.slice(0, 9)}`;
	const sum = [...firstTwelve].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
	return `${firstTwelve}${(10 - (sum % 10)) % 10}`;
}

export function isbnIdentity(isbns: string[]): string | undefined {
	const normalized = isbns.map(normalizeIsbn).filter(Boolean);
	const isbn13 = normalized.find((isbn) => /^97[89]\d{10}$/u.test(isbn));
	if (isbn13) return isbn13;
	const isbn10 = normalized.find((isbn) => /^\d{9}[\dX]$/u.test(isbn));
	return isbn10 ? isbn13FromIsbn10(isbn10) ?? isbn10 : undefined;
}

export function preferredIsbn(isbns: string[]): string | undefined {
	const normalized = isbns.map(normalizeIsbn).filter(Boolean);
	return normalized.find((isbn) => /^97[89]\d{10}$/u.test(isbn))
		?? normalized.find((isbn) => /^\d{9}[\dX]$/u.test(isbn));
}

export function toBookFrontmatter(book: BookRecord): Record<string, unknown> {
	const properties: Record<string, unknown> = { title: book.title };
	if (book.authors.length) properties.authors = [...book.authors];
	if (book.publisher) properties.publisher = book.publisher;
	if (book.published) properties.published = book.published;
	const isbn = preferredIsbn(book.isbns);
	if (isbn) properties.isbn = isbn;
	if (book.description) properties.description = book.description;
	if (book.url) properties.url = book.url;
	return properties;
}

export function renderNoteBodyTemplate(template: string, book: BookRecord): string {
	const values: Record<string, string> = {
		title: book.title,
		authors: book.authors.join(", "),
		publisher: book.publisher ?? "",
		published: book.published ?? "",
		isbn: preferredIsbn(book.isbns) ?? "",
		description: book.description ?? "",
		url: book.url ?? "",
		coverUrl: book.coverUrl ?? "",
	};
	return template.replace(/\{\{\s*([A-Za-z]+)\s*\}\}/gu, (token, name: string) => values[name] ?? token);
}

export function collectCatalogResults(
	ndl: PromiseSettledResult<BookRecord[]>,
	google: PromiseSettledResult<BookRecord[]>,
): { books: BookRecord[]; errors: BookSource[] } {
	const records: BookRecord[] = [];
	const errors: BookSource[] = [];
	if (ndl.status === "fulfilled") records.push(...ndl.value);
	else errors.push("ndl");
	if (google.status === "fulfilled") records.push(...google.value);
	else errors.push("google");
	return { books: mergeBookRecords(records), errors };
}

function firstValue(...values: Array<string | undefined>): string | undefined {
	return values.find((value) => value?.trim())?.trim();
}

function mergeRecords(primary: BookRecord, secondary: BookRecord): BookRecord {
	const isbns = [...new Set([...primary.isbns, ...secondary.isbns].map(normalizeIsbn).filter(Boolean))];
	return {
		title: firstValue(primary.title, secondary.title) ?? "",
		authors: primary.authors.length ? primary.authors : secondary.authors,
		publisher: firstValue(primary.publisher, secondary.publisher),
		published: firstValue(primary.published, secondary.published),
		isbns,
		description: firstValue(primary.description, secondary.description),
		url: firstValue(primary.url, secondary.url),
		coverUrl: firstValue(primary.coverUrl, secondary.coverUrl),
		sources: [...new Set([...primary.sources, ...secondary.sources])],
	};
}

export function mergeBookRecords(records: BookRecord[]): BookRecord[] {
	const merged: BookRecord[] = [];
	const byIsbn = new Map<string, number>();
	for (const record of records) {
		const identity = isbnIdentity(record.isbns);
		const existingIndex = identity ? byIsbn.get(identity) : undefined;
		if (existingIndex === undefined) {
			const newIndex = merged.push({
				...record,
				authors: [...record.authors],
				isbns: [...new Set(record.isbns.map(normalizeIsbn).filter(Boolean))],
				sources: [...record.sources],
			}) - 1;
			if (identity) byIsbn.set(identity, newIndex);
			continue;
		}
		merged[existingIndex] = mergeRecords(merged[existingIndex], record);
		for (const isbn of merged[existingIndex].isbns) {
			const mergedIdentity = isbnIdentity([isbn]);
			if (mergedIdentity) byIsbn.set(mergedIdentity, existingIndex);
		}
	}
	return merged;
}

export function enrichBookRecords(records: BookRecord[], supplements: BookRecord[]): BookRecord[] {
	const byIsbn = new Map<string, BookRecord>();
	for (const record of supplements) {
		for (const isbn of record.isbns) {
			const identity = isbnIdentity([isbn]);
			if (identity) byIsbn.set(identity, record);
		}
	}
	return records.map((record) => {
		const supplement = record.isbns.map((isbn) => byIsbn.get(isbnIdentity([isbn]) ?? "")).find(Boolean);
		return supplement ? mergeRecords(record, supplement) : record;
	});
}
