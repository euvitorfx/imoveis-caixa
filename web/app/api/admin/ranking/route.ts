import { NextRequest, NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";

function checkAdmin(req: NextRequest) {
  return req.cookies.get("admin_token")?.value === process.env.ADMIN_SECRET;
}

// GET /api/admin/ranking?dias=30&fonte=views (fonte: "views" | "engajamento")
// fonte=views      → imovel_views (pageviews reais, disponíveis após implementação do tracking)
// fonte=engajamento → eventos_laudo (visualizou_botao — proxy histórico)
export async function GET(req: NextRequest) {
  if (!checkAdmin(req)) return NextResponse.json({ error: "Acesso negado" }, { status: 403 });

  const url = new URL(req.url);
  const dias = parseInt(url.searchParams.get("dias") ?? "30");
  const fonte = url.searchParams.get("fonte") ?? "views";
  const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString();

  const client = await clientPromise;
  const db = client.db(process.env.MONGODB_DB);

  if (fonte === "views") {
    // Fonte principal: imovel_views (pageviews reais)
    const totalViews = await db.collection("imovel_views").countDocuments({ em: { $gte: new Date(desde) } });
    const totalSessoes = await db.collection("imovel_views").countDocuments({ em: { $gte: new Date(desde) }, sessao: true });

    const [cidades, bairros, imoveisMaisVistos] = await Promise.all([
      // Ranking de cidades
      db.collection("imovel_views").aggregate([
        { $match: { em: { $gte: new Date(desde) } } },
        { $group: { _id: { cidade: "$cidade", estado: "$estado" }, views: { $sum: 1 }, sessoes: { $sum: { $cond: ["$sessao", 1, 0] } }, imoveis: { $addToSet: "$imovelId" } } },
        { $project: { _id: 0, cidade: "$_id.cidade", estado: "$_id.estado", views: 1, sessoes: 1, imoveis: { $size: "$imoveis" } } },
        { $sort: { views: -1 } },
        { $limit: 15 },
      ]).toArray(),

      // Ranking de bairros
      db.collection("imovel_views").aggregate([
        { $match: { em: { $gte: new Date(desde) }, bairro: { $ne: null } } },
        { $group: { _id: { bairro: "$bairro", cidade: "$cidade", estado: "$estado" }, views: { $sum: 1 }, sessoes: { $sum: { $cond: ["$sessao", 1, 0] } }, imoveis: { $addToSet: "$imovelId" } } },
        { $project: { _id: 0, bairro: "$_id.bairro", cidade: "$_id.cidade", estado: "$_id.estado", views: 1, sessoes: 1, imoveis: { $size: "$imoveis" } } },
        { $sort: { views: -1 } },
        { $limit: 15 },
      ]).toArray(),

      // Ranking de imóveis
      db.collection("imovel_views").aggregate([
        { $match: { em: { $gte: new Date(desde) } } },
        { $group: { _id: "$imovelId", views: { $sum: 1 }, sessoes: { $sum: { $cond: ["$sessao", 1, 0] } }, hdnImovel: { $first: "$hdnImovel" }, cidade: { $first: "$cidade" }, estado: { $first: "$estado" }, bairro: { $first: "$bairro" } } },
        { $sort: { views: -1 } },
        { $limit: 20 },
        {
          $lookup: {
            from: "imoveis",
            let: { hdn: "$hdnImovel" },
            pipeline: [
              { $match: { $expr: { $eq: ["$hdnImovel", "$$hdn"] } } },
              { $project: { tipo: 1, preco: 1, endereco: 1 } },
            ],
            as: "imovelData",
          },
        },
        {
          $project: {
            _id: 0,
            imovelId: "$_id",
            views: 1,
            sessoes: 1,
            hdnImovel: 1,
            cidade: 1,
            estado: 1,
            bairro: 1,
            tipo: { $ifNull: [{ $arrayElemAt: ["$imovelData.tipo", 0] }, null] },
            preco: { $ifNull: [{ $arrayElemAt: ["$imovelData.preco", 0] }, null] },
            endereco: { $ifNull: [{ $arrayElemAt: ["$imovelData.endereco", 0] }, null] },
          },
        },
      ]).toArray(),
    ]);

    return NextResponse.json({ fonte: "views", periodo: { dias, desde }, totalViews, totalSessoes, cidades, bairros, imoveisMaisVistos });
  }

  // Fonte legada: eventos_laudo (visualizou_botao)
  const totalEventos = await db.collection("eventos_laudo").countDocuments({ tipo: "visualizou_botao", criadoEm: { $gte: desde } });

  const [cidades, bairros, imoveisMaisVistos] = await Promise.all([
    db.collection("eventos_laudo").aggregate([
      { $match: { tipo: "visualizou_botao", criadoEm: { $gte: desde } } },
      { $group: { _id: "$imovelId", views: { $sum: 1 } } },
      {
        $addFields: {
          imovelObjId: {
            $cond: { if: { $regexMatch: { input: "$_id", regex: /^[a-f0-9]{24}$/ } }, then: { $toObjectId: "$_id" }, else: null },
          },
        },
      },
      { $lookup: { from: "imoveis", localField: "imovelObjId", foreignField: "_id", as: "imovel", pipeline: [{ $project: { cidade: 1, estado: 1 } }] } },
      { $group: { _id: { cidade: { $ifNull: [{ $arrayElemAt: ["$imovel.cidade", 0] }, "?"] }, estado: { $ifNull: [{ $arrayElemAt: ["$imovel.estado", 0] }, "?"] } }, views: { $sum: "$views" }, imoveis: { $sum: 1 } } },
      { $sort: { views: -1 } },
      { $limit: 15 },
      { $project: { _id: 0, cidade: "$_id.cidade", estado: "$_id.estado", views: 1, imoveis: 1 } },
    ]).toArray(),

    db.collection("eventos_laudo").aggregate([
      { $match: { tipo: "visualizou_botao", criadoEm: { $gte: desde } } },
      { $group: { _id: "$imovelId", views: { $sum: 1 } } },
      {
        $addFields: {
          imovelObjId: {
            $cond: { if: { $regexMatch: { input: "$_id", regex: /^[a-f0-9]{24}$/ } }, then: { $toObjectId: "$_id" }, else: null },
          },
        },
      },
      { $lookup: { from: "imoveis", localField: "imovelObjId", foreignField: "_id", as: "imovel", pipeline: [{ $project: { cidade: 1, estado: 1, bairro: 1 } }] } },
      { $group: { _id: { bairro: { $ifNull: [{ $arrayElemAt: ["$imovel.bairro", 0] }, null] }, cidade: { $ifNull: [{ $arrayElemAt: ["$imovel.cidade", 0] }, "?"] }, estado: { $ifNull: [{ $arrayElemAt: ["$imovel.estado", 0] }, "?"] } }, views: { $sum: "$views" }, imoveis: { $sum: 1 } } },
      { $match: { "_id.bairro": { $ne: null } } },
      { $sort: { views: -1 } },
      { $limit: 15 },
      { $project: { _id: 0, bairro: "$_id.bairro", cidade: "$_id.cidade", estado: "$_id.estado", views: 1, imoveis: 1 } },
    ]).toArray(),

    db.collection("eventos_laudo").aggregate([
      { $match: { tipo: "visualizou_botao", criadoEm: { $gte: desde } } },
      { $group: { _id: "$imovelId", views: { $sum: 1 } } },
      { $sort: { views: -1 } },
      { $limit: 20 },
      {
        $addFields: {
          imovelObjId: {
            $cond: { if: { $regexMatch: { input: "$_id", regex: /^[a-f0-9]{24}$/ } }, then: { $toObjectId: "$_id" }, else: null },
          },
        },
      },
      { $lookup: { from: "imoveis", localField: "imovelObjId", foreignField: "_id", as: "imovel", pipeline: [{ $project: { cidade: 1, estado: 1, bairro: 1, tipo: 1, preco: 1, hdnImovel: 1, endereco: 1 } }] } },
      {
        $project: {
          _id: 0, imovelId: "$_id", views: 1,
          cidade: { $ifNull: [{ $arrayElemAt: ["$imovel.cidade", 0] }, "?"] },
          estado: { $ifNull: [{ $arrayElemAt: ["$imovel.estado", 0] }, "?"] },
          bairro: { $ifNull: [{ $arrayElemAt: ["$imovel.bairro", 0] }, null] },
          tipo: { $ifNull: [{ $arrayElemAt: ["$imovel.tipo", 0] }, null] },
          preco: { $ifNull: [{ $arrayElemAt: ["$imovel.preco", 0] }, null] },
          hdnImovel: { $ifNull: [{ $arrayElemAt: ["$imovel.hdnImovel", 0] }, null] },
          endereco: { $ifNull: [{ $arrayElemAt: ["$imovel.endereco", 0] }, null] },
        },
      },
    ]).toArray(),
  ]);

  return NextResponse.json({ fonte: "engajamento", periodo: { dias, desde }, totalEventos, cidades, bairros, imoveisMaisVistos });
}
