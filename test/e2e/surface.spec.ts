import { test, expect } from "@playwright/test";
import type { Page, WebSocketRoute } from "@playwright/test";
import type { GameEvent, LegalAction, PlayerState, StateMessage } from "../../src/types.ts";

const me = "p0";
const names = ["青砚", "小满", "椿", "长月", "望月", "七海", "文", "这是一个刚好二十个字的非常长的中文玩家名"];
const roles = ["reimu", "cirno", "marisa", "nue", "yukari", "sakuya", "youmu", "sanae"];
const hand = ["a1","a2","b1","b2","b2","a3","c1","c2","c3","d1","d2","d3"].map(id => ({ id:`kleinji_${id}`, text:id }));
const deck = { remaining:16,discard:1,discard_visible:true };
const field = ["kleinji","moriya","hakurei","eientei","human_village","magic_forest"];
const placeNames = ["命莲寺","守矢神社","博丽神社","永远亭","人类村落","魔法之森"];
const move = { type:"move",mode:"dice" };
function position(count: number, full = false): StateMessage {
  const players: PlayerState[] = names.slice(0,count).map((name,seat) => ({
    id:`p${seat}`, name, seat, slot:full ? 0 : seat % 6, damage:seat, alive:true, is_judge:false,
    equipment: full && !seat ? ["hakurei_pendulum","hakurei_gungnir","hakurei_pocket_watch"] : [],
    ...(!seat && full ? {attack_immune_until_move:true}:{}),
    ...((full && seat % 2 === 0) || (!full && seat === 1) ? {
      role:{id:roles[seat]!,name:roles[seat]!,camp:"jiki"},hp:12,revealed:true,
    } : {role:null,revealed:false}),
  }));
  return {type:"state",seq:1,pending:null,legal_actions:[move],private:{
    role_card:{id:"reimu",name:"博丽灵梦",hp:12,win_condition:"",camp:"jiki",revealed:full},
    abilities:[{id:"reimu_dream_seal",usable:false,used:false},{id:"reimu_dream_seal_flash",usable:false,used:false}],
    hand:full ? hand : [],klein_memory:full ? hand.slice(0,3).map(({id,text},i)=>({seq:i+1,card_id:id,text,direction:"received",held:false})) : [],
  },state:{players,turn:{player:me,step:"move",extra_turns:0},round:2,phase:"running",mode:"basic",result:null,
    decks:{hakurei:deck,moriya:deck,kleinji:{...deck,discard_visible:false}},
    board:{ranges:[[1,0],[3,2],[5,4]],places:field.map((place,slot)=>({place,slot,name:placeNames[slot]!,numbers:[[2,3],[8],[6],[9],[4,5],[10]][slot]!,players:players.filter(p=>p.slot===slot).map(p=>p.id)}))},
  }};
}

async function mount(page: Page, view: StateMessage) {
  const room = {room_id:"r-shared",game_id:"g-field",name:"绯夜",phase:"running",host_player_id:me,max_players:view.state.players.length,
    players:view.state.players.map(p=>({player_id:p.id,seat:p.seat,name:p.name,ready:true,online:true})),ruleset:{mode:"basic",abilities:true}};
  let channel: WebSocketRoute;
  const requests: {action:LegalAction;request_id:string}[] = [];
  await page.route("**/rooms/r-shared/state?**",r=>r.fulfill({json:{ok:true,data:{room,...view}}}));
  await page.routeWebSocket("**/api/v1/ws", socket=>{
    channel=socket;
    socket.onMessage(raw=>{
      const message=JSON.parse(raw.toString());
      if(message.type==="auth") socket.send(JSON.stringify({type:"welcome",player_id:me}));
      if(message.type==="action") requests.push(message);
    });
  });
  await page.addInitScript(()=>{
    sessionStorage.setItem("touranki.session",JSON.stringify({player_id:"p0",name:"青砚",token:"test"}));
    sessionStorage.setItem("touranki.room",JSON.stringify("r-shared"));
  });
  await page.goto("/");
  await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy","false");
  return {requests, emit:(data:object)=>channel.send(JSON.stringify(data))};
}

const sizes = [[320,480],[320,568],[360,640],[390,844],[430,932],[768,1024],[568,320],[667,375],[740,360],[844,390],[932,430],[959,600],[960,600],[1024,600],[1100,700],[1101,700],[1366,768],[1440,900]] as const;
for (const count of [3,5,8]) test(`${count} 人场域：切边、骰具、六地与三堆均在可点击视口`,async ({page},info)=>{
  const view = position(count,count === 8);
  const {requests,emit}=await mount(page,view);
  await expect(page.locator(".player-seal")).toHaveCount(count);
  await expect(page.locator(".player-piece")).toHaveCount(count);
  if (count===8) {
    await expect(page.locator(".hand-card")).toHaveCount(12);
    await expect(page.locator(".private-strip .equip-card")).toHaveCount(3);
  }
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    // visualViewport fires its resize event at the next rendering opportunity.
    await page.waitForFunction(() => document.querySelector(".app")?.clientHeight === innerHeight);
    const issues=await page.evaluate(async()=>{
      await document.fonts.ready;
      const errors:string[]=[];
      for(const node of document.querySelectorAll<HTMLElement>(".deck, .player-seal, .place-card, .dice-tray, .tool-trigger, .hand-zone-handle")){
        const r=node.getBoundingClientRect();
        const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        if(!node.contains(hit) || !r.height || r.x<-.5 || r.y<-.5 || r.right>innerWidth+.5 || r.bottom>innerHeight+.5)
          errors.push(`${node.className||node.ariaLabel} hit=${hit?.className} ${[r.x,r.y,r.right,r.bottom].map(Math.round)}`);
      }
      for(const node of document.querySelectorAll<HTMLElement>(".round,.player-dock .player-card-media")){
        const r=node.getBoundingClientRect();
        const css=getComputedStyle(node);
        const cut=.4;
        const title = node.matches(".round");
        // Use the first inset on the title's long edge, not its short lower bevel.
        const px=css.clipPath.match(/\d+(?:\.\d+)?px/g)?.map(parseFloat).filter(v=>v>0)??[];
        const edges=title ? px.slice(0,1) : px;
        const expected=r.height*(title ? .94 : 1)*cut;
        if(edges.length!==(title?1:2) || edges.some(v=>Math.abs(expected-v)>.1)) errors.push(`${css.clipPath} expected=${expected}`);
      }
      if(document.documentElement.scrollHeight>innerHeight || document.documentElement.scrollWidth>innerWidth)errors.push("page overflow");
      return errors;
    });
    expect(issues,`${width}×${height}`).toEqual([]);
    if(process.env.TOURANKI_SHOTS && [320,390,568,844,1366].includes(width)) {
      await page.locator(".table-layout img:visible").evaluateAll(images=>Promise.all(images.map(image=>(image as HTMLImageElement).decode())));
      await page.screenshot({path:info.outputPath(`table-${count}-${width}x${height}.png`)});
    }
  }
  const seat=page.locator('.player-panel[data-player-id="p2"] .player-seal');
  const avatar=seat.locator(".player-card-media");
  const original=await avatar.boundingBox();
  const next=position(count,count===8);
  next.state.players[2]={...next.state.players[2]!,revealed:true,hp:12,role:{id:"marisa",name:"雾雨魔理沙",camp:"jiki"}};
  emit({...next,seq:2});
  await expect(avatar.locator("img")).toHaveAttribute("src","/portraits/marisa.webp");
  expect(await avatar.boundingBox()).toEqual(original);
  expect(requests).toHaveLength(0);
});

