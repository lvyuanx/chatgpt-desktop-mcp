import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const c = new Client({ name: "desktop-check", version: "1" });
await c.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ["dist/index.js"],
  }),
);
try {
  console.log("tools", (await c.listTools()).tools.length);
  for (const spec of process.argv.slice(2)) {
    const [n, a] = JSON.parse(spec);
    const r = await c
      .callTool({ name: "chatgpt_" + n, arguments: a }, undefined, {
        timeout: 90000,
      })
      .catch((e) => {
        throw e;
      });
    console.log(n, r.content[0].text.slice(0, 800));
    if (r.isError) {
      process.exitCode = 1;
      break;
    }
  }
} finally {
  await c.close();
}
