import fs from "fs"
import { isUnhedgedBarred } from "../../lib/predictionLimitation"
const [file, ...ids] = process.argv.slice(2)
for (const r of JSON.parse(fs.readFileSync(file!, "utf8")).results) {
  if (!ids.includes(`${r.id}#${r.run}#${r.group}`)) continue
  console.log(`== ${r.id}#${r.run} ${r.group}`)
  for (const s of r.content.split("---META---")[0].split(/(?<=[.!?])\s+|\n+/)) if (isUnhedgedBarred(s)) console.log("  B: " + s.slice(0, 300))
}
