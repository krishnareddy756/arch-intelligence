import type Parser from 'web-tree-sitter';
import type { ParsedExport, ParsedImport, ParsedLanguageFile } from '../types.js';
import {
  attachImportUsages,
  childField,
  collectDeclarationSymbols,
  hasAncestor,
  rangeForNode,
  walkNodes,
} from './tree-utils.js';
import { TreeSitterLanguageAdapter } from './tree-sitter.js';

const declarationKinds: Readonly<
  Record<string, string | ((node: Parser.SyntaxNode) => string | undefined)>
> = {
  class_definition: 'class',
  function_definition: (node) => pythonFunctionKind(node),
};

const scopeKinds = new Set(['class_definition', 'function_definition']);

function pythonFunctionKind(node: Parser.SyntaxNode): string {
  let current = node.parent;
  while (current !== null) {
    if (current.type === 'function_definition') {
      return 'function';
    }
    if (current.type === 'class_definition') {
      return 'method';
    }
    current = current.parent;
  }
  return 'function';
}

function importedName(node: Parser.SyntaxNode): { name: string; localName: string } | undefined {
  const original = childField(node, 'name')?.text.trim() ?? node.text.trim();
  const alias = childField(node, 'alias')?.text.trim();
  if (original.length === 0) {
    return undefined;
  }
  return {
    name: original,
    localName: alias ?? original.split('.').at(-1) ?? original,
  };
}

function parseImports(root: Parser.SyntaxNode): ParsedImport[] {
  const imports: ParsedImport[] = [];
  walkNodes(root, (node) => {
    if (node.type === 'import_statement') {
      for (const child of node.namedChildren) {
        const imported = importedName(child);
        if (imported === undefined) {
          continue;
        }
        imports.push({
          specifier: imported.name,
          kind: 'import',
          importedSymbols: [{ importedName: imported.name, localName: imported.localName }],
          range: rangeForNode(node),
        });
      }
    } else if (node.type === 'import_from_statement') {
      const moduleNode =
        childField(node, 'module_name') ??
        node.namedChildren.find((child) => child.type === 'relative_import');
      const specifier = moduleNode?.text.trim() ?? '';
      const names = node.namedChildren
        .filter((child) => child !== moduleNode)
        .map(importedName)
        .filter((item): item is { name: string; localName: string } => item !== undefined);
      imports.push({
        specifier,
        kind: 'import',
        importedSymbols: names.map(({ name, localName }) => ({
          importedName: name,
          localName,
        })),
        range: rangeForNode(node),
      });
    }
  });
  return imports;
}

function parseExports(root: Parser.SyntaxNode): ParsedExport[] {
  const explicitExports = new Set<string>();
  const exports: ParsedExport[] = [];
  walkNodes(root, (node) => {
    if (node.type === 'assignment' && childField(node, 'left')?.text.trim() === '__all__') {
      for (const child of node.namedChildren) {
        if (child.type === 'string') {
          const value = child.namedChildren.map((part) => part.text).join('');
          if (value.length > 0) {
            explicitExports.add(value);
          }
        }
      }
    }
  });

  walkNodes(root, (node) => {
    if (node.type !== 'class_definition' && node.type !== 'function_definition') {
      return;
    }
    if (hasAncestor(node, 'class_definition') || hasAncestor(node, 'function_definition')) {
      return;
    }
    const name = childField(node, 'name')?.text.trim();
    if (
      name !== undefined &&
      (explicitExports.has(name) || (explicitExports.size === 0 && !name.startsWith('_')))
    ) {
      exports.push({
        exportedName: name,
        originalName: name,
        range: rangeForNode(node),
      });
    }
  });
  return exports;
}

export class PythonLanguageAdapter extends TreeSitterLanguageAdapter {
  constructor() {
    super('python', ['.py', '.pyi']);
  }

  protected grammarForPath(): string {
    return 'python';
  }

  protected extract(
    root: Parser.SyntaxNode,
    path: string,
  ): Omit<ParsedLanguageFile, 'diagnostics'> {
    const exports = parseExports(root);
    const symbols = collectDeclarationSymbols(
      root,
      path,
      declarationKinds,
      (node, name) =>
        exports.some(
          (item) =>
            item.originalName === name &&
            item.range.start.line === node.startPosition.row + 1 &&
            item.range.start.column === node.startPosition.column &&
            item.range.end.line === node.endPosition.row + 1 &&
            item.range.end.column === node.endPosition.column,
        )
          ? name
          : undefined,
      scopeKinds,
    );
    const imports = attachImportUsages(root, symbols, parseImports(root), new Set(['identifier']));
    return { symbols, imports, exports };
  }
}
