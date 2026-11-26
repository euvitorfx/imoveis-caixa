import { NextRequest, NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";

// GET /api/admin/ip-stats?dias=1
// Endpoint temporário para auditoria de bots — remover após análise de tráfego
export async function GET(req: NextRequest) {
  if (req.cookies.get("admin_token")?.value !== process.env.ADMIN_SECRET)
    return NextResponse.json({ error: "Acesso negado" }, { status: 403 });

  const dias = parseInt(new URL(req.url).searchParams.get("dias") ?? "1");
  const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);

  const client = await clientPromise;
  const db = client.db(process.env.MONGODB_DB);

  const [porIp, semIp] = await Promise.all([
    // Agrupa por IP: total views, sessões, imóveis únicos, cidades únicas
    db.collection("imovel_views").aggregate([
      { $match: { em: { $gte: desde }, ip: { $ne: null } } },
      {
        $group: {
          _id: "$ip",
          views: { $sum: 1 },
          sessoes: { $sum: { $cond: ["$sessao", 1, 0] } },
          imoveis: { $addToSet: "$imovelId" },
          cidades: { $addToSet: "$cidade" },
          estados: { $addToSet: "$estado" },
          primeiroAcesso: { $min: "$em" },
          ultimoAcesso: { $max: "$em" },
        },
      },
      {
        $project: {
          _id: 0,
          ip: "$_id",
          views: 1,
          sessoes: 1,
          imoveis: { $size: "$imoveis" },
          cidades: { $size: "$cidades" },
          estados: { $size: "$estados" },
          taxaSessao: {
            $cond: [
              { $eq: ["$views", 0] }, 0,
              { $divide: ["$sessoes", "$views"] },
            ],
          },
          primeiroAcesso: 1,
          ultimoAcesso: 1,
        },
      },
      { $sort: { views: -1 } },
      { $limit: 50 },
    ]).toArray(),

    // Conta views sem IP registrado (antes do logging ser ativado)
    db.collection("imovel_views").countDocuments({ em: { $gte: desde }, ip: null }),
  ]);

  const totalViews = await db.collection("imovel_views").countDocuments({ em: { $gte: desde } });
  const totalComIp = porIp.reduce((s: number, r: { views: number }) => s + r.views, 0);

  return NextResponse.json({
    periodo: { dias, desde },
    totalViews,
    totalComIp,
    semIp,
    porIp,
  });
}
