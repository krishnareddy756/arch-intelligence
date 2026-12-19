import { Resvg } from '@resvg/resvg-js';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  ArchitectureGraphSchema,
  DiagramSchema,
  type ArchitectureGraph,
  type Diagram,
  type StableId,
} from '@arch-intelligence/contracts';

const MAX_NODES = 2000;
const MAX_EDGES = 5000;
const MAX_CANVAS_DIMENSION = 4096;
const MAX_CANVAS_PIXELS = 10_000_000;

interface ExportMetadata {
  generator: 'Arch Intelligence';
  graph: {
    id: string;
    repositoryId: string;
    revision?: string;
    generatedAt: string;
  };
  diagram: { id: string; type: string; title: string };
  sourceFiles: {
    id: StableId;
    path: string;
    languageId: string;
    contentDigest?: string;
  }[];
  evidence: {
    id: StableId;
    locator: ArchitectureGraph['evidence'][number]['locator'];
    extractorId: string;
    contentDigest?: string;
  }[];
  components: {
    id: StableId;
    name: string;
    kind: string;
    description?: string;
    sourceFileIds: StableId[];
    symbolIds: StableId[];
    tags: string[];
    provenance: ArchitectureGraph['components'][number]['provenance'];
  }[];
  relationships: {
    id: StableId;
    sourceComponentId: StableId;
    targetComponentId: StableId;
    kind: string;
    direction: string;
    confidence?: number;
    provenance: ArchitectureGraph['relationships'][number]['provenance'];
  }[];
  nodes: {
    id: string;
    label: string;
    componentIds: StableId[];
    evidenceIds: StableId[];
    provenance: string[];
  }[];
  edges: {
    id: string;
    relationshipIds: StableId[];
    evidenceIds: StableId[];
    provenance: string[];
  }[];
}

function validateExportInputs(
  inputGraph: ArchitectureGraph,
  inputDiagram: Diagram,
): { graph: ArchitectureGraph; diagram: Diagram } {
  const graph = ArchitectureGraphSchema.parse(inputGraph);
  const diagram = DiagramSchema.parse(inputDiagram);
  if (diagram.graphId !== graph.id) {
    throw new TypeError('The export diagram must belong to the supplied architecture graph.');
  }
  if (diagram.nodes.length > MAX_NODES || diagram.edges.length > MAX_EDGES) {
    throw new RangeError('The diagram exceeds export limits.');
  }
  return { graph, diagram };
}

function extensionIds(value: unknown): StableId[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? [...new Set(value as StableId[])].sort()
    : [];
}

function metadataFor(graph: ArchitectureGraph, diagram: Diagram): ExportMetadata {
  const components = new Map(graph.components.map((component) => [component.id, component]));
  const relationships = new Map(
    graph.relationships.map((relationship) => [relationship.id, relationship]),
  );
  return {
    generator: 'Arch Intelligence',
    graph: {
      id: graph.id,
      repositoryId: graph.repositoryId,
      ...(graph.revision === undefined ? {} : { revision: graph.revision }),
      generatedAt: graph.generatedAt,
    },
    diagram: { id: diagram.id, type: diagram.diagramType, title: diagram.title },
    sourceFiles: graph.sourceFiles.map((file) => ({
      id: file.id,
      path: file.path,
      languageId: file.languageId,
      ...(file.contentDigest === undefined ? {} : { contentDigest: file.contentDigest }),
    })),
    evidence: graph.evidence.map((item) => ({
      id: item.id,
      locator: item.locator,
      extractorId: item.extractorId,
      ...(item.contentDigest === undefined ? {} : { contentDigest: item.contentDigest }),
    })),
    components: graph.components.map((component) => ({
      id: component.id,
      name: component.name,
      kind: component.kind,
      ...(component.description === undefined ? {} : { description: component.description }),
      sourceFileIds: [...component.sourceFileIds].sort(),
      symbolIds: [...component.symbolIds].sort(),
      tags: [...component.tags].sort(),
      provenance: component.provenance,
    })),
    relationships: graph.relationships.map((relationship) => ({
      id: relationship.id,
      sourceComponentId: relationship.sourceComponentId,
      targetComponentId: relationship.targetComponentId,
      kind: relationship.kind,
      direction: relationship.direction,
      ...(relationship.confidence === undefined ? {} : { confidence: relationship.confidence }),
      provenance: relationship.provenance,
    })),
    nodes: diagram.nodes.map((node) => ({
      id: node.id,
      label: node.label,
      componentIds: [...node.componentIds].sort(),
      evidenceIds: [
        ...new Set([
          ...extensionIds(node.extensions['diagram-engine:evidence-ids']),
          ...node.componentIds.flatMap(
            (componentId) => components.get(componentId)?.provenance.evidenceIds ?? [],
          ),
        ]),
      ].sort(),
      provenance: [
        ...new Set(
          node.componentIds.flatMap((componentId) => {
            const provenance = components.get(componentId)?.provenance;
            return provenance === undefined ? [] : [provenance.kind, provenance.method];
          }),
        ),
      ].sort(),
    })),
    edges: diagram.edges.map((edge) => ({
      id: edge.id,
      relationshipIds: [...edge.relationshipIds].sort(),
      evidenceIds: [
        ...new Set([
          ...extensionIds(edge.extensions['diagram-engine:evidence-ids']),
          ...edge.relationshipIds.flatMap(
            (relationshipId) => relationships.get(relationshipId)?.provenance.evidenceIds ?? [],
          ),
        ]),
      ].sort(),
      provenance: [
        ...new Set(
          edge.relationshipIds.flatMap((relationshipId) => {
            const provenance = relationships.get(relationshipId)?.provenance;
            return provenance === undefined ? [] : [provenance.kind, provenance.method];
          }),
        ),
      ].sort(),
    })),
  };
}

