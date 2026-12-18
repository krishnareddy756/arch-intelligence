import type { StableId } from '@arch-intelligence/contracts';
import type {
  DependencyAnalysisOptions,
  DependencyAnalysisResult,
  DependencyEdge,
  DependencyGraphInput,
  DependencyNode,
} from './types.js';

export const DEPENDENCY_ANALYZER_VERSION = '0.1.0';

function validateThreshold(value: number | undefined, label: string, fallback: number): number {
  const threshold = value ?? fallback;
  if (!Number.isSafeInteger(threshold) || threshold < 1 || threshold > 1_000_000) {
    throw new TypeError(`${label} must be an integer between 1 and 1000000.`);
  }
  return threshold;
}

function sortIds(values: Iterable<StableId>): StableId[] {
  return [...values].sort();
}

function findStronglyConnectedComponents(
  nodeIds: readonly StableId[],
  adjacency: ReadonlyMap<StableId, ReadonlySet<StableId>>,
  reverseAdjacency: ReadonlyMap<StableId, ReadonlySet<StableId>>,
): StableId[][] {
  const visited = new Set<StableId>();
  const finishOrder: StableId[] = [];

  for (const start of nodeIds) {
    if (visited.has(start)) {
      continue;
    }
    visited.add(start);
    const stack: { nodeId: StableId; targets: StableId[]; nextIndex: number }[] = [
      { nodeId: start, targets: sortIds(adjacency.get(start) ?? []), nextIndex: 0 },
    ];
    while (stack.length > 0) {
      const current = stack[stack.length - 1];
      if (current === undefined) {
        break;
      }
      const next = current.targets[current.nextIndex];
      if (next !== undefined) {
        current.nextIndex += 1;
        if (!visited.has(next)) {
          visited.add(next);
          stack.push({ nodeId: next, targets: sortIds(adjacency.get(next) ?? []), nextIndex: 0 });
        }
      } else {
        finishOrder.push(current.nodeId);
        stack.pop();
      }
    }
  }

  const assigned = new Set<StableId>();
  const components: StableId[][] = [];
  for (const start of finishOrder.reverse()) {
    if (assigned.has(start)) {
      continue;
    }
    const component: StableId[] = [];
    const stack = [start];
    assigned.add(start);
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) {
        continue;
      }
      component.push(current);
      for (const target of sortIds(reverseAdjacency.get(current) ?? []).reverse()) {
        if (!assigned.has(target)) {
          assigned.add(target);
          stack.push(target);
        }
      }
    }
    components.push(component.sort());
  }
  return components;
}

