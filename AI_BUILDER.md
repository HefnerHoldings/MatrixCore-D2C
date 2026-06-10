# Generativ AI Website Builder - Teknisk Spesifikasjon

**Modul**: AI Generering & Onboarding  
**Versjon**: 1.0  
**Mål**: Konvertere en tekst-prompt til en ferdig strukturert nettside (WaaS).

## Arkitektur

Modulen benytter LLM-APIer (f.eks. Claude / GPT-4) for å returnere JSON som mapper én-til-én med komponentene i MatrixCore's design-system (NerveShell).

1. **`AiSiteGenerator`**: Finnes i `server/services/ai/site-generator.ts`. Håndterer prompt-oversettelsen.
2. **Endpoint**: Ligger i `server/routes/admin-waas.ts` (`/build`).

## Livssyklus (The Loop)

```mermaid
graph TD
    A[Tenant skriver prompt i AiWebsiteBuilder] --> B[API sender prompt til LLM]
    B --> C[LLM returnerer JSON (Farger, Struktur, Bilder)]
    C --> D[AiSiteGenerator lagrer JSON til 'fronts'-tabellen]
    D --> E[Frontend rendrer iframe preview av det nye designet]
```
