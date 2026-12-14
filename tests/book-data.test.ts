import assert from "node:assert/strict";
import test from "node:test";
import { collectCatalogResults, type BookRecord, isbnIdentity, mergeBookRecords, normalizeIsbn, normalizeIsbnQuery, preferredIsbn, toBookFrontmatter } from "../src/book-data.ts";

const record = (overrides: Partial<BookRecord> = {}): BookRecord => ({
	title: "サンプル書籍",
	authors: [],
	isbns: [],
	sources: ["ndl"],
	...overrides,
});

test("normalizes ISBN punctuation and letter case", () => {
	assert.equal(normalizeIsbn("978-4-00-000000-X"), "978400000000X");
});

test("normalizes full ISBN-10 and ISBN-13 with optional hyphens", () => {
	assert.equal(normalizeIsbnQuery("0-306-40615-2"), "0306406152");
	assert.equal(normalizeIsbnQuery("978-4-80-025679-9"), "9784800256799");
	assert.equal(normalizeIsbnQuery("080442957X"), "080442957X");
});

test("calculates an omitted ISBN check digit", () => {
	assert.equal(normalizeIsbnQuery("030640615"), "0306406152");
	assert.equal(normalizeIsbnQuery("080442957"), "080442957X");
	assert.equal(normalizeIsbnQuery("978480025679"), "9784800256799");
});

test("does not treat arbitrary text as an ISBN query", () => {
	assert.equal(normalizeIsbnQuery("The 1984 book"), undefined);
	assert.equal(normalizeIsbnQuery("12345"), undefined);
	assert.equal(normalizeIsbnQuery("97912345678"), undefined);
});

test("treats corresponding ISBN-10 and ISBN-13 editions as one result", () => {
	assert.equal(isbnIdentity(["400000000X"]), isbnIdentity(["9784000000000"]));
	assert.equal(preferredIsbn(["400000000X", "9784000000000"]), "9784000000000");
});

test("merges matching records while preserving primary metadata and filling gaps", () => {
	const result = mergeBookRecords([
		record({ title: "NDL title", authors: ["NDL author"], isbns: ["978-4-00-000000-2"], sources: ["ndl"] }),
		record({ title: "Google title", authors: ["Google author"], publisher: "Publisher", isbns: ["9784000000002"], coverUrl: "https://books.google.com/cover.jpg", sources: ["google"] }),
	]);
	assert.equal(result.length, 1);
	assert.equal(result[0].title, "NDL title");
	assert.deepEqual(result[0].authors, ["NDL author"]);
	assert.equal(result[0].publisher, "Publisher");
	assert.equal(result[0].coverUrl, "https://books.google.com/cover.jpg");
	assert.deepEqual(result[0].sources, ["ndl", "google"]);
});

test("keeps records without ISBN separate", () => {
	const result = mergeBookRecords([record({ title: "First" }), record({ title: "First" })]);
	assert.equal(result.length, 2);
});

test("keeps successful catalog results when the other provider fails", () => {
	const book = record({ title: "NDL result", sources: ["ndl"] });
	const result = collectCatalogResults({ status: "fulfilled", value: [book] }, { status: "rejected", reason: new Error("offline") });
	assert.deepEqual(result.books.map((item) => item.title), ["NDL result"]);
	assert.deepEqual(result.errors, ["google"]);
});

test("creates YAML properties with an authors array and omits missing metadata", () => {
	assert.deepEqual(toBookFrontmatter(record({
		title: "A book",
		authors: ["Author One", "Author Two"],
		isbns: ["400000000X", "9784000000000"],
		publisher: "Publisher",
	})), {
		title: "A book",
		authors: ["Author One", "Author Two"],
		publisher: "Publisher",
		isbn: "9784000000000",
	});
});
