import path from "path"
import dotenv from "dotenv"
dotenv.config({ path: "C:/Users/neco9/OneDrive/Desktop/CursorModel/my-app/.env.local", quiet: true })
const WT = "C:/Users/neco9/OneDrive/Desktop/CursorModel/my-app/.claude/worktrees/citation-form-inventory-872322"
;(async () => {
  const { extractArticleReferences } = await import("file:///" + path.join(WT, "lib/legalRag.ts").replace(/\\/g, "/"))
  for (const s of ["352. člen", "352. členu", "čl. 133. i 134.", "člen 10.2", "Član 10.2", "članu 376", "člana 376", "članom 376", "Članom 320", "členu 352", "člena 352"])
    console.log(JSON.stringify(s), "->", JSON.stringify(extractArticleReferences(s)))
})()
