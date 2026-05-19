// Task #2305 — Klaviyo lists. API: 2024-10.
//
// Settings: { listId }
// Credentials: { apiKey } (private API key, "pk_*")
//
// Klaviyo subscribe-profiles-jobben er asynkron — vi POST'er payloaden
// og lar Klaviyo bekrefte. Vi returnerer "sent" = antall medlemmer i
// payloaden hvis 202.
import type { CdpDestination } from "@shared/schema";
import {
  aggregateAdapterErrors,
  type AdapterChunkError,
  type AudienceMember,
  type DeltaResult,
  type DestinationAdapter,
  type SyncResult,
} from "./types";
import { logger } from "../../../logger";

const TAG = "CDP/Klaviyo";

// Task #2380 — Klaviyo API revision er env-styrt så vi kan oppgradere uten
// kode-deploy. Default 2024-10-15 matcher det adapteren tidligere brukte.
const KLAVIYO_API_REVISION = (process.env.KLAVIYO_API_VERSION ?? "2024-10-15").trim() || "2024-10-15";

interface KlaviyoCreds { apiKey?: string }
interface KlaviyoSettings { listId?: string }

// Task #2350 — Klaviyo svarer 429 + `Retry-After` (sekunder eller HTTP-
// dato) når vi treffer rate-limit. For bulk-remove-jobber med flere
// tusen e-poster må vi vente på header-en og prøve batchen igjen
// noen ganger i stedet for å kaste rader. `RateLimit-Remaining: 0`
// brukes som hint hvis Retry-After mangler.
const KLAVIYO_MAX_RETRIES = 3;
const KLAVIYO_DEFAULT_RETRY_MS = 1000;
const KLAVIYO_MAX_RETRY_MS = 60_000;

// Eksportert kun for tester.
export const _klaviyoSleep: { fn: (ms: number) => Promise<void> } = {
  fn: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
};

function parseRetryAfterMs(res: Response): number | null {
  const ra = res.headers.get("retry-after");
  if (ra) {
    const seconds = Number(ra);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(Math.round(seconds * 1000), KLAVIYO_MAX_RETRY_MS);
    }
    const ts = Date.parse(ra);
    if (Number.isFinite(ts)) {
      const delta = ts - Date.now();
      if (delta > 0) return Math.min(delta, KLAVIYO_MAX_RETRY_MS);
      return 0;
    }
  }
  const remaining = res.headers.get("ratelimit-remaining");
  const reset = res.headers.get("ratelimit-reset");
  if (remaining === "0" && reset) {
    const seconds = Number(reset);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(Math.round(seconds * 1000), KLAVIYO_MAX_RETRY_MS);
    }
  }
  return null;
}

async function klaviyoFetch(url: string, init?: RequestInit): Promise<Response> {
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const res = await fetch(url, init);
    if (res.status !== 429 || attempt >= KLAVIYO_MAX_RETRIES) return res;
    const retryAfterMs = parseRetryAfterMs(res);
    // Hvis Klaviyo ikke gir oss en hint-header, returnér 429-en til
    // caller (bevarer eksisterende fail-fast-oppførsel for caller-
    // logikk og tester som simulerer 429 uten Retry-After).
    if (retryAfterMs === null) return res;
    // Drain body så connection kan gjenbrukes.
    await res.text().catch(() => "");
    const wait = retryAfterMs > 0 ? retryAfterMs : KLAVIYO_DEFAULT_RETRY_MS;
    await _klaviyoSleep.fn(wait);
    attempt++;
  }
}

