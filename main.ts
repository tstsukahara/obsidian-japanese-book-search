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
	setIcon,
} from "obsidian";
import { BookRecord, preferredIsbn, renderNoteBodyTemplate, toBookFrontmatter } from "./src/book-data";
import { searchBooks } from "./src/providers";
import { sourceName, t } from "./src/i18n";

interface PluginSettings {
	folderPath: string;
	googleBooksApiKeySecretId: string;
	noteTemplate: string;
}

const DEFAULT_SETTINGS: PluginSettings = { folderPath: "", googleBooksApiKeySecretId: "", noteTemplate: "" };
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
			file = await this.app.vault.create(notePath, renderNoteBodyTemplate(this.settings.noteTemplate, book));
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
		this.modalEl.addClass("jbs-modal");
		this.contentEl.addClass("jbs-modal-content");
		const header = this.contentEl.createDiv({ cls: "jbs-header" });
		const headerIcon = header.createDiv({ cls: "jbs-header-icon", attr: { "aria-hidden": "true" } });
		setIcon(headerIcon, "book-open");
		const heading = header.createDiv({ cls: "jbs-header-copy" });
		heading.createEl("h2", { text: t("modalTitle") });
		heading.createEl("p", { text: t("modalDescription") });
		const searchLabel = this.contentEl.createEl("label", { text: t("searchLabel"), cls: "jbs-search-label" });
		const searchRow = this.contentEl.createDiv({ cls: "jbs-search-row" });
		const inputWrap = searchRow.createDiv({ cls: "jbs-search-input-wrap" });
		const searchIcon = inputWrap.createDiv({ cls: "jbs-search-icon", attr: { "aria-hidden": "true" } });
		setIcon(searchIcon, "search");
		this.inputEl = inputWrap.createEl("input", { type: "search", placeholder: t("searchPlaceholder") });
		this.inputEl.id = "jbs-book-search-input";
		this.inputEl.setAttribute("aria-label", t("searchLabel"));
		searchLabel.htmlFor = this.inputEl.id;
		this.inputEl.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				void this.runSearch();
			}
		});
		this.searchButton = searchRow.createEl("button", { cls: "mod-cta jbs-search-button" });
		const searchButtonIcon = this.searchButton.createSpan({ cls: "jbs-search-button-icon", attr: { "aria-hidden": "true" } });
		setIcon(searchButtonIcon, "search");
		this.searchButton.createSpan({ text: t("search") });
		this.searchButton.addEventListener("click", () => void this.runSearch());
		this.statusEl = this.contentEl.createEl("p", { cls: "jbs-status", attr: { role: "status", "aria-live": "polite" } });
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
			this.resultsEl.createDiv({ cls: "jbs-result-count", text: t("resultCount", String(result.books.length)) });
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
		const cover = button.createDiv({ cls: "jbs-result-cover", attr: { "aria-hidden": "true" } });
		const coverUrl = safeCoverUrl(book.coverUrl);
		if (coverUrl) {
			const image = cover.createEl("img", { cls: "jbs-cover-image", attr: { src: coverUrl, alt: "", loading: "lazy" } });
			image.addEventListener("error", () => {
				image.remove();
				setIcon(cover, "book-open");
				cover.addClass("is-placeholder");
			}, { once: true });
		} else {
			setIcon(cover, "book-open");
			cover.addClass("is-placeholder");
		}
		const content = button.createDiv({ cls: "jbs-result-content" });
		content.createEl("strong", { text: book.title, cls: "jbs-result-title" });
		const details = [
			book.authors.join(", "),
			book.publisher,
			book.published,
			preferredIsbn(book.isbns),
		].filter(Boolean);
		button.setAttribute("aria-label", `${book.title}. ${details.join(". ")}. ${t("selectBook")}`);
		content.createEl("span", { text: details.join(" · "), cls: "jbs-result-details" });
		const sources = content.createDiv({ cls: "jbs-result-sources" });
		for (const source of book.sources) sources.createSpan({ text: sourceName(source), cls: "jbs-source-badge" });
		const arrow = button.createDiv({ cls: "jbs-result-arrow", attr: { "aria-hidden": "true" } });
		setIcon(arrow, "chevron-right");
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
		containerEl.addClass("jbs-settings");
		const intro = containerEl.createDiv({ cls: "jbs-settings-intro" });
		intro.createEl("h2", { text: t("settingsTitle") });
		intro.createEl("p", { text: t("settingsDescription") });
		containerEl.createEl("h3", { text: t("notesSettingsHeading"), cls: "jbs-settings-heading" });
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
			.setName(t("noteTemplateName"))
			.setDesc(t("noteTemplateDescription"))
			.addTextArea((component) => component
				.setPlaceholder(t("noteTemplatePlaceholder"))
				.setValue(this.plugin.settings.noteTemplate)
				.onChange(async (value) => {
					this.plugin.settings.noteTemplate = value;
					await this.plugin.saveSettings();
				}));
		containerEl.createEl("h3", { text: t("networkSettingsHeading"), cls: "jbs-settings-heading" });
		new Setting(containerEl)
			.setName(t("googleBooksApiKeyName"))
			.setDesc(t("googleBooksApiKeyDescription"))
			.addComponent((element) => new SecretComponent(this.app, element)
				.setValue(this.plugin.settings.googleBooksApiKeySecretId)
				.onChange(async (secretId) => {
					this.plugin.settings.googleBooksApiKeySecretId = secretId ?? "";
					await this.plugin.saveSettings();
				}));
		containerEl.createEl("p", { text: t("apiDescription"), cls: "jbs-api-description" });
	}
}
