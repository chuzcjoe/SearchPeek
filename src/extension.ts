import * as vscode from 'vscode';

const HISTORY_KEY = 'searchHistory';
const CONFIG_SECTION = 'searchpeek';
const MAX_HISTORY_ITEMS_SETTING = 'maxHistoryItems';
const DEFAULT_MAX_HISTORY_ITEMS = 10;

class SearchHistoryItem extends vscode.TreeItem {
	constructor(public readonly keyword: string) {
		super(keyword, vscode.TreeItemCollapsibleState.None);

		this.tooltip = keyword;
		this.description = 'Click to search in current file';
		this.contextValue = 'searchpeekHistoryItem';
		this.iconPath = new vscode.ThemeIcon('search');
		this.command = {
			command: 'searchpeek.findFromHistory',
			title: 'Search Current File',
			arguments: [keyword],
		};
	}
}

class SearchHistoryProvider implements vscode.TreeDataProvider<SearchHistoryItem> {
	private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<void>();
	readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

	constructor(private readonly context: vscode.ExtensionContext) {}

	getTreeItem(element: SearchHistoryItem): vscode.TreeItem {
		return element;
	}

	getChildren(): SearchHistoryItem[] {
		return this.getHistory().map((keyword) => new SearchHistoryItem(keyword));
	}

	async add(keyword: string): Promise<void> {
		const normalizedKeyword = keyword.trim();
		if (!normalizedKeyword) {
			return;
		}

		const nextHistory = [
			normalizedKeyword,
			...this.getHistory().filter((item) => item !== normalizedKeyword),
		].slice(0, this.getMaxHistoryItems());

		await this.context.globalState.update(HISTORY_KEY, nextHistory);
		this.refresh();
	}

	async remove(keyword: string): Promise<void> {
		const nextHistory = this.getHistory().filter((item) => item !== keyword);
		await this.context.globalState.update(HISTORY_KEY, nextHistory);
		this.refresh();
	}

	async clear(): Promise<void> {
		await this.context.globalState.update(HISTORY_KEY, []);
		this.refresh();
	}

	async syncWithConfiguration(): Promise<void> {
		const trimmedHistory = this.getStoredHistory().slice(0, this.getMaxHistoryItems());
		await this.context.globalState.update(HISTORY_KEY, trimmedHistory);
		this.refresh();
	}

	private getHistory(): string[] {
		return this.getStoredHistory().slice(0, this.getMaxHistoryItems());
	}

	private getStoredHistory(): string[] {
		return this.context.globalState.get<string[]>(HISTORY_KEY, []);
	}

	private getMaxHistoryItems(): number {
		const configuredValue = vscode.workspace
			.getConfiguration(CONFIG_SECTION)
			.get<number>(MAX_HISTORY_ITEMS_SETTING, DEFAULT_MAX_HISTORY_ITEMS);

		return Number.isInteger(configuredValue) && configuredValue > 0
			? configuredValue
			: DEFAULT_MAX_HISTORY_ITEMS;
	}

	private refresh(): void {
		this.onDidChangeTreeDataEmitter.fire();
	}
}

function getKeywordFromArgument(item?: SearchHistoryItem | string): string | undefined {
	if (typeof item === 'string') {
		return item.trim() || undefined;
	}

	return item?.keyword.trim() || undefined;
}

async function runFindInCurrentFile(keyword: string): Promise<void> {
	const activeEditor = vscode.window.activeTextEditor;
	if (!activeEditor) {
		void vscode.window.showInformationMessage('Open a text editor to use SearchPeek find history.');
		return;
	}

	await vscode.commands.executeCommand('editor.actions.findWithArgs', {
		searchString: keyword,
	});
}

async function runSearchInProject(keyword: string): Promise<void> {
	await vscode.commands.executeCommand('workbench.action.findInFiles', {
		query: keyword,
		triggerSearch: true,
	});
}

async function runTrackedFind(historyProvider: SearchHistoryProvider, keyword?: string): Promise<void> {
	const activeEditor = vscode.window.activeTextEditor;
	if (!activeEditor) {
		void vscode.window.showInformationMessage('Open a text editor to use SearchPeek find history.');
		return;
	}

	const selectedText = activeEditor.document.getText(activeEditor.selection).trim();
	const searchKeyword = keyword?.trim() ?? (await vscode.window.showInputBox({
		prompt: 'Enter a keyword to find in the active editor',
		placeHolder: 'Find keyword',
		value: selectedText,
		ignoreFocusOut: true,
	}))?.trim();

	if (!searchKeyword) {
		return;
	}

	await historyProvider.add(searchKeyword);
	await runFindInCurrentFile(searchKeyword);
}

export function activate(context: vscode.ExtensionContext): void {
	const historyProvider = new SearchHistoryProvider(context);
	const historyView = vscode.window.createTreeView('searchpeekHistory', {
		treeDataProvider: historyProvider,
		showCollapseAll: false,
	});

	context.subscriptions.push(
		historyView,
		vscode.workspace.onDidChangeConfiguration(async (event) => {
			if (event.affectsConfiguration(`${CONFIG_SECTION}.${MAX_HISTORY_ITEMS_SETTING}`)) {
				await historyProvider.syncWithConfiguration();
			}
		}),
		vscode.commands.registerCommand('searchpeek.find', async () => {
			await runTrackedFind(historyProvider);
		}),
		vscode.commands.registerCommand('searchpeek.findFromHistory', async (item?: SearchHistoryItem | string) => {
			const keyword = getKeywordFromArgument(item);
			if (!keyword) {
				return;
			}

			await runFindInCurrentFile(keyword);
		}),
		vscode.commands.registerCommand('searchpeek.searchProjectFromHistory', async (item?: SearchHistoryItem | string) => {
			const keyword = getKeywordFromArgument(item);
			if (!keyword) {
				return;
			}

			await runSearchInProject(keyword);
		}),
		vscode.commands.registerCommand('searchpeek.removeHistoryItem', async (item?: SearchHistoryItem | string) => {
			const keyword = typeof item === 'string' ? item : item?.keyword;
			if (!keyword) {
				return;
			}

			await historyProvider.remove(keyword);
		}),
		vscode.commands.registerCommand('searchpeek.clearHistory', async () => {
			await historyProvider.clear();
		})
	);

	void historyProvider.syncWithConfiguration();
}

export function deactivate(): void {}
