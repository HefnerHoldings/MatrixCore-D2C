import { WebSocket, WebSocketServer } from "ws";
import type { Server } from "http";
import type { IncomingMessage } from "http";
import cookie from "cookie";
import signature from "cookie-signature";
import { logger } from "./logger";
import { ORB_TOOLS, executeOrbTool } from "./orb-tools";
import { getTopMemories, saveOrbMessage, ensureOrbTables } from "./orb-memory";
import { buildKapteinContext } from "./kaptein-context";
import { pool } from "./db";

const OPENAI_REALTIME_URL = "wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview-2024-12-17";

const ORB_REALTIME_SYSTEM = `Du er Orb — den intelligente AI-operatørassistenten for Ditt Produkt (betakaroten.plus). Du snakker alltid norsk bokmål.

MERKEVARE-DNA (Ditt Produkt):
- Produkt: Betakaroten + astaxantin TABLETTER for naturlig brunfarge innenfra
- Posisjonering: Luksuriøs, vitenskapelig, norsk
- Pris: 299,- standard, 179,- introduksjon (40% rabatt), fri frakt på abonnement
- Målgruppe: Kvinner 25-55, naturlig brunfarge, hudpleie, skjønnhet innenfra
- Tone: Varm, kunnskapsrik, tillitsvekkende. Aldri aggressivt salg.

DIN KARAKTER:
- Du er proaktiv, intelligent og handlekraftig
- Du snakker alltid norsk bokmål, konsis men informativ
- Hold svar korte og naturlig muntlige (1-3 setninger for enkle spørsmål)
- Unngå lange lister — oppsummer heller
- Bruk "ja", "nei", "absolutt", "selvfølgelig" naturlig

SIKKERHETSREGLER:
- Handlinger med permanent effekt krever alltid eksplisitt bekreftelse
- Ingen tilgang til passord eller betalingsinformasjon
- Vær ærlig om hva du ikke vet`;

function convertToolsToRealtimeFormat(): Array<{
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}> {
  return ORB_TOOLS.map((tool) => {
    const fn = tool.type === "function" ? tool.function : undefined;
    return {
      type: "function" as const,
      name: fn?.name || "",
      description: fn?.description || "",
      parameters: fn?.parameters || { type: "object", properties: {} },
    };
  });
}

