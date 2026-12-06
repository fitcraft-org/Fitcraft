import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((s) =>
      s
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.url(),
  SUPABASE_JWT_SECRET: z.string().optional().transform((s) => s || undefined),
  MEDIA_BASE_URL: z.string().default(''),
  AI_PROVIDER: z
    .string()
    .optional()
    .transform((s) => s || undefined),
  /** build.nvidia.com API key (starts with "nvapi-"). Required when AI_PROVIDER=nvidia. */
  NVIDIA_API_KEY: z
    .string()
    .optional()
    .transform((s) => s || undefined),
  NVIDIA_BASE_URL: z.url().default('https://integrate.api.nvidia.com/v1'),
  NVIDIA_MODEL: z.string().min(1).default('nvidia/nemotron-3.5-super-vl-120b-a12b'),
  AI_CHAT_PER_DAY: z.coerce.number().int().min(0).default(30),
  AI_FOOD_SCANS_PER_DAY: z.coerce.number().int().min(0).default(10),
  /**
   * Shared secret for scheduled jobs (`POST /v1/internal/jobs/*`, header `x-job-secret`).
   * When unset, the job routes answer 404.
   */
  JOB_SECRET: z
    .string()
    .optional()
    .transform((s) => s || undefined),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

/** Validated environment. Fails fast at boot with a readable message. */
export function env(): Env {
  if (cached) return cached;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}