async function resizeTable(page: Page, width: number, height: number) {
  await page.setViewportSize({width,height});
  await page.waitForFunction(() => document.querySelector(".app")?.clientHeight === innerHeight);
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

function frames(page: Page, selector: string) {
  return page.locator(selector).evaluateAll(elements => elements.map(element => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x,y,width,height];
  }));
}

test("回合开始和回合结束带追加标记时，题签、七席和工具不移位",async({page},info)=>{
  const view=position(8,true);
  const {emit,requests}=await mount(page,view);
  const header=()=>frames(page,".round, .round .brand, .table-status, .player-dock .player-seal, .tool-trigger");
  const change=(step:string, extra:boolean) => emit({...view,seq:++view.seq,legal_actions:[],state:{...view.state,
    turn:{player:me,step,extra_turns:extra ? 1 : 0,extra_turn_queue:extra ? ["p2"] : []}}});
  for(const [width,height] of sizes) {
    await resizeTable(page,width,height);
    const before=await header();
    for(const step of ["turn_start","turn_end"]) {
      change(step,true);
      await expect(page.locator(".status-phase")).toHaveText(step==="turn_start"?"回合开始":"回合结束");
      await expect(page.locator(".table-status small")).toHaveText("追加");
      expect(await header(),`${width}×${height}: ${step}`).toEqual(before);
      const visible=await page.locator(".table-status").evaluate(button=>
        [...button.querySelectorAll(".status-round,.status-phase,small")].every(el=>{
          const r=el.getBoundingClientRect();
          return button.contains(document.elementFromPoint(r.right-1,r.bottom-1));
        }));
      expect(visible,`${width}×${height}: 阶段文字不能被斜边裁掉`).toBe(true);
    }
    if(process.env.TOURANKI_SHOTS && [320,390,568,844,1366].includes(width))
      await page.locator(".masthead").screenshot({path:info.outputPath(`extra-${width}.png`),animations:"disabled"});
    change("attack",false);
    await expect(page.locator(".table-status small")).toHaveCount(0);
    expect(await header()).toEqual(before);
  }
  expect(requests).toHaveLength(0);
});

function atPlace(view: StateMessage, place: string) {
  const {players,board,turn}=view.state;
  const here=board.places.find(p=>p.place===place)!;
  players[0]!.slot=here.slot;
  turn.step="area";
  for (const p of board.places) p.players=players.filter(player=>player.slot===p.slot).map(player=>player.id);
}

test("人村三堆、单堆和抽牌询问：印记留在牌背内，悬签不遮牌，手牌及弃牌不挪动",async({page},info)=>{
  await page.emulateMedia({reducedMotion:"reduce"});
  const view=position(8,true);
  atPlace(view,"human_village");
  const pass={type:"pass"};
  view.legal_actions=[pass];
  const {emit,requests}=await mount(page,view);
  const all=["hakurei","moriya","kleinji"].map(deck=>({type:"area",place:"human_village",deck}));
  const geometry=()=>frames(page,".deck,.deck .card-back-art,.deck-name,.discard-pile,.hand-card");
  const deck=page.locator(".deck-moriya");
  const marks=page.locator(".deck .action-mark");
  for(const [width,height] of sizes) {
    await resizeTable(page,width,height);
    const before=await geometry();
    emit({...view,seq:++view.seq,legal_actions:[pass,...all]});
    await expect(marks).toHaveCount(3);
    const fits=await marks.evaluateAll(stamps=>stamps.every(stamp=>{
      const card=stamp.parentElement!.querySelector(".card-back-art")!.getBoundingClientRect();
      const label=stamp.querySelector("span")!.getBoundingClientRect();
      const cue=stamp.getBoundingClientRect();
      return card.width>=24 && [label,cue].every(r=>r.left>=card.left-.1 && r.right<=card.right+.1 &&
        r.top>=card.top-.1 && r.bottom<=card.bottom+.1);
    }));
    expect(fits,`${width}×${height}: 抽牌提示越过牌背`).toBe(true);
    if(process.env.TOURANKI_SHOTS && [320,390,568,844,1366].includes(width))
      await page.screenshot({path:info.outputPath(`village-${width}.png`),animations:"disabled"});
    await deck.hover();
    const tip=page.getByRole("tooltip");
    await expect(tip).toBeVisible();
    const box=(await tip.boundingBox())!;
    expect(box.y+box.height).toBeLessThanOrEqual((await deck.boundingBox())!.y);
    expect(await geometry(),`${width}×${height}: 抽牌悬停`).toEqual(before);
    await page.mouse.move(1,1);
    emit({...view,seq:++view.seq,legal_actions:[pass,all[1]]});
    await expect(marks).toHaveCount(1);
    expect(await geometry()).toEqual(before);
    emit({...view,seq:++view.seq});
    await expect(marks).toHaveCount(0);
  }
  const draw={type:"respond",prompt_id:"pick-deck",value:"moriya",extension:0};
  emit({...view,seq:++view.seq,pending:{player:me,prompt_id:draw.prompt_id,kind:"choose_deck",text:"选择牌堆",
    options:[{label:"守矢",value:draw.value}],allow_pass:false},legal_actions:[draw]});
  await expect(marks).toHaveCount(1);
  await deck.click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([draw]);
});

