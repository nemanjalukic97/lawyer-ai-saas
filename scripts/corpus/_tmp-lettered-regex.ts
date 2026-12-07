/** READ-ONLY. What the citation detector extracts from the forms a lawyer writes for a lettered article. */
import path from "path"
import dotenv from "dotenv"
dotenv.config({ path: path.join(process.env.ENV_DIR ?? process.cwd(), ".env.local"), quiet: true })
async function main() {
  const { extractArticleReferences } = await import("../../lib/legalRag")
  const forms = ["Članak 133.c ZPP", "članka 133.c", "čl. 133.c ZPP", "čl. 133c", "čl. 133.c.", "čl. 133. c", "Članak 230, Zakon", "Član 304a", "Члан 304а", "чл. 304а", "Article 133.c", "čl. 133.", "čl. 133.c i 134"]
  for (const s of forms) console.log(JSON.stringify(s).padEnd(24), JSON.stringify(extractArticleReferences(s)))
}
main()
