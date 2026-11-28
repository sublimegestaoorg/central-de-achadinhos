import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Central de Achadinhos — ofertas selecionadas" },
      { name: "description", content: "Achadinhos de casa, beleza, tecnologia e moda com preço bom, escolhidos a dedo." },
      { property: "og:title", content: "Central de Achadinhos" },
      { property: "og:description", content: "Achadinhos selecionados com preço bom." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Item = { nome: string; cat: string; preco: number; de: number; emoji: string; loja: string };
const ITENS: Item[] = [
  { nome: "Mini liquidificador portátil USB", cat: "Casa", preco: 39.9, de: 79.9, emoji: "🥤", loja: "Shopee" },
  { nome: "Organizador de gaveta (kit 8 peças)", cat: "Casa", preco: 24.9, de: 49.9, emoji: "🗂️", loja: "Shopee" },
  { nome: "Luminária LED de mesa recarregável", cat: "Casa", preco: 45.0, de: 89.0, emoji: "💡", loja: "Amazon" },
  { nome: "Fone Bluetooth com estojo", cat: "Tecnologia", preco: 59.9, de: 129.9, emoji: "🎧", loja: "Mercado Livre" },
  { nome: "Suporte de celular articulado", cat: "Tecnologia", preco: 19.9, de: 39.9, emoji: "📱", loja: "Shopee" },
  { nome: "Smartwatch esportivo", cat: "Tecnologia", preco: 99.9, de: 199.9, emoji: "⌚", loja: "Amazon" },
  { nome: "Kit pincéis de maquiagem 12 peças", cat: "Beleza", preco: 29.9, de: 69.9, emoji: "💄", loja: "Shopee" },
  { nome: "Escova secadora 3 em 1", cat: "Beleza", preco: 119.9, de: 219.9, emoji: "💇", loja: "Mercado Livre" },
  { nome: "Bolsa transversal minimalista", cat: "Moda", preco: 49.9, de: 99.9, emoji: "👜", loja: "Shein" },
  { nome: "Óculos de sol retrô UV400", cat: "Moda", preco: 22.9, de: 59.9, emoji: "🕶️", loja: "Shopee" },
  { nome: "Garrafa térmica 1L inox", cat: "Casa", preco: 34.9, de: 69.9, emoji: "🧊", loja: "Amazon" },
  { nome: "Tênis casual unissex", cat: "Moda", preco: 89.9, de: 179.9, emoji: "👟", loja: "Mercado Livre" },
];
const CATS = ["Todos", "Casa", "Tecnologia", "Beleza", "Moda"];
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function Index() {
  const [cat, setCat] = useState("Todos");
  const lista = cat === "Todos" ? ITENS : ITENS.filter((i) => i.cat === cat);
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <span className="text-xl font-black tracking-tight">
            CENTRAL DE <span className="text-primary">ACHADINHOS</span>
          </span>
          <a href="#ofertas" className="rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">
            Ver ofertas
          </a>
        </div>
      </header>
      <section className="mx-auto max-w-6xl px-4 py-16 text-center">
        <span className="inline-block -rotate-2 rounded-md bg-secondary px-3 py-1 text-sm font-bold text-secondary-foreground">
          Achados novos toda semana ✨
        </span>
        <h1 className="mt-6 text-5xl font-black leading-tight tracking-tight md:text-7xl">
          Os melhores achadinhos,<br />
          <span className="text-primary">pelo menor preço.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-lg text-muted-foreground">
          A gente garimpa as ofertas da Shopee, Amazon, Mercado Livre e Shein para você só clicar e comprar.
        </p>
      </section>
      <main id="ofertas" className="mx-auto max-w-6xl px-4 pb-20">
        <div className="mb-8 flex flex-wrap gap-2">
          {CATS.map((c) => (
            <button
              key={c}
              onClick={() => setCat(c)}
              className={`rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                cat === c ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {lista.map((i) => (
            <article key={i.nome} className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
              <div className="relative flex aspect-square items-center justify-center bg-muted text-7xl">
                {i.emoji}
                <span className="absolute left-3 top-3 rounded-full bg-primary px-2 py-1 text-xs font-bold text-primary-foreground">
                  -{Math.round((1 - i.preco / i.de) * 100)}%
                </span>
              </div>
              <div className="flex flex-1 flex-col p-4">
                <span className="text-xs font-semibold uppercase text-muted-foreground">{i.loja}</span>
                <h2 className="mt-1 font-bold leading-snug">{i.nome}</h2>
                <div className="mt-auto pt-3">
                  <span className="text-sm text-muted-foreground line-through">{brl(i.de)}</span>
                  <div className="text-2xl font-black text-primary">{brl(i.preco)}</div>
                </div>
                <button className="mt-3 rounded-xl bg-secondary py-2 font-bold text-secondary-foreground hover:opacity-90">
                  Quero esse!
                </button>
              </div>
            </article>
          ))}
        </div>
      </main>
      <footer className="border-t border-border py-8 text-center text-sm text-muted-foreground">
        © Central de Achadinhos — preços sujeitos a alteração nas lojas.
      </footer>
    </div>
  );
}