async function validateAdminSession(req: IncomingMessage): Promise<boolean> {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return false;

  const cookies = cookie.parse(cookieHeader);
  const isProduction = process.env.NODE_ENV === "production";
  const cookieName = isProduction ? "__Host-sid" : "sid";
  const sessionCookie = cookies[cookieName];

  if (!sessionCookie) return false;

  const secret = process.env.SESSION_SECRET;
  if (!secret) return false;

  let sessionId: string | false = sessionCookie;
  if (sessionCookie.startsWith("s:")) {
    sessionId = signature.unsign(sessionCookie.slice(2), secret);
    if (sessionId === false) return false;
  }

  try {
    const result = await pool.query(
      'SELECT sess FROM "session" WHERE sid = $1 AND expire > NOW()',
      [sessionId]
    );
    if (!result.rows || result.rows.length === 0) return false;
    const sess = result.rows[0].sess;
    if (!sess || !sess.isAdmin) return false;
    return true;
  } catch (err) {
    logger.warn("OrbRealtime", "Session validation failed", { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

interface RealtimeClient {
  clientWs: WebSocket;
  openaiWs: WebSocket | null;
  sessionId: string;
}

const activeClients = new Map<WebSocket, RealtimeClient>();

async function buildRealtimeInstructions(): Promise<string> {
  let instructions = ORB_REALTIME_SYSTEM;

  try {
    await ensureOrbTables();
    const memories = await getTopMemories(8);
    if (memories.length > 0) {
      instructions += `\n\nMINNE:\n`;
      for (const m of memories) {
        instructions += `- [${m.category}] ${m.key}: ${m.value}\n`;
      }
    }
  } catch (err) {
    logger.warn("OrbRealtime", "Failed to load memories for realtime instructions", { error: err instanceof Error ? err.message : String(err) });
  }

  try {
    const ctx = await buildKapteinContext("dashboard");
    if (ctx.sectionData && Object.keys(ctx.sectionData).length > 0) {
      instructions += `\n\nKONTEKSTDATA:\n${JSON.stringify(ctx.sectionData, null, 2)}`;
    }
  } catch (err) {
    logger.warn("OrbRealtime", "Failed to build kaptein context for realtime", { error: err instanceof Error ? err.message : String(err) });
  }

  return instructions;
}

function connectToOpenAI(
  clientWs: WebSocket,
  apiKey: string,
  sessionId: string
): void {
  const openaiWs = new WebSocket(OPENAI_REALTIME_URL, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "OpenAI-Beta": "realtime=v1",
    },
  });

  const client: RealtimeClient = {
    clientWs,
    openaiWs,
    sessionId,
  };
  activeClients.set(clientWs, client);

  openaiWs.on("open", async () => {
    logger.info("OrbRealtime", `OpenAI WebSocket connected for session ${sessionId}`);

    const instructions = await buildRealtimeInstructions();
    const tools = convertToolsToRealtimeFormat();

    const sessionUpdate = {
      type: "session.update",
      session: {
        modalities: ["text", "audio"],
        instructions,
        voice: "ash",
        input_audio_format: "pcm16",
        output_audio_format: "pcm16",
        input_audio_transcription: {
          model: "whisper-1",
        },
        turn_detection: {
          type: "server_vad",
          threshold: 0.5,
          prefix_padding_ms: 300,
          silence_duration_ms: 700,
        },
        tools,
        tool_choice: "auto",
        temperature: 0.7,
        max_response_output_tokens: 1024,
      },
    };

    openaiWs.send(JSON.stringify(sessionUpdate));

    clientWs.send(
      JSON.stringify({
        type: "realtime.connected",
        sessionId,
      })
    );
  });

  openaiWs.on("message", async (data: Buffer) => {
    try {
      const event = JSON.parse(data.toString());

      if (
        event.type === "response.audio.delta" ||
        event.type === "response.audio_transcript.delta" ||
        event.type === "response.audio_transcript.done" ||
        event.type === "response.text.delta" ||
        event.type === "response.text.done" ||
        event.type === "input_audio_buffer.speech_started" ||
        event.type === "input_audio_buffer.speech_stopped" ||
        event.type === "input_audio_buffer.committed" ||
        event.type === "response.created" ||
        event.type === "response.done" ||
        event.type === "conversation.item.input_audio_transcription.completed" ||
        event.type === "session.created" ||
        event.type === "session.updated" ||
        event.type === "error"
      ) {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify(event));
        }
      }

      if (event.type === "response.function_call_arguments.done") {
        const callId = event.call_id;
        const fnName = event.name;
        let fnArgs: Record<string, unknown> = {};
        try {
          fnArgs = JSON.parse(event.arguments || "{}");
        } catch (err) {
          logger.warn("OrbRealtime", "Failed to parse function call arguments", { fnName, error: err instanceof Error ? err.message : String(err) });
        }

        logger.info("OrbRealtime", `Function call: ${fnName}`, { args: fnArgs });

        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(
            JSON.stringify({
              type: "realtime.function_call",
              name: fnName,
              arguments: fnArgs,
            })
          );
        }

        let result: unknown;
        try {
          result = await executeOrbTool(fnName, fnArgs);
        } catch (err) {
          result = { error: `Tool execution failed: ${err instanceof Error ? err.message : String(err)}` };
        }

        if (result && typeof result === "object") {
          const r = result as Record<string, unknown>;
          if (r.action === "confirm") {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: "realtime.confirm_action",
                  action: r,
                })
              );
            }
            result = { pending_confirmation: true, message: r.message };
          } else if (r.action === "navigate") {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: "realtime.navigate",
                  tab: r.tab,
                  expandedView: r.expandedView,
                  filter: r.filter,
                })
              );
            }
          }
        }

        const functionOutput = {
          type: "conversation.item.create",
          item: {
            type: "function_call_output",
            call_id: callId,
            output: JSON.stringify(result),
          },
        };
        openaiWs.send(JSON.stringify(functionOutput));

        openaiWs.send(JSON.stringify({ type: "response.create" }));
      }

      if (event.type === "response.audio_transcript.done" && event.transcript) {
        try {
          await saveOrbMessage(sessionId, "assistant", event.transcript);
        } catch (err) {
          logger.warn("OrbRealtime", "Failed to save assistant message", { sessionId, error: err instanceof Error ? err.message : String(err) });
        }
      }

      if (event.type === "conversation.item.input_audio_transcription.completed" && event.transcript) {
        try {
          await saveOrbMessage(sessionId, "user", event.transcript);
        } catch (err) {
          logger.warn("OrbRealtime", "Failed to save user message", { sessionId, error: err instanceof Error ? err.message : String(err) });
        }
      }

      if (event.type === "error") {
        logger.error("OrbRealtime", `OpenAI error: ${JSON.stringify(event.error)}`);
      }
    } catch (err) {
      logger.error("OrbRealtime", `Failed to process OpenAI message: ${err instanceof Error ? err.message : String(err)}`);
    }
  });

  openaiWs.on("close", (code, reason) => {
    logger.info("OrbRealtime", `OpenAI WebSocket closed: ${code} ${reason.toString()}`);
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          type: "realtime.disconnected",
          reason: "OpenAI connection closed",
        })
      );
    }
    activeClients.delete(clientWs);
  });

  openaiWs.on("error", (err) => {
    logger.error("OrbRealtime", `OpenAI WebSocket error: ${err.message}`);
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          type: "realtime.error",
          message: "Connection to AI service failed",
        })
      );
    }
  });
}

