import { timingSafeEqual } from "node:crypto";
import { ensureInitialized } from "@/db";
import { cleanupExpiredLinks } from "@/lib/links-service";
import { createRequestLogger } from "@/lib/logger";
import {
  jsonWithRequestId,
  problemResponse,
  resolveRequestId,
} from "@/lib/problem-details";
import type { NextRequest, NextResponse } from "next/server";

function isAuthorizedCron(authHeader: string | null, secret: string): boolean {
  if (!authHeader) return false;
  const prefix = "Bearer ";
  if (!authHeader.startsWith(prefix)) return false;
  const provided = Buffer.from(authHeader.slice(prefix.length).trim(), "utf8");
  const expected = Buffer.from(secret, "utf8");
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const requestId = resolveRequestId(request.headers);
  const log = createRequestLogger(requestId);
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    return problemResponse({
      status: 503,
      title: "Cleanup Disabled",
      detail: "CRON_SECRET is not configured on the server.",
      requestId,
    });
  }

  if (!isAuthorizedCron(request.headers.get("authorization"), cronSecret)) {
    return problemResponse({
      status: 401,
      detail: "Missing or invalid Bearer CRON_SECRET.",
      requestId,
    });
  }

  try {
    const { searchParams } = new URL(request.url);
    const purge = searchParams.get("purge") === "true";
    const db = await ensureInitialized();
    const result = await cleanupExpiredLinks(db, purge);
    return jsonWithRequestId(result, requestId, { status: 200 });
  } catch (err: unknown) {
    log.error({ err }, "[DELETE /api/links/cleanup] Cleanup failed");
    return problemResponse({
      status: 500,
      detail: "Failed to clean up expired links.",
      requestId,
    });
  }
}