function compareIdGroups(left: readonly StableId[], right: readonly StableId[]): number {
  const leftKey = left.join('\0');
  const rightKey = right.join('\0');
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

export function analyzeDependencies(
  graph: DependencyGraphInput,
  options: DependencyAnalysisOptions = {},
): DependencyAnalysisResult {
  const maxFanOut = validateThreshold(options.maxFanOut, 'maxFanOut', 10);
  const maxFanIn = validateThreshold(options.maxFanIn, 'maxFanIn', 20);
  const diagnostics: DependencyAnalysisResult['diagnostics'] = [];
  const nodes = new Map<StableId, DependencyNode>();

  for (const node of graph.nodes) {
    if (nodes.has(node.id)) {
      diagnostics.push({
        code: 'DUPLICATE_NODE',
        message: 'A duplicate dependency node was ignored.',
        sourceId: node.id,
      });
      continue;
    }
    nodes.set(node.id, node);
  }

  const edges: DependencyEdge[] = [];
  const edgeKeys = new Set<string>();
  for (const edge of graph.edges) {
    if (!nodes.has(edge.sourceId) || !nodes.has(edge.targetId)) {
      diagnostics.push({
        code: 'DANGLING_EDGE',
        message: 'An edge referencing an unknown node was ignored.',
        sourceId: edge.sourceId,
        targetId: edge.targetId,
      });
      continue;
    }
    if (!graph.evidenceIds.has(edge.evidenceId)) {
      diagnostics.push({
        code: 'MISSING_EVIDENCE',
        message: 'An edge without a known evidence reference was ignored.',
        sourceId: edge.sourceId,
        targetId: edge.targetId,
      });
      continue;
    }
    const key = `${edge.sourceId}\0${edge.targetId}\0${edge.evidenceId}`;
    if (!edgeKeys.has(key)) {
      edgeKeys.add(key);
      edges.push(edge);
    }
  }
  edges.sort((left, right) => {
    const leftKey = `${left.sourceId}\0${left.targetId}\0${left.evidenceId}`;
    const rightKey = `${right.sourceId}\0${right.targetId}\0${right.evidenceId}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });

  const nodeIds = sortIds(nodes.keys());
  const adjacency = new Map<StableId, Set<StableId>>(nodeIds.map((id) => [id, new Set()]));
  const reverseAdjacency = new Map<StableId, Set<StableId>>(nodeIds.map((id) => [id, new Set()]));
  const outEvidence = new Map<StableId, Set<StableId>>();
  const inEvidence = new Map<StableId, Set<StableId>>();
  for (const edge of edges) {
    adjacency.get(edge.sourceId)?.add(edge.targetId);
    reverseAdjacency.get(edge.targetId)?.add(edge.sourceId);
    outEvidence.set(
      edge.sourceId,
      (outEvidence.get(edge.sourceId) ?? new Set()).add(edge.evidenceId),
    );
    inEvidence.set(
      edge.targetId,
      (inEvidence.get(edge.targetId) ?? new Set()).add(edge.evidenceId),
    );
  }

  const stronglyConnected = findStronglyConnectedComponents(nodeIds, adjacency, reverseAdjacency);
  const componentByNode = new Map<StableId, number>();
  stronglyConnected.forEach((component, componentIndex) => {
    for (const nodeId of component) {
      componentByNode.set(nodeId, componentIndex);
    }
  });
  const cycleEvidence = new Map<number, Set<StableId>>();
  for (const edge of edges) {
    const sourceComponent = componentByNode.get(edge.sourceId);
    if (sourceComponent === undefined || sourceComponent !== componentByNode.get(edge.targetId)) {
      continue;
    }
    const evidence = cycleEvidence.get(sourceComponent) ?? new Set<StableId>();
    evidence.add(edge.evidenceId);
    cycleEvidence.set(sourceComponent, evidence);
  }
  const cycles = stronglyConnected
    .flatMap((nodeGroup, componentIndex) => {
      const isCycle =
        nodeGroup.length > 1 ||
        (adjacency.get(nodeGroup[0] ?? '')?.has(nodeGroup[0] ?? '') ?? false);
      if (!isCycle) {
        return [];
      }
      return [
        {
          nodeIds: nodeGroup,
          evidenceIds: sortIds(cycleEvidence.get(componentIndex) ?? []),
        },
      ];
    })
    .sort((left, right) => compareIdGroups(left.nodeIds, right.nodeIds));

  const coupling = nodeIds.map((nodeId) => ({
    nodeId,
    inDegree: reverseAdjacency.get(nodeId)?.size ?? 0,
    outDegree: adjacency.get(nodeId)?.size ?? 0,
  }));
  const findings: DependencyAnalysisResult['findings'] = cycles.map((cycle) => ({
    ruleId: 'dependency.circular-dependency',
    subjectIds: cycle.nodeIds,
    evidenceIds: cycle.evidenceIds,
    severity: 'high',
    metric: cycle.nodeIds.length,
    threshold: 1,
  }));

  for (const item of coupling) {
    if (item.outDegree > maxFanOut) {
      findings.push({
        ruleId: 'dependency.high-fan-out',
        subjectIds: [item.nodeId],
        evidenceIds: sortIds(outEvidence.get(item.nodeId) ?? []),
        severity: 'medium',
        metric: item.outDegree,
        threshold: maxFanOut,
      });
    }
    if (item.inDegree > maxFanIn) {
      findings.push({
        ruleId: 'dependency.high-fan-in',
        subjectIds: [item.nodeId],
        evidenceIds: sortIds(inEvidence.get(item.nodeId) ?? []),
        severity: 'medium',
        metric: item.inDegree,
        threshold: maxFanIn,
      });
    }
  }
  findings.sort((left, right) => {
    const leftKey = `${left.ruleId}\0${left.subjectIds.join('\0')}`;
    const rightKey = `${right.ruleId}\0${right.subjectIds.join('\0')}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  diagnostics.sort((left, right) => {
    const leftKey = `${left.code}\0${left.sourceId ?? ''}\0${left.targetId ?? ''}`;
    const rightKey = `${right.code}\0${right.sourceId ?? ''}\0${right.targetId ?? ''}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });

  return { cycles, coupling, findings, diagnostics };
}
