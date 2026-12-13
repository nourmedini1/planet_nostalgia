// Opt-in integration probe: real SDK/server, intentionally broken response body.
// No provider keys enter this script. The backend uses its configured .env.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import JazzmineClient from "@jazzmine-ui/sdk";
import { recoverChatStream } from "../.test-runtime/streamRecovery.js";

const base = "http://127.0.0.1:8010/api/v1";
const session = await fetch(base + "/sessions", {method:"POST"});
const cookie = session.headers.get("set-cookie").split(";")[0];
const get = async path => {
  const response = await fetch(base + path, {headers:{Cookie:cookie}});
  assert.ok(response.ok);
  return response.json();
};
const create = await fetch(base + "/conversations", {method:"POST",headers:{Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify({title:"LIVE TEST: forced input stream interruption"})});
const conversation = await create.json();
let rid = "", injected = false;
const sdk = new JazzmineClient(base + "/sdk", {
  autoDiscoverEndpoints:false,retries:0,
  fetchImpl: async (input, init) => {
    const response = await fetch(input,{...init,headers:{...init.headers,Cookie:cookie}});
    if (!String(input).endsWith("/chat/stream")) return response;
    const reader=response.body.getReader();
    const body = new ReadableStream({
      async pull(controller) {
        if (injected) { await reader.cancel(); controller.error(new TypeError("Synthetic input stream interruption")); return; }
        const next = await reader.read();
        if (next.done) {controller.close();return;}
        controller.enqueue(next.value);
        if (new TextDecoder().decode(next.value).includes('"kind": "started"')) injected=true;
      }
    },{highWaterMark:0});
    return new Response(body,{status:response.status,headers:response.headers});
  }
});
let transportError="";
try {
  await sdk.chatStream({conversation_id:conversation.id,message:"I remember two tiny police officers living inside a teenage boy's body. One is a white blood cell and the other is a cold pill. Which cartoon is that?"},{onIntermediate:event=>{if(event.kind==="started")rid=event.run_id;}});
} catch(error) {transportError=error.message;}
assert.ok(injected && transportError);
const recovery=await recoverChatStream(conversation.id,rid,get);
assert.equal(recovery.reconnect,true);
const replay=await fetch(base+"/runs/"+recovery.runId+"/events",{headers:{Cookie:cookie},signal:AbortSignal.timeout(180000)});
const stream=await replay.text();
assert.ok(stream.includes("event: completed"),stream.slice(-1000));
const saved=await get("/conversations/"+conversation.id);
assert.equal(saved.messages.filter(m=>m.role==="user").length,1);
assert.equal(saved.messages.filter(m=>m.role==="assistant").length,1);
const response=saved.messages.find(m=>m.role==="assistant").content;
assert.match(response,/Ozzy|Drix/i);
const report={scope:"Actual Jazzmine SDK and live backend; response-body failure injected after run started, then durable SSE replay",conversation_id:conversation.id,run_id:recovery.runId,transport_error:transportError,recovered:true,message_not_resubmitted:true,correct_show_named:true,response,suggestions:saved.suggestions.map(s=>s.title)};
const reportDir = new URL("../../backend/reports/", import.meta.url);
await mkdir(reportDir, {recursive:true});
await writeFile(new URL("live-stream-recovery.json", reportDir),JSON.stringify(report,null,2));
console.log(JSON.stringify({recovered:true,message_not_resubmitted:true,suggestions:report.suggestions}));