test("魔法之森只列可夺取的装备，区分同名持有人、撤权、无装备与放弃",async({page},info)=>{
  const view=position(5);
  atPlace(view,"magic_forest");
  const pendulum="hakurei_pendulum",gungnir="hakurei_gungnir";
  view.state.players[0]!.equipment=[pendulum];
  view.state.players[1]!.equipment=[pendulum,"hakurei_pocket_watch"];
  view.state.players[2]!.equipment=[gungnir];
  const decline={type:"area",place:"magic_forest"}, pass={type:"pass"};
  const take={...decline,card:pendulum,extra:{source:0}},other={...decline,card:gungnir};
  view.legal_actions=[decline,take,other,pass];
  const {requests,emit}=await mount(page,view);
  const row=page.getByRole("group",{name:"可选装备"});
  const first=row.getByRole("button",{name:/小满.*灵摆/});
  await expect(row.getByRole("button")).toHaveCount(2);
  await expect(page.locator(".table-focus")).toContainText("选择一件装备夺取");
  await expect(page.locator(".seat-equipment .is-draggable")).toHaveCount(2);
  await expect(page.locator(".private-strip .is-draggable")).toHaveCount(0);
  await expect(row.getByRole("button",{name:/椿.*冈格尼尔/})).toBeVisible();
  const skip=page.getByRole("button",{name:"跳过场所行动"});
  for(const [width,height] of [[1366,768],[844,390],[390,844],[568,320],[320,480]] as const) {
    await resizeTable(page,width,height);
    for(const control of [first,skip]) {
      expect(await control.evaluate(button=>{
        const r=button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),`${width}×${height}: 装备和跳过均可触及`).toBe(true);
    }
    if(process.env.TOURANKI_SHOTS) await page.screenshot({path:info.outputPath(`forest-${width}.png`),animations:"disabled"});
  }
  emit({...view,legal_actions:[decline,pass]});
  await expect(row).toHaveCount(0);
  await expect(page.locator(".table-focus")).toContainText("没有可夺取的装备");
  await expect(page.locator(".seat-equipment .is-draggable")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"不夺取装备"})).toBeVisible();
  expect(requests).toHaveLength(0);
  emit({...view,legal_actions:[decline,take,pass]});
  await expect(row.getByRole("button")).toHaveCount(1);
  await first.press("Enter");
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([take]);
  emit({...view,seq:2,legal_actions:[decline,pass]});
  await page.getByRole("button",{name:"不夺取装备"}).click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([take,decline]);
});

test("卡牌效果的原持有人不是装备持有人；战利品可指向已退场的同名装备",async({page})=>{
  const view=position(4);
  const card="hakurei_pendulum";
  view.state.players[2]!.equipment=[card];
  const answer={type:"respond",prompt_id:"treasure",value:card,extra:{keep:1}};
  view.pending={player:me,prompt_id:answer.prompt_id,kind:"choose_equipment",text:"选择场上的一件装备据为己有",
    options:[{label:"灵摆",value:card},{label:"未授权",value:"hakurei_gungnir"}],allow_pass:false,
    context:{owner:me,reason:"card_effect"}};
  view.legal_actions=[answer];
  const {requests,emit}=await mount(page,view);
  const row=page.getByRole("group",{name:"可选装备"});
  await expect(row.getByRole("button")).toHaveCount(1);
  const option=row.getByRole("button",{name:/椿.*灵摆/});
  await option.hover();
  await expect(page.getByRole("tooltip")).toContainText("灵摆");
  expect(requests).toHaveLength(0);
  await option.click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([answer]);
  const loot={...answer,prompt_id:"loot",extra:{keep:2}};
  view.state.players[1]!.equipment=[card];
  view.state.players[1]!.alive=false;
  emit({...view,seq:2,legal_actions:[loot],pending:{...view.pending,prompt_id:loot.prompt_id,text:"选择一件战利品",context:{player:"p1"}}});
  await expect(row.getByRole("button",{name:/小满.*灵摆/})).toBeVisible();
  const source=page.locator('[data-player-id="p1"] .seat-equipment .is-draggable');
  await expect(page.locator(".seat-equipment .is-draggable")).toHaveCount(1);
  await source.dragTo(page.locator(".player-panel.is-me .player-seal"));
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([answer,loot]);
});

