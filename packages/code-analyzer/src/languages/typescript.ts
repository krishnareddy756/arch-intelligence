import type Parser from 'web-tree-sitter';
import type { ParsedExport, ParsedImport, ParsedLanguageFile, SymbolDraft } from '../types.js';
import {
  childField,
  attachImportUsages,
  collectDeclarationSymbols,
  moduleQualifiedName,
  parseExportSpecifiers,
  rangeForNode,
  unquote,
  walkNodes,
} from './tree-utils.js';
import { TreeSitterLanguageAdapter } from './tree-sitter.js';

const declarationKinds: Readonly<Record<string, string>> = {
  class_declaration: 'class',
  abstract_class_declaration: 'class',
  interface_declaration: 'interface',
  function_declaration: 'function',
  method_definition: 'method',
  method_signature: 'method',
  type_alias_declaration: 'type',
  enum_declaration: 'enum',
};

const scopeKinds = new Set([
  'class_declaration',
  'abstract_class_declaration',
  'interface_declaration',
  'function_declaration',
]);

function exportedName(node: Parser.SyntaxNode, name: string): string | undefined {
  let current = node.parent;
  while (current !== null) {
    if (current.type === 'export_statement') {
      return /^export\s+default\b/.test(current.text.trimStart()) ? 'default' : name;
    }
    current = current.parent;
  }
  return undefined;
}

function parseImportClause(node: Parser.SyntaxNode): ParsedImport['importedSymbols'] {
  const importedSymbols: ParsedImport['importedSymbols'] = [];
  walkNodes(node, (child) => {
    if (child.type === 'import_specifier') {
      const importedName = childField(child, 'name')?.text.trim();
      const localName = childField(child, 'alias')?.text.trim() ?? importedName;
      if (importedName !== undefined && localName !== undefined) {
        importedSymbols.push({ importedName, localName });
      }
      return;
    }

    if (child.type === 'namespace_import') {
      const localName = child.namedChildren[0]?.text.trim();
      if (localName !== undefined) {
        importedSymbols.push({ importedName: '*', localName });
      }
      return;
    }

    if (child.type === 'import_clause') {
      for (const clauseChild of child.namedChildren) {
        if (clauseChild.type === 'identifier') {
          importedSymbols.push({ importedName: 'default', localName: clauseChild.text.trim() });
        }
      }
    }
  });
  return importedSymbols;
}

function parseImportsAndExports(root: Parser.SyntaxNode): {
  imports: ParsedImport[];
  exports: ParsedExport[];
} {
  const imports: ParsedImport[] = [];
  const exports: ParsedExport[] = [];

  walkNodes(root, (node) => {
    if (node.type === 'import_statement') {
      const source = childField(node, 'source');
      if (source === undefined) {
        return;
      }
      const specifier = unquote(source.text);
      imports.push({
        specifier,
        kind: /^import\s+type\b/.test(node.text.trimStart()) ? 'type-import' : 'import',
        importedSymbols: parseImportClause(node),
        range: rangeForNode(node),
      });
    } else if (node.type === 'export_statement') {
      const source = childField(node, 'source');
      const extracted = parseExportSpecifiers(
        node,
        source === undefined ? undefined : unquote(source.text),
      );
      imports.push(...extracted.imports);
      exports.push(...extracted.exports);
    }
  });

  return { imports, exports };
}

function collectVariableFunctionSymbols(
  root: Parser.SyntaxNode,
  filePath: string,
  existingSymbols: readonly SymbolDraft[],
): SymbolDraft[] {
  const symbols: SymbolDraft[] = [];
  walkNodes(root, (node) => {
    if (node.type !== 'variable_declarator') {
      return;
    }
    const value = childField(node, 'value');
    if (value?.type !== 'arrow_function' && value?.type !== 'function_expression') {
      return;
    }
    const name = childField(node, 'name')?.text.trim();
    if (name === undefined || name.length === 0) {
      return;
    }

    const range = rangeForNode(node);
    const enclosingSymbol = existingSymbols
      .filter((symbol) => {
        const startsBefore =
          symbol.range.start.line < range.start.line ||
          (symbol.range.start.line === range.start.line &&
            symbol.range.start.column <= range.start.column);
        const endsAfter =
          symbol.range.end.line > range.end.line ||
          (symbol.range.end.line === range.end.line && symbol.range.end.column >= range.end.column);
        return startsBefore && endsAfter;
      })
      .sort((left, right) => {
        const leftSpan =
          (left.range.end.line - left.range.start.line) * 1_000_000 +
          left.range.end.column -
          left.range.start.column;
        const rightSpan =
          (right.range.end.line - right.range.start.line) * 1_000_000 +
          right.range.end.column -
          right.range.start.column;
        return leftSpan - rightSpan;
      })[0];
    const directExportName = exportedName(node, name);
    symbols.push({
      kind: 'function',
      name,
      qualifiedName:
        enclosingSymbol === undefined
          ? moduleQualifiedName(filePath, [name])
          : `${enclosingSymbol.qualifiedName}.${name}`,
      range,
      ...(directExportName === undefined ? {} : { exportedName: directExportName }),
    });
  });
  return symbols;
}

export class TypeScriptLanguageAdapter extends TreeSitterLanguageAdapter {
  constructor() {
    super('typescript', ['.ts', '.tsx', '.mts', '.cts']);
  }

  protected grammarForPath(path: string): string {
    return path.toLowerCase().endsWith('.tsx') ? 'tsx' : 'typescript';
  }

  protected extract(
    root: Parser.SyntaxNode,
    path: string,
  ): Omit<ParsedLanguageFile, 'diagnostics'> {
    const extracted = parseImportsAndExports(root);
    const declaredSymbols = collectDeclarationSymbols(
      root,
      path,
      declarationKinds,
      exportedName,
      scopeKinds,
    );
    const symbols = [
      ...declaredSymbols,
      ...collectVariableFunctionSymbols(root, path, declaredSymbols),
    ].sort((left, right) =>
      left.range.start.line !== right.range.start.line
        ? left.range.start.line - right.range.start.line
        : left.range.start.column - right.range.start.column,
    );
    return {
      symbols,
      imports: attachImportUsages(
        root,
        symbols,
        extracted.imports,
        new Set(['identifier', 'type_identifier']),
      ),
      exports: extracted.exports,
    };
  }
}
