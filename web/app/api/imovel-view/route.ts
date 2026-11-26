import { NextRequest, NextResponse } from "next/server";
import { Db } from "mongodb";
import clientPromise from "@/lib/mongodb";

const BOT_UA = /bot|crawler|spider|slurp|scrapy|python|curl\/|wget\/|headless|prerender|phantom|selenium/i;

let indexesCreated = false;

async function ensureIndexes(db: Db) {
  if (indexesCreated) return;
  try {
    const col = db.collection("imovel_views");
    // TTL: auto-delete após 60 dias
    await col.createIndex({ em: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60, background: true });
    await col.createIndex({ imovelId: 1, em: 1 }, { background: true });
    await col.createIndex({ estado: 1, cidade: 1, em: 1 }, { background: true });
    indexesCreated = true;
  } catch {
    // índices já existem ou falha não crítica
  }
}

export async function POST(req: NextRequest) {
  const ua = req.headers.get("user-agent") ?? "";
  if (BOT_UA.test(ua)) return NextResponse.json({ ok: true });

  try {
    const body = await req.json().catch(() => ({})) as {
      imovelId?: string;
      hdnImovel?: string;
      cidade?: string;
      estado?: string;
      bairro?: string;
      sessao?: boolean;
    };

    const { imovelId, hdnImovel, cidade, estado, bairro, sessao } = body;
    if (!imovelId || !estado) return NextResponse.json({ ok: false }, { status: 400 });

    const client = await clientPromise;
    const db = client.db(process.env.MONGODB_DB);

    await ensureIndexes(db);

    // IP temporário para auditoria de bots — remover após análise
    const fwd = req.headers.get("x-forwarded-for");
    const ip = fwd ? fwd.split(",")[0].trim() : (req.headers.get("x-real-ip") ?? null);

    await db.collection("imovel_views").insertOne({
      imovelId,
      hdnImovel: hdnImovel ?? null,
      cidade: cidade ?? null,
      estado,
      bairro: bairro ?? null,
      sessao: sessao === true,
      ip,
      em: new Date(),
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
