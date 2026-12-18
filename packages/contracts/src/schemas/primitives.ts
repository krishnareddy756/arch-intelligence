import { z } from 'zod';

export const DOMAIN_SCHEMA_VERSION = 1 as const;
export const CONTRACT_VERSION = 1 as const;

export const ENTITY_ID_KINDS = [
  'repository',
  'source-file',
  'code-symbol',
  'architecture-component',
  'architecture-relationship',
  'architecture-graph',
  'diagram',
  'diagram-node',
  'diagram-edge',
  'analysis-run',
  'finding',
  'evidence',
] as const;

export const EntityIdKindSchema = z.enum(ENTITY_ID_KINDS);
export type EntityIdKind = z.infer<typeof EntityIdKindSchema>;

export const StableIdSchema = z.string().regex(/^[a-z][a-z0-9-]*_[a-f0-9]{64}$/);
export type StableId = z.infer<typeof StableIdSchema>;

export function idSchemaFor(kind: EntityIdKind) {
  return StableIdSchema.refine((id) => id.startsWith(`${kind}_`), {
    message: `Identifier must use the "${kind}" namespace.`,
  });
}

export const TimestampSchema = z.string().datetime({ offset: true });
export const ConfidenceSchema = z.number().min(0).max(1);
export const Sha256Schema = z.string().regex(/^[a-f0-9]{64}$/i);
export const LanguageIdSchema = z.string().regex(/^[a-z0-9][a-z0-9.+-]{0,63}$/);

export const RepositoryPathSchema = z
  .string()
  .min(1)
  .refine(
    (path) =>
      !path.includes('\0') &&
      !path.includes('\\') &&
      !path.startsWith('/') &&
      !/^[a-z]:/i.test(path) &&
      path.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..'),
    { message: 'Path must be normalized, repository-relative, and must not traverse upward.' },
  );

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number(),
    z.string(),
    z.array(JsonValueSchema),
    z.record(z.string(), JsonValueSchema),
  ]),
);

const extensionKeySchema = z.string().regex(/^[a-z0-9][a-z0-9.-]*:[a-z0-9][a-z0-9._/-]*$/i);

export const ExtensionsSchema = z.record(extensionKeySchema, JsonValueSchema).default({});

export const SourcePositionSchema = z
  .object({
    line: z.number().int().min(1),
    column: z.number().int().min(0),
  })
  .strict();

export const SourceRangeSchema = z
  .object({
    start: SourcePositionSchema,
    end: SourcePositionSchema,
  })
  .strict()
  .superRefine((range, context) => {
    const startsAfterEnd =
      range.start.line > range.end.line ||
      (range.start.line === range.end.line && range.start.column > range.end.column);

    if (startsAfterEnd) {
      context.addIssue({
        code: 'custom',
        path: ['end'],
        message: 'Range end must not precede its start.',
      });
    }
  });

export type SourcePosition = z.infer<typeof SourcePositionSchema>;
export type SourceRange = z.infer<typeof SourceRangeSchema>;