function xml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLabel(value: string, width = 28, maxLines = 4): string[] {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (word.length > width) {
      if (current.length > 0) {
        lines.push(current);
        current = '';
      }
      for (let offset = 0; offset < word.length; offset += width) {
        lines.push(word.slice(offset, offset + width));
      }
      continue;
    }
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (candidate.length > width && current.length > 0) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) {
    lines.push(current);
  }
  const bounded = lines.slice(0, maxLines);
  if (lines.length > maxLines) {
    bounded[maxLines - 1] = `${bounded[maxLines - 1]?.slice(0, width - 1) ?? ''}…`;
  }
  return bounded.length === 0 ? [''] : bounded;
}

function diagramBounds(diagram: Diagram): {
  minX: number;
  minY: number;
  width: number;
  height: number;
} {
  const positions = diagram.nodes.map((node) => node.position);
  const minX = Math.min(0, ...positions.map((position) => position.x));
  const minY = Math.min(0, ...positions.map((position) => position.y));
  const maxX = Math.max(0, ...positions.map((position) => position.x + 220));
  const maxY = Math.max(0, ...positions.map((position) => position.y + 92));
  const width = Math.ceil(maxX - minX + 120);
  const height = Math.ceil(maxY - minY + 120);
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width > MAX_CANVAS_DIMENSION ||
    height > MAX_CANVAS_DIMENSION ||
    width * height > MAX_CANVAS_PIXELS
  ) {
    throw new RangeError('The diagram dimensions exceed the export limit.');
  }
  return { minX, minY, width: Math.max(640, width), height: Math.max(360, height) };
}

export function renderDiagramSvg(inputGraph: ArchitectureGraph, inputDiagram: Diagram): string {
  const { graph, diagram } = validateExportInputs(inputGraph, inputDiagram);
  const metadata = metadataFor(graph, diagram);
  const bounds = diagramBounds(diagram);
  const nodes = new Map(
    diagram.nodes.map((node) => [
      node.id,
      {
        x: node.position.x - bounds.minX + 60,
        y: node.position.y - bounds.minY + 60,
      },
    ]),
  );
  const pieces = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${bounds.width}" height="${bounds.height}" viewBox="0 0 ${bounds.width} ${bounds.height}" role="img" aria-labelledby="title description">`,
    `<title id="title">${xml(diagram.title)}</title>`,
    `<desc id="description">Architecture diagram ${xml(diagram.id)} for graph ${xml(graph.id)}</desc>`,
    `<metadata id="arch-intelligence-provenance">${xml(JSON.stringify(metadata))}</metadata>`,
    '<defs><marker id="arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0,0 L10,4 L0,8 z" fill="#8091a8"/></marker></defs>',
    '<rect width="100%" height="100%" fill="#0b111c"/>',
  ];

  for (const edge of diagram.edges) {
    const source = nodes.get(edge.sourceNodeId);
    const target = nodes.get(edge.targetNodeId);
    if (source === undefined || target === undefined) {
      continue;
    }
    const x1 = source.x + 220;
    const y1 = source.y + 46;
    const x2 = target.x;
    const y2 = target.y + 46;
    const curve = Math.max(30, Math.abs(x2 - x1) / 2);
    pieces.push(
      `<path d="M${x1} ${y1} C${x1 + curve} ${y1},${x2 - curve} ${y2},${x2} ${y2}" fill="none" stroke="#8091a8" stroke-width="2" marker-end="url(#arrow)"/>`,
    );
    if (edge.label !== undefined) {
      pieces.push(
        `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 7}" text-anchor="middle" fill="#bdc8d8" font-family="Segoe UI, sans-serif" font-size="12">${xml(edge.label.slice(0, 512))}</text>`,
      );
    }
  }

  for (const node of diagram.nodes) {
    const position = nodes.get(node.id);
    if (position === undefined) {
      continue;
    }
    pieces.push(
      `<g id="${xml(node.id)}"><title>${xml(node.label)}</title><rect x="${position.x}" y="${position.y}" width="220" height="92" rx="8" fill="#172235" stroke="#7664c7" stroke-width="2"/>`,
    );
    const lines = wrapLabel(node.label);
    const startY = position.y + 46 - ((lines.length - 1) * 18) / 2;
    lines.forEach((line, index) => {
      pieces.push(
        `<text x="${position.x + 110}" y="${startY + index * 18}" text-anchor="middle" dominant-baseline="middle" fill="#edf1fa" font-family="Segoe UI, sans-serif" font-size="14">${xml(line)}</text>`,
      );
    });
    pieces.push('</g>');
  }
  pieces.push('</svg>');
  const svg = pieces.join('');
  if (Buffer.byteLength(svg) > 10_000_000) {
    throw new RangeError('The SVG export exceeds the 10 MB limit.');
  }
  return svg;
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) === 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function addPngTextMetadata(png: Uint8Array, metadata: ExportMetadata): Uint8Array {
  const source = Buffer.from(png);
  const keyword = Buffer.from('ArchIntelligence', 'latin1');
  const text = Buffer.from(JSON.stringify(metadata), 'utf8');
  const chunkData = Buffer.concat([keyword, Buffer.from([0]), text]);
  const type = Buffer.from('tEXt', 'ascii');
  const chunk = Buffer.alloc(12 + chunkData.length);
  chunk.writeUInt32BE(chunkData.length, 0);
  type.copy(chunk, 4);
  chunkData.copy(chunk, 8);
  const checksum = Buffer.concat([type, chunkData]);
  chunk.writeUInt32BE(crc32(checksum), 8 + chunkData.length);

  let offset = 8;
  while (offset + 12 <= source.length) {
    const length = source.readUInt32BE(offset);
    const typeName = source.toString('ascii', offset + 4, offset + 8);
    if (typeName === 'IEND') {
      return Buffer.concat([source.subarray(0, offset), chunk, source.subarray(offset)]);
    }
    offset += length + 12;
  }
  throw new TypeError('The PNG renderer returned an invalid image.');
}

