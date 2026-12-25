import Fastify, { type FastifyError, type FastifyReply } from "fastify";
import { z } from "zod";
import type { Db } from "./db.ts";
import type { Extractor } from "./extraction.ts";
import { addNote, getProfile, NoteNotProcessedError } from "./profile.ts";
import { createOrderedQueue } from "./queue.ts";

const MAX_NOTE_LENGTH = 2000;
const EXTRACTION_TIMEOUT_MS = 15_000;

const params = z.object({
  id: z.string().regex(/^[\w-]{1,64}$/, "Student ID may only contain letters, numbers, - and _ (64 characters at most)"),
});
const body = z.object(
  {
    text: z
      .string({ error: "Send a JSON body with a 'text' field containing the note" })
      .trim()
      .min(1, "The note is empty")
      .max(MAX_NOTE_LENGTH, `The note is longer than ${MAX_NOTE_LENGTH} characters`),
  },
  { error: "Send a JSON body with a 'text' field containing the note" },
);

const problem = (code: string, message: string, extra = {}) => ({ error: { code, message, ...extra } });

export function buildApp(db: Db, extract: Extractor, options: { logger?: boolean; extractionTimeoutMs?: number } = {}) {
  const deps = { db, extract, inOrder: createOrderedQueue(), timeoutMs: options.extractionTimeoutMs ?? EXTRACTION_TIMEOUT_MS };
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 64 * 1024,
    // Errors raised before routing, such as a malformed URL, use the same format as the rest.
    frameworkErrors: (error, _request, reply: FastifyReply) => {
      reply.code(error.statusCode ?? 400).send(problem("INVALID_REQUEST", error.message));
    },
  });

  app.post("/students/:id/updates", async (request, reply) => {
    const { id } = params.parse(request.params);
    const { text } = body.parse(request.body);
    const { isNew, extractionMs, ...result } = await addNote(deps, id, text);
    // The note itself is never logged: it is the student's personal data.
    request.log.info({ noteId: result.note.id, extractionMs, changes: result.changes.length }, "note processed");
    return reply.code(isNew ? 201 : 200).send(result);
  });

  app.get("/students/:id/profile", async (request, reply) => {
    const { id } = params.parse(request.params);
    return getProfile(db, id) ?? reply.code(404).send(problem("STUDENT_NOT_FOUND", `No notes have been received for student '${id}'`));
  });

  app.setNotFoundHandler((_request, reply) => reply.code(404).send(problem("ROUTE_NOT_FOUND", "This endpoint does not exist. Use POST /students/:id/updates or GET /students/:id/profile")));

  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(400).send(problem("INVALID_INPUT", error.issues[0]!.message));
    }
    if (error instanceof NoteNotProcessedError) {
      request.log.warn({ noteId: error.noteId, reason: error.message }, "note not processed");
      return reply.code(502).send(
        problem("EXTRACTION_FAILED", `${error.message}. The note was saved and the profile was not changed. Send the same note again to retry.`, { noteId: error.noteId }),
      );
    }
    const status = "statusCode" in error ? (error.statusCode ?? 500) : 500;
    if (status < 500) return reply.code(status).send(problem("INVALID_REQUEST", error.message));
    request.log.error(error);
    return reply.code(500).send(problem("INTERNAL_ERROR", "Something went wrong on our side"));
  });

  return app;
}
