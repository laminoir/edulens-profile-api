import { z } from "zod";

// An extractor returns raw text, exactly as an AI API would. The rule-based one follows
// the same contract, so swapping in a real model changes nothing after this point.
export type Extractor = (note: string) => Promise<string>;

const operation = z.object({
  action: z.enum(["add", "end"]),
  category: z.enum(["skill", "interest", "experience", "goal"]),
  name: z.string().trim().min(1).max(120),
  quote: z.string().trim().min(1),
  reason: z.string().trim().min(1).max(200),
});

const extraction = z.object({
  operations: z.array(operation).max(50),
  // True when the student says a goal changed but does not say which one ended.
  goalChanged: z.boolean(),
});

export type Operation = z.infer<typeof operation>;
export type Extraction = z.infer<typeof extraction>;

export class ExtractionError extends Error {}

const comparable = (s: string) => s.replace(/[‘’]/g, "'").replace(/\s+/g, " ").toLowerCase();

export function parseExtraction(raw: string, note: string): Extraction & { rejected: string[] } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ExtractionError("The extractor did not return valid JSON");
  }

  const result = extraction.safeParse(json);
  if (!result.success) throw new ExtractionError("The extractor returned JSON in an unexpected shape");

  // A matching quote does not prove the meaning is right, but a missing one proves it was invented.
  const source = comparable(note);
  const isSupported = (op: Operation) => source.includes(comparable(op.quote));
  const operations = result.data.operations.filter(isSupported);
  const rejected = result.data.operations.filter((op) => !isSupported(op)).map((op) => op.name);
  // One invented fact should not cost the student the good ones. If all are invented, nothing can be trusted.
  if (rejected.length > 0 && operations.length === 0) {
    throw new ExtractionError("The extractor quoted text that is not in the note");
  }
  return { ...result.data, operations, rejected };
}
