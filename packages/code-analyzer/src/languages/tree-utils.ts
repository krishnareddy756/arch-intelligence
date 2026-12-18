import path from 'node:path';
import type Parser from 'web-tree-sitter';
import type { ParsedExport, ParsedImport, SymbolDraft } from '../types.js';

export function rangeForNode(node: Parser.SyntaxNode) {
  return {
    start: {
      line: node.startPosition.row + 1,
      column: node.startPosition.column,
    },
    end: {
      line: node.endPosition.row + 1,
      column: node.endPosition.column,
    },
  };
}

export function walkNodes(root: Parser.SyntaxNode, visit: (node: Parser.SyntaxNode) => void): void {
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (node === undefined) {
      continue;
    }
    visit(node);
    for (let index = node.childCount - 1; index >= 0; index -= 1) {
      const child = node.child(index);
      if (child !== null) {
        pending.push(child);
      }
    }
  }
}

export function childField(node: Parser.SyntaxNode, field: string): Parser.SyntaxNode | undefined {
  return node.childForFieldName(field) ?? undefined;
}

export function unquote(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")) ||
      (value.startsWith('`') && value.endsWith('`')))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

export function moduleQualifiedName(filePath: string, nameParts: readonly string[]): string {
  const moduleName = path.posix
    .dirname(filePath)
    .split('/')
    .filter((segment) => segment.length > 0)
    .concat(path.posix.basename(filePath, path.posix.extname(filePath)))
    .join('.');
  return [...(moduleName.length > 0 ? [moduleName] : []), ...nameParts].join('.');
}

export function collectDeclarationSymbols(
  root: Parser.SyntaxNode,
  filePath: string,
  declarationKinds: Readonly<
    Record<string, string | ((node: Parser.SyntaxNode) => string | undefined)>
  >,
  isExported: (node: Parser.SyntaxNode, name: string) => string | undefined,
  scopeKinds: ReadonlySet<string>,
): SymbolDraft[] {
  const symbols: SymbolDraft[] = [];
  const visit = (node: Parser.SyntaxNode, parentNames: readonly string[]): void => {
    const declarationKind = declarationKinds[node.type];
    const kind = typeof declarationKind === 'function' ? declarationKind(node) : declarationKind;
    const nameNode = childField(node, 'name');
    const name = kind === undefined ? undefined : nameNode?.text.trim();
    const hasName = name !== undefined && name.length > 0;
    const nestedNames = hasName && scopeKinds.has(node.type) ? [...parentNames, name] : parentNames;

    if (kind !== undefined && hasName) {
      const exportedName = isExported(node, name);
      symbols.push({
        kind,
        name,
        qualifiedName: moduleQualifiedName(filePath, [...parentNames, name]),
        range: rangeForNode(node),
        ...(exportedName === undefined ? {} : { exportedName }),
      });
    }

    for (let index = 0; index < node.childCount; index += 1) {
      const child = node.child(index);
      if (child !== null) {
        visit(child, nestedNames);
      }
    }
  };

  visit(root, []);
  return symbols;
}

export function hasAncestor(node: Parser.SyntaxNode, type: string): boolean {
  let current = node.parent;
  while (current !== null) {
    if (current.type === type) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

export function namedChildren(node: Parser.SyntaxNode): Parser.SyntaxNode[] {
  return node.namedChildren;
}

export function parseExportSpecifiers(
  node: Parser.SyntaxNode,
  sourceSpecifier?: string,
): { imports: ParsedImport[]; exports: ParsedExport[] } {
  const specifiers: {
    importedName: string;
    exportedName: string;
    range: ReturnType<typeof rangeForNode>;
  }[] = [];
  walkNodes(node, (child) => {
    if (child.type !== 'export_specifier') {
      return;
    }
    const name = childField(child, 'name')?.text.trim();
    const alias = childField(child, 'alias')?.text.trim();
    if (name !== undefined) {
      specifiers.push({
        importedName: name,
        exportedName: alias ?? name,
        range: rangeForNode(child),
      });
    }
  });

  if (sourceSpecifier !== undefined) {
    const importedSymbols = specifiers.map(({ importedName, exportedName }) => ({
      importedName,
      localName: exportedName,
    }));
    return {
      imports: [
        {
          specifier: sourceSpecifier,
          kind: 're-export',
          importedSymbols,
          range: rangeForNode(node),
        },
      ],
      exports: specifiers.map(({ importedName, exportedName, range }) => ({
        exportedName,
        originalName: importedName,
        range,
      })),
    };
  }

  return {
    imports: [],
    exports: specifiers.map(({ importedName, exportedName, range }) => ({
      exportedName,
      originalName: importedName,
      range,
    })),
  };
}

export function attachImportUsages(
  root: Parser.SyntaxNode,
  symbols: readonly SymbolDraft[],
  imports: readonly ParsedImport[],
  identifierTypes: ReadonlySet<string>,
): ParsedImport[] {
  const importedNames = new Set(
    imports.flatMap((item) =>
      item.importedSymbols
        .map((imported) => imported.localName)
        .filter((name) => name !== '*' && name.length > 0),
    ),
  );
  const usagesByName = new Map([...importedNames].map((name) => [name, new Set<string>()]));
  const scopedSymbols = [...symbols].sort((left, right) => {
    const leftSpan =
      (left.range.end.line - left.range.start.line) * 1_000_000 +
      left.range.end.column -
      left.range.start.column;
    const rightSpan =
      (right.range.end.line - right.range.start.line) * 1_000_000 +
      right.range.end.column -
      right.range.start.column;
    return leftSpan - rightSpan;
  });

  walkNodes(root, (node) => {
    const name = node.text.trim();
    const usages = usagesByName.get(name);
    if (
      usages === undefined ||
      !identifierTypes.has(node.type) ||
      hasAncestor(node, 'import_statement') ||
      hasAncestor(node, 'import_declaration') ||
      hasAncestor(node, 'import_from_statement') ||
      (node.parent !== null && childField(node.parent, 'name')?.id === node.id)
    ) {
      return;
    }

    const owner = scopedSymbols.find((symbol) => {
      const startsBefore =
        symbol.range.start.line < node.startPosition.row + 1 ||
        (symbol.range.start.line === node.startPosition.row + 1 &&
          symbol.range.start.column <= node.startPosition.column);
      const endsAfter =
        symbol.range.end.line > node.endPosition.row + 1 ||
        (symbol.range.end.line === node.endPosition.row + 1 &&
          symbol.range.end.column >= node.endPosition.column);
      return startsBefore && endsAfter;
    });
    if (owner !== undefined) {
      usages.add(owner.qualifiedName);
    }
  });

  return imports.map((item) => ({
    ...item,
    importedSymbols: item.importedSymbols.map((imported) => {
      const usages = usagesByName.get(imported.localName);
      return usages === undefined || usages.size === 0
        ? imported
        : { ...imported, usedInQualifiedNames: [...usages].sort() };
    }),
  }));
}
