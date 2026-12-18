import { createRequire } from 'node:module';
import Parser from 'web-tree-sitter';
import type { AnalysisDiagnostic, LanguageAdapter, ParsedLanguageFile } from '../types.js';
import { rangeForNode, walkNodes } from './tree-utils.js';

const require = createRequire(import.meta.url);
const languagePromises = new Map<string, Promise<Parser.Language>>();
let initialization: Promise<void> | undefined;

function loadLanguage(grammarName: string): Promise<Parser.Language> {
  if (initialization === undefined) {
    initialization = Parser.init();
  }

  let language = languagePromises.get(grammarName);
  if (language === undefined) {
    language = initialization.then(() =>
      Parser.Language.load(
        require.resolve(`tree-sitter-wasms/out/tree-sitter-${grammarName}.wasm`),
      ),
    );
    languagePromises.set(grammarName, language);
  }
  return language;
}

function firstSyntaxError(root: Parser.SyntaxNode): Parser.SyntaxNode | undefined {
  let first: Parser.SyntaxNode | undefined;
  walkNodes(root, (node) => {
    if (first === undefined && (node.type === 'ERROR' || node.isMissing())) {
      first = node;
    }
  });
  return first;
}

export abstract class TreeSitterLanguageAdapter implements LanguageAdapter {
  private readonly parsers = new Map<string, Parser>();

  protected constructor(
    readonly languageId: string,
    readonly extensions: readonly string[],
  ) {
    this.version = '0.1.13';
  }

  readonly version: string;

  protected abstract grammarForPath(path: string): string;
  protected abstract extract(
    root: Parser.SyntaxNode,
    path: string,
  ): Omit<ParsedLanguageFile, 'diagnostics'>;

  async parse(source: string, path: string, timeoutMs: number): Promise<ParsedLanguageFile> {
    const grammarName = this.grammarForPath(path);
    let parser = this.parsers.get(grammarName);
    if (parser === undefined) {
      const language = await loadLanguage(grammarName);
      parser = new Parser();
      parser.setLanguage(language);
      this.parsers.set(grammarName, parser);
    }

    parser.setTimeoutMicros(timeoutMs * 1_000);
    const tree = parser.parse(source);
    try {
      const extracted = this.extract(tree.rootNode, path);
      const syntaxError = tree.rootNode.hasError() ? firstSyntaxError(tree.rootNode) : undefined;
      const diagnostics: AnalysisDiagnostic[] = [];
      if (syntaxError !== undefined || tree.rootNode.hasError()) {
        diagnostics.push({
          code: 'SYNTAX_ERROR',
          severity: 'warning',
          message:
            'The parser recovered from malformed source; extracted records may be incomplete.',
          path,
          ...(syntaxError === undefined ? {} : { range: rangeForNode(syntaxError) }),
        });
      }
      return { ...extracted, diagnostics };
    } finally {
      tree.delete();
    }
  }

  dispose(): void {
    for (const parser of this.parsers.values()) {
      parser.delete();
    }
    this.parsers.clear();
  }
}
