import { eq } from "drizzle-orm";
import { usuarioAtual } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { csvCompras, csvCriancas, listaDaCampanha, resumoCompras } from "@/lib/lista-campanha";

// Planilha da campanha para a equipe separar e comprar as sacolinhas: ?tipo=criancas (todas, com
// nome completo e tamanhos) ou ?tipo=compras (o resumo do que comprar). Tem nome completo: só painel.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await usuarioAtual())) return new Response("Acesso restrito.", { status: 403 });
  const id = Number((await params).id);
  const [campanha] = await getDb().select({ nome: schema.campanhas.nome, slug: schema.campanhas.slug }).from(schema.campanhas).where(eq(schema.campanhas.id, id)).limit(1);
  if (!campanha) return new Response("Não encontrada.", { status: 404 });

  const compras = new URL(req.url).searchParams.get("tipo") === "compras";
  const linhas = await listaDaCampanha(id);
  const corpo = compras ? csvCompras(resumoCompras(linhas)) : csvCriancas(linhas);
  const nome = `${campanha.slug}-${compras ? "lista-de-compras" : "criancas"}.csv`;
  return new Response(corpo, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${nome}"`,
      "cache-control": "private, no-store",
    },
  });
}
