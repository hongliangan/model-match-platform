import { z } from "zod";
import { IsoDateSchema } from "./common.ts";

export const BenchmarkTopEntrySchema = z.object({
  rank: z.number().int().min(1).max(10),
  model_name: z.string().min(1),
  provider: z.string().min(1),
  raw_score: z.number().finite(),
  score_display: z.string().min(1),
  is_open_weight: z.boolean(),
  context_label: z.string().min(1),
  price_or_note: z.string().min(1),
  linked_model_id: z.string().min(1).nullable(),
});

export type BenchmarkTopEntry = z.infer<typeof BenchmarkTopEntrySchema>;

export const BenchmarkLeaderboardSchema = z.object({
  benchmark_id: z.string().min(1),
  name: z.string().min(1),
  dimension_label: z.string().min(1),
  source_name: z.string().min(1),
  source_url: z.string().url(),
  secondary_url: z.string().url().nullable(),
  metric_name: z.string().min(1),
  snapshot_date: IsoDateSchema,
  description: z.string().min(1),
  top10: z.array(BenchmarkTopEntrySchema).length(10),
});

export type BenchmarkLeaderboard = z.infer<typeof BenchmarkLeaderboardSchema>;

export const BenchmarksTop10RegistrySchema = z
  .object({
    schema_version: z.string().min(1),
    updated_at: IsoDateSchema,
    methodology_note: z.string().min(1),
    leaderboards: z.array(BenchmarkLeaderboardSchema).min(6),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < data.leaderboards.length; i++) {
      const lb = data.leaderboards[i];
      if (seen.has(lb.benchmark_id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["leaderboards", i, "benchmark_id"],
          message: `存在重复的 benchmark_id: ${lb.benchmark_id}`,
        });
      }
      seen.add(lb.benchmark_id);

      // 确保排名严格为 1..10
      lb.top10.forEach((entry, idx) => {
        if (entry.rank !== idx + 1) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["leaderboards", i, "top10", idx, "rank"],
            message: `${lb.benchmark_id} 第 ${idx + 1} 行 rank 应为 ${idx + 1}，实际为 ${entry.rank}`,
          });
        }
      });
    }
  });

export type BenchmarksTop10Registry = z.infer<
  typeof BenchmarksTop10RegistrySchema
>;
