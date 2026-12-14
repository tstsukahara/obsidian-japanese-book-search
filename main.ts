import {
	App,
	Modal,
	Notice,
	Plugin,
	PluginSettingTab,
	SecretComponent,
	Setting,
	TFile,
	TFolder,
	normalizePath,
} from "obsidian";
import { BookRecord, preferredIsbn, toBookFrontmatter } from "./src/book-data";
import { searchBooks } from "./src/providers";
import { sourceName, t } from "./src/i18n";

interface PluginSettings {
	folderPath: string;
	googleBooksApiKeySecretId: string;
}

const DEFAULT_SETTINGS: PluginSettings = { folderPath: "", googleBooksApiKeySecretId: "" };
const INVALID_FILENAME_CHARACTERS = /[\\/:*?"<>|#^\[\]\u0000-\u001f]/gu;

function safeFileTitle(title: string): string {
	const sanitized = title.trim().replace(INVALID_FILENAME_CHARACTERS, "-").replace(/[. ]+$/u, "").slice(0, 180);
	const windowsReservedName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/iu;
	if (!sanitized || sanitized === "." || sanitized === "..") return "";
	return windowsReservedName.test(sanitized) ? `_${sanitized}` : sanitized;
}

function safeCoverUrl(value: string | undefined): string | undefined {
	if (!value) return undefined;
	try {
		const url = new URL(value);
		return url.protocol === "https:" ? url.toString() : undefined;
	} catch {
		return undefined;
	}
}

export default class JapaneseBookSearchPlugin extends Plugin {
	settings: PluginSettings = DEFAULT_SETTINGS;

	async onload(): Promise<void> {
		this.settings = { ...DEFAULT_SETTINGS, ...await this.loadData() };
		this.addSettingTab(new JapaneseBookSearchSettingTab(this.app, this));
		this.addCommand({
			id: "search-books-create-note",
			name: t("command"),
			callback: () => new BookSearchModal(this.app, (book) => this.createBookNote(book), () => this.googleBooksApiKey()).open(),
		});
	}

	private googleBooksApiKey(): string | undefined {
		const secretId = this.settings.googleBooksApiKeySecretId;
		return secretId ? this.app.secretStorage.getSecret(secretId) ?? undefined : undefined;
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	private targetFolder(): string | undefined {
		const input = this.settings.folderPath.trim().replace(/\\/gu, "/");
		if (!input) return "";
		if (input.startsWith("/") || /^[a-z]:/iu.test(input)) return undefined;
		const folder = normalizePath(input).replace(/^\/+|\/+$/gu, "");
		if (!folder || folder.startsWith("/") || folder.split("/").some((segment) => segment === "." || segment === ".." || !segment.trim())) return undefined;
		return folder;
	}

	private async ensureFolder(folderPath: string): Promise<TFolder | undefined> {
		if (!folderPath) return this.app.vault.getRoot();
		let currentPath = "";
		for (const segment of folderPath.split("/")) {
			currentPath = currentPath ? `${currentPath}/${segment}` : segment;
			const existing = this.app.vault.getAbstractFileByPath(currentPath);
			if (existing instanceof TFolder) continue;
			if (existing) return undefined;
			await this.app.vault.createFolder(currentPath);
		}
		const result = this.app.vault.getAbstractFileByPath(folderPath);
		return result instanceof TFolder ? result : undefined;
	}

	async createBookNote(book: BookRecord): Promise<void> {
		const folderPath = this.targetFolder();
		if (folderPath === undefined) {
			new Notice(t("folderInvalid"));
			return;
		}
		const safeTitle = safeFileTitle(book.title);
		if (!safeTitle) {
			new Notice(t("createFailed"));
			return;
		}
		const notePath = normalizePath(folderPath ? `${folderPath}/${safeTitle}.md` : `${safeTitle}.md`);
		if (this.app.vault.getAbstractFileByPath(notePath)) {
			new Notice(t("duplicate", safeTitle));
			return;
		}
		let file: TFile | undefined;
		try {
			const folder = await this.ensureFolder(folderPath);
			if (!folder) throw new Error("Invalid target folder");
			if (this.app.vault.getAbstractFileByPath(notePath)) {
				new Notice(t("duplicate", safeTitle));
				return;
			}
			file = await this.app.vault.create(notePath, "");
			await this.app.fileManager.processFrontMatter(file, (frontmatter) => {
				for (const [key, value] of Object.entries(toBookFrontmatter(book))) frontmatter[key] = value;
			});
		} catch (error) {
			if (file) {
				try { await this.app.vault.delete(file); } catch { /* Keep the original creation error. */ }
			}
			console.error("Japanese Book Search: note creation failed", error);
			new Notice(t("createFailed"));
			return;
		}
		try {
			await this.app.workspace.getLeaf(false).openFile(file);
		} catch (error) {
			console.error("Japanese Book Search: could not open the created note", error);
		}
		new Notice(t("created", book.title));
	}
}

class BookSearchModal extends Modal {
	private inputEl!: HTMLInputElement;
	private searchButton!: HTMLButtonElement;
	private statusEl!: HTMLParagraphElement;
	private resultsEl!: HTMLDivElement;

	constructor(
		app: App,
		private readonly onSelect: (book: BookRecord) => Promise<void>,
		private readonly getGoogleBooksApiKey: () => string | undefined,
	) {
		super(app);
	}

	onOpen(): void {
		this.contentEl.empty();
		this.contentEl.createEl("h2", { text: t("modalTitle") });
		new Setting(this.contentEl)
			.setName(t("searchLabel"))
			.addText((component) => {
				this.inputEl = component.inputEl;
				component.setPlaceholder(t("searchPlaceholder"));
				component.inputEl.setAttribute("aria-label", t("searchLabel"));
				component.inputEl.addEventListener("keydown", (event) => {
					if (event.key === "Enter") {
						event.preventDefault();
						void this.runSearch();
					}
				});
			});
		const actions = this.contentEl.createDiv({ cls: "jbs-actions" });
		this.searchButton = actions.createEl("button", { text: t("search"), cls: "mod-cta" });
		this.searchButton.addEventListener("click", () => void this.runSearch());
		actions.createEl("button", { text: t("cancel") }).addEventListener("click", () => this.close());
		this.statusEl = this.contentEl.createEl("p", { cls: "jbs-status" });
		this.resultsEl = this.contentEl.createDiv({ cls: "jbs-results" });
		this.inputEl.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async runSearch(): Promise<void> {
		if (this.searchButton.disabled) return;
		const query = this.inputEl.value.trim();
		if (!query) {
			this.statusEl.setText(t("enterQuery"));
			this.inputEl.focus();
			return;
		}
		this.searchButton.disabled = true;
		this.resultsEl.empty();
		this.statusEl.setText(t("searching"));
		try {
			const result = await searchBooks(query, this.getGoogleBooksApiKey());
			if (!this.modalEl.isConnected) return;
			if (result.errors.length === 2 && !result.books.length) {
				this.statusEl.setText(t("allProvidersFailed"));
				return;
			}
			if (result.usedOpenBdFallback) this.statusEl.setText(t("openbdFallback"));
			if (result.errors.length && !result.books.length) {
				this.statusEl.setText(t("partialNoResults"));
				return;
			}
			if (!result.usedOpenBdFallback) {
				if (result.errors.length) this.statusEl.setText(t("partialFailure"));
				else this.statusEl.setText("");
			}
			if (!result.books.length) {
				this.statusEl.setText(t("noResults"));
				return;
			}
			for (const book of result.books) this.renderResult(book);
		} catch (error) {
			console.error("Japanese Book Search: search failed", error);
			this.statusEl.setText(t("allProvidersFailed"));
		} finally {
			this.searchButton.disabled = false;
		}
	}

	private renderResult(book: BookRecord): void {
		const button = this.resultsEl.createEl("button", { cls: "jbs-result" });
		button.type = "button";
		const coverUrl = safeCoverUrl(book.coverUrl);
		if (coverUrl) {
			const image = button.createEl("img", { cls: "jbs-result-cover", attr: { src: coverUrl, alt: t("coverAlt", book.title), loading: "lazy" } });
			image.addEventListener("error", () => image.remove(), { once: true });
		}
		const content = button.createDiv({ cls: "jbs-result-content" });
		const title = content.createEl("strong", { text: book.title });
		const details = [
			book.authors.join(", "),
			book.publisher,
			book.published,
			preferredIsbn(book.isbns),
		].filter(Boolean);
		content.createEl("span", { text: details.join(" · "), cls: "jbs-result-details" });
		content.createEl("small", { text: book.sources.map(sourceName).join(" + "), cls: "jbs-result-source" });
		button.setAttribute("aria-label", `${title.textContent ?? book.title}. ${details.join(". ")}`);
		button.addEventListener("click", async () => {
			this.searchButton.disabled = true;
			this.resultsEl.querySelectorAll("button").forEach((result) => { result.disabled = true; });
			await this.onSelect(book);
			this.close();
		});
	}
}

class JapaneseBookSearchSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: JapaneseBookSearchPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		new Setting(containerEl)
			.setName(t("folderName"))
			.setDesc(t("folderDescription"))
			.addText((component) => component
				.setPlaceholder(t("folderPlaceholder"))
				.setValue(this.plugin.settings.folderPath)
				.onChange(async (value) => {
					this.plugin.settings.folderPath = value;
					await this.plugin.saveSettings();
				}));
		new Setting(containerEl)
			.setName(t("googleBooksApiKeyName"))
			.setDesc(t("googleBooksApiKeyDescription"))
			.addComponent((element) => new SecretComponent(this.app, element)
				.setValue(this.plugin.settings.googleBooksApiKeySecretId)
				.onChange(async (secretId) => {
					this.plugin.settings.googleBooksApiKeySecretId = secretId ?? "";
					await this.plugin.saveSettings();
				}));
		containerEl.createEl("h3", { text: t("apiHeading") });
		containerEl.createEl("p", { text: t("apiDescription") });
	}
}