export function renderDiagramPng(inputGraph: ArchitectureGraph, inputDiagram: Diagram): Uint8Array {
  const { graph, diagram } = validateExportInputs(inputGraph, inputDiagram);
  const svg = renderDiagramSvg(graph, diagram);
  const png = new Resvg(svg).render().asPng();
  return addPngTextMetadata(png, metadataFor(graph, diagram));
}

export async function renderDiagramPdf(
  inputGraph: ArchitectureGraph,
  inputDiagram: Diagram,
): Promise<Uint8Array> {
  const { graph, diagram } = validateExportInputs(inputGraph, inputDiagram);
  const metadata = metadataFor(graph, diagram);
  const pdf = await PDFDocument.create();
  pdf.setTitle(diagram.title.slice(0, 200));
  pdf.setSubject(`Architecture graph ${graph.id}`);
  pdf.setCreator('Arch Intelligence');
  pdf.setKeywords(
    [
      ...new Set([graph.id, diagram.id, ...metadata.nodes.flatMap((node) => node.evidenceIds)]),
    ].slice(0, 200),
  );
  await pdf.attach(Buffer.from(JSON.stringify(metadata)), 'architecture-provenance.json', {
    mimeType: 'application/json',
    description: 'Graph, diagram, component and evidence provenance.',
  });

  const png = renderDiagramPng(graph, diagram);
  const image = await pdf.embedPng(png);
  const page = pdf.addPage([842, 595]);
  const margin = 30;
  const scale = Math.min((842 - margin * 2) / image.width, (595 - margin * 2) / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  page.drawImage(image, {
    x: (842 - width) / 2,
    y: (595 - height) / 2,
    width,
    height,
  });

  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const provenanceLines = [
    `Architecture graph: ${graph.id}`,
    `Diagram: ${diagram.id} (${diagram.diagramType})`,
    `Revision: ${graph.revision ?? 'unspecified'}`,
    `Generated: ${graph.generatedAt}`,
    ...metadata.nodes.flatMap((node) => [
      `Node ${node.id} components ${node.componentIds.join(', ') || 'none'}`,
      `Evidence ${node.evidenceIds.join(', ') || 'none'}`,
    ]),
    ...metadata.edges.flatMap((edge) => [
      `Edge ${edge.id} relationships ${edge.relationshipIds.join(', ') || 'none'}`,
      `Evidence ${edge.evidenceIds.join(', ') || 'none'}`,
    ]),
  ];
  let detailsPage = pdf.addPage([612, 792]);
  let y = 752;
  for (const line of provenanceLines) {
    if (y < 40) {
      detailsPage = pdf.addPage([612, 792]);
      y = 752;
    }
    detailsPage.drawText(line.slice(0, 1000), {
      x: 30,
      y,
      size: 8,
      font,
      maxWidth: 552,
    });
    y -= 13;
  }
  return pdf.save();
}