test("行动标记不挤动名号和数值，公开入口在阴影立绘上方可点击", async({page}) => {
  const view = position(5);
  const reveal = {type:"reveal"};
  const {requests,emit} = await mount(page,{...view,legal_actions:[move,reveal]});
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const other = page.locator('.player-panel[data-player-id="p2"]');
  const copy = other.locator(".seat-copy");
  const before = await copy.boundingBox();
  const image = page.locator(".hud-character .is-bust img");
  await expect(image).toHaveCSS("filter",/brightness\(0\./);
  const rect = await image.boundingBox();
  await page.getByRole("button",{name:"公开身份",exact:true}).click();
  await expect.poll(()=> requests[0]?.action).toEqual(reveal);
  view.state.players[0] = {...view.state.players[0]!,revealed:true,role:{id:"reimu",name:"博丽灵梦",camp:"jiki"}};
  emit({...view,seq:2,legal_actions:[],state:{...view.state,turn:{...view.state.turn,player:"p2"}}});
  await expect(other.locator(".turn-mark")).toHaveText("行动中");
  expect(await copy.boundingBox()).toEqual(before);
  await expect(image).toHaveCSS("filter","none");
  expect(await image.boundingBox()).toEqual(rect);
  await expect(page.locator(".hud-reveal")).toHaveCount(0);
});

test("四面骰的六条棱等长，顶点在水平底面的正中上方", async ({page}) => {
  await mount(page,position(3));
  for (const [width,height] of [[1366,850],[390,844],[844,390]] as const) {
    await page.setViewportSize({width,height});
    const shape = await page.locator(".die-model-d4 .die-body").evaluate(body => {
      // Inspect the four rendered triangles, not just an idealised mesh from a helper.
      const distance = (a: DOMPoint, b: DOMPoint) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);
      const corners: DOMPoint[] = [];
      const view = new DOMMatrix(getComputedStyle(body).transform);
      const faces: DOMMatrix[] = [];
      const edge = parseFloat(getComputedStyle(body).width);
      for (const face of body.children) {
        const style = getComputedStyle(face);
        const transform = new DOMMatrix(style.transform);
        faces.push(view.multiply(transform));
        const origin = style.transformOrigin.split(" ").map(parseFloat);
        const w = parseFloat(style.width), h = parseFloat(style.height);
        for (const [x,y] of [[w/2,0],[0,h],[w,h]] as const) {
          const vertex = transform.transformPoint(new DOMPoint(x-origin[0]!,y-origin[1]!));
          if (!corners.some(other => distance(vertex,other)<.08)) corners.push(vertex);
        }
      }
      const [tip,...base] = corners.sort((a,b) => a.y-b.y);
      const centerX = base.reduce((sum,v) => sum + view.transformPoint(v).x, 0) / base.length;
      return {
        edges: corners.flatMap((a,i) => corners.slice(i+1).map(b => distance(a,b)/edge)),
        height: (base[0]!.y-tip!.y)/edge,
        level: Math.max(...base.map(v=>v.y))-Math.min(...base.map(v=>v.y)),
        apexOffset: Math.hypot(tip!.x,tip!.z),
        visibleOffset: Math.abs(view.transformPoint(tip!).x-centerX),
        // A face's projected area scales with the z component of its unit normal.
        front: faces[0]!.m33,
        sides: faces.slice(1).filter(m => m.m33>0).map(m => ({area:m.m33, right:m.m31>0})),
      };
    });
    expect(shape.edges).toHaveLength(6);
    for (const length of shape.edges) expect(length).toBeCloseTo(1,2);
    expect(shape.height).toBeCloseTo(Math.sqrt(2/3),2);
    expect(Math.max(shape.level,shape.apexOffset,shape.visibleOffset)).toBeLessThan(.08);
    expect(shape.front).toBeGreaterThan(.75);
    expect(shape.sides).toHaveLength(1);
    expect(shape.sides[0]!.right).toBe(true);
    expect(shape.sides[0]!.area).toBeLessThan(shape.front / 2);
  }
});

