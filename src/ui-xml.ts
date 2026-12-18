export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface UiNode {
  index: number;
  text: string;
  description: string;
  resourceId: string;
  className: string;
  packageName: string;
  clickable: boolean;
  enabled: boolean;
  bounds: Bounds | null;
  center: Point | null;
}

const NODE_RE = /<node\b([^>]*?)\/?>/g;
const ATTRIBUTE_RE = /([a-zA-Z0-9_:-]+)="([^"]*)"/g;
const BOUNDS_RE = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/;

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const codePoint = Number.parseInt(hex, 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : '';
    })
    .replace(/&#(\d+);/g, (_, decimal: string) => {
      const codePoint = Number.parseInt(decimal, 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attributesOf(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const match of raw.matchAll(ATTRIBUTE_RE)) {
    const name = match[1];
    const value = match[2];
    if (name !== undefined && value !== undefined) {
      result[name] = decodeXmlEntities(value);
    }
  }
  return result;
}

export function parseBounds(value: string): Bounds | null {
  const match = BOUNDS_RE.exec(value);
  if (!match) return null;

  const [left, top, right, bottom] = match.slice(1).map(Number);
  if ([left, top, right, bottom].some((part) => !Number.isFinite(part))) return null;

  return {
    left: left as number,
    top: top as number,
    right: right as number,
    bottom: bottom as number,
  };
}

export function centerOf(bounds: Bounds): Point {
  return {
    x: Math.round((bounds.left + bounds.right) / 2),
    y: Math.round((bounds.top + bounds.bottom) / 2),
  };
}

function parseNode(raw: string, index: number): UiNode {
  const attrs = attributesOf(raw);
  const bounds = attrs.bounds ? parseBounds(attrs.bounds) : null;

  return {
    index,
    text: attrs.text ?? '',
    description: attrs['content-desc'] ?? '',
    resourceId: attrs['resource-id'] ?? '',
    className: attrs.class ?? '',
    packageName: attrs.package ?? '',
    clickable: attrs.clickable === 'true',
    enabled: attrs.enabled !== 'false',
    bounds,
    center: bounds ? centerOf(bounds) : null,
  };
}

export function parseUiNodes(xml: string, limit = 500): UiNode[] {
  const nodes: UiNode[] = [];
  let index = 0;

  for (const match of xml.matchAll(NODE_RE)) {
    if (nodes.length >= limit) break;
    const raw = match[1];
    if (raw === undefined) continue;
    nodes.push(parseNode(raw, index));
    index += 1;
  }

  return nodes;
}

export function filterUsefulNodes(nodes: UiNode[], limit = 150): { nodes: UiNode[]; truncated: boolean } {
  const useful = nodes.filter(
    (node) =>
      node.text.length > 0 ||
      node.description.length > 0 ||
      node.resourceId.length > 0 ||
      node.clickable,
  );

  return {
    nodes: useful.slice(0, limit),
    truncated: useful.length > limit,
  };
}

function nodeArea(node: UiNode): number {
  if (!node.bounds) return Number.MAX_SAFE_INTEGER;
  return Math.max(0, node.bounds.right - node.bounds.left) * Math.max(0, node.bounds.bottom - node.bounds.top);
}

export interface TextMatch {
  node: UiNode;
  matchedBy: 'text' | 'description';
}

export function findTextMatches(nodes: UiNode[], query: string, exact = false): TextMatch[] {
  const target = query.trim();
  if (!target) return [];

  const normalizedTarget = target.toLocaleLowerCase();
  const matches: TextMatch[] = [];

  for (const node of nodes) {
    if (!node.center || !node.bounds) continue;

    for (const field of ['text', 'description'] as const) {
      const source = field === 'text' ? node.text : node.description;
      if (!source) continue;
      const sourceNormalized = source.trim().toLocaleLowerCase();
      const matched = exact ? sourceNormalized === normalizedTarget : sourceNormalized.includes(normalizedTarget);
      if (matched) {
        matches.push({ node, matchedBy: field });
        break;
      }
    }
  }

  return matches.sort((left, right) => {
    if (left.node.clickable !== right.node.clickable) return left.node.clickable ? -1 : 1;
    const areaDiff = nodeArea(left.node) - nodeArea(right.node);
    if (areaDiff !== 0) return areaDiff;
    return left.node.index - right.node.index;
  });
}