export const klaviyoAdapter: DestinationAdapter = {
  type: "klaviyo",

  validate(destination: CdpDestination): void {
    const s = destination.settings as KlaviyoSettings;
    if (!s.listId) throw new Error("klaviyo: settings.listId mangler");
  },

  async sync(destination: CdpDestination, members: AudienceMember[]): Promise<SyncResult> {
    const s = destination.settings as KlaviyoSettings;
    const c = destination.credentials as KlaviyoCreds;
    if (!c.apiKey) {
      logger.warn(TAG, "Mangler apiKey — kjører i dry-run", { destinationId: destination.id });
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "missing_api_key" }] };
    }

    const profiles = members.flatMap((m) => {
      if (!m.email && !m.phone) return [];
      return [{
        type: "profile",
        attributes: {
          email: m.email ?? undefined,
          phone_number: m.phone ?? undefined,
          first_name: m.firstName ?? undefined,
          last_name: m.lastName ?? undefined,
        },
      }];
    });

    if (profiles.length === 0) {
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "no_eligible_members" }] };
    }

    try {
      // Task #2356 — Bruk klaviyoFetch så add-pathen også respekterer
      // Retry-After ved 429, ikke bare bulk-remove-pathen.
      const res = await klaviyoFetch("https://a.klaviyo.com/api/profile-subscription-bulk-create-jobs/", {
        method: "POST",
        headers: {
          Authorization: `Klaviyo-API-Key ${c.apiKey}`,
          revision: KLAVIYO_API_REVISION,
          "Content-Type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          data: {
            type: "profile-subscription-bulk-create-job",
            attributes: { profiles: { data: profiles } },
            relationships: { list: { data: { type: "list", id: s.listId } } },
          },
        }),
      });
      if (!res.ok && res.status !== 202) {
        const text = await res.text().catch(() => "");
        return {
          sent: 0,
          failed: members.length,
          errors: [{ memberId: "*", message: `klaviyo_${res.status}: ${text.slice(0, 240)}` }],
        };
      }
      return { sent: profiles.length, failed: members.length - profiles.length, errors: [] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "sync failed", { destinationId: destination.id, error: msg });
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: msg }] };
    }
  },

  async syncDelta(destination, { added, removed }): Promise<DeltaResult> {
    const s = destination.settings as KlaviyoSettings;
    const c = destination.credentials as KlaviyoCreds;
    if (!c.apiKey) {
      return {
        addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
        errors: [{ memberId: "*", message: "missing_api_key" }],
      };
    }
    const errors: AdapterChunkError[] = [];
    let addedSent = 0, addedFailed = 0, removedSent = 0, removedFailed = 0;

    if (added.length > 0) {
      const res = await klaviyoAdapter.sync(destination, added);
      addedSent = res.sent;
      addedFailed = res.failed;
      for (const e of res.errors) errors.push({ memberId: `added:${e.memberId}`, message: e.message });
    }

    if (removed.length > 0) {
      // Bulk-fjerning fra liste: DELETE /lists/{id}/relationships/profiles/
      // krever profil-ID. Vi har bare e-post/telefon, så vi må slå opp
      // profil-ID først via search. Klaviyo støtter `any(email,[…])`-
      // filter med opptil 100 e-poster pr. kall, og DELETE-relationships
      // tar en array av profil-IDer i body. Vi batcher derfor
      // SEARCH_BATCH e-poster pr. søk og DELETE_BATCH IDer pr. slett —
      // én HTTP-runde pr. 100 medlemmer i stedet for to pr. medlem.
      const SEARCH_BATCH = 100;
      const DELETE_BATCH = 100;

      // Først: medlemmer uten e-post kan ikke slås opp.
      const lookupable: AudienceMember[] = [];
      for (const m of removed) {
        if (!m.email) {
          removedFailed++;
          errors.push({ memberId: `removed:${m.profileId}`, message: "no_email_for_lookup" });
        } else {
          lookupable.push(m);
        }
      }

      // E-post → liste av medlemmer (dupliserte e-poster i input
      // skal fortsatt rapporteres pr. memberId).
      const byEmail = new Map<string, AudienceMember[]>();
      for (const m of lookupable) {
        const key = m.email!.toLowerCase();
        const arr = byEmail.get(key);
        if (arr) arr.push(m); else byEmail.set(key, [m]);
      }
      const uniqueEmails = Array.from(byEmail.keys());

      // profil-ID → medlemmer som mappet til denne (for feil-attribusjon).
      const idToMembers = new Map<string, AudienceMember[]>();
      const matchedEmails = new Set<string>();
      // Hold styr på e-poster der search-batchen feilet/kastet — de er
      // allerede rapportert pr. medlem og skal IKKE i tillegg bli telt
      // som klaviyo_profile_not_found.
      const erroredEmails = new Set<string>();

      for (let i = 0; i < uniqueEmails.length; i += SEARCH_BATCH) {
        const chunk = uniqueEmails.slice(i, i + SEARCH_BATCH);
        const filter = `any(email,[${chunk.map((e) => `"${e.replace(/"/g, "\\\"")}"`).join(",")}])`;
        try {
          const search = await klaviyoFetch(
            `https://a.klaviyo.com/api/profiles/?filter=${encodeURIComponent(filter)}&page[size]=${chunk.length}`,
            {
              headers: {
                Authorization: `Klaviyo-API-Key ${c.apiKey}`,
                revision: KLAVIYO_API_REVISION,
                accept: "application/json",
              },
            },
          );
          if (!search.ok) {
            for (const email of chunk) {
              erroredEmails.add(email);
              for (const m of byEmail.get(email) ?? []) {
                removedFailed++;
                errors.push({ memberId: `removed:${m.profileId}`, message: `klaviyo_search_${search.status}` });
              }
            }
            continue;
          }
          const j = (await search.json().catch(() => ({}))) as {
            data?: Array<{ id?: string; attributes?: { email?: string | null } }>;
          };
          for (const row of j.data ?? []) {
            const email = row.attributes?.email?.toLowerCase();
            const pid = row.id;
            if (!email || !pid) continue;
            const members = byEmail.get(email);
            if (!members) continue;
            matchedEmails.add(email);
            const existing = idToMembers.get(pid);
            if (existing) existing.push(...members); else idToMembers.set(pid, [...members]);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          for (const email of chunk) {
            erroredEmails.add(email);
            for (const m of byEmail.get(email) ?? []) {
              removedFailed++;
              errors.push({ memberId: `removed:${m.profileId}`, message: msg });
            }
          }
        }
      }

      // Ikke-funnet-e-poster (var i input, men kom ikke tilbake i search).
      for (const email of uniqueEmails) {
        if (matchedEmails.has(email) || erroredEmails.has(email)) continue;
        for (const m of byEmail.get(email) ?? []) {
          removedFailed++;
          errors.push({ memberId: `removed:${m.profileId}`, message: "klaviyo_profile_not_found" });
        }
      }

      const profileIds = Array.from(idToMembers.keys());
      for (let i = 0; i < profileIds.length; i += DELETE_BATCH) {
        const chunk = profileIds.slice(i, i + DELETE_BATCH);
        try {
          const del = await klaviyoFetch(
            `https://a.klaviyo.com/api/lists/${encodeURIComponent(s.listId!)}/relationships/profiles/`,
            {
              method: "DELETE",
              headers: {
                Authorization: `Klaviyo-API-Key ${c.apiKey}`,
                revision: KLAVIYO_API_REVISION,
                "Content-Type": "application/json",
                accept: "application/json",
              },
              body: JSON.stringify({ data: chunk.map((id) => ({ type: "profile", id })) }),
            },
          );
          if (!del.ok && del.status !== 204) {
            for (const pid of chunk) {
              for (const m of idToMembers.get(pid) ?? []) {
                removedFailed++;
                errors.push({ memberId: `removed:${m.profileId}`, message: `klaviyo_delete_${del.status}` });
              }
            }
          } else {
            for (const pid of chunk) {
              for (const _m of idToMembers.get(pid) ?? []) {
                removedSent++;
              }
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          for (const pid of chunk) {
            for (const m of idToMembers.get(pid) ?? []) {
              removedFailed++;
              errors.push({ memberId: `removed:${m.profileId}`, message: msg });
            }
          }
        }
      }
    }
    return { addedSent, addedFailed, removedSent, removedFailed, errors: aggregateAdapterErrors(errors) };
  },
};