test("悬签随实际卡面定位，六处场景等幅，骰子小字不随悬停变色", async({page}) => {
  await mount(page,position(3));
  const hint = page.locator(".dice-tray small");
  const color = await hint.evaluate(node => getComputedStyle(node).color);
  await page.locator(".dice-tray").hover();
  await expect(hint).toHaveCSS("color",color);
  let sceneSize;
  for (const host of await page.locator(".place-card,.hud-character .player-seal,.deck").all()) {
    await host.hover();
    const tip = page.getByRole("tooltip");
    await expect(tip).toHaveCSS("opacity","1");
    await expect(tip).toHaveCSS("font-family", /Touranki/);
    const gap = await host.evaluate(node => {
      const a = (node.querySelector(".player-card-media,.card-back-art") ?? node).getBoundingClientRect();
      const b = document.querySelector('[role="tooltip"]')!.getBoundingClientRect();
      return Math.max(a.left-b.right,b.left-a.right,a.top-b.bottom,b.top-a.bottom);
    });
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(14);
    if (await host.evaluate(node => node.matches(".place-card"))) {
      const size = await tip.locator(".tip-art img").evaluate(node => [node.clientWidth,node.clientHeight]);
      sceneSize ??= size;
      expect(size).toEqual(sceneSize);
    }
  }
  await page.mouse.move(0,0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});

test("灵摆候选、相邻与全体攻击按最新授权原样提交",async ({page})=>{
  const view=position(3);
  const rolls=[{slot:0,d4:1,d6:1},{slot:2,d4:4,d6:2}];
  const options=rolls.map(({slot},i)=>({value:slot,label:`候选 ${i+1}`}));
  const choices=options.map(({value},index)=>({type:"respond",prompt_id:"choice",value,extra:{index}}));
  const {requests,emit}=await mount(page,{...view,pending:{player:me,prompt_id:"choice",kind:"choose_place",text:"选择落点",context:{move_rolls:rolls},allow_pass:false,options},legal_actions:choices});
  await expect(page.locator(".place-card.is-targetable")).toHaveCount(2);
  await expect(page.locator(".move-candidates")).toHaveText(/1 \+ 1 → 命莲寺.*4 \+ 2 → 博丽神社/);
  await page.locator('.board-place[data-slot="0"] .place-card').press("Enter");
  await expect.poll(()=>requests[0]?.action).toEqual(choices[0]);
  const adjacent=[1,4].map(slot=>({type:"move",mode:"adjacent",slot}));
  emit({...view,seq:2,legal_actions:adjacent});
  await expect(page.locator(".place-card.is-targetable")).toHaveCount(2);
  await page.locator(".is-me .player-seal").press("Space");
  await page.locator(".place-human_village").press("Enter");
  await expect.poll(()=>requests[1]?.action).toEqual(adjacent[1]);
  const single={type:"attack",targets:["p2"]};
  const all={...single,attack_all:true};
  emit({...view,seq:3,legal_actions:[single],state:{...view.state,turn:{...view.state.turn,step:"attack"}}});
  await expect(page.locator(".attack-phase-notice")).toBeVisible();
  await expect(page.locator(".player-dock .is-targetable")).toHaveAttribute("data-player-id","p2");
  await expect(page.locator(".player-piece.is-targetable")).toHaveAttribute("data-player-id","p2");
  await expect(page.getByRole("group",{name:"攻击目标"}).getByRole("button")).toHaveAccessibleName("攻击 3 号 椿");
  await expect(page.getByText(/全体攻击/)).toHaveCount(0);
  emit({...view,seq:3,legal_actions:[single,all]});
  await page.getByRole("button",{name:/全体攻击/}).click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([choices[0],adjacent[1],all]);
});

function spellTable(role: string, abilities: string[], actions: LegalAction[]) {
  const view = position(3);
  view.private!.role_card = { ...view.private!.role_card!, id:role, name:role, revealed:true };
  view.private!.abilities = abilities.map(id => ({ id, usable:true, used:false }));
  Object.assign(view.state.players[0]!, { role:view.private!.role_card, revealed:true });
  view.legal_actions = actions;
  return view;
}

test("永恒的温柔：区分同一人的伤害与两件装备，改选、取消及同序撤权均不提交", async ({page},info) => {
  const ability="sakuya_eternal_meek";
  const cast=(params:Record<string,string>)=>({type:"ability",ability,params,extra:{retained:true}});
  const take=cast({target:"p1",option:"equipment",card:"hakurei_pendulum"});
  const actions=[take,cast({target:"p1",option:"damage"}),cast({target:"p2",option:"damage"}),
    cast({target:"p1",option:"equipment",card:"hakurei_gungnir"})];
  const view=spellTable("sakuya",[ability],[move,...actions]);
  view.state.players[1]!.equipment=["hakurei_pendulum","hakurei_gungnir"];
  const {requests,emit}=await mount(page,view);
  const skill=page.getByRole("button",{name:/永恒的温柔.*选人/});
  const seats=page.getByRole("region",{name:"选择玩家"});
  const dialog=page.getByRole("dialog",{name:/永恒的温柔/});
  await skill.click();
  await expect(seats).toBeVisible();
  await expect(page.locator(".dice-tray")).not.toBeVisible();
  if(process.env.TOURANKI_SHOTS) await page.screenshot({path:info.outputPath("spell-aim.png")});
  await seats.getByRole("button",{name:/小满/}).click();
  await expect(dialog).toContainText("小满");
  await expect(dialog.getByRole("button",{name:/掷四面骰/})).toBeVisible();
  await expect(dialog.getByRole("button",{name:/获得装备.*冈格尼尔/})).toBeVisible();
  await expect(dialog).not.toContainText(/行动\s*\d|equipment|p1/);
  if(process.env.TOURANKI_SHOTS) await page.screenshot({path:info.outputPath("spell-equipment.png"),animations:"disabled"});
  await dialog.getByRole("button",{name:"重选玩家"}).click();
  await seats.getByRole("button",{name:/椿/}).press("Enter");
  await expect(dialog).toContainText("椿");
  await expect(dialog.getByRole("button",{name:/获得装备/})).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const avatar=page.locator('.player-panel[data-player-id="p1"] .player-seal');
  await skill.dragTo(avatar);
  await expect(dialog).toContainText("灵摆");
  emit({...view,legal_actions:[move]});
  await expect(dialog).toHaveCount(0);
  await expect(skill).toHaveCount(0);
  expect(requests).toEqual([]);
  emit({...view,seq:2});
  await skill.press("Space");
  await avatar.press("Enter");
  await dialog.getByRole("button",{name:/获得装备.*灵摆/}).click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([take]);
});

test("源三位赖政之弓：唯一目标仍须点选；窄屏以实际伤害和回复按钮选择效果",async({page},info)=>{
  await page.setViewportSize({width:390,height:844});
  const ability="nue_ryuuji_bow";
  const actions=["damage","heal"].map(option=>({type:"ability",ability,params:{option,target:"p2"},proof:option}));
  const {requests}=await mount(page,spellTable("nue",["nue_unknown_seed",ability],actions));
  const skill=page.locator(`[data-ability=${ability}]`);
  await skill.click();
  await expect(page.locator(".player-dock .is-targetable")).toHaveAttribute("data-player-id","p2");
  await page.getByRole("button",{name:"收回符卡"}).click();
  await expect(page.locator(".spell-aim")).toHaveCount(0);
  await skill.click();
  await page.locator('.player-piece[data-player-id="p2"]').click();
  const dialog=page.getByRole("dialog",{name:/源三位赖政之弓/});
  await expect(dialog).toContainText("椿");
  const heal=dialog.getByRole("button",{name:"回复 1 点伤害"});
  for(const [width,height] of [[390,844],[320,480],[568,320]] as const){
    await page.setViewportSize({width,height});
    await expect(heal).toBeInViewport({ratio:1});
    await expect(dialog.getByRole("button",{name:"造成 1 点伤害"})).toBeInViewport({ratio:1});
    if(process.env.TOURANKI_SHOTS) await page.screenshot({path:info.outputPath(`spell-heal-${width}.png`),animations:"disabled"});
  }
  expect(requests).toEqual([]);
  await heal.press("Enter");
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([actions[1]]);
});

test("千兆耀斑在场上选地，含零号位；核反应可预览取消，原始动作各发一次",async({page},info)=>{
  const area="utsuho_mega_flare", burst="utsuho_nuclear_rampage";
  const actions=[{type:"ability",ability:burst,origin:27},...[0,4].map(slot=>({type:"ability",ability:area,params:{slot:String(slot)}}))];
  const view=spellTable("utsuho",[area,burst],[move,...actions]);
  const {requests,emit}=await mount(page,view);
  const direct=page.locator(`[data-ability=${burst}]`);
  await direct.click();
  const dialog=page.getByRole("dialog");
  await expect(dialog).toContainText("投掷两枚骰子");
  await dialog.getByRole("button",{name:"取消发动"}).click();
  await page.locator(`[data-ability=${area}]`).press("Enter");
  await expect(page.locator(".place-card.is-targetable")).toHaveCount(2);
  await expect(page.locator(".place-kleinji")).toContainText("施术");
  await page.locator(".place-kleinji").press("Enter");
  await expect(dialog).toContainText("命莲寺");
  await expect(dialog).toContainText("1 人在场");
  expect(requests).toEqual([]);
  if(process.env.TOURANKI_SHOTS) await page.screenshot({path:info.outputPath("spell-place.png"),animations:"disabled"});
  await dialog.getByRole("button",{name:/场所内每人/}).click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([actions[1]]);
  emit({...view,seq:2,legal_actions:[actions[0]]});
  await direct.click();
  await dialog.getByRole("button",{name:"投掷两枚骰子"}).click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([actions[1],actions[0]]);
});

test("技能反应把发动与拒绝并排放到桌心，未公开且不可主动发动也能响应", async({page}, info)=>{
  const ability="cirno_freeze_atmosphere";
  const view=position(3);
  view.private!.abilities=[{id:ability,usable:false,used:false}];
  view.private!.role_card={...view.private!.role_card!,id:"cirno",name:"琪露诺"};
  view.state.players[0]!.damage=9;
  view.pending={kind:"yes_no",context:{ability},prompt_id:"ice",player:me,text:"是否公开身份并将伤害值归零？",
    options:[{value:true,label:"使用"},{value:false,label:"不使用"}],allow_pass:true};
  view.legal_actions=[true,false].map(value=>({type:"respond",value,prompt_id:"ice",extra:43}));
  const {requests}=await mount(page,view);
  const center=page.locator(".table-focus");
  await expect(center).toContainText("急冻大气");
  for(const [width,height] of [[1366,850],[320,480],[844,390]] as const){
    await page.setViewportSize({width,height});
    await expect(center.getByRole("button",{name:"发动",exact:true})).toBeInViewport({ratio:1});
    await expect(center.getByRole("button",{name:"不使用"})).toBeInViewport({ratio:1});
    if(process.env.TOURANKI_SHOTS) await page.screenshot({path:info.outputPath(`spell-reaction-${width}.png`)});
  }
  await center.getByRole("button",{name:"发动",exact:true}).click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([view.legal_actions[0]]);
});

test("暗置鵺先公开，亮牌后只显示当前获准的恨弓效果",async({page})=>{
  const ability="nue_ryuuji_bow";
  const cast={type:"ability",ability,params:{target:"p1"},extra:17};
  const open=spellTable("nue",[ability],[cast]);
  const hidden=position(3);
  hidden.private!.role_card={...open.private!.role_card!,revealed:false};
  hidden.private!.abilities=[{id:ability,usable:false,used:false}];
  hidden.legal_actions=[move,{type:"reveal"}];
  const {requests,emit}=await mount(page,hidden);
  const spell=page.locator(`[data-ability=${ability}]`);
  await spell.click();
  await expect(page.locator("dialog.tip-stack")).toContainText("源三位赖政之弓");
  await page.keyboard.press("Escape");
  expect(requests).toEqual([]);
  await page.getByRole("button",{name:"公开身份"}).click();
  await expect.poll(()=>requests[0]?.action).toEqual({type:"reveal"});
  emit({...open,seq:2});
  await expect(spell).toContainText("选人");
  await spell.click();
  await page.getByRole("button",{name:"选择 2 号 小满"}).click();
  const sheet=page.getByRole("dialog",{name:/恨弓/});
  await expect(sheet.getByRole("button",{name:/回复/})).toHaveCount(0);
  await sheet.getByRole("button",{name:"造成 1 点伤害"}).click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([{type:"reveal"},cast]);
});

test("核反应只显示后端实际投出的骰和授权选项，不补发骰面或自行结算",async({page})=>{
  const ability="utsuho_nuclear_rampage";
  const reply=(value:string)=>({type:"respond",prompt_id:"after",value,extra:10});
  const view=spellTable("utsuho",[ability],[reply("apply"),reply("prevent")]);
  view.pending={kind:"choose_mode",player:me,prompt_id:"after",text:"是否防止这次伤害？",allow_pass:false,
    context:{ability,reason:"post_roll",d4:2,d6:4},options:[{value:"apply",label:"造成伤害"},{value:"prevent",label:"防止伤害"}]};
  const {requests,emit}=await mount(page,view);
  const center=page.locator(".table-focus");
  await expect(center).toContainText("2 + 4 = 6 · 博丽神社");
  emit({...view,seq:2,pending:{...view.pending,context:{...view.pending.context,d6:5}},legal_actions:[reply("prevent")]});
  await expect(center).toContainText("2 + 5 = 7 · 没有对应场所");
  await expect(center.getByRole("button",{name:"造成伤害"})).toHaveCount(0);
  await center.getByRole("button",{name:"防止伤害"}).click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([reply("prevent")]);
});

test("回合开始询问给出真实效果，续问直接展示可拿的装备，保留原回复",async({page})=>{
  const ability="sakuya_eternal_meek";
  const view=spellTable("sakuya",[ability],[{type:"respond",prompt_id:"begin",value:true}]);
  view.pending={player:me,prompt_id:"begin",kind:"yes_no",text:"是否使用特殊能力？",options:[{value:true,label:"使用"}],context:{ability},allow_pass:false};
  view.state.players[1]!.equipment=["hakurei_pendulum"];
  const {requests,emit}=await mount(page,view);
  const center=page.locator(".table-focus");
  await expect(center).toContainText("获取场上的一件装备");
  await center.getByRole("button",{name:"发动",exact:true}).click();
  await expect.poll(()=>requests[0]?.action).toEqual(view.legal_actions[0]);
  const choice={type:"respond",prompt_id:"equip",value:"hakurei_pendulum",extra:23};
  emit({...view,seq:2,legal_actions:[choice],pending:{...view.pending,prompt_id:"equip",kind:"choose_equipment",
    text:"选择获得场上的一件装备",context:{ability,effect:"equipment"},options:[{value:choice.value,label:"灵摆"}]}});
  await center.getByRole("button",{name:/小满.*灵摆/}).click();
  await expect.poll(()=>requests[1]?.action).toEqual(choice);
});

test("指名攻击只列授权对象，撤权后桌心和席位同时更新，点名仅提交一次", async ({page}) => {
  const view=position(8);
  view.state.turn.step="attack";
  const attacks=names.slice(1).map((_,i)=>({type:"attack", targets:[`p${i+1}`], extension:{chosen:i}}));
  const {requests,emit}=await mount(page,{...view,legal_actions:[...attacks,{type:"pass"}]});
  const row=page.getByRole("group",{name:"攻击目标"});
  await expect(row.getByRole("button")).toHaveCount(7);
  for (const [width,height] of [[1440,900],[844,390],[390,844],[320,480],[568,320]] as const) {
    await page.setViewportSize({width,height});
    await page.waitForFunction(()=>document.querySelector(".app")?.clientHeight === innerHeight);
    const missed=await row.evaluate(node=>[...node.querySelectorAll("button")].filter(button=>{
      const r=button.getBoundingClientRect();
      return r.width<20 || !button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }).map(n=>n.ariaLabel));
    expect(missed,`${width}×${height}`).toEqual([]);
  }
  emit({...view,legal_actions:[attacks[1],{type:"pass"}]});
  await expect(row.getByRole("button")).toHaveAccessibleName("攻击 3 号 椿");
  await expect(page.locator(".player-dock .is-targetable")).toHaveAttribute("data-player-id","p2");
  await row.getByRole("button").click();
  await expect.poll(()=>requests.map(r=>r.action)).toEqual([attacks[1]]);
});

test("工具悬停可移入并调音，切换、移出、键盘退出及取消离席不打断对局",async({page})=>{
  const {requests}=await mount(page,position(3));
  const panel=page.getByRole("dialog");
  const trigger=(name:string)=>page.getByRole("button",{name,exact:true});
  await trigger("规则").hover();
  await expect(panel).toHaveAccessibleName("对局规则");
  await expect(panel).toContainText("当前伤害达到 9 点即可主动公开");
  await expect(panel).toContainText("仅达标的野次马获胜，可多人同胜");
  await expect(page.locator(".dice-tray")).toBeEnabled();
  await trigger("声音").hover();
  const mute=panel.getByRole("checkbox",{name:"静音"});
  await expect(mute).toBeVisible();
  const r=(await mute.boundingBox())!;
  await page.mouse.move(r.x+r.width/2,r.y+r.height/2,{steps:14});
  await page.mouse.down(); await page.mouse.up();
  await expect(mute).toBeChecked();
  await trigger("应用显示").hover();
  await panel.getByRole("checkbox",{name:"减少动态"}).check();
  await expect(page.locator("html")).toHaveAttribute("data-reduced","");
  await page.mouse.move(3,450);
  await expect(panel).toHaveCount(0);
  await trigger("离席").hover();
  await expect(panel.getByRole("button",{name:"确认离席"})).toBeVisible();
  await panel.getByRole("button",{name:"留在牌桌"}).click();
  await expect(panel).toHaveCount(0);
  await trigger("声音").press("ArrowDown");
  await expect(panel).toBeFocused();
  await expect(mute).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(trigger("声音")).toBeFocused();
  await expect(page.locator(".dice-tray")).toBeEnabled();
  expect(requests).toEqual([]);
});

test("游戏文字与面板不能划选，名号框仍可选词和替换",async ({page})=>{
  await page.goto("/");
  const field=page.getByRole("textbox",{name:"名号"});
  await field.fill("红叶青砚");
  await field.press("Control+a");
  await page.keyboard.insertText("小满");
  await expect(field).toHaveValue("小满");
  await field.press("Tab");
  const selectAcross=async (selector:string)=>{
    const target=page.locator(selector).first();
    const r=(await target.boundingBox())!;
    await page.mouse.move(r.x+3,r.y+r.height/2);
    await page.mouse.down();
    await page.mouse.move(r.x+r.width-3,r.y+r.height/2,{steps:10});
    await page.mouse.up();
    expect(await page.evaluate(()=>window.getSelection()?.toString())).toBe("");
  };
  await selectAcross(".gate h1");
  await page.getByRole("button",{name:"规则"}).hover();
  await expect(page.getByRole("dialog")).toBeVisible();
  await selectAcross(".play-rules dd");
  await page.keyboard.press("Escape");
  await mount(page,position(3));
  await selectAcross(".hud-overview");
  await page.locator(".player-dock .player-seal").first().click();
  await expect(page.locator(".inspector")).toBeVisible();
  await selectAcross(".inspector-head h2");
});

test("重复同值投掷按实际落骰发声，群击分目标，静音和迟到重投不补播", async ({page})=>{
  await page.addInitScript(()=>{
    const w=window as Window & { played?:string[]; decoded?:string[] };
    const labels=new WeakMap<object,string>();
    w.played=[]; w.decoded=[];
    const body=Response.prototype.arrayBuffer;
    Response.prototype.arrayBuffer=async function(){const bytes=await body.call(this);labels.set(bytes,this.url.split('/').pop()!);return bytes;};
    const decode=AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData=async function(bytes){
      const buffer=await decode.call(this,bytes);
      const name=labels.get(bytes)!;
      labels.set(buffer,name);w.decoded!.push(name);return buffer;
    };
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){w.played!.push(labels.get(this.buffer!)??"tone");return start.apply(this,args);};
  });
  const view=position(3);
  const {emit}=await mount(page,view);
  const read=()=>page.evaluate(()=>(window as Window & {played?:string[]}).played!);
  await page.getByRole("button",{name:"声音"}).click();
  await page.getByRole("dialog").getByText("关闭").click();
  await page.waitForFunction(()=>["die.wav","guard.wav","hit.wav"].every(id=>(window as Window & {decoded?:string[]}).decoded!.includes(id)));
  const roll:GameEvent={seq:2,visibility:"public",type:"dice_rolled",data:{cause:"attack",player:me,d4:2}};
  const damage=[1,2].map((n,i)=>({seq:2,visibility:"public",type:"damage",data:{cause:"attack",by:me,player:`p${n}`,amount:i,after:n+i}}));
  const msg={...view,seq:2,state:{...view.state,players:view.state.players.map(p=>p.id==="p2"?{...p,damage:3}:p)},events:[roll,roll,...damage]};
  emit(msg); emit(msg);
  await expect(page.locator(".impact")).toHaveCount(2);
  await expect(page.locator('[data-hit="p1"]')).toHaveText("挡");
  await expect(page.locator('[data-hit="p2"]')).toHaveText("−1");
  await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy","false");
  const hits=await read();
  expect(hits.filter(name=>name==="die.wav")).toHaveLength(2);
  expect(hits).toEqual(expect.arrayContaining(["guard.wav","hit.wav"]));
  await page.getByRole("button",{name:"声音"}).click();
  await page.getByLabel("静音").check();
  await page.keyboard.press("Escape");
  emit({...msg,seq:3,events:[{...roll,seq:3}]});
  await expect(page.locator(".sequence-dice.is-result")).toBeVisible();
  await expect(page.locator(".table-layout")).toHaveAttribute("aria-busy","false");
  expect(await read()).toEqual(hits);
  await page.reload();
  await page.getByRole("button",{name:"声音"}).click();
  await expect(page.getByLabel("静音")).toBeChecked();
});

