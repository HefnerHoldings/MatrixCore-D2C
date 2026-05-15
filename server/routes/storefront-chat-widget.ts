// Task #2501 — Embeddable storefront chat-widget. Tre uautentiserte
// endepunkter:
//   GET /api/storefront/v1/chat/widget.js?frontId=...   → JS-loader
//   GET /api/storefront/v1/chat/widget/config?frontId=  → konfig (JSON)
// Loaderen poller `/api/storefront/v1/chat/sessions` + `/messages` som
// allerede eksisterer i `storefront-chat.ts`. CORS er åpent siden
// widgeten skal kunne integreres på en hvilken som helst kunde-side
// (lese-eneste config + samme rate-limits som rest av storefront-API).
import type { Express, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { helpdeskChatWidgetConfigs } from "@shared/schema";
import { logger } from "../logger";

const TAG = "StorefrontChatWidget";

interface WidgetConfigPayload {
  enabled: boolean;
  frontId: string;
  primaryColor: string;
  position: "bottom-right" | "bottom-left";
  greeting: string;
  offlineMessage: string;
  consentText: string;
  showOutsideHours: boolean;
}

const DEFAULT_CONFIG: Omit<WidgetConfigPayload, "frontId"> = {
  enabled: true,
  primaryColor: "#111111",
  position: "bottom-right",
  greeting: "Hei! Hva kan vi hjelpe deg med?",
  offlineMessage: "Vi er ikke tilgjengelig akkurat nå — legg igjen en melding så svarer vi snart.",
  consentText: "Ved å chatte godtar du vår personvernerklæring.",
  showOutsideHours: true,
};

async function loadConfig(frontId: string): Promise<WidgetConfigPayload> {
  try {
    const [row] = await db.select().from(helpdeskChatWidgetConfigs)
      .where(eq(helpdeskChatWidgetConfigs.frontId, frontId)).limit(1);
    if (row) {
      return {
        enabled: row.enabled,
        frontId,
        primaryColor: row.primaryColor,
        position: (row.position === "bottom-left" ? "bottom-left" : "bottom-right"),
        greeting: row.greeting ?? DEFAULT_CONFIG.greeting,
        offlineMessage: row.offlineMessage ?? DEFAULT_CONFIG.offlineMessage,
        consentText: row.consentText ?? DEFAULT_CONFIG.consentText,
        showOutsideHours: row.showOutsideHours,
      };
    }
  } catch (err) {
    logger.warn(TAG, "config-oppslag feilet", { error: String(err) });
  }
  return { ...DEFAULT_CONFIG, frontId };
}

function jsonScript(cfg: WidgetConfigPayload): string {
  return JSON.stringify(cfg).replace(/</g, "\\u003C");
}

function widgetScript(cfg: WidgetConfigPayload, apiOrigin: string): string {
  // Ren vanilla-JS slik at vi unngår å laste hele React inn på kundens
  // side. Holder ~6 KB minified. Bruker fetch + setInterval-polling.
  return `(function(){
"use strict";
var CONFIG = ${jsonScript(cfg)};
var API = ${JSON.stringify(apiOrigin)};
if(!CONFIG.enabled){return;}
var ID = "matrixcore-helpdesk-widget";
if(document.getElementById(ID)){return;}
var visitorKey = "matrixcore_chat_visitor";
var visitorId = null;
try{visitorId=localStorage.getItem(visitorKey);}catch(e){}
if(!visitorId){visitorId="v_"+Math.random().toString(36).slice(2)+Date.now().toString(36);try{localStorage.setItem(visitorKey,visitorId);}catch(e){}}
var sessionId=null;var lastMsgCount=0;var pollTimer=null;var consentGiven=false;
var consentKey="matrixcore_chat_consent";try{consentGiven=localStorage.getItem(consentKey)==="1";}catch(e){}
var FRONT_ID=CONFIG.frontId||"";
function qsFront(){return FRONT_ID?"?frontId="+encodeURIComponent(FRONT_ID):"";}
var root=document.createElement("div");root.id=ID;root.style.cssText="position:fixed;z-index:2147483600;font-family:system-ui,-apple-system,sans-serif;"+(CONFIG.position==="bottom-left"?"left:20px;":"right:20px;")+"bottom:20px;";
document.body.appendChild(root);
var btn=document.createElement("button");btn.type="button";btn.setAttribute("aria-label","Åpne chat");btn.style.cssText="background:"+CONFIG.primaryColor+";color:#fff;border:none;border-radius:999px;width:56px;height:56px;cursor:pointer;box-shadow:0 6px 24px rgba(0,0,0,.2);font-size:24px;display:flex;align-items:center;justify-content:center;";btn.textContent="\\uD83D\\uDCAC";root.appendChild(btn);
var panel=document.createElement("div");panel.style.cssText="display:none;flex-direction:column;width:340px;height:480px;background:#fff;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.18);overflow:hidden;margin-bottom:12px;";root.insertBefore(panel,btn);
var header=document.createElement("div");header.style.cssText="background:"+CONFIG.primaryColor+";color:#fff;padding:12px 16px;font-weight:600;display:flex;justify-content:space-between;align-items:center;";header.innerHTML='<span>Chat med oss</span><button type="button" aria-label="Lukk" style="background:transparent;border:none;color:#fff;font-size:18px;cursor:pointer">\\u00D7</button>';
panel.appendChild(header);
var body=document.createElement("div");body.style.cssText="flex:1;overflow-y:auto;padding:12px;background:#fafaf9;font-size:14px;";panel.appendChild(body);
var consent=document.createElement("div");consent.style.cssText="font-size:11px;color:#78716c;padding:6px 12px;background:#f5f5f4;";consent.textContent=CONFIG.consentText;panel.appendChild(consent);
var inputRow=document.createElement("form");inputRow.style.cssText="display:flex;border-top:1px solid #e7e5e4;";var input=document.createElement("input");input.type="text";input.placeholder="Skriv en melding\\u2026";input.style.cssText="flex:1;border:none;padding:12px;font-size:14px;outline:none;";var send=document.createElement("button");send.type="submit";send.style.cssText="background:"+CONFIG.primaryColor+";color:#fff;border:none;padding:0 16px;cursor:pointer;font-weight:600;";send.textContent="Send";inputRow.appendChild(input);inputRow.appendChild(send);panel.appendChild(inputRow);
function escHtml(s){return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\"/g,"&quot;");}
function bubble(kind,text){var el=document.createElement("div");el.style.cssText="margin:6px 0;display:flex;"+(kind==="customer"?"justify-content:flex-end;":"justify-content:flex-start;");var inner=document.createElement("div");inner.style.cssText="max-width:80%;padding:8px 12px;border-radius:12px;line-height:1.4;"+(kind==="customer"?"background:"+CONFIG.primaryColor+";color:#fff;":"background:#fff;color:#1c1917;border:1px solid #e7e5e4;");inner.innerHTML=escHtml(text);el.appendChild(inner);body.appendChild(el);body.scrollTop=body.scrollHeight;}
function greet(){if(CONFIG.greeting){bubble("agent",CONFIG.greeting);}}
function startSession(){if(!consentGiven){return Promise.reject(new Error("consent_required"));}if(sessionId){return Promise.resolve();}return fetch(API+"/api/storefront/v1/chat/sessions"+qsFront(),{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({visitorId:visitorId})}).then(function(r){return r.json();}).then(function(j){if(j&&j.session&&j.session.id){sessionId=j.session.id;}});}
function poll(){if(!sessionId){return;}fetch(API+"/api/storefront/v1/chat/sessions/"+encodeURIComponent(sessionId)+"/messages"+qsFront(),{credentials:"include"}).then(function(r){return r.json();}).then(function(j){if(!j||!Array.isArray(j.messages)){return;}var msgs=j.messages.slice(lastMsgCount);for(var i=0;i<msgs.length;i++){var m=msgs[i];if(m.authorKind==="customer"){continue;}bubble(m.authorKind==="agent"||m.authorKind==="orb"?"agent":"agent",m.bodyText||"");}lastMsgCount=j.messages.length;}).catch(function(){});}
function sendMessage(text){if(!text){return;}if(!consentGiven){bubble("agent","Du må godta vår personvernerklæring før du kan sende meldinger.");return;}bubble("customer",text);return startSession().then(function(){return fetch(API+"/api/storefront/v1/chat/messages"+qsFront(),{method:"POST",credentials:"include",headers:{"Content-Type":"application/json"},body:JSON.stringify({sessionId:sessionId,bodyText:text})});}).then(function(r){return r&&r.json?r.json():null;}).then(function(){lastMsgCount++;setTimeout(poll,400);}).catch(function(){bubble("agent",CONFIG.offlineMessage);});}
function applyConsentUI(){if(consentGiven){consent.innerHTML="";var t=document.createElement("span");t.textContent=CONFIG.consentText;consent.appendChild(t);input.disabled=false;send.disabled=false;}else{consent.innerHTML="";var t=document.createElement("div");t.textContent=CONFIG.consentText;t.style.cssText="margin-bottom:6px;";var b=document.createElement("button");b.type="button";b.textContent="Aksepter og start chat";b.style.cssText="background:"+CONFIG.primaryColor+";color:#fff;border:none;border-radius:6px;padding:6px 10px;cursor:pointer;font-size:11px;";b.addEventListener("click",function(){consentGiven=true;try{localStorage.setItem(consentKey,"1");}catch(e){}applyConsentUI();greet();startSession().catch(function(){});});consent.appendChild(t);consent.appendChild(b);input.disabled=true;send.disabled=true;}}
function open(){panel.style.display="flex";btn.style.display="none";applyConsentUI();if(consentGiven){if(!sessionId){greet();startSession().catch(function(){});}if(!pollTimer){pollTimer=setInterval(poll,4000);}}}
function close(){panel.style.display="none";btn.style.display="flex";if(pollTimer){clearInterval(pollTimer);pollTimer=null;}}
btn.addEventListener("click",open);header.querySelector("button").addEventListener("click",close);
inputRow.addEventListener("submit",function(e){e.preventDefault();var v=input.value.trim();if(!v){return;}input.value="";sendMessage(v);});
})();`;
}

export function registerStorefrontChatWidgetRoutes(app: Express): void {
  app.get("/api/storefront/v1/chat/widget/config", async (req: Request, res: Response) => {
    const frontId = String(req.query.frontId ?? "").trim();
    if (!frontId) return res.status(400).json({ error: "missing_frontId" });
    const cfg = await loadConfig(frontId);
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json(cfg);
  });

  app.get("/api/storefront/v1/chat/widget.js", async (req: Request, res: Response) => {
    const frontId = String(req.query.frontId ?? "").trim();
    if (!frontId) return res.status(400).type("application/javascript").send("/* missing frontId */");
    const cfg = await loadConfig(frontId);
    const apiOrigin = process.env.STOREFRONT_PUBLIC_URL || `${req.protocol}://${req.get("host")}`;
    res.setHeader("Cache-Control", "public, max-age=120");
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.send(widgetScript(cfg, apiOrigin));
  });
}
