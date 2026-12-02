// Local receiver for the prediction audit: accepts one POST of JSON from the
// browser pane and writes it to scripts/out/prediction-audit-results-2026-12-02.json.
// Refuses to overwrite. Listens on 127.0.0.1:3199 only, exits after one write.
import http from "http"
import fs from "fs"
import path from "path"

const file = path.join(process.cwd(), "scripts", "out", process.argv[2] ?? "prediction-audit-results-2026-12-02.json")
const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "http://localhost:3100")
  res.setHeader("Access-Control-Allow-Headers", "Content-Type")
  if (req.method === "OPTIONS") return res.end()
  if (req.method !== "POST") { res.statusCode = 405; return res.end() }
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    try {
      JSON.parse(body)
      if (fs.existsSync(file)) { res.statusCode = 409; return res.end("exists") }
      fs.writeFileSync(file, body)
      res.end("written " + body.length)
      console.log("written", file, body.length)
      setTimeout(() => process.exit(0), 200)
    } catch (e) {
      res.statusCode = 400
      res.end(String(e))
    }
  })
})
server.listen(3199, "127.0.0.1", () => console.log("listening 127.0.0.1:3199"))
