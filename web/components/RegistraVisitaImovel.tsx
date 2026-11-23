"use client";

import { useEffect } from "react";

const BOT_UA = /bot|crawler|spider|slurp|scrapy|python|curl\/|wget\/|headless|prerender|phantom|selenium/i;

type Props = {
  imovelId: string;
  hdnImovel?: string;
  cidade?: string;
  estado: string;
  bairro?: string;
};

export default function RegistraVisitaImovel({ imovelId, hdnImovel, cidade, estado, bairro }: Props) {
  useEffect(() => {
    if (BOT_UA.test(navigator.userAgent)) return;

    const key = `visitou_imovel_${imovelId}`;
    const sessao = !sessionStorage.getItem(key);
    if (sessao) sessionStorage.setItem(key, "1");

    fetch("/api/imovel-view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imovelId, hdnImovel, cidade, estado, bairro, sessao }),
    });
  }, [imovelId, hdnImovel, cidade, estado, bairro]);

  return null;
}