for (const failure of ["denied","decode"] as const) {
  test(`${failure} 音频故障下慢网不冒出点数，同一按键不重发，拒绝可恢复`,async({page})=>{
    await page.addInitScript(mode=>{
      if(mode==="denied") {
        window.AudioContext=class extends AudioContext { constructor(){super();throw new DOMException("Denied","NotAllowedError");} };
      } else AudioContext.prototype.decodeAudioData=async()=>{throw new DOMException("Decode failed","EncodingError");};
    },failure);
    const {requests,emit}=await mount(page,position(3));
    const button=page.locator(".dice-tray");
    await button.focus();
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await expect.poll(()=>requests.length).toBe(1);
    await expect(page.locator(".sequence-dice.is-rolling")).toBeVisible();
    await expect(page.locator(".dice-pair b")).toHaveCount(0);
    emit({type:"response",ok:false,request_id:requests[0]!.request_id,error:{code:"ILLEGAL_ACTION",message:"已撤销"}});
    await expect(page.getByRole("alert")).toContainText("已撤销");
    await expect(button).toBeEnabled();
    await button.click();
    await expect.poll(()=>requests.length).toBe(2);
  });
}

test("弱化动态、只读长按和旋转不触发掷骰；全屏失败时保留操作", async({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2});
  const page=await context.newPage();
  await page.addInitScript(()=>{
    Element.prototype.requestFullscreen=async()=>{throw new DOMException("Denied","NotAllowedError");};
  });
  const {requests}=await mount(page,position(5));
  await page.getByRole("button",{name:"应用显示"}).tap();
  await page.getByLabel("减少动态").check();
  await page.getByRole("button",{name:"进入全屏",exact:true}).tap();
  await expect(page.getByText(/无法进入全屏/)).toBeVisible();
  await page.getByRole("dialog").getByText("关闭").tap();
  const cdp=await context.newCDPSession(page);
  const r=(await page.locator(".player-panel.is-me .player-seal").boundingBox())!;
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:r.x+r.width/2,y:r.y+r.height/2}]});
  await expect(page.locator("dialog.tip-stack")).toBeVisible();
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
  await page.getByRole("button",{name:"关闭说明"}).tap();
  await page.setViewportSize({width:844,height:390});
  await expect(page.locator(".sequence-dice.is-ready")).toBeInViewport();
  await expect(page.locator(".is-me .player-seal img")).toHaveAttribute("src","/portraits/reimu-bust.webp");
  await expect(page.locator(".tip-stack")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-reduced","");
  expect(requests).toEqual([]);
  await context.close();
});

