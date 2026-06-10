# Agentic Commerce & MCP - Teknisk Spesifikasjon

**Modul**: Agentic API (Model Context Protocol)  
**Versjon**: 2.0  
**Mål**: Gjøre nettbutikker i MatrixCore klare for AI-agenter.

## Arkitektur

Vi bruker MCP (Model Context Protocol) for å eksponere nettbutikkens funksjonalitet som verktøy (tools) for AI-assistenter (f.eks. Claude eller ChatGPT). Dette tillater Agentic Commerce.

1. **`server/routes/mcp.ts`**: Den komplette MCP 2.0 server-implementasjonen.
2. **`mcp_clients` (DB)**: Registrerer hvilke eksterne AI-er som har tilgang til tenanten.
3. **Frontend (`McpKlienter.tsx`)**: Admin-grensesnitt for å opprette API-nøkler og se loggen over AI-interaksjoner.

## Tilgjengelige MCP Tools
- `search_catalog`
- `get_product`
- `add_to_cart`
- `get_cart`
- `checkout`
- `checkout_status`
