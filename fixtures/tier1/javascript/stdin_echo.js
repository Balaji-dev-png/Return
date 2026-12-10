import fs from "node:fs";
const line = fs.readFileSync(0, "utf8").trim();
console.log("ECHO:" + line);
