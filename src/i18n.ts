import { getLanguage } from "obsidian";

const messages = {
	en: {
		command: "Search books and create a note",
		modalTitle: "Search books",
		searchLabel: "Book title, author, or ISBN",
		searchPlaceholder: "Enter a title, author, or ISBN",
		search: "Search",
		cancel: "Cancel",
		searching: "Searching book catalogs…",
		noResults: "No books found.",
		enterQuery: "Enter a book title, author, or ISBN.",
		allProvidersFailed: "Could not reach NDL Search or Google Books. Check your connection and try again.",
		partialFailure: "Some catalogs could not be reached. Showing the available results.",
		partialNoResults: "Some catalogs could not be reached, and the available catalogs found no books.",
		openbdFallback: "The main catalogs had no results. Showing the ISBN match from openBD.",
		created: (title: string) => `Created book note: ${title}`,
		duplicate: (title: string) => `A note named “${title}” already exists in the selected folder.`,
		coverAlt: (title: string) => `Cover of ${title}`,
		createFailed: "Could not create the book note.",
		folderInvalid: "Enter a valid folder path inside this vault.",
		folderName: "Book note folder",
		folderDescription: "Folder inside this vault where new book notes are created. Leave blank to use the vault root.",
		folderPlaceholder: "Books",
		googleBooksApiKeyName: "Google Books API key",
		googleBooksApiKeyDescription: "Optional. Select or add a key in Obsidian SecretStorage. The key is sent only to Google Books.",
		apiHeading: "Book catalog APIs",
		apiDescription: "Search terms are sent to NDL Search and Google Books. If configured, your Google Books API key is sent only to Google Books. Cover images load directly from Google Books or openBD. ISBNs from matching results are sent to openBD to supplement book metadata. NDL Search and openBD usage terms apply.",
		ndl: "NDL Search",
		google: "Google Books",
		openbd: "openBD",
		book: "Book",
	},
	ja: {
		command: "書籍を検索してノートを作成",
		modalTitle: "書籍を検索",
		searchLabel: "書名・著者名・ISBN",
		searchPlaceholder: "書名、著者名、ISBNを入力",
		search: "検索",
		cancel: "キャンセル",
		searching: "書籍情報を検索しています…",
		noResults: "書籍が見つかりませんでした。",
		enterQuery: "書名、著者名、ISBNのいずれかを入力してください。",
		allProvidersFailed: "NDLサーチとGoogle Booksに接続できませんでした。接続を確認して再試行してください。",
		partialFailure: "一部の書籍データベースに接続できませんでした。取得できた結果を表示します。",
		partialNoResults: "一部の書籍データベースに接続できず、接続できたデータベースでも書籍が見つかりませんでした。",
		openbdFallback: "主要な書籍データベースに候補がなかったため、openBDのISBN検索結果を表示しています。",
		created: (title: string) => `書籍ノートを作成しました: ${title}`,
		duplicate: (title: string) => `保存先に「${title}」というノートが既にあります。`,
		coverAlt: (title: string) => `「${title}」の表紙`,
		createFailed: "書籍ノートを作成できませんでした。",
		folderInvalid: "Vault内の有効なフォルダパスを入力してください。",
		folderName: "書籍ノートの保存先",
		folderDescription: "新しい書籍ノートを作成するVault内のフォルダです。空欄の場合はVault直下に作成します。",
		folderPlaceholder: "Books",
		googleBooksApiKeyName: "Google Books APIキー",
		googleBooksApiKeyDescription: "任意です。ObsidianのSecretStorageからキーを選択または追加します。キーはGoogle Booksにのみ送信します。",
		apiHeading: "書籍データベースAPI",
		apiDescription: "検索語はNDLサーチとGoogle Booksに送信します。設定した場合、Google Books APIキーはGoogle Booksにのみ送信します。表紙画像はGoogle BooksまたはopenBDから直接読み込みます。一致した書籍のISBNは、書誌情報を補うためopenBDに送信します。NDLサーチとopenBDの利用条件が適用されます。",
		ndl: "NDLサーチ",
		google: "Google Books",
		openbd: "openBD",
		book: "書籍",
	},
} as const;

export type MessageKey = keyof typeof messages.en;

export function getUiLanguage(): "en" | "ja" {
	return getLanguage().toLowerCase().startsWith("ja") ? "ja" : "en";
}

export function t(key: "created" | "duplicate" | "coverAlt", value: string): string;
export function t<K extends Exclude<MessageKey, "created" | "duplicate" | "coverAlt">>(key: K): string;
export function t(key: MessageKey, value?: string): string {
	const message = messages[getUiLanguage()][key];
	return typeof message === "function" ? message(value ?? "") : message;
}

export function sourceName(source: "ndl" | "google" | "openbd"): string {
	return t(source);
}
