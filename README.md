# Japanese Book Search

Search for a book by title, author, or ISBN and create an Obsidian note with book metadata in YAML properties.

## Features

- Search NDL Search and Google Books at the same time.
- Match results with the same ISBN and fill missing metadata from openBD. ISBN searches also fall back to openBD when the main catalogs return no match.
- Show available cover thumbnails in search results.
- Create a note with `title`, `authors`, `publisher`, `published`, `isbn`, `description`, and `url` properties.
- Optionally add a Markdown body template with book placeholders such as `{{title}}`, `{{authors}}`, and `{{description}}`.
- Choose a note folder in settings. The default is the vault root.
- Optionally select a Google Books API key from Obsidian SecretStorage. The plugin stores only the secret ID in its settings and sends the key only to Google Books.
- English and Japanese interface; desktop and mobile support.

## Usage

1. Run **Search books and create a note** from the command palette.
2. Enter a title, author, or ISBN, then run the search.
3. Select a result to create and open its book note.

ISBN searches accept ISBN-10 and ISBN-13. Hyphens are optional, and the final check digit may be omitted; the plugin calculates an omitted check digit before searching.

If a note with the same file name already exists in the selected folder, the plugin stops without creating another note. ISBN-13 is preferred when a result has both ISBN-10 and ISBN-13.

### Note body template

Set an optional template in the plugin settings. Its rendered Markdown is added below the YAML properties generated from the selected book. Leave it empty to create a note with no body text. Available placeholders are `{{title}}`, `{{authors}}`, `{{publisher}}`, `{{published}}`, `{{isbn}}`, `{{description}}`, `{{url}}`, and `{{coverUrl}}`. Unknown placeholders are left unchanged.

## Network use and metadata

The search query is sent to NDL Search and Google Books. If configured, the Google Books API key is sent only to Google Books. The plugin stores the key in Obsidian SecretStorage and saves only its secret ID in plugin settings. Available cover images load directly from Google Books or openBD and are not saved in the vault. ISBNs returned for matching results are sent to openBD to fill missing book metadata. The plugin does not send note contents or other vault data.

- [NDL Search API](https://ndlsearch.ndl.go.jp/help/api): used for Japanese catalog search. NDL Search API usage and metadata provider conditions apply. NDL Search must be credited as a source.
- [Google Books API](https://developers.google.com/books/docs/v1/using): used for book search and metadata.
- [openBD API](https://openbd.jp/): used to supplement metadata by ISBN and display available cover images in search results. openBD metadata, covers, descriptions, and reviews are offered for book promotion and introduction purposes. Its terms also prohibit arbitrary modification of the supplied data. Cover images are loaded directly from the provider and are not saved in the vault.

Metadata availability and detail vary by catalog. Search results may be incomplete or unavailable when a provider is offline.

## 書籍を検索

書名・著者名・ISBNで書籍を検索し、書誌情報をYAMLプロパティに設定したObsidianノートを作成します。

## 主な機能

- NDLサーチとGoogle Booksを同時に検索します。
- ISBNが一致する候補をまとめ、書誌情報の不足分をopenBDで補います。主要データベースに候補がないISBN検索では、openBDを直接検索します。
- 検索結果に書影がある場合は、候補一覧にサムネイルを表示します。
- `title`、`authors`、`publisher`、`published`、`isbn`、`description`、`url` をプロパティに設定します。
- 設定でMarkdownの本文テンプレートを指定できます。`{{title}}`、`{{authors}}`、`{{description}}`などのプレースホルダーを使えます。
- 設定画面で保存先を選べます。既定の保存先はVault直下です。
- Google Books APIキーは任意で設定できます。ObsidianのSecretStorageに保存し、プラグイン設定にはSecret IDのみを記録します。キーはGoogle Booksにのみ送信します。
- 英語と日本語に対応し、デスクトップとモバイルで使えます。

## 使い方

1. コマンドパレットから「書籍を検索してノートを作成」を実行します。
2. 書名、著者名、ISBNのいずれかを入力して検索します。
3. 候補を選ぶと、書籍ノートを作成して開きます。

ISBN-10とISBN-13に対応しています。ハイフンは省略でき、末尾のチェックディジットがない場合はプラグインが補って検索します。

保存先に同じファイル名のノートがある場合は、重複作成を防ぐため処理を中止します。ISBN-10とISBN-13の両方がある場合は、ISBN-13を保存します。

### ノート本文テンプレート

プラグイン設定でテンプレートを指定すると、選択した書籍のYAMLプロパティの下に、プレースホルダーを展開したMarkdown本文を挿入します。空欄の場合は本文を追加しません。使用できるプレースホルダーは`{{title}}`、`{{authors}}`、`{{publisher}}`、`{{published}}`、`{{isbn}}`、`{{description}}`、`{{url}}`、`{{coverUrl}}`です。未対応のプレースホルダーはそのまま残ります。

## 外部APIと書誌情報の利用

検索語はNDLサーチとGoogle Booksに送信します。設定した場合、Google Books APIキーはGoogle Booksにのみ送信します。キー本体はObsidianのSecretStorageに保存され、プラグイン設定にはSecret IDのみが保存されます。表紙画像がある場合はGoogle BooksまたはopenBDから直接読み込み、Vaultには保存しません。検索結果に含まれるISBNは、書誌情報の不足分を補うためopenBDに送信します。ノート本文やVault内の他のデータは送信しません。Google Books APIキーの設定は任意です。

- [NDLサーチAPI](https://ndlsearch.ndl.go.jp/help/api)：日本語書籍の検索に使います。APIとデータ提供機関の利用条件が適用されます。NDLサーチのAPIを利用していることをREADMEに明記しています。
- [Google Books API](https://developers.google.com/books/docs/v1/using)：書籍の検索と書誌情報の取得に使います。
- [openBD API](https://openbd.jp/)：ISBNを使って書誌情報を補います。openBDのデータは本の販促・紹介目的に限って利用でき、提供データを任意に改変できません。このプラグインは書誌情報を補完し、利用可能な書影を検索結果に表示します。

取得できる情報や詳細度はデータベースによって異なります。APIが利用できない場合、検索結果が不完全になることがあります。
