import { parseWorkload } from "@/lib/validation/workload";
import type { WorkloadApiResponse } from "@/lib/types/workload";

// Typed wrapper so every response matches the shared contract.
const respond = (body: WorkloadApiResponse, status = 200) => Response.json(body, { status });

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return respond({ ok: false, fieldErrors: { form: "Request body must be valid JSON" } }, 400);
  }
  const result = parseWorkload(body);
  if (!result.success) return respond({ ok: false, fieldErrors: result.fieldErrors }, 422);
  // Day 2: pass result.data to the cost engine here.
  return respond({ ok: true, workload: result.data });
}
