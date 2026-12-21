import { NextResponse } from "next/server";
import { getStore } from "@/lib/db";
import { sendParallelWave } from "@/lib/phone-batch";

export async function POST(request: Request) {
  let ids: number[] | undefined;
  const raw = await request.text();
  if (raw.trim() !== "") {
    try {
      const body = JSON.parse(raw) as { ids?: unknown };
      if (Array.isArray(body.ids)) {
        ids = body.ids.map(Number).filter((id) => Number.isInteger(id) && id > 0);
      }
    } catch {
      return NextResponse.json({ status: "error", code: "invalid_json" }, { status: 400 });
    }
  }

  const wave = await sendParallelWave(getStore(), new Date(), ids);
  if (!wave.ok) {
    const status = wave.code === "busy" ? 409 : 500;
    return NextResponse.json({ status: "error", code: wave.code, message: wave.message }, { status });
  }
  return NextResponse.json({
    status: "ok",
    phones: wave.phones,
    results: wave.results,
    remaining: wave.remaining,
  });
}
