import type Parser from 'web-tree-sitter';
import type { ParsedImport, ParsedLanguageFile } from '../types.js';
import {
  attachImportUsages,
  collectDeclarationSymbols,
  rangeForNode,
  walkNodes,
} from './tree-utils.js';
import { TreeSitterLanguageAdapter } from './tree-sitter.js';

const declarationKinds: Readonly<Record<string, string>> = {
  class_declaration: 'class',
  interface_declaration: 'interface',
  enum_declaration: 'enum',
  record_declaration: 'record',
  annotation_type_declaration: 'annotation',
  method_declaration: 'method',
  constructor_declaration: 'constructor',
};

const scopeKinds = new Set([
  'class_declaration',
  'interface_declaration',
  'enum_declaration',
  'record_declaration',
  'annotation_type_declaration',
]);

function isPublic(node: Parser.SyntaxNode): boolean {
  const modifiers = node.namedChildren.find((child) => child.type === 'modifiers');
  return modifiers?.text.split(/\s+/).includes('public') ?? false;
}

function parseImports(root: Parser.SyntaxNode): ParsedImport[] {
  const imports: ParsedImport[] = [];
  walkNodes(root, (node) => {
    if (node.type !== 'import_declaration') {
      return;
    }

    const raw = node.text.replace(/^import\s+/, '').replace(/;\s*$/, '');
    const isStatic = raw.startsWith('static ');
    const specifier = (isStatic ? raw.slice('static '.length) : raw).trim();
    const leaf = specifier.split('.').pop() ?? specifier;
    imports.push({
      specifier,
      kind: isStatic ? 'static-import' : 'import',
      importedSymbols: [{ importedName: leaf, localName: leaf }],
      range: rangeForNode(node),
    });
  });
  return imports;
}

export class JavaLanguageAdapter extends TreeSitterLanguageAdapter {
  constructor() {
    super('java', ['.java']);
  }

  protected grammarForPath(): string {
    return 'java';
  }

  protected extract(
    root: Parser.SyntaxNode,
    path: string,
  ): Omit<ParsedLanguageFile, 'diagnostics'> {
    const symbols = collectDeclarationSymbols(
      root,
      path,
      declarationKinds,
      (node, name) => (isPublic(node) ? name : undefined),
      scopeKinds,
    );
    return {
      symbols,
      imports: attachImportUsages(
        root,
        symbols,
        parseImports(root),
        new Set(['identifier', 'type_identifier']),
      ),
      exports: [],
    };
  }
}