test("刘海、缩放与方向锁拒绝不遮住操作，常规全屏不申请转屏", async({page,context})=>{
  await page.setViewportSize({width:844,height:390});
  await page.addInitScript(()=>{
    Object.defineProperty(screen.orientation,"lock",{value:async(mode:string)=>{
      sessionStorage.setItem("orientationRequest",mode);
      throw new DOMException("Denied","NotAllowedError");
    }});
  });
  const cdp=await context.newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride",{insets:{left:44,right:44,bottom:21}});
  const {requests}=await mount(page,position(8,true));
  const title=(await page.locator(".round").boundingBox())!;
  expect(title.x).toBeGreaterThanOrEqual(44);
  for (const button of await page.locator(".tool-trigger, .deck, .dice-tray").all()) {
    const r=(await button.boundingBox())!;
    expect(r.x+r.width).toBeLessThanOrEqual(800.5);
    expect(r.y+r.height).toBeLessThanOrEqual(369.5);
    await button.click({trial:true,timeout:3000});
  }
  await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1.5});
  await page.waitForFunction(()=>visualViewport!.scale>1);
  await cdp.send("Emulation.setPageScaleFactor",{pageScaleFactor:1});
  await page.getByRole("button",{name:"应用显示"}).click();
  await page.getByRole("button",{name:"进入全屏",exact:true}).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button",{name:"应用显示"}).click();
  await expect(page.getByRole("button",{name:"退出全屏"})).toBeEnabled();
  expect(await page.evaluate(()=>sessionStorage.getItem("orientationRequest"))).toBeNull();
  await page.getByRole("button",{name:"横屏全屏"}).click();
  await expect(page.getByText("无法锁定横屏，请手动旋转设备",{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>sessionStorage.getItem("orientationRequest"))).toBe("landscape");
  await page.getByRole("button",{name:"退出全屏"}).click();
  await page.keyboard.press("Escape");
  await page.locator(".dice-tray").click({trial:true});
  expect(requests).toEqual([]);
});
