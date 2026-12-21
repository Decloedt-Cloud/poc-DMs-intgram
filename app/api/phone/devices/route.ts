import { NextResponse } from "next/server";
import { getAdbPath, listPhoneConnections } from "@/lib/adb";

/** La liste change quand un téléphone est branché : ne pas figer la réponse au build. */
export async function GET(request: Request) {
  void request.headers.get("user-agent");
  const listed = listPhoneConnections(getAdbPath());
  if (!listed.ok) {
    return NextResponse.json(
      { status: "error", code: listed.check.code, message: listed.check.message, phones: [] },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json(
    {
      status: "ok",
      phones: listed.phones.map((phone) => phone.serial),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
