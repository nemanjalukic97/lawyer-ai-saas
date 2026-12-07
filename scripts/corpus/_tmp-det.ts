import { isUnhedgedBarred, isUnhedgedNotBarred } from "../../lib/predictionLimitation"
for (const s of process.argv.slice(2)) console.log(isUnhedgedBarred(s), isUnhedgedNotBarred(s), JSON.stringify(s))