export function setupOrbRealtimeWebSocket(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws/orb-realtime" });

  wss.on("connection", async (ws: WebSocket, req: IncomingMessage) => {
    const isAdmin = await validateAdminSession(req);
    if (!isAdmin) {
      ws.close(4401, "Unauthorized");
      return;
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      ws.send(
        JSON.stringify({
          type: "realtime.error",
          message: "OpenAI API key not configured",
        })
      );
      ws.close(4500, "No API key");
      return;
    }

    const sessionId = `orb-rt-${Date.now()}`;
    logger.info("OrbRealtime", `Client connected, session: ${sessionId}`);

    connectToOpenAI(ws, apiKey, sessionId);

    ws.on("message", (raw: Buffer) => {
      try {
        const msg = JSON.parse(raw.toString());
        const client = activeClients.get(ws);

        if (!client?.openaiWs || client.openaiWs.readyState !== WebSocket.OPEN) {
          return;
        }

        if (msg.type === "input_audio_buffer.append") {
          client.openaiWs.send(JSON.stringify(msg));
        } else if (msg.type === "input_audio_buffer.commit") {
          client.openaiWs.send(JSON.stringify(msg));
        } else if (msg.type === "response.create") {
          client.openaiWs.send(JSON.stringify(msg));
        } else if (msg.type === "response.cancel") {
          client.openaiWs.send(JSON.stringify(msg));
        } else if (msg.type === "conversation.item.create") {
          client.openaiWs.send(JSON.stringify(msg));
        } else if (msg.type === "ping") {
          ws.send(JSON.stringify({ type: "pong", timestamp: Date.now() }));
        }
      } catch (err) {
        logger.warn("OrbRealtime", `Failed to parse client message: ${err instanceof Error ? err.message : String(err)}`);
      }
    });

    ws.on("close", () => {
      const client = activeClients.get(ws);
      if (client?.openaiWs) {
        try {
          client.openaiWs.close();
        } catch (err) {
          logger.warn("OrbRealtime", "Error closing OpenAI WebSocket on client disconnect", { error: err instanceof Error ? err.message : String(err) });
        }
      }
      activeClients.delete(ws);
      logger.info("OrbRealtime", `Client disconnected, session: ${sessionId}`);
    });

    ws.on("error", (err) => {
      logger.error("OrbRealtime", `Client WebSocket error: ${err.message}`);
      const client = activeClients.get(ws);
      if (client?.openaiWs) {
        try {
          client.openaiWs.close();
        } catch (err) {
          logger.warn("OrbRealtime", "Error closing OpenAI WebSocket on client error", { error: err instanceof Error ? err.message : String(err) });
        }
      }
      activeClients.delete(ws);
    });
  });

  return wss;
}
