// Real plugin activation with Cordis/DSH service protocol doubles.
import assert from 'node:assert/strict';
const entry=await import(process.env.QJ_ENTRY_MODULE);
const toolEntry=await import(process.env.QJ_TOOLS_MODULE);
let handler,registeredRoute,modelCalls=0,selectionCalls=0;
// DSH 0.3 exposes no requestRejection; authentication happens in WebServer.
let connection={};
const admittedPeer={};
const tools=new Map();let prompt;
const ctx={get(name){return {
 connection,
 agentDefaultModel:{currentSelection(){selectionCalls++;return {provider:'configured-provider',model:'configured-model'};}},
 llm:{async prepareCall(config){assert.equal(config.provider,'configured-provider');assert.equal(config.model,'configured-model');return {config,async *stream(options){modelCalls++;const {quest,instruction}=JSON.parse(options.messages[0].content[0].text);assert.ok(instruction.includes('PRD'));const plan={summary:'创建 PRD 目标与下一步',question:null,changes:[{op:'add_objective',quest_id:quest.id,title:'完成 PRD',ref:'prd'},{op:'add_step',objective_id:'$prd',title:'和 协作者 同步思路'}]};yield {type:'text-delta',index:0,text:JSON.stringify(plan)};yield {type:'finish',reason:{kind:'stop'}};}};}},
 }[name];},webServer:{register(route){registeredRoute=route;handler=route.handler;return ()=>{};}},effect(fn){fn();},tools:{register(tool){tools.set(tool.name,tool);}},systemPrompt:{getSectionOrder:()=>undefined,section(value){prompt=value;}}};
entry.apply(ctx,{dbPath:':memory:'});toolEntry.apply(ctx,{dbPath:':memory:'});
assert.equal(typeof handler,'function');assert.equal(tools.size,12);assert.equal(prompt.order,3200);assert.ok(prompt.text.includes('$prd'));
assert.equal(registeredRoute.auth,'required');
assert.equal(registeredRoute.kind,'prefix');
assert.equal(registeredRoute.path,'/quest-journal');
async function read(path,expectedStatus=200,headers={},peer=admittedPeer) {
 const res={statusCode:0,setHeader(){},end(text){this.body=JSON.parse(text);}};
 await handler({url:'/quest-journal/'+path,method:'GET',headers},res,peer===null?undefined:peer);
 assert.equal(res.statusCode,expectedStatus,JSON.stringify(res.body));
 return res.body;
}
for(const path of ['state','todos']) await read(path);
// A 0.3 host can admit the request without exposing a connection service here.
connection=undefined;await read('state');
await read('state',403,{},null);
// Retain authentication on 0.2 hosts, where WebServer does not enforce auth.
const legacyHeaders={authorization:'test-legacy-token'};
connection={requestRejection({headers}){assert.equal(headers,legacyHeaders);return 401;}};
for(const path of ['state','todos']) await read(path,401,legacyHeaders,null);
connection={requestRejection:()=>403};await read('state',403,{},null);
connection={requestRejection:()=>null};await read('state',200,{},null);
connection={};
const created=tools.get('quest_create').execute({title:'Integration task'});const id=created.quest.id;
async function route(path,json){const req={url:'/quest-journal/'+path,method:'POST',headers:{'sec-fetch-site':'same-origin'},async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify(json));}};const res={statusCode:0,setHeader(){},end(text){this.body=JSON.parse(text);}};await handler(req,res,admittedPeer);assert.equal(res.statusCode,200,JSON.stringify(res.body));return res.body;}
const p=await route('command/preview',{quest_id:id,request_id:'entry-request',instruction:'正在优化 PRD，下一步和 协作者 同步'});assert.equal(modelCalls,1);assert.equal(selectionCalls,1);
let tree=tools.get('quest_get').execute({quest_id:id});assert.equal(tree.objectives.length,0);
await route('command/apply',{quest_id:id,plan_id:p.id});tree=tools.get('quest_get').execute({quest_id:id});assert.equal(tree.objectives[0].title,'完成 PRD');assert.equal(tree.objectives[0].steps[0].title,'和 协作者 同步思路');
const update=tools.get('quest_update_node').execute({node_type:'objective',node_id:tree.objectives[0].id,priority:'P0'});assert.equal(update.node.priority,'P0');
assert.equal(tools.get('quest_apply_changes').execute({changes:'invalid'}).ok,false);
const task=tools.get('quest_apply_changes').execute({changes:[{op:'create_todo',title:'Agent 待办',request_id:'entry-todo-request'}]}).results[0].node;
assert.equal(tools.get('quest_list_todos').execute()[0].id,task.id);
const deadline=tools.get('quest_update_node').execute({node_type:'quest',node_id:id,due_date:'2026-12-10'});assert.equal(deadline.node.due_date,'2026-12-10');
console.log('Plugin integration passed: actual activation, default model selection, HTTP preview/apply, shared Agent tools and priority.');
